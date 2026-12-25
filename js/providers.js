'use strict';
/* ==========================================================================
   providers.js — AI services other than Google Gemini, called straight from the phone with the user's own key.
   A model from one of them is stored as "<service>:<model id>", for example "claude:claude-sonnet-5-6"; an id with no
   prefix is a Gemini model and never comes through here.
   Token counts are handed back in the same shape Gemini uses, so costs and the cost log work the same for every service.
   Prices are US$ per million tokens, checked Dec 25 2026.
   ========================================================================== */
const PROVIDERS = (() => {
  const err = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
  const LIST = {
    openrouter: { name: 'OpenRouter', kind: 'openai', url: 'https://openrouter.ai/api/v1', site: 'openrouter.ai/keys', about: 'One key for hundreds of models: Claude, GPT, Grok, DeepSeek, Gemini and more. You add credit first and pay per use.' },
    anonrouter: { name: 'AnonRouter', kind: 'openai', url: 'https://api.anonrouter.ai/v1', site: 'anonrouter.ai', about: 'One prepaid key for hundreds of models, with no prompt logs. The key needs OpenAI-compatible access, which new keys have by default. Models marked Free may let their host keep your text.' },
    claude: { name: 'Claude', kind: 'claude', url: 'https://api.anthropic.com/v1', site: 'platform.claude.com', about: "Anthropic's own API. It's billed separately from a Claude subscription." },
    deepseek: { name: 'DeepSeek', kind: 'openai', url: 'https://api.deepseek.com', site: 'platform.deepseek.com', about: "DeepSeek's own API. Very low prices, which double during its peak hours." },
    custom: { name: 'Other service', kind: 'openai', url: '', site: '', about: 'Any service that uses the OpenAI format and allows calls from web apps.' }
  };
  /* in, out, cached read; "over": dearer prices once a prompt is longer than that many tokens */
  const KNOWN = {
    claude: [
      ['claude-opus-5-6', 'Claude Opus 5.6', { in: 4, out: 20, hit: .2 }], ['claude-sonnet-5-6', 'Claude Sonnet 5.6', { in: 2, out: 10, hit: .1 }],
      ['claude-haiku-5-5', 'Claude Haiku 5.5', { in: .1, out: .5, hit: .01, over: [100000, { in: .5, out: 2.5, hit: .05 }] }]
    ],
    deepseek: [['deepseek-v4-pro', 'DeepSeek V4 Pro', { in: .66, out: 1.98, hit: .022 }], ['deepseek-flash', 'DeepSeek Flash', { in: .15, out: .6, hit: .003 }]]
  };
  const split = (id) => { const m = String(id || '').match(/^(openrouter|anonrouter|claude|deepseek|custom):(.+)$/); return m ? { p: m[1], id: m[2] } : null; };
  const conf = (p) => ((PLATFORM.cfg().prov || {})[p]) || {};
  const base = (p) => (p === 'custom' ? String(conf(p).url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '') : LIST[p].url);
  const ready = (p) => (p === 'custom' ? !!conf(p).url : !!conf(p).key);
  const headers = (p, key) => (LIST[p].kind === 'claude'
    ? { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
    : { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(p === 'openrouter' ? { 'X-Title': 'Story Library' } : {}) });

  async function httpError(r, p) {
    let j = null; try { j = await r.json(); } catch (_) {}
    const who = LIST[p].name, x = (j && j.error) || j || {};
    const msg = [x.message || (typeof x === 'string' ? x : '') || r.statusText || 'HTTP ' + r.status, x.metadata && typeof x.metadata.raw === 'string' ? x.metadata.raw : ''].filter(Boolean).join(' · ').slice(0, 400);
    return fail(r.status, msg, who);
  }
  function fail(status, msg, who) {
    const e = (c, extra) => err(c, msg, { who, status, ...(extra || {}) });
    if (status === 402 || /credit balance|insufficient (balance|credit|quota|fund)|exceeded your current quota/i.test(msg)) return e('no_credit');
    if (status === 401) return e('bad_key');
    if (status === 403) return /moderat|flagged|policy/i.test(msg) ? e('refused') : e('bad_key');
    if (status === 404) return e('bad_model');
    if (status === 429) return e('rate_limited');
    if (status === 413 || /too long|maximum context|context length|too many tokens/i.test(msg)) return e('prompt_too_large');
    return e('upstream_error');
  }

  /* ---------- what gets sent ---------- */
  const EPH = { type: 'ephemeral', ttl: '1h' };   // an hour, so a pause while reading doesn't throw the saved part away
  function merged(input) {
    const turns = [];
    for (const t of typeof input === 'string' ? [{ role: 'user', content: input }] : input) {
      const role = t.role === 'assistant' || t.role === 'model' ? 'assistant' : 'user', content = String(t.content ?? t.text ?? ''), last = turns[turns.length - 1];
      if (last && last.role === role) last.content += '\n\n' + content; else turns.push({ role, content });
    }
    if (turns.length && turns[0].role !== 'user') turns.unshift({ role: 'user', content: '(Begin.)' });
    return turns;
  }
  /* Claude keeps only what it is told to: the fixed rules, the story memory, and the finished turns up to the last reply.
     The newest message changes every time, so it is never marked. */
  function marked(system, turns) {
    const at = system.indexOf('<story_memory>'), parts = at > 0 ? [system.slice(0, at), system.slice(at)] : [system];
    const last = turns.map((t) => t.role).lastIndexOf('assistant');
    return { sys: parts.map((text) => ({ type: 'text', text, cache_control: EPH })), turns: turns.map((t, i) => (i === last ? { role: t.role, content: [{ type: 'text', text: t.content, cache_control: EPH }] } : t)) };
  }
  /* plain: 0 = everything we'd like, 1 = as little thinking as the model allows, 2 = no optional settings at all */
  function body(p, model, input, opts, json, plain) {
    const think = json ? 'off' : (PLATFORM.cfg().thinking || 'minimal'), turns = merged(input), sys = opts.system || '';
    const max = opts.maxTokens || (json ? 32768 : 16384);
    if (LIST[p].kind === 'claude') {
      const m = sys ? marked(sys, turns) : { turns };
      const b = { model, max_tokens: max, stream: true, messages: m.turns };
      if (m.sys) b.system = m.sys;
      if (think !== 'default' && plain === 0 && /haiku-5-5|(opus|sonnet)-5$/.test(model) && think !== 'low') b.thinking = { type: 'disabled' };
      else if (think !== 'default' && plain < 2) b.output_config = { effort: 'low' };
      return b;
    }
    const cc = p === 'openrouter' && sys && /^(anthropic|~anthropic)\//.test(model), m = cc ? marked(sys, turns) : { sys, turns };
    const b = { model, stream: true, messages: [...(sys ? [{ role: 'system', content: m.sys }] : []), ...m.turns] };
    if (p === 'custom') { if (plain < 2) { b.stream_options = { include_usage: true }; b.max_tokens = max; } return b; }
    b.max_tokens = max;
    if (p === 'anonrouter') {   // it sets credit aside for the whole output limit before each request, so keep that modest
      b.max_tokens = json ? 16384 : 8192; b.stream_options = { include_usage: true };
      const rz = (entry('anonrouter:' + model) || {}).rz;   // [what turns thinking off or lowest, the "light" setting]; missing = nothing to set
      if (rz && think !== 'default' && plain < 2) b.reasoning_effort = think === 'low' || plain === 1 ? rz[1] : rz[0];
      return b;
    }
    if (p === 'deepseek') {
      b.stream_options = { include_usage: true };
      if (plain < 2) { if (think === 'low') b.reasoning_effort = 'low'; else if (think !== 'default') b.thinking = { type: 'disabled' }; }
      if (json && plain < 2) b.response_format = { type: 'json_object' };
    } else {
      b.usage = { include: true };
      if (opts.session) b.session_id = String(opts.session).slice(0, 200);
      if (think !== 'default' && plain < 2) b.reasoning = think === 'low' || plain === 1 ? { effort: 'low', exclude: true } : { enabled: false };
    }
    return b;
  }

  /* ---------- one request, streamed ---------- */
  const learnt = {};   // models that refused a setting: later calls start from the version that worked
  async function call(full, input, opts = {}, json = false) {
    const { p, id } = split(full), who = LIST[p].name, c = conf(p);
    if (!ready(p)) throw err('no_key', 'No key yet.', { who });
    let r, sent, plain = learnt[full] || 0;
    for (;; plain++) {
      sent = body(p, id, input, opts, json, plain);
      try { r = await fetch(base(p) + (LIST[p].kind === 'claude' ? '/messages' : '/chat/completions'), { method: 'POST', signal: opts.signal, headers: headers(p, c.key), body: JSON.stringify(sent) }); }
      catch (e) { if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped', { text: '' }); throw err('offline', `Could not reach ${who}.`, { who }); }
      if (r.ok) { if (plain) learnt[full] = plain; break; }
      const e = await httpError(r, p);
      if (plain >= 2 || ![400, 404, 422].includes(r.status) || !/reason|think|effort|output_config|response_format|json|stream_options|unsupported|not support|no endpoints/i.test(e.message)) throw e;
    }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', reason = '', u = {};
    const add = (t) => { if (!t) return; text += t; if (opts.onText) opts.onText({ text, delta: t }); };
    const line = (l) => {
      if (!l.startsWith('data:')) return; const d = l.slice(5).trim(); if (!d || d === '[DONE]') return;
      let j; try { j = JSON.parse(d); } catch (_) { return; }
      if (j.error) throw fail(Number(j.error.code) || 0, String(j.error.message || 'Error').slice(0, 300), who);
      if (LIST[p].kind === 'claude') {
        if (j.type === 'message_start') u = { ...u, ...((j.message && j.message.usage) || {}) };
        if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') add(j.delta.text);
        if (j.type === 'message_delta') { u = { ...u, ...(j.usage || {}) }; if (j.delta && j.delta.stop_reason) reason = j.delta.stop_reason; }
        return;
      }
      if (j.usage) u = j.usage;
      const ch = j.choices && j.choices[0]; if (!ch) return;
      add((ch.delta && typeof ch.delta.content === 'string' && ch.delta.content) || ''); if (ch.finish_reason) reason = ch.finish_reason;
    };
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); line(l); }
      }
      if (buf.trim()) line(buf.trim());
    } catch (e) {
      if (e && e.name === 'AbortError') throw err('cancelled', 'Stopped', { text });
      if (e && e.code) { e.text = e.text || text; throw e; }
      throw err('upstream_error', "The narrator's connection dropped.", { text, who });
    }
    const usage = tokens(p, u);
    if ((reason === 'refusal' || reason === 'content_filter') && !json) throw err('refused', `${who} stopped the reply.`, { who, text, usage });
    if (!text.trim()) throw err('empty_completion', `${who} returned nothing.`, { who, usage });
    return { text, truncated: reason === 'max_tokens' || reason === 'length', stop_reason: reason, model: full, usage, sent: { systemInstruction: { parts: [{ text: opts.system || '' }] }, contents: merged(input).map((t) => ({ parts: [{ text: t.content }] })) } };
  }
  /* every service counts tokens its own way; this turns them into Gemini's names */
  function tokens(p, u) {
    if (LIST[p].kind === 'claude') {
      const hit = u.cache_read_input_tokens || 0, w = u.cache_creation_input_tokens || 0;
      return { promptTokenCount: (u.input_tokens || 0) + hit + w, cachedContentTokenCount: hit, cacheWriteTokenCount: w, candidatesTokenCount: u.output_tokens || 0, at: Date.now() };
    }
    const d = u.prompt_tokens_details || {};
    const out = { promptTokenCount: u.prompt_tokens || 0, cachedContentTokenCount: d.cached_tokens || u.prompt_cache_hit_tokens || 0, cacheWriteTokenCount: d.cache_write_tokens || 0, candidatesTokenCount: u.completion_tokens || 0, at: Date.now() };
    if (typeof u.cost === 'number') out.usd = u.cost;   // OpenRouter reports the real charge
    return out;
  }

  /* ---------- prices ---------- */
  const entry = (full) => { const s = split(full); return s && (conf(s.p).models || []).find((m) => m.id === full); };
  const peak = (t) => { const d = new Date(t || Date.now()), h = d.getUTCHours(), w = d.getUTCDay(); return w >= 1 && w <= 5 && ((h >= 1 && h < 4) || (h >= 6 && h < 10)); };   // DeepSeek charges double then
  function price(full, inTokens = 0, at) {
    const s = split(full); if (!s) return null;
    const k = (KNOWN[s.p] || []).find(([id]) => s.id === id || s.id.startsWith(id + '-2')), e = entry(full);
    let x = (k && k[2]) || (e && e.price) || null; if (!x) return null;
    if (x.over && inTokens > x.over[0]) x = x.over[1];
    const mul = s.p === 'deepseek' && peak(at) ? 2 : 1;
    return { in: x.in * mul, out: x.out * mul, hit: (x.hit ?? x.in) * mul, write: s.p === 'claude' ? x.in * 2 : (x.write ?? x.in) * mul };
  }
  function cost(full, u) {
    if (!u) return null;
    const inn = u.promptTokenCount || 0, hit = Math.min(u.cachedContentTokenCount || 0, inn), w = u.cacheWriteTokenCount || 0, out = u.candidatesTokenCount || 0;
    if (typeof u.usd === 'number') return { usd: u.usd, in: inn, hit, out };
    const x = price(full, inn, u.at); if (!x) return null;
    return { usd: ((inn - hit - w) * x.in + hit * x.hit + w * x.write + out * x.out) / 1e6, in: inn, hit, out };
  }

  /* ---------- checking a key and listing its models ---------- */
  async function check(p, c) {
    const who = LIST[p].name, url = p === 'custom' ? String(c.url || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '') : LIST[p].url;
    if (p === 'custom' && !/^https:\/\//.test(url)) throw err('bad_url', 'The address has to start with https://');
    const get = async (path) => {
      let r; try { r = await fetch(url + path, { headers: headers(p, c.key) }); } catch (_) { throw err('offline', `Couldn't reach ${who}. It may be down, or it may not allow calls from web apps.`, { who }); }
      if (!r.ok) throw await httpError(r, p); return r.json();
    };
    if (p === 'openrouter') await get('/key');   // the model list is public, so check the key by itself
    let j;
    try { j = await get(LIST[p].kind === 'claude' ? '/models?limit=100' : '/models'); }
    catch (e) {
      if (p !== 'anonrouter' || !(e.code === 'offline' || e.code === 'bad_model')) throw e;
      const r = await fetch('https://control.anonrouter.ai/v1/models', { headers: headers(p, c.key) }).catch(() => { throw e; });
      if (!r.ok) throw await httpError(r, p); j = await r.json();
    }
    const known = new Map((KNOWN[p] || []).map(([id, label]) => [id, label]));
    const n = (v) => +(Number(v) * 1e6).toFixed(4);
    const out = (j.data || j.models || []).map((m) => {
      const id = m.id || m.name; if (!id) return null;
      if (p === 'openrouter') {
        const o = (m.architecture && m.architecture.output_modalities) || ['text'], x = m.pricing || {};
        if (!o.includes('text') || o.length > 1 || (m.context_length && m.context_length < 60000) || Number(x.prompt) < 0) return null;
        return { id: p + ':' + id, label: m.name || id, price: { in: n(x.prompt || 0), out: n(x.completion || 0), ...(x.input_cache_read != null ? { hit: n(x.input_cache_read) } : {}) } };
      }
      if (p === 'anonrouter') {
        const x = m.pricing || {}, rate = (rx) => { const k = Object.keys(x).find((q) => rx.test(q) && /million/.test(q)); return k && x[k] != null ? Number(x[k]) : null; };
        if ((m.model_type && m.model_type !== 'text') || (m.context_window && m.context_window < 60000) || m.enabled === false) return null;
        const i = rate(/^input_usd/), o = rate(/^output_usd/), hit = rate(/cache.*read|cached/), write = rate(/cache.*(write|creat)/), r = (m.capabilities && m.capabilities.reasoning) || m.reasoning || {};
        const eff = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].filter((q) => (r.supported_efforts || []).includes(q)), low = eff.includes('low') ? 'low' : eff[0];
        const rz = r.supported ? (r.can_disable ? ['none', low || 'none'] : low ? [eff[0], low] : null) : null;
        const nm = m.display_name && /[A-Z]/.test(m.display_name) ? m.display_name : String(m.display_name || id).replace(/(\d) (\d)/g, '$1.$2').replace(/\b[a-z]/g, (q) => q.toUpperCase());
        return { id: p + ':' + id, label: nm + (/:free$/.test(id) && !/free/i.test(nm) ? ' (free)' : ''), ...(rz ? { rz } : {}),
          ...(i != null && o != null ? { price: { in: i, out: o, ...(hit != null ? { hit } : {}), ...(write != null ? { write } : {}) } } : {}) };
      }
      return { id: p + ':' + id, label: m.display_name || known.get(id) || id };
    }).filter(Boolean);
    if (!out.length) throw err('bad_model', 'It answered, but listed no models.', { who });
    return out;
  }
  /* models offered by every service that has been set up */
  function models() {
    const out = [];
    for (const p of Object.keys(LIST)) if (ready(p)) for (const m of conf(p).models || []) out.push({ ...m, p, group: LIST[p].name });
    return out;
  }
  return { LIST, split, conf, ready, call, cost, price, check, models };
})();
