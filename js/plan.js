'use strict';
/* =========================================================
   Story plan
   - acts: a Direction written as "Act 1 · …", "Act 2 · …" is sent one act at a time; the archivist moves it on
   - growth: story.pace holds minimum grades by day; the narrator is told exactly how far behind the player is,
     and which close companions are being left behind
   - old scenes: words in the player's message are looked up in messages the narrator no longer sees in full
   None of these makes an extra AI call.
   ========================================================= */

/* ---------- acts ---------- */
const ACT_HEAD = /^(?:#+\s*)?(?:(act|arc|chapter|part|phase|stage)\s+(\d+|[ivx]+)\b|(right now)\b|(?:the\s+)?(opening) stretch\b)/i;
/* a new block starts at a line after an empty one that isn't a bullet */
function parsePlan(text) {
  const blocks = []; let cur = null, gap = true;
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) { gap = true; if (cur) cur.lines.push(''); continue; }
    if (!cur || (gap && !/^\s*[-•*]/.test(line))) { const m = line.match(ACT_HEAD); cur = { head: line.replace(/^#+\s*/, '').trim(), key: m ? (m[3] ? 'now' : m[4] ? 'opening' : `${m[1]} ${m[2]}`.toLowerCase()) : '', lines: [line] }; blocks.push(cur); }
    else cur.lines.push(line);
    gap = false;
  }
  for (const b of blocks) b.text = b.lines.join('\n').trim();
  return blocks;
}
const actName = (b) => b.head.replace(/\s*\([^)]*\)\s*$/, '');
/* the acts of this playthrough, in order. "Right now" describes a copied playthrough, "The opening stretch" a new one */
function actsOf(p, story = P.story) {
  const all = parsePlan(story?.direction).filter((b) => b.key);
  if (all.filter((b) => /\d|[ivx]+$/.test(b.key) && b.key !== 'now').length < 2) return [];
  const both = all.some((b) => b.key === 'now') && all.some((b) => b.key === 'opening');
  return both ? all.filter((b) => b.key !== (p.importedFrom ? 'opening' : 'now')) : all;
}
/* where the story is: an index into actsOf, or -1 when nobody has said yet (then the whole plan is sent, as before) */
function actIndex(p, acts = actsOf(p)) {
  if (!acts.length) return -1;
  const a = p.act;
  if (a?.log) while (a.log.length && a.log[a.log.length - 1].at > (p.msgCount || 0)) { a.key = a.log.pop().from; }   // the replies that moved it were deleted
  const i = a?.key ? acts.findIndex((x) => x.key === a.key) : -1;
  return i >= 0 ? i : !p.importedFrom && (p.msgCount || 0) <= 12 ? 0 : -1;
}
function setAct(p, i, by) {
  const acts = actsOf(p), b = acts[i]; if (!b) return false;
  const from = acts[actIndex(p, acts)]?.key || '';
  if (from === b.key && p.act?.key) return false;
  const log = p.act?.log || [];
  if (by === 'you') log.length = 0; else log.push({ from, to: b.key, at: p.msgCount || 0, day: p.status?.date || '' });
  p.act = { key: b.key, by, at: p.msgCount || 0, log: log.slice(-12) };
  return true;
}
/* the Direction as the narrator gets it: the lasting parts, the current act in full, and one line about the next */
function directionNow(p) {
  const s = P.story, acts = actsOf(p), i = actIndex(p, acts);
  if (i < 0) return s.direction;
  const rest = parsePlan(s.direction).filter((b) => !b.key).map((b) => b.text);
  const done = acts.slice(0, i).map(actName), next = acts[i + 1];
  return [...rest, done.length && `ALREADY PLAYED (don't repeat it): ${done.join(' / ')}`,
    `THE CURRENT ACT (steer toward this; the player's choices win)\n${acts[i].text}`,
    next ? `NEXT, only after the current act has truly played out: ${actName(next)}. Don't start it early, rush toward it or hint at it.` : 'This is the last act.'].filter(Boolean).join('\n\n');
}
/* what the archivist needs to tell whether the story has moved on */
function actAsk(p) {
  const acts = actsOf(p), i = actIndex(p, acts); if (!acts.length) return null;
  if (i < 0) return { field: `,\n "act":"${acts[0].key}"`, rule: `act = the key of the act below that the story is in now, judged by what has already happened and the date.`, text: 'STORY PLAN (which act is the story in?):\n' + acts.map((b) => `[${b.key}] ${b.text.slice(0, 700)}`).join('\n\n') };
  if (!acts[i + 1]) return null;
  return { field: ',\n "act":"stay"', rule: 'act = "next" only when the CURRENT ACT has clearly played out (its main events happened or were settled another way, or its time has passed), or the story has plainly entered the NEXT ACT; otherwise "stay". When unsure, "stay".', text: `CURRENT ACT:\n${acts[i].text}\n\nNEXT ACT:\n${acts[i + 1].text.slice(0, 900)}\n\nSTORY DATE: ${p.status?.date || '?'}` };
}
function actAnswer(p, v) {
  const acts = actsOf(p), i = actIndex(p, acts); if (!acts.length || !v) return;
  const t = String(v).trim().toLowerCase(), n = p.msgCount || 0;
  let to = -1;
  if (i < 0) to = acts.findIndex((b) => b.key === t.replace(/[[\]]/g, ''));
  else if (t === 'next' && n - (p.act?.at || 0) >= (p.act?.by === 'you' ? 20 : 8)) to = i + 1;   // never two at once, and your own choice holds for a while
  if (to >= 0 && setAct(p, to, 'auto')) { if (i >= 0) toast(`The story moved on: ${actName(acts[to])}`, 5000); }
}

/* ---------- growth ---------- */
const storyDay = (p) => { const m = String(p.status?.date || '').match(/D\s*\+\s*(\d+)/i); return m ? Number(m[1]) : null; };
const gradeName = (d, total) => { const l = levelFor(d.levels, Math.floor(total / 100)); return l?.name || String(total); };
/* {day, next, rows: [{d, have, need, now}], ready} : need = the next checkpoint, now = where he should be today */
function growthOf(p) {
  const pace = P.story?.pace, day = storyDay(p), sh = sheetFor('player');
  if (!pace?.steps?.length || day == null) return null;
  const steps = [...pace.steps].sort((a, b) => a.day - b.day), k = steps.findIndex((x) => x.day >= day);
  const defs = P.story.statDefs, defOf = (id) => defs.find((d) => d.id === id);
  const tierDue = steps.find((x) => x.tier && Object.entries(x.tier).some(([id, v]) => statEff(sh, defOf(id) || {}) < v));
  const ready = tierDue && Object.entries(tierDue.needs || tierDue.stats).every(([id, v]) => defOf(id) && gradeTotal(sh.stats[id], defOf(id)) >= v * 100) ? tierDue : null;
  if (k < 0) return ready ? { day, next: null, rows: [], ready } : null;
  const next = steps[k], prev = k ? steps[k - 1] : { day: 0, stats: pace.start || {} };
  const rows = Object.entries(next.stats).map(([id, v]) => {
    const d = defOf(id); if (!d || !sh.stats[id]) return null;
    const need = v * 100, was = prev.stats[id] != null ? prev.stats[id] * 100 : need, share = next.day > prev.day ? (day - prev.day) / (next.day - prev.day) : 1;
    return { d, have: gradeTotal(sh.stats[id], d), need, now: Math.round(was + (need - was) * share) };
  }).filter(Boolean);
  return { day, next, rows, ready };
}
/* narrators tend to repeat the small gains of earlier replies, so the app holds the minimum itself: a gain is never below the
   story's floor, and part of what he is behind is added on top (more when the scene skipped days). Never lowers a gain */
function pacedGain(p, d, delta, at) {
  const pace = P.story?.pace, n = Number(delta) || 0;
  if (!pace?.steps?.length || n <= 0 || !gradeTotal(sheetFor('player').stats[d.id] || {}, d)) return delta;
  let v = Math.max(n, pace.floor ?? 15);
  const row = growthOf(p)?.rows.find((r) => r.d.id === d.id), short = row ? row.now - row.have - v : 0;
  if (short > 0) {
    const day = storyDay(p); let was = day;
    for (let i = Math.min(P.msgs.length, (at ?? Infinity) - P.base) - 1; i >= 0; i--) { const x = storyDay({ status: P.msgs[i]?.st }); if (P.msgs[i]?.role === 'narrator' && x != null) { was = x; break; } }
    v += Math.min(short, 25 + 20 * Math.max(0, day - was));
  }
  return Math.round(v);
}
/* the highest step on any path, on one scale (a 7-Circle mage equals a Master Initiate) */
function rankOf(sh) {
  const path = P.story?.pace?.path || {}; let top = 0;
  for (const d of P.story?.statDefs || []) if (isLadder(d) && sh?.stats?.[d.id] && path[d.id] != null) { const v = statEff(sh, d); if (v > 0) top = Math.max(top, v + path[d.id]); }
  return top;
}
function leftBehind(p) {
  const pace = P.story?.pace; if (!pace?.path) return [];
  const me = rankOf(sheetFor('player'));
  return P.story.cast.filter((c) => (p.rels?.[c.id]?.value ?? -1) >= (pace.close ?? 25)).map((c) => ({ c, r: rankOf(p.sheets?.[c.id] || c.sheet) })).filter((x) => x.r > 0 && me - x.r >= (pace.gap ?? 2));
}
function growthText(p) {
  const g = growthOf(p), me = persona()?.name?.split(' ')[0] || 'The player', out = [];
  if (g?.next) {
    const left = g.next.day - g.day, late = g.rows.filter((r) => r.now - r.have > 10);
    out.push(`${me} should have at least ${g.rows.map((r) => `${r.d.name} ${gradeName(r.d, r.need)}`).join(' and ')} by ${g.next.name || 'D+' + g.next.day} (${left ? `in ${left} day${left === 1 ? '' : 's'}` : 'today'}). Still to go: ${g.rows.map((r) => `${r.d.name} ${Math.max(0, r.need - r.have)} points`).join(', ')}.`);
    out.push(late.length ? `He is behind today's mark in ${late.map((r) => `${r.d.name} by ${r.now - r.have}`).join(' and ')}. Make it up in the next scenes where he trains, studies or fights: larger gains than usual, with a reason the scene shows.` : 'He is on or ahead of schedule. That is a minimum, not a limit: keep giving full gains.');
  }
  if (g?.ready) out.push(`He already has the grades for ${Object.entries(g.ready.tier).map(([id, v]) => levelFor(P.story.statDefs.find((d) => d.id === id)?.levels, v)?.name).filter(Boolean).join(' and ')}. The breakthrough can come as soon as a scene earns it; then raise the tier in "stats".`);
  const other = P.story?.pace?.other || [];
  for (const { c } of leftBehind(p)) out.push(`${c.name} (id: ${c.id}) is close to him and falling behind in strength. ${other.includes(c.id) ? 'Soon let her grow, or show her mattering in her own way with something that changes the outcome.' : 'Soon give her a push of her own, and record her new tier and grades in "stats" with her id.'}`);
  return out.join('\n');
}

/* ---------- old scenes ---------- */
const Scenes = { id: '', base: -1, old: [] };
const SCENE_STOP = new Set('about above after again against also although always another around back because been before behind being below between both came cannot come could does doing done down during each either else even ever every everyone everything first from gave gets give goes going gone good hand hands have head here hers herself himself into itself just keep know last later leave left less like little long look looks made make many maybe more most much must myself need never next nods nothing okay once only other ours over quite rather really right said same says seem should since slow smile smiles some someone something soon still such sure take tell than thank thanks that their them then there these they thing things think this those though through time together told took toward turn under until upon very voice walk want well went were what when where which while whom whose will with without words would yeah your yours yourself eyes face quiet quietly softly gently slowly today tomorrow tonight morning evening night'.split(' '));
const SCENE_CUE = /\b(remember|recall|last time|back when|that time|the time (we|you|i)|promised?|you (said|told|gave|mentioned)|i (gave|told|promised)|used to|do you still|whatever happened)\b/i;
const sceneStem = (w) => w.replace(/['’]s$/, '').replace(/(ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, (x) => (w.length - x.length >= 4 ? '' : x));
const sceneWords = (t) => (String(t || '').toLowerCase().match(/[\p{L}][\p{L}'’-]{3,}/gu) || []).filter((w) => !SCENE_STOP.has(w)).map(sceneStem);
/* messages older than the ones held in memory are read once, in the background */
async function loadScenes(p, base) {
  if (Scenes.id === p.id && Scenes.base === base) return;
  const n = Math.floor(base / BLOCK), blocks = [];
  for (let k = 0; k < n; k++) blocks.push(await PlayStore.block(p.id, k));
  if (P.p?.id !== p.id) return;
  Object.assign(Scenes, { id: p.id, base, old: blocks.flatMap((b, k) => b.map((m, i) => sceneRow(m, k * BLOCK + i))).filter(Boolean) });
}
function sceneRow(m, i) { if (!m || (m.role !== 'player' && m.role !== 'narrator') || !m.text) return null; return { i, m, set: new Set(sceneWords(m.text)) }; }
/* the best old scenes for what the player just wrote, from messages before `before` */
function oldScenes(input, before) {
  if (!input || !(before > 0) || !P.p) return [];
  const live = P.msgs.slice(0, Math.max(0, before - P.base)).map((m, i) => sceneRow(m, P.base + i)).filter(Boolean);
  const rows = [...(Scenes.id === P.p.id ? Scenes.old.filter((r) => r.i < Math.min(before, P.base)) : []), ...live];
  if (rows.length < 10) return [];
  const cue = SCENE_CUE.test(input), names = new Set(P.story.cast.flatMap((c) => sceneWords(c.name)).concat(sceneWords(persona()?.name)));
  const words = [...new Set(sceneWords(input))].filter((w) => !names.has(w));
  const df = new Map(words.map((w) => [w, rows.reduce((a, r) => a + (r.set.has(w) ? 1 : 0), 0)]));
  const rare = words.filter((w) => df.get(w) > 0 && df.get(w) <= Math.max(4, rows.length * 0.06));
  if (!rare.length) return [];
  const w8 = (w) => Math.log((rows.length + 1) / (df.get(w) + 0.5));
  const hits = rows.map((r) => { const on = rare.filter((w) => r.set.has(w)); return { r, on, v: on.reduce((a, w) => a + w8(w), 0) }; })
    .filter((x) => x.on.length >= (cue ? 1 : 2)).sort((a, b) => b.v - a.v || b.r.i - a.r.i);
  const out = [];
  for (const h of hits) { if (out.length >= (cue ? 3 : 2) || h.v < hits[0].v * 0.55) break; if (!out.some((o) => Math.abs(o.r.i - h.r.i) < 3)) out.push(h); }
  return out.sort((a, b) => a.r.i - b.r.i).map((h) => {
    const paras = (h.r.m.role === 'narrator' ? toOOC(narrProse(h.r.m.text, false)) : h.r.m.text).replace(/\[\[[^\]]*\]\]/g, '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const sc = paras.map((x) => { const s = new Set(sceneWords(x)); return h.on.reduce((a, w) => a + (s.has(w) ? w8(w) : 0), 0); });
    let a = sc.indexOf(Math.max(...sc)), b = a, len = paras[a].length;
    while (len < 700 && (a > 0 || b < paras.length - 1)) { if (b < paras.length - 1) len += paras[++b].length; if (len < 700 && a > 0) len += paras[--a].length; }
    const day = h.r.m.st?.date || rows.find((x) => x.i > h.r.i && x.m.st?.date)?.m.st.date || '';
    return { i: h.r.i, day, words: h.on, text: clipAt(paras.slice(a, b + 1).join('\n'), 900) };
  });
}
function oldScenesText(input) {
  try { return oldScenes(input, P.rawFrom || 0).map((x) => `[Message ${x.i + 1}${x.day ? ' · ' + x.day : ''}]\n${x.text}`).join('\n\n'); }
  catch (e) { Diag.error('scenes', e); return ''; }
}

/* ---------- the Story plan panel ---------- */
const hasPlan = (p) => !!(actsOf(p).length || growthOf(p));
function planLabel(p) { const acts = actsOf(p), i = actIndex(p, acts); return i >= 0 ? ' · ' + (acts[i].key === 'now' ? 'right now' : acts[i].key === 'opening' ? 'opening' : acts[i].key.replace(/^./, (x) => x.toUpperCase())) : ''; }
function openPlan() {
  let show = false;
  const body = () => {
    const p = P.p, acts = actsOf(p), i = actIndex(p, acts), g = growthOf(p), low = leftBehind(p);
    return `${acts.length ? `<p class="muted small">The narrator sees only the current act and the name of the next one. ${i < 0 ? 'It hasn\'t been worked out yet, so for now it still gets the whole plan. The archivist will set it within a few replies, or tap the act you are in.' : 'It moves on by itself when an act has played out. Tap another act to change it.'}</p>
      <div class="plan">${acts.map((b, k) => { const hid = !show && i >= 0 && k > i; return `<button class="planact${k === i ? ' on' : i >= 0 && k < i ? ' done' : ''}" data-act="${k}"${k === i ? ' aria-current="true"' : ''}><span class="dot">${i >= 0 && k < i ? '✓' : ''}</span><span class="grow">${esc(hid ? (/\d|[ivx]$/.test(b.key) ? b.key.replace(/^./, (x) => x.toUpperCase()) : 'Later') + ' · hidden' : actName(b))}</span>${k === i ? '<span class="pill">Now</span>' : ''}</button>`; }).join('')}</div>
      ${i >= 0 && i < acts.length - 1 ? `<div class="row"><button class="btn ghost sm" data-show>${show ? 'Hide' : 'Show'} what's ahead (spoilers)</button><span class="grow"></span><button class="btn sm" data-next>Next act</button></div>` : ''}` : ''}
      ${g?.next ? `<h4 class="wkh4">Growth by ${esc(g.next.name || 'D+' + g.next.day)}</h4>${g.rows.map((r) => { const pc = clamp(Math.round(100 * r.have / r.need), 0, 100); return `<div class="planrow"><span class="grow">${esc(r.d.name)}</span><b>${esc(statShow(sheetFor('player'), r.d))}</b><span class="faint small">needs ${esc(gradeName(r.d, r.need))}</span><span class="small ${r.now - r.have > 10 ? 'neg' : 'posv'}">${r.now - r.have > 10 ? `${r.now - r.have} behind` : 'on track'}</span></div>`; }).join('')}` : ''}
      ${g?.ready ? '<p class="small posv">He has the grades for his next tier. A breakthrough can happen any time.</p>' : ''}
      ${low.length ? `<p class="small neg">Falling behind: ${low.map((x) => esc(x.c.name)).join(', ')}. The narrator has been told.</p>` : ''}`;
  };
  sheetModal('Story plan', body(), (w) => {
    const re = () => { w.querySelector('.mbody').innerHTML = body(); };
    const go = async (k) => { if (setAct(P.p, k, 'you')) { await PlayStore.saveMeta(); toast('The narrator now follows: ' + actName(actsOf(P.p)[k])); } re(); };
    w.addEventListener('click', async (e) => {
      if (e.target.closest('[data-show]')) { show = !show; return re(); }
      const i = actIndex(P.p);
      if (e.target.closest('[data-next]')) return go(i + 1);
      const a = e.target.closest('[data-act]'); if (!a || +a.dataset.act === i) return;
      if (await confirmDlg('Change the current act?', 'The narrator will follow this act from your next message on. Nothing in the story so far changes.', 'Change')) go(+a.dataset.act);
    });
  });
}
