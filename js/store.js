'use strict';
/* ---------- capabilities ---------- */
let capsP = null;
function caps() {
  if (capsP) return capsP;
  const cl = window.claude;
  const use = (n) => (cl && typeof cl.use === 'function') ? Promise.resolve(cl.use(n)).catch(() => null) : Promise.resolve(null);
  capsP = Promise.all(['db', 'user', 'sample', 'assets', 'downloads'].map(use))
    .then(([db, user, sample, assets, downloads]) => ({ db, user, sample, assets, downloads }));
  return capsP;
}

/* ---------- storage ----------
   Each object is saved atomically: its JSON is cut into content-addressed chunks,
   new chunks are written first, then the head that lists them, then unused chunks are removed.
   An interrupted save leaves the previous head and all its chunks intact.
   Heads also keep the last few versions (hist) and named restore points (pins);
   chunks still referenced by either are never deleted. */
const Store = (() => {
  const CHUNK = 180000;
  const INLINE = 20000;
  const KEEP = 3;
  let db = null, base = '', mode = 'none';
  const heads = new Map();
  const mem = new Map();
  let queue = Promise.resolve();
  const enqueue = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
  const plain = (d) => (d && typeof d.data === 'function') ? d.data() : d;
  const hdoc = (key) => db.doc(base + '/o-' + key);
  const cdoc = (key, id) => db.doc(base + '/o-' + key + '/c/' + id);
  const chunkIds = (v) => (v && v.keys) || [];
  const usedBy = (head) => {
    const s = new Set(chunkIds(head.cur));
    for (const v of head.hist || []) chunkIds(v).forEach((k) => s.add(k));
    for (const v of Object.values(head.pins || {})) chunkIds(v).forEach((k) => s.add(k));
    return s;
  };

  async function init() {
    const c = await caps();
    try {
      const id = c.user ? await c.user.id() : null;
      if (c.db && id) { db = c.db; base = 'data/users/' + id; mode = 'cloud'; await hdoc('prefs').get(); }
    } catch (e) { console.warn('db unavailable', e); db = null; mode = 'none'; }
    return mode;
  }

  async function readHead(key) {
    if (mode !== 'cloud') return mem.get('h:' + key) || null;
    const s = await hdoc(key).get();
    return s.exists ? clone(plain(s)) : null;
  }
  async function writeHead(key, head) {
    if (mode !== 'cloud') { mem.set('h:' + key, clone(head)); return; }
    await hdoc(key).set(head);
  }
  async function readChunk(key, id) {
    if (mode !== 'cloud') { const v = mem.get('c:' + key + '/' + id); if (v == null) throw new Error('missing chunk ' + id + ' of ' + key); return v; }
    const s = await cdoc(key, id).get();
    if (!s.exists) throw new Error('missing chunk ' + id + ' of ' + key);
    return plain(s).s || '';
  }
  async function writeChunk(key, id, piece) {
    if (mode !== 'cloud') { mem.set('c:' + key + '/' + id, piece); return; }
    await cdoc(key, id).set({ s: piece });
  }
  async function dropChunk(key, id) {
    if (mode !== 'cloud') { mem.delete('c:' + key + '/' + id); return; }
    try { await cdoc(key, id).delete(); } catch (_) {}
  }

  async function readVersion(key, v) {
    if (!v) return null;
    let str;
    if (v.inline != null) str = v.inline;
    else {
      str = (await Promise.all(chunkIds(v).map((id) => readChunk(key, id)))).join('');
      if (v.len && str.length !== v.len) throw new Error('length mismatch on ' + key);
    }
    return JSON.parse(str);
  }

  /* reads the newest good version; if it is damaged, falls back to an older one and reports it */
  async function get(key, { onFallback } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const head = await readHead(key);
        if (!head) return null;
        const h = head.cur ? head : { cur: head, hist: [], pins: {} }; // tolerate a bare head
        heads.set(key, h);
        try { return await readVersion(key, h.cur); }
        catch (e) {
          for (const v of h.hist || []) {
            try { const o = await readVersion(key, v); onFallback && onFallback(key, v.at, e); Diag.log('store.fallback', { key, at: v.at, err: String(e.message || e) }); return o; } catch (_) {}
          }
          throw e;
        }
      } catch (e) { lastErr = e; await sleep(300 * (attempt + 1)); }
    }
    throw lastErr;
  }

  async function makeVersion(key, str, have) {
    const sig = hash2(str);
    if (str.length <= INLINE) return { inline: str, sig, at: Date.now() };
    const keys = [];
    for (let i = 0; i < str.length; i += CHUNK) {
      const piece = str.slice(i, i + CHUNK);
      const id = 'k' + hash2(piece) + '-' + piece.length.toString(36);
      keys.push(id);
      if (!have.has(id)) { await writeChunk(key, id, piece); have.add(id); }
    }
    return { keys, len: str.length, sig, at: Date.now() };
  }

  async function headFor(key) {
    if (heads.has(key)) return heads.get(key);
    let h = null;
    try { h = await readHead(key); } catch (_) {}
    if (h && !h.cur) h = { cur: h, hist: [], pins: {} };
    if (h) heads.set(key, h);
    return h;
  }

  /* test hook: lets the self-test stop a save between its chunks and its head */
  let failpoint = null;

  /* transient network errors get two more tries; a simulated cut (self-test) does not */
  async function withRetry(fn) {
    let err;
    for (let i = 0; i < 3; i++) {
      try { return await fn(); } catch (e) { err = e; if (e && e.noRetry) break; await sleep(400 * (i + 1) * (i + 1)); }
    }
    throw err;
  }
  function put(key, obj) {
    const str = JSON.stringify(obj);
    return enqueue(() => withRetry(async () => {
      const prev = await headFor(key);
      if (prev && prev.cur && prev.cur.sig === hash2(str)) return true;
      const cur = await makeVersion(key, str, usedBy(prev || { cur: null }));
      if (failpoint === 'before-head') { failpoint = null; const e = new Error('simulated interruption'); e.noRetry = true; throw e; }
      const head = { cur, hist: prev && prev.cur ? [prev.cur, ...(prev.hist || [])].slice(0, KEEP) : [], pins: (prev && prev.pins) || {} };
      await writeHead(key, head);
      heads.set(key, head);
      if (prev) { const keep = usedBy(head); for (const id of usedBy(prev)) if (!keep.has(id)) await dropChunk(key, id); }
      return true;
    }));
  }

  function del(key) {
    return enqueue(async () => {
      const head = await headFor(key);
      if (mode !== 'cloud') mem.delete('h:' + key); else await hdoc(key).delete();
      if (head) for (const id of usedBy(head)) await dropChunk(key, id);
      heads.delete(key);
      return true;
    });
  }

  /* restore points: pin the current version of each key under one id */
  function pin(keys, id) {
    return enqueue(async () => {
      for (const key of keys) {
        const h = await headFor(key);
        if (!h || !h.cur) continue;
        h.pins = h.pins || {};
        h.pins[id] = h.cur;
        await writeHead(key, h);
      }
      return true;
    });
  }
  function unpin(keys, id) {
    return enqueue(async () => {
      for (const key of keys) {
        const h = await headFor(key);
        if (!h || !h.pins || !h.pins[id]) continue;
        const before = usedBy(h);
        delete h.pins[id];
        await writeHead(key, h);
        const keep = usedBy(h);
        for (const c of before) if (!keep.has(c)) await dropChunk(key, c);
      }
      return true;
    });
  }
  /* reads an object as it was at a restore point (null if that key had none) */
  async function getPinned(key, id) {
    const h = await headFor(key);
    return h && h.pins && h.pins[id] ? readVersion(key, h.pins[id]) : null;
  }
  async function versions(key) {
    const h = await headFor(key);
    if (!h) return [];
    return [{ kind: 'current', at: h.cur?.at }, ...(h.hist || []).map((v, i) => ({ kind: 'previous', i, at: v.at }))];
  }
  async function getPrevious(key, i) { const h = await headFor(key); return readVersion(key, h?.hist?.[i]); }

  return {
    init, get, put, del, pin, unpin, getPinned, versions, getPrevious,
    flush: () => queue,
    forget: (key) => heads.delete(key),
    setFailpoint: (f) => { failpoint = f; },
    get mode() { return mode; }
  };
})();

/* ---------- images (covers and portraits) ---------- */
async function uploadImage(file, maxSide = 900) {
  const c = await caps();
  if (!c.assets) throw new Error('Image uploads are not available in this view.');
  const blob = await shrinkImage(file, maxSide);
  const r = await c.assets.upload(blob);
  return r.id;
}
function imgUrl(id) { return id ? PLATFORM.blobUrl(id) : ''; }
function shrinkImage(file, maxSide) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, maxSide / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => resolve(b || file), 'image/webp', 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
