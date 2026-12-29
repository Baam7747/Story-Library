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
  let cfg = { key: '', narrator: '', jobs: '', safety: 'BLOCK_ONLY_HIGH', thinking: 'minimal', models: [], passphrase: '', prov: {}, picked: [] };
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
    if (typeof PROVIDERS !== 'undefined' && PROVIDERS.split(m)) return m;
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
  let noCacheCtl = false;   // set if Google ever refuses the cacheControl field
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
    /* one-off background requests never reuse their text, so they skip Google's cache writes (Gemini 4: 25% extra from Jan 12, 2027). Discounted reads still work. */
    if (json && !noCacheCtl && /gemini-4|helium|hydrogen|neon|carbon|argon/.test(opts._model || '')) b.cacheControl = { mode: 'OFF' };
    return b;
  }
  async function httpError(r) {
    let j = null; try { j = await r.json(); } catch (_) {}
    const err = (code, message, extra) => Object.assign(new Error(message || code), { code, http: r.status }, extra || {});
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
  function sample(input, opts = {}) { return tagged(sampleCall)(input, opts); }
  async function sampleCall(input, opts = {}) {
    const model = pickModel(opts);
    if (PROVIDERS.split(model)) {
      const res = await PROVIDERS.call(model, input, { ...opts, session: (typeof P !== 'undefined' && P.p && P.p.id) || '' }, false);
      lastUsage = { model, usage: res.usage, at: Date.now(), usd: track(model, res.usage) };
      if (typeof Usage !== 'undefined') Usage.add(opts.job || 'reply', model, costOf(model, res.usage), res.sent, res.usage);
      delete res.sent; return res;
    }
    if (!cfg.key) throw err('no_key', 'No Gemini API key yet.');
    let r, sent;
    try {
      r = await fetch(`${API}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST', signal: opts.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
        body: JSON.stringify(sent = body(input, { ...opts, _model: model }, false))
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped', { text: '' });
      throw err('offline', 'Could not reach Gemini. Check your connection.');
    }
    if (!r.ok) {
      const e = await httpError(r);
      if (!opts.thinkFallback && /thinking/i.test(e.message || '')) { rememberNoMinimal(model); return sample(input, { ...opts, thinkFallback: true }); }
      if (!opts.noThinking && /thinking/i.test(e.message || '')) return sample(input, { ...opts, noThinking: true });
      throw e;
    }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', reason = '', feedback = null, usage = null;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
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
    if (!text.trim()) throw err('empty_completion', 'Gemini returned nothing.');
    lastUsage = { model, usage, at: Date.now(), usd: track(model, usage) };
    if (typeof Usage !== 'undefined') Usage.add(opts.job || 'reply', model, costOf(model, usage), sent, usage);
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
    const i = t.search(/[{[]/);
    if (i >= 0) { try { return JSON.parse(repairJson(t.slice(i))); } catch (_) {} }
    return undefined;
  }
  /* mends what models get wrong most: quotation marks inside a text that aren't escaped, real line breaks inside a text, commas before a closing bracket */
  function repairJson(s) {
    let out = '', inStr = false; const open = [];
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (!inStr) {
        if (ch === '"') { inStr = true; out += ch; continue; }
        if (ch === '{' || ch === '[') open.push(ch);
        if (ch === '}' || ch === ']') { out = out.replace(/,\s*$/, ''); open.pop(); out += ch; if (!open.length) return out; continue; }
        out += ch; continue;
      }
      if (ch === '\\') { const n = s[i + 1]; if (n && '"\\/bfnrtu'.includes(n)) { out += ch + n; i++; } else out += '\\\\'; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') continue;
      if (ch === '\t') { out += '\\t'; continue; }
      if (ch === '"') {
        const rest = s.slice(i + 1), top = open[open.length - 1];
        const ends = /^\s*$/.test(rest) || /^\s*:/.test(rest) || (top === '{' ? /^\s*(?:,\s*"[\w -]{1,40}"\s*:|,?\s*}\s*(?:[,\]}]|$|`))/.test(rest) : /^\s*(?:,\s*(?:["{[\]]|-?\d|true\b|false\b|null\b)|]\s*(?:[,\]}]|$|`))/.test(rest));
        if (ends) { inStr = false; out += ch; } else out += '\\"';
        continue;
      }
      out += ch;
    }
    return out;
  }
  /* where a JSON text stops making sense: the position of the first character that doesn't fit, or -1. (Safari's own message has no position.) */
  function jsonBreak(s) {
    let i = 0; const bad = () => { throw i; }, ws = () => { while (/\s/.test(s[i] || '')) i++; };
    const str = () => { i++; for (;;) { const c = s[i]; if (c === undefined || c < ' ') bad(); if (c === '"') { i++; return; } if (c === '\\') { i++; if (!/["\\/bfnrtu]/.test(s[i] || '')) bad(); } i++; } };
    const val = () => {
      ws(); const c = s[i];
      if (c === '"') return str();
      if (c === '{' || c === '[') {
        const end = c === '{' ? '}' : ']'; i++; ws(); if (s[i] === end) { i++; return; }
        for (;;) { if (end === '}') { ws(); if (s[i] !== '"') bad(); str(); ws(); if (s[i] !== ':') bad(); i++; } val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === end) { i++; return; } bad(); }
      }
      const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(s.slice(i, i + 40)); if (!m) bad(); i += m[0].length;
    };
    try { val(); ws(); return i < s.length ? i : -1; } catch (x) { if (typeof x === 'number') return x; throw x; }
  }
  /* for the error log: what was wrong with an unreadable answer */
  function rawNote(text, reason) {
    const t = String(text || '').trim(), one = (x) => x.replace(/\s+/g, ' ');
    if (!t) return { finish: reason, length: 0, broke: 'The answer was empty.' };
    const at = jsonBreak(t);
    return { finish: reason, length: t.length, broke: at < 0 ? '' : at >= t.length ? 'The answer stopped before it was finished. It ends: ' + one(t.slice(-90)) : `Stopped making sense at character ${at + 1}: ${one(t.slice(Math.max(0, at - 60), at))} >>HERE>> ${one(t.slice(at, at + 60))}` };
  }
  /* every failed request carries what was asked of which model, for the error log */
  function tagged(fn) {
    return async (input, opts = {}) => {
      const t0 = Date.now();
      try { return await fn(input, opts); }
      catch (e) { if (e && typeof e === 'object') e.ai = { job: opts.job || 'reply', model: pickModel(opts), secs: Math.round((Date.now() - t0) / 1000), ...(e.ai || {}) }; throw e; }
    };
  }
  async function jsonCall(input, opts = {}) {
    const model = pickModel(opts);
    if (PROVIDERS.split(model)) {
      const res = await PROVIDERS.call(model, input, opts, true);
      bgUsd += track(model, res.usage) || 0;
      if (typeof Usage !== 'undefined') Usage.add(opts.job || 'other', model, costOf(model, res.usage), null, res.usage);
      const parsed = parseJsonLoose(res.text); if (parsed !== undefined) return parsed;
      if (!opts._retried) return jsonCall(input, { ...opts, _retried: true });
      throw err('bad_json', res.truncated ? 'The background model ran out of room before finishing.' : 'The background model returned something that could not be read.', { raw: rawNote(res.text, res.stop_reason), ai: { tries: 2 } });
    }
    if (!cfg.key) throw err('no_key', 'No Gemini API key yet.');
    let r;
    try {
      r = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: opts.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
        body: JSON.stringify(body(input, { ...opts, _model: model }, true))
      });
    } catch (e) { if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped'); throw err('offline', 'Could not reach Gemini.'); }
    if (!r.ok) {
      const e = await httpError(r);
      if (!noCacheCtl && r.status === 400 && /cache_?control/i.test(e.message || '')) { noCacheCtl = true; return jsonCall(input, opts); }
      if (!opts.thinkFallback && /thinking/i.test(e.message || '')) { rememberNoMinimal(model); return jsonCall(input, { ...opts, thinkFallback: true }); }
      if (!opts.noThinking && /thinking/i.test(e.message || '')) return jsonCall(input, { ...opts, noThinking: true });
      throw e;
    }
    const j = await r.json();
    bgUsd += track(model, j.usageMetadata) || 0;
    if (typeof Usage !== 'undefined') Usage.add(opts.job || 'other', model, costOf(model, j.usageMetadata), null, j.usageMetadata);
    const c = j.candidates && j.candidates[0];
    const text = partsText(c);
    const reason = c && c.finishReason;
    finish(reason, j.promptFeedback, text);
    const parsed = parseJsonLoose(text);
    if (parsed !== undefined) return parsed;
    /* cut off or malformed: try once more with the most room */
    if (!opts._retried) return jsonCall(input, { ...opts, _retried: true, maxTokens: 65536 });
    throw err('bad_json', reason === 'MAX_TOKENS' ? 'The background model ran out of room before finishing.' : 'The background model returned something that could not be read.', { raw: rawNote(text, reason), ai: { tries: 2 } });
  }
  sample.json = tagged(jsonCall);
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
    if (PROVIDERS.split(model)) return PROVIDERS.cost(model, u);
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
    ready, blobUrl, putBlob, cfg: () => cfg, modelFor: (m) => pickModel({ model: m }), saveCfg, listModels, exportAll, importAll, usage, persist,
    docsAll: async () => (await exportAllDocs()), blobIds: () => keys('blobs'), blobGet: (id) => get('blobs', id), blobB64: async (id) => { const bl = await get('blobs', id); return bl ? { type: bl.type, data: await b64(bl) } : null; },
    lastUsage: () => lastUsage, costOf, bgUsd: () => bgUsd, spend: () => get('kv', 'spend'), priceOf: (m) => { if (PROVIDERS.split(m)) return PROVIDERS.price(m, 40000); const x = priceOf(m); return x && { ...x, hit: x.in * cacheRate(m) }; }, kvGet: (k) => get('kv', k), kvPut: (k, v) => put('kv', k, v)
  };
})();
