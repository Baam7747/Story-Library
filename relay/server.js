'use strict';
/* Story Library relay: takes one Gemini request from the app, finishes it even if the phone goes away,
   and keeps the answer until the app picks it up.
   - No secrets live here: the app sends its own Gemini key with each request (never stored or logged),
     and TOKEN_HASH is only the SHA-256 of the app's random access token.
   - Finished answers go to a private Cloud Storage bucket (BUCKET), which deletes them after a few days. */
const http = require('http'), crypto = require('crypto');
const TOKEN_HASH = process.env.TOKEN_HASH || '0c6b89e70f6709ca4707fc443c2d4aacaad79a21429e880e5dc50a6b35a58fd1';
const ORIGINS = (process.env.ORIGINS || 'https://baam7747.github.io').split(',');
const UPSTREAM = process.env.UPSTREAM || 'https://generativelanguage.googleapis.com';
const GCS = process.env.GCS || 'https://storage.googleapis.com';
const META = process.env.META || 'http://metadata.google.internal';
const BUCKET = process.env.BUCKET || '';
const MAX_BODY = 4 * 1024 * 1024, KEEP_MS = 30 * 60 * 1000, MAX_JOBS = 200, TIMEOUT_MS = 10 * 60 * 1000;
const RX_PATH = /^\/v1beta\/models\/[A-Za-z0-9._-]+:(streamGenerateContent\?alt=sse|generateContent)$/;
const RX_ID = /^[A-Za-z0-9_-]{16,64}$/;
const jobs = new Map();   // id -> { status, type, chunks:[Buffer], size, done, state, waiters:Set, ctl, at }

const authed = (req) => {
  const t = String(req.headers['x-relay-token'] || '');
  const h = crypto.createHash('sha256').update(t).digest(), w = Buffer.from(TOKEN_HASH, 'hex');
  return w.length === h.length && crypto.timingSafeEqual(h, w);
};
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
function readBody(req) {
  return new Promise((ok, no) => {
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > MAX_BODY) { no(Object.assign(new Error('Too big'), { code: 413 })); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no);
  });
}
const wake = (j) => { for (const w of j.waiters) w(); };

/* ---- storage ---- */
let tok = null;
async function gtoken() {
  if (tok && tok.exp > Date.now() + 60000) return tok.v;
  const r = await fetch(`${META}/computeMetadata/v1/instance/service-accounts/default/token`, { headers: { 'Metadata-Flavor': 'Google' } });
  if (!r.ok) throw new Error('metadata ' + r.status);
  const t = await r.json(); tok = { v: t.access_token, exp: Date.now() + t.expires_in * 1000 }; return tok.v;
}
async function store(id, j) {
  if (!BUCKET) return;
  const body = JSON.stringify({ status: j.status, type: j.type, state: j.state, data: Buffer.concat(j.chunks).toString('base64') });
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${GCS}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent('jobs/' + id)}`, { method: 'POST', headers: { Authorization: 'Bearer ' + await gtoken(), 'Content-Type': 'application/json' }, body });
      if (r.ok) { j.stored = true; return; }
      console.error('store failed', r.status);
    } catch (e) { console.error('store failed', e.message); }
    await new Promise((r) => setTimeout(r, 400 * (i + 1)));
  }
}
async function recall(id) {
  if (!BUCKET) return null;
  const r = await fetch(`${GCS}/storage/v1/b/${BUCKET}/o/${encodeURIComponent('jobs/' + id)}?alt=media`, { headers: { Authorization: 'Bearer ' + await gtoken() } });
  if (r.status === 404) return null; if (!r.ok) throw new Error('storage ' + r.status);
  const o = await r.json(), b = Buffer.from(o.data, 'base64');
  const j = { status: o.status, type: o.type, state: o.state, chunks: [b], size: b.length, done: true, stored: true, waiters: new Set(), at: Date.now() };
  jobs.set(id, j); return j;
}

/* ---- jobs ---- */
function begin(id, path, key, body) {
  const j = { status: 0, type: 'application/json', chunks: [], size: 0, done: false, state: 'running', waiters: new Set(), ctl: new AbortController(), at: Date.now() };
  jobs.set(id, j);
  const timer = setTimeout(() => j.ctl.abort(), TIMEOUT_MS);
  j.run = (async () => {
    try {
      const r = await fetch(UPSTREAM + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal: j.ctl.signal });
      j.status = r.status; j.type = r.headers.get('content-type') || j.type; wake(j);
      for await (const c of r.body) { const b = Buffer.from(c); j.chunks.push(b); j.size += b.length; wake(j); }
      j.state = 'done';
    } catch (e) {
      j.state = j.cancelled ? 'cancelled' : 'broken';
      if (!j.status) { j.status = 502; const b = Buffer.from(JSON.stringify({ error: { code: 502, message: 'The relay could not reach Gemini.' } })); j.chunks.push(b); j.size += b.length; }
    } finally {
      clearTimeout(timer); j.at = Date.now();
      if (!j.cancelled) await store(id, j);
      j.done = true; wake(j);
    }
  })();
  return j;
}
/* sends a job's output from byte `from`, then follows it live until it is done or the phone leaves */
async function follow(req, res, j, from) {
  let gone = false; const left = () => { gone = true; wake(j); }; res.on('close', left);
  const wait = () => new Promise((ok) => { const f = () => { j.waiters.delete(f); ok(); }; j.waiters.add(f); });
  while (!j.status && !j.done && !gone) await wait();
  if (gone) return;
  res.writeHead(j.status, { 'Content-Type': j.type, 'X-Relay-Job': j.done ? j.state : 'running', 'X-Accel-Buffering': 'no' });
  let pos = 0, k = 0;
  for (;;) {
    while (k < j.chunks.length && !gone) {
      const c = j.chunks[k++], s = Math.max(0, from - pos); pos += c.length;
      if (s < c.length) res.write(c.subarray(s));
    }
    if (gone) return;
    if (j.done) break;
    await wait();
  }
  res.end();
}
setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.done && now - j.at > KEEP_MS) jobs.delete(id);
}, 60000).unref();

const server = http.createServer(async (req, res) => {
  const o = req.headers.origin;
  if (o && ORIGINS.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-goog-api-key, x-relay-token, x-relay-path');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'X-Relay-Job'); res.setHeader('Access-Control-Max-Age', '86400'); res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') return json(res, 200, { ok: true, relay: 1 });
    if (!authed(req)) return json(res, 401, { error: { code: 401, message: 'Relay token missing or wrong.' } });
    if (u.pathname === '/check') return json(res, 200, { ok: true, storage: !!BUCKET });
    const m = u.pathname.match(/^\/job\/([^/]+)$/); if (!m || !RX_ID.test(m[1])) return json(res, 404, { error: { code: 404, message: 'Not found' } });
    const id = m[1];
    if (req.method === 'POST') {
      const path = String(req.headers['x-relay-path'] || ''), key = String(req.headers['x-goog-api-key'] || '');
      if (!RX_PATH.test(path) || !key) return json(res, 400, { error: { code: 400, message: 'Bad relay request.' } });
      const body = await readBody(req);
      let j = jobs.get(id);   // the same id again (a retry after a dropped connection) joins the running job
      if (!j) { if ([...jobs.values()].filter((x) => !x.done).length >= 20 || jobs.size >= MAX_JOBS) return json(res, 429, { error: { code: 429, message: 'The relay is busy.' } }); j = begin(id, path, key, body); }
      return await follow(req, res, j, 0);
    }
    if (req.method === 'GET') {
      const j = jobs.get(id) || await recall(id);
      if (!j) return json(res, 404, { error: { code: 404, message: 'No such job.' } });
      return await follow(req, res, j, Math.max(0, parseInt(u.searchParams.get('from'), 10) || 0));
    }
    if (req.method === 'DELETE') { const j = jobs.get(id); if (j && !j.done) { j.cancelled = true; j.ctl.abort(); } return json(res, 200, { ok: true }); }
    return json(res, 405, { error: { code: 405, message: 'Method not allowed' } });
  } catch (e) {
    console.error('request failed', e.message);
    if (!res.headersSent) json(res, e.code === 413 ? 413 : 500, { error: { code: 500, message: 'Relay error' } }); else res.end();
  }
});
/* Google is stopping this copy: keep whatever has arrived */
process.on('SIGTERM', async () => {
  const live = [...jobs.entries()].filter(([, j]) => !j.done && j.size);
  await Promise.race([Promise.all(live.map(([id, j]) => store(id, { ...j, state: 'broken' }))), new Promise((r) => setTimeout(r, 8000))]);
  process.exit(0);
});
server.listen(process.env.PORT || 8080);
