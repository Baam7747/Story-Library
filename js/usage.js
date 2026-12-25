'use strict';
/* ---------- cost log ----------
   One line per finished Gemini request, one record per day ("usage-2026-12-24"), so it travels with the cloud save.
   t time · k what it was for · p playthrough · m model · i tokens in · h of those cached · o tokens out · c cost in US$ · w why nothing was cached */
const Usage = (() => {
  const KEEP_DAYS = 180;
  const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h + ':' + s.length; };
  let last = null, q = Promise.resolve();
  /* compares a story request with the one before it, to tell our own changes from a miss on Google's side */
  function shape(b, model, play) {
    return { play, model, at: Date.now(), sys: hash(((b.systemInstruction || {}).parts || [{ text: '' }])[0].text), turns: (b.contents || []).map((c) => hash(c.parts[0].text)) };
  }
  function why(now, prev) {
    if (!prev || prev.play !== now.play) return 'first';
    if (prev.model !== now.model) return 'model';
    if (now.at - prev.at > 600000) return 'break';
    if (prev.sys !== now.sys) return 'memory';
    if (prev.turns.slice(0, -1).some((h, i) => now.turns[i] !== h)) return 'history';
    return 'google';
  }
  function add(kind, model, cost, body) {
    if (!cost) return;
    const play = (typeof P !== 'undefined' && P.p && P.p.id) || '', t = Date.now();
    const e = { t, k: kind, p: play, m: model, i: cost.in, h: cost.hit, o: cost.out, c: +cost.usd.toFixed(6) };
    if (kind === 'reply' && body) { const s = shape(body, model, play); if (!cost.hit) e.w = why(s, last); last = s; }
    q = q.then(async () => { const key = 'usage-' + day(t); const rows = (await Store.get(key)) || []; rows.push(e); await Store.put(key, rows); await index(key); }).catch((x) => Diag.error('usage', x));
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
  const KIND = { reply: 'Story reply', archivist: 'Archivist', continuity: 'Continuity check', keywords: 'Keyword ideas', recall: 'Memory picks', chapter: 'Chapter summary', arc: 'Arc summary', saga: 'Story so far', titles: 'Day title', reflection: 'Reflections', stats: 'Stats', choices: 'Suggestions', ooc: 'Out-of-character answer', other: 'Other' };
  const WHY = { first: 'first message since opening the app', break: 'after a break', model: 'the model changed', memory: 'story memory was updated', history: 'an earlier message changed', google: "the AI service didn't use its cache" };
  const money = (v) => v >= 1 ? '$' + v.toFixed(2) : cents(v);
  async function open() {
    const ds = await days();
    const rows = ds.flatMap((d) => d.rows).sort((a, b) => b.t - a.t).slice(0, 40);
    sheetModal('Cost log', ds.length ? `<div class="list">${ds.map((d) => { const s = sum(d.rows); return `<div class="item"><div class="row"><b class="grow">${esc(new Date(d.day + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</b><b>${money(s.total)}</b></div>
      <div class="muted small">${s.n} ${s.n === 1 ? 'reply' : 'replies'}${s.n ? ` · ${cents(s.avg)} each · ${Math.round(100 * s.hit)}% cached${s.miss ? ` · ${s.miss} not cached` : ''}` : ''} · background ${money(s.bg)}</div></div>`; }).join('')}</div>
      <div class="sh" style="margin-top:18px">Latest requests</div>
      ${rows.map((x) => `<div class="urow"><div class="row"><span class="grow">${esc(KIND[x.k] || x.k)}</span><b>${cents(x.c)}</b></div><div class="faint small">${esc(new Date(x.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ${x.i.toLocaleString()} in · ${x.h ? Math.round(100 * x.h / (x.i || 1)) + '% cached · ' : x.k === 'reply' ? 'not cached' + (x.w ? ': ' + WHY[x.w] : '') + ' · ' : ''}${x.o.toLocaleString()} out</div></div>`).join('')}
      <p class="faint small">Estimates from the token counts each AI service reports. The log is part of your cloud save and keeps ${KEEP_DAYS} days.</p>` : '<p class="muted">Nothing logged yet. It fills in as you play.</p>', null);
  }
  return { add, days, sum, open };
})();
