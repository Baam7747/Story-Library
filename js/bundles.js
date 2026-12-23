'use strict';
/* ==========================================================================
   Deliveries from Claude.
   Claude puts encrypted files in this website's changes/ folder and lists them in
   changes/index.json. The app checks that list when it opens; anything new is
   downloaded, unlocked with your passphrase (Settings → From Claude), and applied:
     kind 'records' → a whole story with its playthroughs and pictures
     kind 'queue'   → change cards that appear with Apply / Dismiss
   Everything in the folder is encrypted (AES-GCM, key from your passphrase), so the
   public repository never shows your stories.
   File layout: "SLE1" + 16-byte salt + 12-byte IV + ciphertext of gzip(JSON).
   ========================================================================== */
const Bundles = (() => {
  const APPLIED = 'bundlesApplied';
  let running = false;

  async function applied() { return (await PLATFORM.kvGet(APPLIED).catch(() => null)) || []; }
  async function markApplied(id) { const a = await applied(); if (!a.includes(id)) { a.push(id); await PLATFORM.kvPut(APPLIED, a); } }

  async function list() {
    try {
      const r = await fetch('changes/index.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return [];
      const j = await r.json();
      return Array.isArray(j.bundles) ? j.bundles : [];
    } catch (_) { return []; }
  }
  /* the relay's address and access token arrive locked, like everything else from Claude */
  async function relay() {
    const pass = PLATFORM.cfg().passphrase; if (!pass) return;
    const r = await fetch('changes/index.json?t=' + Date.now(), { cache: 'no-store' }).catch(() => null); if (!r || !r.ok) return;
    const x = (await r.json()).relay; if (!x || (PLATFORM.cfg().relay || {}).id === x.id) return;
    const o = await unlock(await download(x, () => {}), pass);
    if (o && o.url && o.token) { await PLATFORM.saveCfg({ relay: { id: x.id, url: o.url, token: o.token } }); toast('Relay connected: replies now finish even if you leave the app.', 6000); if (typeof Cloud !== 'undefined') Cloud.soon(); }
  }
  async function pending() { const done = await applied(); return (await list()).filter((b) => b && b.id && !done.includes(b.id)); }

  async function keyFor(pass, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  }
  async function unlock(buf, pass) {
    const u8 = new Uint8Array(buf);
    if (String.fromCharCode(...u8.slice(0, 4)) !== 'SLE1') throw new Error('Not a Story Library delivery file.');
    const salt = u8.slice(4, 20), iv = u8.slice(20, 32), ct = u8.slice(32);
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor(pass, salt), ct); }
    catch (_) { throw Object.assign(new Error('Wrong passphrase.'), { code: 'bad_pass' }); }
    if (typeof DecompressionStream !== 'function') throw new Error('This browser is too old to unpack deliveries (needs iOS 16.4 or newer).');
    const text = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(text);
  }
  async function download(b, say) {
    const r = await fetch('changes/' + b.file + '?v=' + encodeURIComponent(b.id), { cache: 'no-store' });
    if (!r.ok) throw new Error('Could not download ' + (b.title || b.file) + ' (' + r.status + ').');
    const total = Number(r.headers.get('content-length')) || b.bytes || 0;
    if (!r.body || !r.body.getReader) return r.arrayBuffer();
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { value, done } = await rd.read(); if (done) break; parts.push(value); got += value.length; say(`Downloading ${b.title || 'delivery'}… ${Math.round(got / 1048576)} / ${Math.max(1, Math.round(total / 1048576))} MB`); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out.buffer;
  }
  async function applyOne(b, pass, say) {
    const pack = await unlock(await download(b, say), pass);
    say(`Adding ${b.title || 'delivery'}…`);
    if (pack.kind === 'records') { const r = await addRecords(pack, say); await markApplied(b.id); return r.text; }
    if (pack.kind === 'queue') {
      const cur = (await Store.get('claudeq').catch(() => null)) || [];
      const add = (pack.items || []).filter((x) => x && x.id && !cur.some((y) => y.id === x.id));
      await Store.put('claudeq', [...cur, ...add]); Q.loaded = false; await markApplied(b.id);
      return `${add.length} change card${add.length === 1 ? '' : 's'} added.`;
    }
    throw new Error('Unknown delivery type.');
  }
  /* run at start and from Settings; quiet=true skips when there is no passphrase yet */
  async function run({ quiet = false } = {}) {
    if (running) return null;
    const todo = await pending(); if (!todo.length) return { count: 0 };
    const pass = PLATFORM.cfg().passphrase;
    if (!pass) { if (!quiet) toast('Add your passphrase in Settings → From Claude first.'); return { count: todo.length, needPass: true }; }
    running = true;
    const lm = loadingModal('Adding what Claude sent…'); const lines = [];
    try {
      for (const b of todo) {
        try { lines.push(await applyOne(b, pass, (t) => lm.update('Adding what Claude sent…', t))); }
        catch (e) { Diag.error('bundle', e); lines.push(`${b.title || b.id}: ${e.message || e}`); if (e.code === 'bad_pass') break; }
      }
    } finally { lm.close(); running = false; }
    await Lib.load(); render();
    toast(lines.join(' · ').slice(0, 300), 7000);
    return { count: todo.length, lines };
  }
  return { list, pending, run, relay, applied, unlock };
})();
