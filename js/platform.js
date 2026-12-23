'use strict';
/* ==========================================================================
   platform.js — runs the app outside Claude.
   The rest of the app asks window.claude.use(name) for five services
   (db, user, sample, assets, downloads). This file provides them on the phone:
     db        → IndexedDB documents (same paths and save format as before)
     assets    → picture blobs in IndexedDB, shown through on-device links
     sample    → Google Gemini, streaming, called straight from the phone
     downloads → the share sheet / file download
     user      → a fixed local id
   ========================================================================== */
const PLATFORM = (() => {
  const DBNAME = 'story-library', VER = 1;
  let idbP = null;
  const idb = () => idbP || (idbP = new Promise((res, rej) => {
    const r = indexedDB.open(DBNAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs');
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      let out; const q = fn(s);
      if (q) q.onsuccess = () => { out = q.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage write was cancelled'));
    });
  };
  const get = (store, k) => tx(store, 'readonly', (s) => s.get(k));
  const put = (store, k, v) => tx(store, 'readwrite', (s) => s.put(v, k));
  const del = (store, k) => tx(store, 'readwrite', (s) => s.delete(k));
  const keys = (store) => tx(store, 'readonly', (s) => s.getAllKeys());
  const all = (store) => tx(store, 'readonly', (s) => s.getAll());

  /* ---------- settings kept on the phone (API key, models) ---------- */
  const CFG_KEY = 'gemini';
  let cfg = { key: '', narrator: '', jobs: '', safety: 'BLOCK_ONLY_HIGH', thinking: 'minimal', models: [], passphrase: '' };
  async function loadCfg() { try { const v = await get('kv', CFG_KEY); if (v) cfg = { ...cfg, ...v }; if (cfg.thinking === 'low' && !cfg.thinkSet) cfg.thinking = 'minimal'; } catch (_) {} return cfg; }   // old default → OOC's (off)
  async function saveCfg(patch) { cfg = { ...cfg, ...patch }; await put('kv', CFG_KEY, cfg); return cfg; }

  /* ---------- pictures ---------- */
  const urls = new Map();
  async function preloadBlobs() {
    try {
      const d = await idb();
      await new Promise((res, rej) => {
        const t = d.transaction('blobs', 'readonly'); const c = t.objectStore('blobs').openCursor();
        c.onsuccess = () => { const cur = c.result; if (!cur) return; if (!urls.has(cur.key)) urls.set(cur.key, URL.createObjectURL(cur.value)); cur.continue(); };
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    } catch (e) { console.warn('pictures not loaded', e); }
  }
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  async function putBlob(id, blob) { await put('blobs', id, blob); const old = urls.get(id); if (old) URL.revokeObjectURL(old); urls.set(id, URL.createObjectURL(blob)); }
  const assets = {
    async upload(blob) { const id = newId(); await putBlob(id, blob); return { id, url: urls.get(id), content_type: blob.type, size_bytes: blob.size }; }
  };
  const blobUrl = (id) => (id && urls.get(id)) || '';

  /* ---------- documents ---------- */
  const snap = (v) => ({ exists: v !== undefined, data: () => v });
  const db = {
    doc: (path) => ({
      get: async () => snap(await get('docs', path)),
      set: async (v) => { await put('docs', path, JSON.parse(JSON.stringify(v))); },
      delete: async () => { await del('docs', path); }
    })
  };
  const user = { id: async () => 'local', name: async () => 'You' };

  /* ---------- saving a file ---------- */
  const downloads = {
    async save({ filename, data, type }) {
      const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? data : JSON.stringify(data)], { type: type || 'application/json' });
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return { ok: true }; }
        catch (e) { if (e && e.name === 'AbortError') return { ok: false, cancelled: true }; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return { ok: true };
    }
  };

  /* ---------- Gemini ---------- */
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const err = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
  /* the app still asks for Claude model ids in a few places; map them to the user's Gemini choices */
  function pickModel(opts) {
    const m = (opts && opts.model) || '';
    if (/^gemini|^gemma|^models\//.test(m)) return m.replace(/^models\//, '');
    const light = /haiku|sonnet|^job$/.test(m);
    return (light ? (cfg.jobs || cfg.narrator) : (cfg.narrator || cfg.jobs)) || 'gemini-2.5-flash';
  }
  const SAFETY_CATS = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'];
  /* thinking: Gemini 3+ takes a level, 2.5 takes a token budget; other models get nothing */
  function thinkingFor(model, light, fallback) {
    let want = light ? 'off' : (cfg.thinking || 'minimal');   // OOC runs its narrator with thinking off
    if (fallback && (want === 'minimal' || want === 'off')) want = 'low';   // model refused 'minimal'
    const v = (model.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1];
    const n = v ? parseFloat(v) : (/^gemini-(?!pro-latest|flash)[a-z]/.test(model) || /gemini-(pro|flash)-latest/.test(model) ? 4 : 0); /* named models like gemini-helium are Gemini 4+ */
    if (n >= 3) return { thinkingLevel: want === 'default' ? 'high' : (want === 'minimal' || want === 'off') ? 'minimal' : 'low' };   // background jobs: as little thinking as the model allows
    if (n >= 2.5) { if (want === 'default') return { thinkingBudget: -1 }; if ((want === 'off' || want === 'minimal') && !/pro/.test(model)) return { thinkingBudget: 0 }; return { thinkingBudget: /pro/.test(model) ? 128 : 1024 }; }
    return null;
  }
  function body(input, opts, json) {
    const turns = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
    const contents = [];
    for (const t of turns) {
      const role = t.role === 'assistant' || t.role === 'model' ? 'model' : 'user';
      const text = String(t.content ?? t.text ?? '');
      const last = contents[contents.length - 1];
      if (last && last.role === role) last.parts[0].text += '\n\n' + text; else contents.push({ role, parts: [{ text }] });
    }
    if (contents.length && contents[0].role !== 'user') contents.unshift({ role: 'user', parts: [{ text: '(Begin.)' }] });
    const gen = { maxOutputTokens: (opts && opts.maxTokens) || (json ? 32768 : 16384) };
    const th = opts && opts.noThinking ? null : thinkingFor(opts._model || '', json || /haiku|sonnet|^job$/.test((opts && opts.model) || ''), (opts && opts.thinkFallback) || noMinimal.has(opts._model || ''));
    if (th) gen.thinkingConfig = th;
    if (opts && typeof opts.temperature === 'number') gen.temperature = opts.temperature;
    if (json) gen.responseMimeType = 'application/json';
    const b = { contents, generationConfig: gen, safetySettings: SAFETY_CATS.map((category) => ({ category, threshold: cfg.safety || 'BLOCK_ONLY_HIGH' })) };
    if (opts && opts.system) b.systemInstruction = { parts: [{ text: opts.system }] };
    return b;
  }
  async function httpError(r) {
    let j = null; try { j = await r.json(); } catch (_) {}
    const msg = (j && j.error && j.error.message) || r.statusText || ('HTTP ' + r.status);
    if (r.status === 400 && /api key/i.test(msg)) return err('bad_key', msg);
    if (r.status === 401 || r.status === 403) return err('bad_key', msg);
    if (r.status === 429) return err('rate_limited', msg, { reason: /quota/i.test(msg) ? 'usage_limit' : '' });
    if (r.status === 404) return err('bad_model', msg);
    if (r.status === 400 && /too long|token count|exceeds/i.test(msg)) return err('prompt_too_large', msg);
    if (r.status >= 500) return err('upstream_error', msg);
    return err('upstream_error', msg);
  }
  const partsText = (c) => ((c && c.content && c.content.parts) || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  function finish(reason, feedback, text) {
    if (feedback && feedback.blockReason) throw err('refused', 'Blocked by Gemini: ' + feedback.blockReason, { text });
    if (reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT' || reason === 'BLOCKLIST' || reason === 'RECITATION') {
      if (!text) throw err('refused', 'Gemini stopped the reply (' + reason + ').');
    }
  }
  /* models that refused the 'minimal' thinking level: remembered so later calls skip the failed first try */
  const noMinimal = new Set();
  get('kv', 'noMinimal').then((v) => (v || []).forEach((m) => noMinimal.add(m))).catch(() => {});
  function rememberNoMinimal(m) { if (noMinimal.has(m)) return; noMinimal.add(m); put('kv', 'noMinimal', [...noMinimal]).catch(() => {}); }
  /* ---------- the relay (Google Cloud Run, see relay/) ----------
     Requests go through it when it is set up: it finishes the reply even if the phone leaves,
     and the app picks the answer up again by job id. If it can't be reached, the phone calls Gemini itself. */
  let relayDown = 0;
  const relaySet = () => !!(cfg.relay && cfg.relay.url && cfg.relay.token);
  const relayOn = () => relaySet() && !cfg.relayOff && Date.now() > relayDown;
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const aborted = () => Object.assign(new Error('Stopped'), { name: 'AbortError' });
  const onScreen = () => (document.visibilityState !== 'hidden' ? Promise.resolve() : new Promise((r) => { const f = () => { if (document.visibilityState !== 'hidden') { document.removeEventListener('visibilitychange', f); r(); } }; document.addEventListener('visibilitychange', f); }));
  /* iOS freezes connections while the app is away and may never report them dead: reconnect on return */
  const live = new Set(); let hidAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hidAt = Date.now(); return; }
    if (hidAt && Date.now() - hidAt > 1500) for (const k of live) k(); hidAt = 0;
  });
  async function direct(path, payload, signal) {
    const r = await fetch(API.replace(/\/v1beta$/, '') + path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key }, body: payload });
    let rd = null;
    return { ok: r.ok, status: r.status, statusText: r.statusText, relay: false, json: () => r.json(), read: async () => { rd = rd || r.body.getReader(); const { value, done } = await rd.read(); return done ? null : value; } };
  }
  /* path like /v1beta/models/x:generateContent. opts: signal, resume (job id to pick up), onJob(id) */
  async function gem(path, payload, opts = {}) {
    const signal = opts.signal;
    if (!opts.resume && !relayOn()) return direct(path, payload, signal);
    const id = opts.resume || 'j' + newId(), url = cfg.relay.url + '/job/' + id, head = { 'x-relay-token': cfg.relay.token };
    let got = 0, sent = !!opts.resume, fails = 0, ctl = null, kicked = false, rd = null, cur = null;
    const kick = () => { kicked = true; ctl && ctl.abort(); };
    const stop = () => { ctl && ctl.abort(); fetch(url, { method: 'DELETE', headers: head, keepalive: true }).catch(() => {}); };
    const end = () => { live.delete(kick); signal && signal.removeEventListener('abort', stop); };
    const lost = () => { end(); return err('job_lost', 'The relay no longer has this reply.'); };
    if (signal) { if (signal.aborted) throw aborted(); signal.addEventListener('abort', stop); }
    live.add(kick);
    if (!opts.resume && opts.onJob) opts.onJob(id);
    async function connect() {
      for (;;) {
        if (signal && signal.aborted) { end(); throw aborted(); }
        await onScreen();
        ctl = new AbortController(); kicked = false;
        try {
          let r;
          if (sent) {
            r = await fetch(url + '?from=' + got, { headers: head, signal: ctl.signal, cache: 'no-store' });
            if (!r.headers.get('x-relay-job') && r.status === 404) { if (got || opts.resume) throw lost(); sent = false; continue; }
          } else {
            sent = true;
            r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { ...head, 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key, 'x-relay-path': path }, body: payload });
          }
          if (!r.headers.get('x-relay-job')) {   // the relay itself refused: nothing was sent to Gemini
            if (opts.resume || got) { if (r.status === 401) throw lost(); throw new Error('relay ' + r.status); }
            end(); relayDown = Date.now() + 300000; if (opts.onJob) opts.onJob(''); return null;
          }
          return r;
        } catch (e) {
          if (e && e.code === 'job_lost') throw e;
          if (signal && signal.aborted) { end(); throw aborted(); }
          if (kicked) { await nap(250); continue; }
          if (++fails > 4) {
            if (got || opts.resume) { end(); throw err('offline', 'Could not reach the relay.'); }
            end(); relayDown = Date.now() + 300000; if (opts.onJob) opts.onJob(''); return null;
          }
          await nap([400, 1200, 2500, 4000][fails - 1]);
        }
      }
    }
    cur = await connect();
    if (!cur) return direct(path, payload, signal);
    const read = async () => {
      for (;;) {
        try {
          rd = rd || cur.body.getReader();
          const { value, done } = await rd.read();
          if (done) { end(); return null; }
          got += value.length; fails = 0; return value;
        } catch (e) {
          if (signal && signal.aborted) { end(); throw aborted(); }
          rd = null; if (!kicked && ++fails > 4) { end(); throw err('offline', 'Could not reach the relay.'); }
          cur = await connect();
        }
      }
    };
    return { ok: cur.ok, status: cur.status, statusText: cur.statusText, relay: true, read,
      json: async () => { const dec = new TextDecoder(); let t = '', b; while ((b = await read())) t += dec.decode(b, { stream: true }); return JSON.parse(t + dec.decode()); } };
  }
  async function relayTest() {
    if (!relaySet()) return { ok: false, why: 'not set up' };
    const t = Date.now();
    try { const r = await fetch(cfg.relay.url + '/check', { headers: { 'x-relay-token': cfg.relay.token }, cache: 'no-store' }); if (r.ok) { relayDown = 0; return { ok: true, ms: Date.now() - t }; } return { ok: false, why: 'error ' + r.status }; }
    catch (_) { return { ok: false, why: 'could not be reached' }; }
  }
  async function sample(input, opts = {}) {
    if (!cfg.key) throw err('no_key', 'No Gemini API key yet.');
    const model = pickModel(opts);
    let r;
    try {
      r = await gem(`/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, opts.resume ? '' : JSON.stringify(body(input, { ...opts, _model: model }, false)), opts);
    } catch (e) {
      if (e && e.code) throw e;
      if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped', { text: '' });
      throw err('offline', 'Could not reach Gemini. Check your connection.');
    }
    if (!r.ok) {
      const e = await httpError(r);
      if (opts.resume) throw e;
      if (!opts.thinkFallback && /thinking/i.test(e.message || '')) { rememberNoMinimal(model); return sample(input, { ...opts, thinkFallback: true }); }
      if (!opts.noThinking && /thinking/i.test(e.message || '')) return sample(input, { ...opts, noThinking: true });
      throw e;
    }
    const dec = new TextDecoder();
    let buf = '', text = '', reason = '', feedback = null, usage = null;
    try {
      for (;;) {
        const value = await r.read();
        if (!value) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim(); if (!data || data === '[DONE]') continue;
          let j; try { j = JSON.parse(data); } catch (_) { continue; }
          if (j.error) throw err('upstream_error', j.error.message || 'Gemini error');
          if (j.promptFeedback) feedback = j.promptFeedback;
          if (j.usageMetadata) usage = j.usageMetadata;
          const c = j.candidates && j.candidates[0];
          if (c) { const t = partsText(c); if (t) { text += t; if (opts.onText) opts.onText({ text, delta: t }); } if (c.finishReason) reason = c.finishReason; }
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped', { text });
      if (e && e.code) { e.text = e.text || text; throw e; }
      throw err('upstream_error', "The narrator's connection dropped.", { text });
    }
    finish(reason, feedback, text);
    if (r.relay && text && !reason) throw err('upstream_error', "The narrator's connection dropped.", { text });
    if (!text.trim()) throw err('empty_completion', 'Gemini returned nothing.');
    lastUsage = { model, usage, at: Date.now(), usd: track(model, usage) };
    return { text, truncated: reason === 'MAX_TOKENS', stop_reason: reason, model, usage };
  }
  /* JSON from a model: strips code fences and stray text around an object or array */
  function parseJsonLoose(text) {
    let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (_) {}
    for (const [o, cl] of [['{', '}'], ['[', ']']]) {
      const a = t.indexOf(o), b = t.lastIndexOf(cl);
      if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
    }
    return undefined;
  }
  sample.json = async (input, opts = {}) => {
    if (!cfg.key) throw err('no_key', 'No Gemini API key yet.');
    const model = pickModel(opts);
    let r;
    try {
      r = await gem(`/v1beta/models/${encodeURIComponent(model)}:generateContent`, JSON.stringify(body(input, { ...opts, _model: model }, true)), { signal: opts.signal });
    } catch (e) { if (e && e.code && e.name !== 'AbortError') throw e; if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped'); throw err('offline', 'Could not reach Gemini.'); }
    if (!r.ok) {
      const e = await httpError(r);
      if (!opts.thinkFallback && /thinking/i.test(e.message || '')) { rememberNoMinimal(model); return sample.json(input, { ...opts, thinkFallback: true }); }
      if (!opts.noThinking && /thinking/i.test(e.message || '')) return sample.json(input, { ...opts, noThinking: true });
      throw e;
    }
    const j = await r.json();
    bgUsd += track(model, j.usageMetadata) || 0;
    const c = j.candidates && j.candidates[0];
    const text = partsText(c);
    const reason = c && c.finishReason;
    finish(reason, j.promptFeedback, text);
    const parsed = parseJsonLoose(text);
    if (parsed !== undefined) return parsed;
    /* cut off or malformed: try once more with the most room */
    if (!opts._retried) return sample.json(input, { ...opts, _retried: true, maxTokens: 65536 });
    throw err('bad_json', reason === 'MAX_TOKENS' ? 'The background model ran out of room before finishing.' : 'The background model returned something that could not be read.');
  };
  let lastUsage = null, bgUsd = 0;   // bgUsd: background requests since the app opened
  /* rough cost estimate, US$ per million tokens (input, output); thinking counts as output.
     Prices change: this is a guide, not a bill. */
  const cacheRate = (model) => (/gemini-4|helium|hydrogen|neon|carbon|argon/.test(model) ? .05 : .1);   // repeated prompt parts are billed at a small share of the input price
  const PRICES = [
    [/gemini-(4-)?(hydrogen|helium)/, 1.5, 7.5], [/gemini-4-neon/, 3, 15], [/gemini-4-(carbon|argon)/, 4, 20],
    [/gemini-3\.\d+-pro|gemini-3-pro/, 2, 12], [/gemini-2\.5-pro/, 1.25, 10],
    [/flash-lite/, 0.3, 2.5], [/gemini-3\.5-flash/, 1.5, 9], [/gemini-3\.[6-9]-flash/, 0.75, 3.75],
    [/gemini-3-flash|gemini-3\.[0-4]-flash/, 0.5, 3], [/gemini-2\.5-flash/, 0.3, 2.5]
  ];
  function priceOf(model) { const p = PRICES.find(([rx]) => rx.test(model)); return p ? { in: p[1], out: p[2] } : null; }
  /* what one request cost, from the token counts Google reports: {usd, in, hit (cached part of in), out} */
  function costOf(model, u) {
    const p = priceOf(model); if (!p || !u) return null;
    const inn = u.promptTokenCount || 0, hit = Math.min(u.cachedContentTokenCount || 0, inn), out = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0);
    return { usd: ((inn - hit + hit * cacheRate(model)) * p.in + out * p.out) / 1e6, in: inn, hit, out };
  }
  function track(model, u) {
    const c = costOf(model, u); if (!c) return null;
    const usd = c.usd;
    const mon = new Date().toISOString().slice(0, 7);
    get('kv', 'spend').then((sp) => { sp = sp && sp.month === mon ? sp : { month: mon, usd: 0, calls: 0 }; sp.usd += usd; sp.calls++; return put('kv', 'spend', sp); }).catch(() => {});
    return usd;
  }

  async function listModels(key) {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key || cfg.key } });
    if (!r.ok) throw await httpError(r);
    const j = await r.json();
    return (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/i.test(m.name) && !/embedding|image|tts|audio|live|aqa|vision/i.test(m.name))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name, desc: (m.description || '').slice(0, 90), input: m.inputTokenLimit }));
  }

  /* ---------- whole-app backup ---------- */
  const b64 = (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
  async function exportAll(onProgress) {
    const d = await idb();
    const docs = {}, blobs = {};
    await new Promise((res, rej) => {
      const t = d.transaction('docs', 'readonly'); const c = t.objectStore('docs').openCursor();
      c.onsuccess = () => { const cur = c.result; if (!cur) return; docs[cur.key] = cur.value; cur.continue(); };
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    const ids = await keys('blobs');
    let n = 0;
    for (const id of ids) { const bl = await get('blobs', id); blobs[id] = { type: bl.type, data: await b64(bl) }; n++; if (onProgress) onProgress(n, ids.length); }
    return { app: 'story-library', format: 1, at: Date.now(), docs, blobs };
  }
  async function exportAllDocs() {
    const d = await idb(), docs = {};
    await new Promise((res, rej) => { const t = d.transaction('docs', 'readonly'); const c = t.objectStore('docs').openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; docs[cur.key] = cur.value; cur.continue(); }; t.oncomplete = res; t.onerror = () => rej(t.error); });
    return docs;
  }
  async function importAll(pack, onProgress) {
    if (!pack || pack.app !== 'story-library' || !pack.docs) throw new Error('That file is not a Story Library backup.');
    const d = await idb();
    const docKeys = Object.keys(pack.docs);
    await new Promise((res, rej) => {
      const t = d.transaction('docs', 'readwrite'); const s = t.objectStore('docs');
      for (const k of docKeys) s.put(pack.docs[k], k);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    const bids = Object.keys(pack.blobs || {});
    let n = 0;
    for (const id of bids) {
      const x = pack.blobs[id];
      const bin = atob(x.data); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      await putBlob(id, new Blob([u8], { type: x.type || 'image/webp' }));
      n++; if (onProgress && n % 10 === 0) onProgress(n, bids.length);
    }
    return { docs: docKeys.length, pictures: bids.length };
  }

  async function persist() { try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (_) {} return false; }
  async function usage() { try { if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate(); } catch (_) {} return null; }

  const ready = (async () => { await loadCfg(); await preloadBlobs(); persist(); })();
  const services = { db, user, sample, assets, downloads };
  window.claude = { use: async (name) => { await ready; return services[name] || null; } };

  return {
    ready, blobUrl, putBlob, cfg: () => cfg, modelFor: (m) => pickModel({ model: m }), saveCfg, relayTest, relaySet, listModels, exportAll, importAll, usage, persist,
    docsAll: async () => (await exportAllDocs()), blobIds: () => keys('blobs'), blobGet: (id) => get('blobs', id), blobB64: async (id) => { const bl = await get('blobs', id); return bl ? { type: bl.type, data: await b64(bl) } : null; },
    lastUsage: () => lastUsage, costOf, bgUsd: () => bgUsd, spend: () => get('kv', 'spend'), priceOf, kvGet: (k) => get('kv', k), kvPut: (k, v) => put('kv', k, v)
  };
})();
