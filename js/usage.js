'use strict';
/* ---------- cost log ----------
   One line per finished Gemini request, one record per day ("usage-2026-12-24"), so it travels with the cloud save.
   t time · k what it was for · p playthrough · m model · i tokens in · h of those cached · o tokens out · c cost in US$ · w why nothing was cached
   g minutes since the last reply from this model · x what changed in the reusable part of the prompt (missing = nothing)
   n which message it was for (background jobs: the newest message then) · u 1 = the service lists no price, so c is 0 */
const Usage = (() => {
  const KEEP_DAYS = 180;
  const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h + ':' + s.length; };
  let q = Promise.resolve();
  /* what a story request looked like: hashes only, never text. Kept between sessions, one per playthrough and model (each model has its own cache) */
  function shape(b, model, play) {
    const sys = ((b.systemInstruction || {}).parts || [{ text: '' }])[0].text, cut = sys.indexOf('<story_memory>');
    return { play, model, at: Date.now(), fix: hash(JSON.stringify((b.generationConfig || {}).thinkingConfig || '') + (cut > 0 ? sys.slice(0, cut) : sys)), sys: hash(sys), turns: (b.contents || []).map((c) => hash(c.parts[0].text)) };
  }
  /* did the reusable start of the prompt change since the last request to this model? '' = no, so a miss is the service's doing */
  function changed(now, prev) {
    if (prev.fix !== now.fix) return 'rules';
    if (prev.sys !== now.sys) return 'memory';
    return prev.turns.slice(0, -1).some((h, i) => now.turns[i] !== h) ? 'history' : '';
  }
  async function compare(e, s) {
    const all = (await Store.get('usage-shapes')) || [], prev = all.find((x) => x.play === s.play && x.model === s.model);
    if (prev) {
      e.g = Math.max(0, Math.round((s.at - prev.at) / 60000));
      const c = changed(s, prev); if (c) e.x = c;
      if (!e.h) e.w = c || (e.g > 10 ? 'expired' : 'google');
    } else if (!e.h) e.w = all.some((x) => x.play === s.play) ? 'model' : 'first';
    await Store.put('usage-shapes', [s, ...all.filter((x) => x !== prev)].slice(0, 8));
  }
  function add(kind, model, cost, body, usage) {
    if (!cost) { if (!usage) return; cost = { usd: 0, in: usage.promptTokenCount || 0, hit: usage.cachedContentTokenCount || 0, out: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0), unknown: true }; }
    const play = (typeof P !== 'undefined' && P.p && P.p.id) || '', t = Date.now();
    const e = { t, k: kind, p: play, m: model, i: cost.in, h: cost.hit, o: cost.out, c: +cost.usd.toFixed(6) };
    if (play && P.msgs) e.n = P.base + P.msgs.length;
    if (cost.unknown) e.u = 1;
    const s = kind === 'reply' && body ? shape(body, model, play) : null;
    q = q.then(async () => { if (s) await compare(e, s).catch((x) => Diag.error('usage.shape', x)); const key = 'usage-' + day(t); const rows = (await Store.get(key)) || []; rows.push(e); await Store.put(key, rows); await index(key); }).catch((x) => Diag.error('usage', x));
  }
  async function index(key) {
    const ix = (await Store.get('usage-index')) || []; if (ix.includes(key)) return;
    ix.push(key); ix.sort();
    const old = day(Date.now() - KEEP_DAYS * 864e5);
    for (const k of ix.filter((x) => x.slice(6) < old)) await Store.del(k).catch(() => {});
    await Store.put('usage-index', ix.filter((x) => x.slice(6) >= old));
  }
  async function days(n = 14) {
    await q; const ix = ((await Store.get('usage-index')) || []).slice(-n).reverse(), out = [];
    for (const k of ix) out.push({ day: k.slice(6), rows: (await Store.get(k)) || [] });
    return out;
  }
  const sum = (rows) => { const r = rows.filter((x) => x.k === 'reply'), b = rows.filter((x) => x.k !== 'reply'), s = (l, f) => l.reduce((a, x) => a + (x[f] || 0), 0); return { n: r.length, avg: s(r, 'c') / (r.length || 1), hit: s(r, 'h') / (s(r, 'i') || 1), miss: r.filter((x) => !x.h).length, bg: s(b, 'c'), total: s(rows, 'c') }; };
  const KIND = { reply: 'Story reply', text: 'Text message', archivist: 'Archivist', continuity: 'Continuity check', keywords: 'Keyword ideas', recall: 'Memory picks', chapter: 'Chapter summary', arc: 'Arc summary', saga: 'Story so far', titles: 'Day title', reflection: 'Reflections', stats: 'Stats', choices: 'Suggestions', ooc: 'Out-of-character answer', other: 'Other' };
  const WHY = { first: 'first message', break: 'after a break', expired: 'the cache expired, your prompt was the same', rules: 'the story or app was updated', model: 'first message on this model', memory: 'story memory was updated', history: 'an earlier message changed', google: "the AI service didn't use its cache" };
  const ago = (m) => m < 60 ? m + ' min' : m < 1440 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : Math.floor(m / 1440) + ' d';
  /* how long the service really keeps its cache: only replies whose prompt start was unchanged count */
  function lasting(rows) {
    const r = rows.filter((x) => x.k === 'reply' && x.g != null && !x.x), kept = r.filter((x) => x.h); if (!r.length) return '';
    const line = [['Under 10 min', 0, 10], ['10 to 60 min', 10, 60], ['1 to 12 hours', 60, 720], ['Over 12 hours', 720, 1e9]].map(([l, a, b]) => { const y = r.filter((x) => x.g >= a && x.g < b); return y.length ? `<div class="row small" style="padding:6px 0"><span class="grow">${l}</span><b>${y.filter((x) => x.h).length} of ${y.length} still cached</b></div>` : ''; }).join('');
    return `<div class="sh" style="margin-top:18px">How long the cache lasts</div>${line}<p class="faint small">Time since your last message, counting only replies where nothing in your prompt changed.${kept.length ? ' Longest so far: ' + ago(Math.max(...kept.map((x) => x.g))) + '.' : ''}</p>`;
  }
  const money = (v) => v >= 1 ? '$' + v.toFixed(2) : cents(v);
  const amount = (v) => !v ? 'free' : v < .001 ? (v * 100).toFixed(2) + '¢' : money(v);
  const service = (id) => { const x = PROVIDERS.split(id); return x ? PROVIDERS.LIST[x.p].name : 'Google Gemini'; };
  const price = (rows) => { const c = rows.reduce((a, x) => a + x.c, 0), un = rows.some((x) => x.u); return un ? (c ? amount(c) + ' + unknown' : 'price not known') : amount(c); };
  /* one line per model, dearest first */
  function byModel(rows) {
    const g = {}; for (const x of rows) (g[x.m] = g[x.m] || []).push(x);
    return Object.entries(g).map(([m, r]) => ({ m, rows: r, ...sum(r) })).sort((a, b) => b.total - a.total || b.rows.length - a.rows.length);
  }
  const RANGE = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [KEEP_DAYS, 'All']];
  let range = 30;
  async function open() {
    const all = await days(KEEP_DAYS + 1), names = {};
    if (typeof Lib !== 'undefined' && Lib.index) for (const p of Lib.index.plays || []) names[p.id] = p.name;
    let only = '', more = 40;
    const w = sheetModal('Cost log', all.length ? '<div id="ulog"></div>' : '<p class="muted">Nothing logged yet. It fills in as you play.</p>', null);
    if (!all.length) return;
    const el = w.querySelector('#ulog');
    const draw = () => {
      const from = day(Date.now() - (range - 1) * 864e5), ds = all.filter((d) => d.day >= from), rows = ds.flatMap((d) => d.rows), ms = byModel(rows);
      if (only && !ms.some((x) => x.m === only)) only = '';
      const list = rows.filter((x) => !only || x.m === only).sort((a, b) => b.t - a.t), shown = ds.map((d) => ({ day: d.day, rows: d.rows.filter((x) => !only || x.m === only) })).filter((d) => d.rows.length);
      el.innerHTML = `<div class="seg">${RANGE.map(([n, l]) => `<button class="${n === range ? 'on' : ''}" data-r="${n}"><b>${l}</b></button>`).join('')}</div>
      <div class="sh" style="margin-top:18px">Spent on each model</div>
      ${ms.length ? ms.map((x) => `<button class="mprow${x.m === only ? ' on' : ''}" data-mm="${esc(x.m)}" aria-pressed="${x.m === only}"><span style="flex:1;min-width:0"><b>${esc(modelName(x.m))}</b><br><span class="faint small">${esc(service(x.m))} · ${x.n} ${x.n === 1 ? 'reply' : 'replies'}${x.n && x.total ? `, ${amount(x.avg)} each` : ''}${x.rows.length > x.n ? ` · ${x.rows.length - x.n} background${x.bg ? ', ' + amount(x.bg) : ''}` : ''}</span></span><b>${price(x.rows)}</b></button>`).join('')
        + `<div class="row" style="padding:8px 14px"><span class="grow muted">Total</span><b>${price(rows)}</b></div><p class="faint small" style="margin:0 2px">${only ? 'Showing this model only. Tap it again to show all.' : 'Tap a model to see only its messages.'}</p>` : '<p class="muted">Nothing in this period.</p>'}
      ${lasting(list)}
      ${shown.length ? `<div class="sh" style="margin-top:18px">By day</div><div class="list">${shown.slice(0, 14).map((d) => { const s = sum(d.rows); return `<div class="item"><div class="row"><b class="grow">${esc(new Date(d.day + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</b><b>${price(d.rows)}</b></div>
        <div class="muted small">${s.n} ${s.n === 1 ? 'reply' : 'replies'}${s.n ? ` · ${amount(s.avg)} each · ${Math.round(100 * s.hit)}% cached${s.miss ? ` · ${s.miss} not cached` : ''}` : ''}${d.rows.length > s.n ? ' · background ' + amount(s.bg) : ''}</div></div>`; }).join('')}</div>
      <div class="sh" style="margin-top:18px">Requests</div>` : ''}
      ${list.slice(0, more).map((x) => `<div class="urow"><div class="row"><span class="grow">${esc(KIND[x.k] || x.k)}${x.n && x.k === 'reply' ? ` · message ${x.n}` : ''}</span><b>${price([x])}</b></div><div class="small"><b>${esc(modelName(x.m))}</b> <span class="faint">· ${esc(service(x.m))}</span></div>
        <div class="faint small">${names[x.p] ? esc(names[x.p]) + ' · ' : ''}${esc(new Date(x.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ${x.i.toLocaleString()} in · ${x.h ? Math.round(100 * x.h / (x.i || 1)) + '% cached · ' : x.k === 'reply' ? 'not cached' + (x.w ? ': ' + (WHY[x.w] || x.w) : '') + (x.g > 10 ? ` (${ago(x.g)} later)` : '') + ' · ' : ''}${x.o.toLocaleString()} out</div></div>`).join('')}
      ${list.length > more ? `<button class="btn ghost block" data-more style="margin-top:10px">Show more (${list.length - more})</button>` : ''}
      <p class="faint small">Estimates from the token counts each AI service reports. The log is part of your cloud save and keeps ${KEEP_DAYS} days.</p>`;
    };
    el.onclick = (e) => {
      const r = e.target.closest('[data-r]'), m = e.target.closest('[data-mm]');
      if (r) range = Number(r.dataset.r); else if (m) only = only === m.dataset.mm ? '' : m.dataset.mm; else if (e.target.closest('[data-more]')) more += 100; else return;
      if (r || m) more = 40; draw();
    };
    draw();
  }
  return { add, days, sum, byModel, open, lasting };
})();
