'use strict';
/* =========================================================
   STEP 5: relationships, stats and playthrough settings
   - relationship = number + short blurb per character, level prompts, change log
   - narrator awards stat growth, skills and items (the player never spends points)
   - every change is capped (±5; a relationship can jump further, see relCap) and recorded on the message (msg.d) so it can be undone
   ========================================================= */
const CAP = 5;
const REL_BIG = 15, REL_LIFE = 30;   // the most one scene can move a relationship: a turning point, a life saved
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

/* ---------- relationships ---------- */
function relScale() { const r = P.story.relDefault || {}; return { min: r.min ?? 0, max: r.max ?? 100, start: r.start ?? 20, levels: r.levels || [] }; }
function relOf(c) {
  P.p.rels = P.p.rels || {};
  let r = P.p.rels[c.id];
  if (!r || typeof r !== 'object') r = P.p.rels[c.id] = { value: c.rel ?? relScale().start, blurb: c.relBlurb || '', log: [] };
  if (!Array.isArray(r.log)) r.log = [];
  return r;
}
function levelFor(levels, v) {
  return [...(levels || [])].filter((l) => l && (l.name || l.prompt)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).find((l) => v >= (l.at ?? 0)) || null;
}
function relText(c, full) {
  const r = relOf(c), sc = relScale(), lv = levelFor(sc.levels, r.value);
  let t = `${r.value}/${sc.max}${lv?.name ? ' (' + lv.name + ')' : ''}${r.blurb ? ' — ' + r.blurb : ''}`;
  if (full && lv?.prompt) t += `\n  At this level: ${lv.prompt}`;
  if (full && r.log.length) t += `\n  Recent shifts: ${r.log.slice(-3).map((x) => `${x.delta > 0 ? '+' : ''}${x.delta} ${x.why || ''}`.trim()).join(' / ')}`;
  return t;
}

/* ---------- sheets ---------- */
function initSheet(src, cast) {   // cast: a stat nobody stated stays unknown instead of getting the starting value
  const s = clone(src || newSheet());
  s.stats = s.stats || {}; s.skills = s.skills || []; s.items = s.items || []; s.custom = s.custom || [];
  if (!cast) for (const d of P.story.statDefs) if (!s.stats[d.id]) s.stats[d.id] = { base: d.start ?? 0, mod: 0 };
  if (hasMoney() && s.money == null) s.money = Number(P.story.currency.start) || 0;
  return s;
}
/* a skill's name without its grade or level, so "Swordsmanship (E)" is the same skill as "Swordsmanship (E-)" */
const RX_SKILL_GRADE = /\s*(?:[([]\s*(?:(?:rank|grade|lv\.?|level)\s*)?(?:[sS]{1,3}|[a-fA-F]|\d+)[+-]?(?:\s*rank)?\s*[)\]]|\blv\.?\s*\d+|\blevel\s*\d+)\s*$/i;
const skillKey = (n) => String(n || '').replace(RX_SKILL_GRADE, '').trim().toLowerCase() || String(n || '').trim().toLowerCase();
/* the same skill listed at two grades becomes one: the newer entry, in the older one's place */
function mergeSkills(p) {
  for (const sh of Object.values(p.sheets || {})) {
    if (!sh?.skills?.length) continue;
    const at = new Map(), out = [];
    for (const k of sh.skills) { const key = skillKey(k.name); if (at.has(key)) { const o = out[at.get(key)]; out[at.get(key)] = { ...o, ...k, desc: k.desc || o.desc }; } else { at.set(key, out.length); out.push(k); } }
    sh.skills = out;
  }
}
function sheetFor(who) {
  P.p.sheets = P.p.sheets || {};
  if (!P.p.sheets[who]) {
    const src = who === 'player' ? persona()?.sheet : P.story.cast.find((c) => c.id === who)?.sheet;
    P.p.sheets[who] = initSheet(src, who !== 'player');
  }
  return P.p.sheets[who];
}
const sheetHas = (s) => s && (Object.keys(s.stats || {}).length || s.skills?.length || s.items?.length || s.custom?.length || (hasMoney() && s.money != null));
/* money: a story turns it on by naming a currency */
function hasMoney(story) { const c = (story || P.story)?.currency; return !!(c && (String(c.symbol || '').trim() || String(c.name || '').trim())); }
/* coins: currency.denoms [{sym, name, per}] (per = how many make one main unit), e.g. G 1, s 100, c 10000 */
const denomsOf = (story) => (Array.isArray((story || P.story)?.currency?.denoms) ? (story || P.story).currency.denoms : []).filter((d) => d && d.sym && Number(d.per) > 0).sort((a, b) => a.per - b.per);
const moneyScale = (story) => Math.max(100, ...denomsOf(story).map((d) => Number(d.per)));
const roundMoney = (v, story) => { const k = moneyScale(story); return Math.round((Number(v) || 0) * k) / k; };
function fmtMoney(n, story) {
  const ds = denomsOf(story);
  if (ds.length > 1) {   // shown as decimal gold, e.g. 0.9688 G (copper is the 4th decimal)
    const k = moneyScale(story), v = Math.round((Number(n) || 0) * k) / k;
    return `${v.toLocaleString('en-US', { maximumFractionDigits: Math.round(Math.log10(k)) })} ${ds[0].sym}`;
  }
  const c = (story || P.story).currency || {}; const v = Math.round((Number(n) || 0) * 100) / 100;
  const t = v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return c.symbol ? `${t} ${c.symbol}` : `${t} ${c.name}`;
}
const maxOf = (d) => (d.max === null || d.max === '' ? Infinity : (d.max ?? 100));
function poolCur(s, d) { const x = s.stats[d.id] || {}, m = statEff(s, d); return x.cur == null ? m : clamp(Number(x.cur) || 0, 0, m); }
/* graded stats (E- to SSS+): no number, a letter plus progress to the next one, like OOC's C[5/100].
   base is the place in the levels list, pts the progress 0-99 */
const lvName = (s, d) => levelFor(d.levels, statEff(s, d))?.name || '';
const gradeTotal = (st, d) => (Number(st.base ?? d.start ?? 0) || 0) * 100 + (Number(st.pts) || 0);
function gradeSet(st, d, total) {
  const before = gradeTotal(st, d), t = clamp(Math.round(total), (d.min ?? 0) * 100, maxOf(d) * 100);
  st.base = Math.floor(t / 100); st.pts = t - st.base * 100;
  return t - before;
}
/* a ladder: every step has its own name (Beginner, Expert Lower…), so the number behind it is never shown */
const isLadder = (d) => !d.graded && !d.pool && Number.isFinite(maxOf(d)) && (d.levels || []).filter((l) => l && l.name).length >= Math.max(5, maxOf(d) - (d.min ?? 0));
/* "B-" or "Expert Lower" → its place in the list */
function levelAt(d, name) { const n = String(name ?? '').trim().toLowerCase(); const l = n && (d.levels || []).find((x) => x && String(x.name || '').toLowerCase() === n); return l ? Number(l.at) || 0 : null; }
const statShow = (s, d) => (d.graded ? `${lvName(s, d) || statEff(s, d)}[${Number(s.stats[d.id]?.pts) || 0}/100]` : isLadder(d) && lvName(s, d) ? lvName(s, d) : d.pool ? `${poolCur(s, d)}/${statEff(s, d)}` : String(statEff(s, d)));
function statEff(s, d) { const x = s.stats[d.id] || {}; return (Number(x.base ?? d.start ?? 0) || 0) + (Number(x.mod) || 0); }
function sheetText(s) {
  if (!sheetHas(s)) return '';
  const defs = P.story.statDefs.filter((d) => s.stats[d.id]);
  return [defs.length && 'Stats: ' + defs.map((d) => { const x = s.stats[d.id] || {}; const lv = levelFor(d.levels, statEff(s, d)); if (d.graded || isLadder(d)) return `${d.name} ${statShow(s, d)}`; return `${d.name} ${statShow(s, d)}${d.unit ? ' ' + d.unit : ''}${x.mod ? ` (base ${x.base}, ${x.mod > 0 ? '+' : ''}${x.mod})` : ''}${lv?.name ? ' [' + lv.name + ']' : ''}`; }).join(', '),
    s.skills.length && 'Skills: ' + s.skills.map((k) => `${k.name}${k.desc ? ' (' + k.desc + ')' : ''}`).join('; '),
    hasMoney() && s.money != null && 'Money: ' + fmtMoney(s.money),
    s.items.length && 'Items: ' + s.items.map((k) => `${k.name}${(k.qty ?? 1) !== 1 ? ' ×' + k.qty : ''}${k.desc ? ' (' + k.desc + ')' : ''}`).join('; '),
    ...s.custom.filter((x) => x.text).map((x) => `${x.title || 'Notes'}: ${x.text}`)].filter(Boolean).join('\n');
}
/* every level of a stat, in order, for the dropdowns: name, what it needs and gives, and the current one marked */
function levelRows(s, d) {
  const ls = (d.levels || []).filter((l) => l && l.name).sort((a, b) => (a.at ?? 0) - (b.at ?? 0)), cur = levelFor(d.levels, statEff(s, d));
  if (!ls.length) return '';
  if (d.graded) return `<div class="grades">${ls.map((l) => `<span${l === cur ? ' class="on"' : ''}>${esc(l.name)}</span>`).join('')}</div>`;
  const named = isLadder(d);
  return ls.map((l, k) => `<div class="lv${l === cur ? ' on' : ''}"${l === cur ? ' aria-current="true"' : ''}><span class="dot"></span><span class="grow">${esc(l.name)}${l.prompt ? `<small>${esc(l.prompt)}</small>` : ''}</span><span class="faint small">${named ? '' : k === 0 ? (ls[1] ? 'below ' + ls[1].at : '') : (l.at ?? 0) + '+'}</span></div>`).join('');
}
function statLevelPrompts(s) {
  return P.story.statDefs.filter((d) => s.stats[d.id]).map((d) => {
    const lv = levelFor(d.levels, statEff(s, d)), nx = isLadder(d) && (d.levels || []).find((l) => l && l.prompt && Number(l.at) === statEff(s, d) + 1);   // a ladder also tells the narrator what the next step takes
    return [lv?.prompt && `${d.name} (${lv.name || 'level'}): ${lv.prompt}`, nx && `${d.name}, next step (${nx.name}): ${nx.prompt}`].filter(Boolean).join('\n');
  }).filter(Boolean).join('\n');
}

/* ---------- what the narrator is told about changes ---------- */
function changeFormat() {
  const defs = P.story.statDefs;
  return `Also add these to the STATUS JSON when, and only when, something changed this scene:
"rel":[{"id":"character_id","delta":2,"blurb":"one emoji + a bond label of 14 characters or less, e.g. 🙂 Light liking (see Narrator rules)","why":"what caused it"}] for a real shift in how a character feels about the player. delta is a whole number sized to what happened, up or down. Check it every scene for each character present: time together that goes well (a shared meal, fighting side by side, real help, a good talk, a kindness) earns +1 or +2, a moment that stands out +3 to +${CAP}, friction or a slight costs as much. When people share a meal or an outing with him, everyone who took part and enjoyed it gets their own entry, quiet and side characters included, not only those who spoke most. Anything over ${CAP} is for a big moment and needs "size": "size":"big" (6 to ${REL_BIG}) for a turning point between them, such as taking a serious risk for her, keeping a promise that cost him, a deep secret trusted to him, or a real humiliation or broken trust; "size":"life" (20 to ${REL_LIFE}) only when he truly saves her life or the life of someone she loves, or does something just as life-changing, and the same downward for a true betrayal. Give it once, in the scene where it happens, to the people it happened to; someone who only watched moves far less. A proud or guarded character may show little, but the number still moves. Don't make danger or drama just to earn a jump. A companion who spends long stretches with the player should warm up (or cool) over time, not stay frozen; a scene where nothing happened between them moves nobody.
${defs.length ? `"stats":[{"who":"player","stat":"${defs[0].id}","delta":1,"why":"what earned it"}] when the player has earned growth through the story (training, a hard fight, real practice). You award growth; the player never spends points. Stat ids: ${defs.map((d) => d.graded ? `${d.id} (${d.name}, graded, progress up to ±${stepOf(d)} per scene)` : `${d.id} (${d.name}, ${maxOf(d) === Infinity ? 'no cap' : d.min + '-' + d.max}${stepOf(d) !== CAP ? ', change up to ±' + stepOf(d) + ' per scene' : ''}${d.pool ? ', has a current value: delta changes the maximum' : ''})`).join(', ')}.${defs.some((d) => d.graded) ? ` Graded stats have no number: they show a letter grade and progress to the next one, e.g. C[5/100]. For them delta is progress points out of 100, sized to the effort and the player's talent: use the amounts and checkpoints in the Guideline when it gives any, otherwise a light drill 1-3 and a hard session or a real fight more; the grade rises by itself at 100. In the story, speak of grades, never points.` : ''}${defs.some((d) => d.pool) ? ` For ${defs.filter((d) => d.pool).map((d) => d.id).join('/')}, spending or restoring the current amount (a spell's mana cost, a wound, rest, a potion) uses "cur" instead of delta: {"who":"player","stat":"${defs.find((d) => d.pool).id}","cur":-25,"why":"cast Ember Orb"}; it can't go below 0 or above the maximum. Track it every scene: each spell, enchantment, ward or technique that draws on mana costs something, sized to its scale (a light orb a few points, a big blast far more), and wounds cost HP; a night's sleep or real rest restores them (a positive cur).` : ''} who can also be a character id. delta from -${CAP} to +${CAP} unless a stat or the Guideline says otherwise, usually small.\n` : ''}"skills":[{"who":"player","op":"add","name":"…","desc":"…"}] when the player truly learns or masters a new skill or technique (op: add, update or remove).
"items":[{"who":"player","op":"add","name":"…","desc":"…","qty":1}] when the player gains, uses up or loses an item (op: add, remove or update).
${hasMoney() ? `"money":[{"who":"player","delta":-0.5,"why":"what it was for"}] whenever money actually changes hands: buying, paying, earning, a reward, a fine, a gift. ${denomsOf().length > 1 ? `delta is negative when spending; add "unit" with one of ${denomsOf().map((d) => `"${d.sym}" (${d.name || d.sym}, ${d.per === 1 ? 'the main coin' : d.per + ' to one ' + denomsOf().find((x) => x.per === 1)?.sym})`).join(', ')}, e.g. {"who":"player","delta":-12,"unit":"${denomsOf()[denomsOf().length - 1].sym}","why":"a meal"}` : `delta is in ${P.story.currency.name || P.story.currency.symbol} (${P.story.currency.symbol || ''}), may have up to 2 decimals, and is negative when spending`}. Keep prices consistent with the world${P.story.currency.note ? ` (${P.story.currency.note})` : ''}. The player can't spend money they don't have: if the sheet shows too little, the purchase doesn't happen.
` : ''}"custom":[{"who":"player","title":"Rank","text":"the full new line"}] when a line in the character sheet's notes (such as Rank, Title, Affiliation, Quests or Condition) is no longer true: a promotion, a new title or membership, a quest taken, finished or changed, a new condition. Write the whole new line, not just the change.
Let each character's relationship value, level and the player's sheet shape how people act toward the player and what the player can plausibly do.`;
}

/* ---------- applying and undoing changes ---------- */
function clampDelta(v, cap = CAP) { const n = Math.round(Number(v) || 0); return Math.max(-cap, Math.min(cap, n)); }
const stepOf = (def) => Math.max(1, Number(def?.step) || CAP);
function whoKey(w) { if (!w || /^(player|you|me)$/i.test(w) || (persona() && String(w).toLowerCase() === persona().name.toLowerCase())) return 'player'; return findChar(w)?.id || null; }
/* how far one scene may move a relationship. A jump needs its size named, and the same character can't jump again right away */
function relCap(r, R, at) {
  const size = String(r.size || '').toLowerCase(), cap = /life/.test(size) ? REL_LIFE : /big|turn/.test(size) ? REL_BIG : CAP;
  return cap > CAP && R.log.some((l) => Math.abs(l.delta) > CAP && l.why !== 'You asked' && at - l.at >= 0 && at - l.at < (Math.abs(l.delta) > REL_BIG ? 8 : 4)) && cap < REL_LIFE ? CAP : cap;
}
/* a shared meal counts for everyone at the table: if the narrator scored it for some of them only, the others who are shown eating
   get the same small gain. Nobody is counted twice for one meal */
const RX_MEAL = /\b(?:meals?|breakfast|lunch|dinner|supper|feast|cook(?:ed|ing)|dish(?:es)?|food|bowl|fed|noodles?|udon|ramen|soup|stew|fish|pork|beef|chicken|rice|dumplings?|dessert|cake|pastr(?:y|ies))\b/i;
const RX_EATS = /\b(?:bites?|ate|eats?|eating|chew(?:s|ed|ing)?|mouthfuls?|bowl|spoon(?:ful)?s?|chopsticks|plate|swallow(?:s|ed|ing)?|tast(?:e|es|ed|ing)|seconds|slurp(?:s|ed|ing)?|devour(?:s|ed|ing)?)\b/i;
function mealForAll(rel, text, present, at) {
  const list = arr(rel), fed = list.filter((r) => Number(r.delta) > 0 && RX_MEAL.test(String(r.why || ''))); if (!fed.length || !text) return list;
  const has = new Set(list.map((r) => findChar(r.id || r.name)?.id)), gain = Math.min(2, ...fed.map((r) => Math.round(Number(r.delta))));
  const paras = String(text).split(/\n+/).filter((l) => !/^\s*(?:💬|📱|\[\[)/.test(l)), more = [];
  for (const x of arr(present)) {
    const nm = typeof x === 'string' ? x : x?.name, c = findChar(nm) || findChar(String(nm || '').split(' ')[0]); if (!c || has.has(c.id)) continue;
    const first = (c.short || c.name.split(' ')[0]).toLowerCase();
    const eats = paras.some((l) => l.split(/(?<=[.!?])\s+/).some((s) => s.toLowerCase().includes(first) && RX_EATS.test(s)));
    if (!eats || relOf(c).log.some((l) => l.delta > 0 && RX_MEAL.test(l.why || '') && at - l.at >= 0 && at - l.at <= 6)) continue;
    has.add(c.id); more.push({ id: c.id, delta: gain, why: 'Enjoyed the shared meal' });
  }
  return more.length ? [...list, ...more] : list;
}
function applyChanges(x, at) {
  const d = {};
  const push = (k, v) => (d[k] = d[k] || []).push(v);
  const sc = relScale();
  for (const r of arr(x.rel || x.relationships)) {
    const c = findChar(r.id || r.name); if (!c) continue;
    const R = relOf(c), before = R.value, prevBlurb = R.blurb;
    R.value = clamp(before + clampDelta(r.delta, relCap(r, R, at)), sc.min, sc.max);
    if (r.blurb) R.blurb = String(r.blurb).slice(0, 160);
    const delta = R.value - before;
    if (!delta && R.blurb === prevBlurb) continue;
    const why = String(r.why || r.note || '').slice(0, 140);
    R.log.push({ at, delta, why }); R.log = R.log.slice(-30);
    push('rel', { id: c.id, delta, blurb: R.blurb, prevBlurb, why });
  }
  for (const s of arr(x.stats)) {
    const who = whoKey(s.who); if (!who) continue;
    const def = P.story.statDefs.find((dd) => dd.id === s.stat || dd.name.toLowerCase() === String(s.stat || '').toLowerCase()); if (!def) continue;
    const sh = sheetFor(who), st = sh.stats[def.id] = sh.stats[def.id] || { base: def.start ?? 0, mod: 0 };
    if (def.pool && s.cur != null && s.delta == null) {
      const before = poolCur(sh, def); st.cur = clamp(before + Math.round(Number(s.cur) || 0), 0, statEff(sh, def));
      const delta = st.cur - before; if (delta) push('stats', { who, stat: def.id, field: 'cur', delta, why: String(s.why || '').slice(0, 140) });
      continue;
    }
    if (def.graded) {
      const was = lvName(sh, def), delta = gradeSet(st, def, gradeTotal(st, def) + clampDelta(who === 'player' ? pacedGain(P.p, def, s.delta, at) : s.delta, stepOf(def))); if (!delta) continue;
      const now = lvName(sh, def);
      push('stats', { who, stat: def.id, field: 'pts', delta, ...(now !== was ? { to: now } : {}), why: String(s.why || '').slice(0, 140) });
      continue;
    }
    const field = s.mod != null && s.delta == null ? 'mod' : 'base';
    const before = Number(st[field]) || 0;
    st[field] = field === 'base' ? clamp(before + clampDelta(s.delta, stepOf(def)), def.min ?? 0, maxOf(def)) : before + clampDelta(s.mod, stepOf(def));
    const delta = st[field] - before; if (!delta) continue;
    if (def.pool && st.cur != null && delta > 0) st.cur = Number(st.cur) + delta;
    push('stats', { who, stat: def.id, field, delta, why: String(s.why || '').slice(0, 140) });
  }
  for (const [kind, list] of [['skills', x.skills], ['items', x.items]]) {
    for (const k of arr(list)) {
      const who = whoKey(k.who); let name = String(k.name || '').trim(); if (!who || !name) continue;
      const sh = sheetFor(who), L = sh[kind];
      let i = L.findIndex((e) => e.name.toLowerCase() === name.toLowerCase());
      if (i < 0 && kind === 'skills') i = L.findIndex((e) => skillKey(e.name) === skillKey(name));   // same skill at another grade
      const prev = i >= 0 ? clone(L[i]) : null;
      const op = String(k.op || 'add').toLowerCase();
      if (op === 'remove') {
        if (i < 0) continue;
        name = L[i].name;
        if (kind === 'items' && (L[i].qty ?? 1) > 1 && k.qty && k.qty < L[i].qty) L[i].qty -= k.qty; else L.splice(i, 1);
      } else if (i >= 0) {
        if (kind === 'skills') { if (RX_SKILL_GRADE.test(name)) L[i].name = name; else name = L[i].name; }   // a rise in grade; a name without one keeps the grade it had
        if (k.desc) L[i].desc = String(k.desc);
        if (kind === 'items') L[i].qty = op === 'add' ? (L[i].qty ?? 1) + (Number(k.qty) || 1) : (Number(k.qty) || L[i].qty);
      } else {
        L.push(kind === 'items' ? { name, desc: String(k.desc || ''), qty: Number(k.qty) || 1 } : { name, desc: String(k.desc || '') });
      }
      push(kind, { who, op, name, prev });
    }
  }
  if (hasMoney()) {
    for (const m of arr(x.money)) {
      const who = whoKey(m.who || 'player'); if (!who) continue;
      const un = m.unit ? denomsOf().find((d) => [d.sym, d.name].some((x) => x && String(x).toLowerCase() === String(m.unit).toLowerCase().replace(/s$/, '') || x && String(x).toLowerCase() === String(m.unit).toLowerCase())) : null;
      const delta = roundMoney((Number(m.delta) || 0) / (un ? Number(un.per) : 1)); if (!delta) continue;
      const sh = sheetFor(who); const before = Number(sh.money) || 0;
      if (before + delta < -1e-6) continue; // can't spend money they don't have
      sh.money = roundMoney(before + delta);
      const real = roundMoney(sh.money - before); if (!real) continue;
      push('money', { who, delta: real, why: String(m.why || '').slice(0, 140) });
    }
  }
  for (const u of arr(x.custom)) {   // a sheet line such as Rank, Title, Affiliation, Quests or Condition
    const who = whoKey(u.who || 'player'), title = String(u.title || '').trim(), text = String(u.text ?? '').trim();
    if (!who || !title) continue;
    const sh = sheetFor(who), cur = sh.custom.find((y) => String(y.title || '').toLowerCase() === title.toLowerCase());
    if (cur && cur.text === text) continue;
    const prev = cur ? cur.text : null;
    if (cur) cur.text = text; else sh.custom.push({ title, text });
    push('custom', { who, title: cur ? cur.title : title, text, prev });
  }
  return Object.keys(d).length ? d : null;
}
/* out-of-character requests ("make Arisha 50", "give me 10 gold"): exact values the player asks for, no per-scene cap.
   Recorded on the reply in the same shape as applyChanges, so deleting or rewinding past it puts the numbers back. */
function setFormat() {
  const defs = P.story.statDefs;
  return `MAKING CHANGES. If, and only if, the player's latest message above asks you to change a relationship value, stat, ${hasMoney() ? 'money, ' : ''}item, skill or sheet line, or tells you how the story is or should go, end your answer with <<<SET>>> on its own line and then one JSON object holding only what they asked for. The app makes the change from that block, and nothing changes without it, so never say something was changed or noted unless the block is there. A question, or a request to wait or not continue yet, needs no block. Do what they ask even if the story hasn't earned it. Earlier notes above may claim changes that never happened: go by the current values in <scene_context>.
Keys (use "value" for an exact new number, or "add" to raise or lower it by that much, never both):
"rel":[{"id":"character_id","value":50}]
${defs.length ? `"stats":[{"who":"player","stat":"${defs[0].id}","value":12}] with stat ids ${defs.map((d) => `${d.id} (${d.name})`).join(', ')}.${defs.some((d) => d.graded || isLadder(d)) ? ` For ${defs.filter((d) => d.graded || isLadder(d)).map((d) => d.id).join(', ')}, "value" is the name of the grade or tier, e.g. "value":"${(defs.find((d) => d.graded || isLadder(d)).levels[1] || {}).name || 'B-'}"${defs.some((d) => d.graded) ? '; "add" on a graded stat is progress points, 100 to a grade' : ''}.` : ''}${defs.some((d) => d.pool) ? ` For ${defs.filter((d) => d.pool).map((d) => d.id).join(' and ')}, "value" and "add" change what is left now; add "max":true to change the maximum instead.` : ''}
` : ''}${hasMoney() ? `"money":[{"who":"player","value":5}] in ${P.story.currency.name || 'the main coin'}.
` : ''}"items" or "skills":[{"who":"player","op":"add","name":"…","desc":"…"}] (op: add, remove or update; items may carry "qty").
"custom":[{"who":"player","title":"Condition","text":"the full new line"}]
"notes":[{"op":"add","text":"Emperor Sierra is a woman and Arisha's mother."}] for a fact or wish that should hold from now on: one or two plain sentences in the third person that make sense on their own. To change or drop an earlier one, use "op":"remove" with its exact text from "Notes from the player", and add the new version if there is one.
"next":"Seria wins the fight on the stairs." for something meant only for the next scene.
You can't change past messages or the app's settings from here; if asked, say so plainly instead of agreeing.`;
}
function applySets(x, at) {
  const why = 'You asked', d = applyChanges({ items: x.items, skills: x.skills, custom: x.custom }, at) || {};
  const push = (k, v) => (d[k] = d[k] || []).push(v);
  const num = (v) => (v === null || v === '' || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const target = (r, before) => { const v = num(r.value), a = num(r.add ?? r.delta); return v != null ? v : a != null ? before + a : null; };
  const sc = relScale();
  for (const r of arr(x.rel)) {
    const c = findChar(r.id || r.name); if (!c) continue;
    const R = relOf(c), to = target(r, R.value); if (to == null) continue;
    const v = clamp(Math.round(to), sc.min, sc.max), delta = v - R.value; if (!delta) continue;
    R.value = v; R.log.push({ at, delta, why }); R.log = R.log.slice(-30);
    push('rel', { id: c.id, delta, blurb: R.blurb, prevBlurb: R.blurb, why });
  }
  for (const s of arr(x.stats)) {
    const who = whoKey(s.who), key = String(s.stat || '').toLowerCase(); if (!who) continue;
    const def = P.story.statDefs.find((dd) => dd.id.toLowerCase() === key || dd.name.toLowerCase() === key); if (!def) continue;
    const sh = sheetFor(who), st = sh.stats[def.id] = sh.stats[def.id] || { base: def.start ?? 0, mod: 0 };
    if (def.pool && !s.max) {
      const before = poolCur(sh, def), to = target(s, before); if (to == null) continue;
      st.cur = clamp(Math.round(to), 0, statEff(sh, def));
      if (st.cur !== before) push('stats', { who, stat: def.id, field: 'cur', delta: st.cur - before, why });
      continue;
    }
    const named = levelAt(def, s.value);
    if (def.graded) {
      const was = lvName(sh, def), cur = gradeTotal(st, def), to = named != null ? named * 100 : num(s.add) != null ? cur + num(s.add) : null; if (to == null) continue;
      const delta = gradeSet(st, def, to), now = lvName(sh, def); if (delta) push('stats', { who, stat: def.id, field: 'pts', delta, ...(now !== was ? { to: now } : {}), why });
      continue;
    }
    const before = Number(st.base) || 0, mod = Number(st.mod) || 0, to = named != null ? named : target(s, before + mod); if (to == null) continue;
    st.base = clamp(Math.round(to) - mod, def.min ?? 0, maxOf(def));
    if (st.base !== before) push('stats', { who, stat: def.id, field: 'base', delta: st.base - before, why });
  }
  if (hasMoney()) for (const m of arr(x.money)) {
    const who = whoKey(m.who || 'player'); if (!who) continue;
    const sh = sheetFor(who), before = Number(sh.money) || 0, to = target(m, before); if (to == null) continue;
    const delta = roundMoney(Math.max(0, to) - before); if (!delta) continue;
    sh.money = roundMoney(before + delta); push('money', { who, delta, why });
  }
  const L = P.p.canon = P.p.canon || [], same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  for (const n of arr(x.notes)) {   // lasting notes live in the Canon list, marked as the player's own
    const text = String((n && typeof n === 'object' ? n.text : n) || '').trim().slice(0, 600); if (!text) continue;
    const i = L.findIndex((c) => same(c.text, text));
    if (/^remove$/i.test(n.op || '')) { if (i >= 0 && L[i].ooc) push('notes', { op: 'remove', text, prev: L.splice(i, 1)[0] }); continue; }
    if (i >= 0) continue;
    const c = { id: uid('c'), text, from: at, ooc: true }; L.push(c); push('notes', { op: 'add', id: c.id, text });
  }
  const next = Array.isArray(x.next) ? x.next.join(' ') : x.next;
  if (typeof next === 'string' && next.trim()) d.next = next.trim().slice(0, 600);
  return Object.keys(d).length ? d : null;
}
/* one-time wishes: read from the asides since the last story reply, so a retry still gets them and a rewind drops them */
function nextWishes() {
  const out = [];
  for (let i = P.msgs.length - 1; i >= 0 && P.msgs[i].role !== 'narrator'; i--) if (P.msgs[i].d?.next) out.unshift('- ' + P.msgs[i].d.next);
  return out.join('\n');
}
/* reverses a message's changes (used by edit/delete/regenerate in step 6) */
function undoChanges(d) {
  if (!d) return;
  for (const r of arr(d.rel).slice().reverse()) {
    const c = P.story.cast.find((x) => x.id === r.id); if (!c) continue;
    const R = relOf(c); R.value -= r.delta; R.blurb = r.prevBlurb ?? R.blurb;
    const k = R.log.map((x) => x.why).lastIndexOf(r.why); if (k >= 0) R.log.splice(k, 1);
  }
  for (const n of arr(d.notes).slice().reverse()) {
    const L = P.p.canon = P.p.canon || [];
    if (n.op === 'remove') { if (n.prev && !L.some((c) => c.id === n.prev.id)) L.push(n.prev); }
    else { const i = L.findIndex((c) => c.id === n.id); if (i >= 0) L.splice(i, 1); }
  }
  for (const m of arr(d.money).slice().reverse()) { const sh = sheetFor(m.who); sh.money = roundMoney((Number(sh.money) || 0) - m.delta); }
  for (const s of arr(d.stats).slice().reverse()) { const st = sheetFor(s.who).stats[s.stat], df = P.story.statDefs.find((x) => x.id === s.stat); if (st && s.field === 'pts' && df) gradeSet(st, df, gradeTotal(st, df) - s.delta); else if (st) st[s.field] = (Number(st[s.field]) || 0) - s.delta; }
  for (const u of arr(d.custom).slice().reverse()) {
    const L = sheetFor(u.who).custom, i = L.findIndex((y) => String(y.title || '').toLowerCase() === String(u.title).toLowerCase());
    if (u.prev == null) { if (i >= 0) L.splice(i, 1); } else if (i >= 0) L[i].text = u.prev;
  }
  for (const kind of ['skills', 'items']) {
    for (const k of arr(d[kind]).slice().reverse()) {
      const L = sheetFor(k.who)[kind]; const i = L.findIndex((e) => e.name.toLowerCase() === k.name.toLowerCase());
      if (k.prev) { if (i >= 0) L[i] = k.prev; else L.push(k.prev); } else if (i >= 0 && !(kind === 'skills' && k.op === 'update')) L.splice(i, 1);
    }
  }
}
/* "INT +4"; for a pool like mana, its size ("Max mana +40") and what was used ("Mana spent 110") read differently */
function statChange(s) {
  const def = P.story.statDefs.find((x) => x.id === s.stat), nm = def?.name || s.stat, n = Math.abs(s.delta);
  if (s.field === 'pts') return s.to ? `${nm} ${s.delta > 0 ? 'rose' : 'fell'} to ${s.to}` : `${nm} ${s.delta > 0 ? '+' : '−'}${n}/100`;
  if (def && isLadder(def) && s.field === 'base') return `${nm} ${s.delta > 0 ? 'up' : 'down'}${n > 1 ? ' ' + n : ''}`;
  if (def?.pool && s.field === 'cur') return `${nm} ${s.delta > 0 ? 'restored' : /^(hp|health|life|vitality)|hit points/i.test(nm) ? 'lost' : 'spent'} ${n}`;
  if (def?.pool) return `Max ${/^[A-Z]+$/.test(nm) ? nm : nm.toLowerCase()} ${s.delta > 0 ? '+' : '−'}${n}`;
  return `${nm} ${s.delta > 0 ? '+' : '−'}${n}`;
}
/* small pills under a narrator message showing what changed */
function changePills(d) {
  if (!d) return '';
  const name = (id) => id === 'player' ? (persona()?.name.split(' ')[0] || 'You') : (P.story.cast.find((c) => c.id === id)?.short || id);
  const sgn = (n) => (n > 0 ? '+' : '') + n;
  const pills = [
    ...arr(d.rel).map((r) => `<span class="pill ${r.delta < 0 ? 'b' : ''}" title="${esc(r.why || '')}">♥ ${esc(name(r.id))} ${r.delta ? sgn(r.delta) : ''}${r.why ? ` · ${esc(r.why)}` : ''}</span>`),
    ...arr(d.stats).map((s) => `<span class="pill v" title="${esc(s.why || '')}">${s.delta < 0 ? '▼' : '▲'} ${esc(name(s.who))}: ${esc(statChange(s))}</span>`),
    ...arr(d.skills).map((k) => `<span class="pill s">✦ ${k.op === 'remove' ? 'Lost' : k.prev ? 'Improved' : 'New skill'}: ${esc(k.name)}</span>`),
    ...arr(d.items).map((k) => `<span class="pill g">◆ ${k.op === 'remove' ? 'Lost' : 'Got'}: ${esc(k.name)}</span>`),
    ...arr(d.custom).map((k) => `<span class="pill s">✎ ${esc(k.title)}: ${esc(k.text.length > 60 ? k.text.slice(0, 58) + '…' : k.text)}</span>`),
    ...arr(d.money).map((m) => `<span class="pill ${m.delta < 0 ? 'b' : 'g'}" title="${esc(m.why || '')}">● ${esc(name(m.who))} ${m.delta > 0 ? '+' : '−'}${esc(fmtMoney(Math.abs(m.delta)))}${m.why ? ` · ${esc(m.why)}` : ''}</span>`)];
  for (const n of arr(d.notes)) pills.push(`<span class="pill s">📌 ${n.op === 'remove' ? 'Dropped' : 'Noted'}: ${esc(n.text)}</span>`);
  if (d.next) pills.push(`<span class="pill s">➜ Next reply: ${esc(d.next)}</span>`);
  return pills.length ? `<div class="chg">${pills.join('')}</div>` : '';
}

/* ---------- who the player has met: someone counts once they've spoken in the story ---------- */
function metIds(p) {
  if (!Array.isArray(p.met)) {   // first use: everyone the wiki already holds, or whose relationship has actually moved
    const w = wikiOf(p).chars || {};
    p.met = P.story.cast.filter((c) => w[c.id] || (p.rels?.[c.id]?.log || []).length).map((c) => c.id);
  }
  return p.met;
}
function hasMet(p, c) { return metIds(p).includes(c.id); }
function markSpeakers(p, text) {
  const ids = metIds(p);
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(?:💬\s*)?([^|┃｜\n]{1,40}?)\s*[|┃｜]/); if (!m) continue;
    const who = m[1].replace(/[*_]/g, '').trim().toLowerCase(); if (!who) continue;
    const c = P.story.cast.find((x) => x.name.toLowerCase() === who || x.name.split(' ')[0].toLowerCase() === who || (x.short || '').toLowerCase() === who);
    if (c && !ids.includes(c.id)) ids.push(c.id);
  }
}
/* ---------- relationships panel ---------- */
/* warmer as it grows: red (hostile), grey, blue, violet, pink */
function relTone(v) { const sc = relScale(); if (v < Math.max(0, sc.min) || v < 0) return '#f87171'; const p = v / Math.max(1, sc.max); return p < .2 ? '#94a3b8' : p < .4 ? '#60a5fa' : p < .65 ? '#a78bfa' : '#f472b6'; }
function relBar(v) { const sc = relScale(), pct = v < 0 ? v / Math.min(-1, sc.min) : v / Math.max(1, sc.max); return `<span class="rbar tone"><i style="width:${clamp(Math.round(100 * pct), 2, 100)}%;--t:${relTone(v)}"></i></span>`; }
function openRelPanel() {
  const sc = relScale();
  const known = P.story.cast.filter((c) => hasMet(P.p, c));
  const rest = P.story.cast.filter((c) => !hasMet(P.p, c));
  const row = (c, met) => {
    const r = met ? relOf(c) : { value: c.rel ?? sc.start, blurb: c.relBlurb || '', log: [] };
    const lv = levelFor(sc.levels, r.value);
    return `<details class="rrow slim" name="rel"><summary>${avatar(portraitOf(c, 'neutral'), c.name, 42)}<span class="rmain">
      <span class="rtop"><b>${esc(c.name)}</b><span class="rlv" style="--t:${relTone(r.value)}">${esc(lv?.name || '')}</span><span class="rv">${r.value}</span></span>
      ${relBar(r.value)}<span class="rbl">${esc(r.blurb || (met ? '' : 'Not met yet'))}</span></span></summary>
      <div class="rmore"><div class="rbtns">${met ? `<button class="btn ghost sm" data-rel-edit="${esc(c.id)}">${ICON.edit} Adjust</button>` : ''}${P.story.statDefs.length || sheetHas(c.sheet) ? `<button class="btn ghost sm" data-sheet="${esc(c.id)}">Sheet</button>` : ''}<button class="btn ghost sm" data-rwiki="${esc(c.id)}">Wiki</button></div>
      ${r.log.length ? `<div class="faint small">History (${r.log.length})</div><div class="rlog">${r.log.map((x, i) => [x, i]).reverse().map(([x, i]) => `<div class="small hrow">${x.delta ? `<b class="${x.delta < 0 ? 'neg' : 'posv'}">${x.delta > 0 ? '+' : ''}${x.delta}</b> ` : ''}${esc(x.why || '')}${met ? `<button class="xbtn" data-rlx="${esc(c.id)}" data-i="${i}" aria-label="Remove from history">✕</button>` : ''}</div>`).join('')}</div>` : '<p class="faint small" style="margin:0">No changes yet.</p>'}</div></details>`;
  };
  sheetModal('Relationships', `<div class="list">${known.sort((a, b) => relOf(b).value - relOf(a).value).map((c) => row(c, true)).join('')}
    ${rest.length ? `<details class="rest"><summary class="muted">Everyone else (${rest.length})</summary><div class="list" style="margin-top:10px">${rest.map((c) => row(c, false)).join('')}</div></details>` : ''}</div>`,
  (w) => w.addEventListener('click', async (e) => {
    const wk = e.target.closest('[data-rwiki]'); if (wk) { w.remove(); return openWiki('char', wk.dataset.rwiki); }
    const b = e.target.closest('[data-sheet]'); if (b) { w.remove(); return openSheet(b.dataset.sheet); }
    const x = e.target.closest('[data-rlx]');
    if (x) { snapshot('relationship'); relOf(P.story.cast.find((c) => c.id === x.dataset.rlx)).log.splice(+x.dataset.i, 1); await PlayStore.saveMeta(); w.remove(); return openRelPanel(); }
    const ed = e.target.closest('[data-rel-edit]');
    if (ed) {
      const c = P.story.cast.find((cc) => cc.id === ed.dataset.relEdit), R = relOf(c), sc2 = relScale();
      const v = await promptDlg(`${c.name}: relationship (${sc2.min}-${sc2.max})`, String(R.value));
      if (v == null) return;
      const n = Number(v); if (!Number.isFinite(n)) return toast('That needs to be a number.');
      const bl = await promptDlg(`How ${c.short || c.name} sees ${persona()?.name.split(' ')[0] || 'you'}`, R.blurb, true);
      if (bl == null) return;
      snapshot('relationship');
      R.value = clamp(Math.round(n), sc2.min, sc2.max); R.blurb = bl.trim().slice(0, 160);
      await PlayStore.saveMeta(); w.remove(); openRelPanel(); toast('Relationship updated');
    }
  }));
}
function sheetModal(title, html, wire) {
  const w = document.createElement('div'); w.className = 'modal sheet';
  w.innerHTML = `<div class="modal-card wide" role="dialog" aria-modal="true"><div class="row"><h3 class="grow">${esc(title)}</h3><button class="icon-btn" data-close aria-label="Close">✕</button></div><div class="mbody">${html}</div></div>`;
  document.body.appendChild(w);
  w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-close]')) { w.remove(); w.onclose && w.onclose(); } });
  wire && wire(w);
  return w;
}

/* ---------- character sheet viewer (copy / edit / close) ---------- */
function openSheet(who = 'player') {
  const sh = sheetFor(who);
  const name = who === 'player' ? (persona()?.name || 'You') : (P.story.cast.find((c) => c.id === who)?.name || who);
  const defs = P.story.statDefs.filter((d) => sh.stats[d.id]);
  const view = () => `
    ${hasMoney() ? `<div class="row money"><span class="grow"><b>${esc(P.story.currency.name || 'Money')}</b></span><span class="pill g">● ${esc(fmtMoney(sh.money))}</span></div>` : ''}
    ${defs.length ? `<div class="tbl ro"><div class="tr th"><span>Stat</span><span>Base</span><span>Mod</span><span>Eff.</span></div>
      ${defs.map((d) => { const x = sh.stats[d.id] || {}; const lv = levelFor(d.levels, statEff(sh, d)), list = levelRows(sh, d);
        const wide = d.graded || isLadder(d), cells = `<span class="nm"><b>${esc((d.icon ? d.icon + ' ' : '') + d.name)}</b>${list ? '<i class="chev" aria-hidden="true">⌄</i>' : ''}${lv?.name && !d.graded && !isLadder(d) ? `<div class="faint small">${esc(lv.name)}</div>` : ''}</span>${wide ? '' : `<span>${esc(x.base ?? d.start ?? 0)}</span><span>${x.mod ? (x.mod > 0 ? '+' : '') + x.mod : '—'}</span>`}<span class="eff">${esc(statShow(sh, d))}${wide && x.mod ? ` <i class="faint small">${x.mod > 0 ? '+' : ''}${esc(x.mod)}</i>` : ''}</span>`, tr = `tr${wide ? ' wd' : ''}`;
        return list ? `<details class="trd"><summary class="${tr}">${cells}</summary><div class="lvls">${list}</div></details>` : `<div class="${tr}">${cells}</div>`; }).join('')}</div>` : ''}
    <div class="sh">${ICON.bolt} Skills</div>${sh.skills.length ? `<div class="list">${sh.skills.map((k) => `<div class="item"><b>${esc(k.name)}</b>${k.desc ? `<div class="muted small">${esc(k.desc)}</div>` : ''}</div>`).join('')}</div>` : '<p class="muted small">None yet. The narrator adds skills as they are earned.</p>'}
    <div class="sh">${ICON.bag} Inventory</div>${sh.items.length ? `<div class="list">${sh.items.map((k) => `<div class="item"><div class="row"><b class="grow">${esc(k.name)}</b><span class="pill">×${esc(k.qty ?? 1)}</span></div>${k.desc ? `<div class="muted small">${esc(k.desc)}</div>` : ''}</div>`).join('')}</div>` : '<p class="muted small">Empty.</p>'}
    ${sh.custom.filter((x) => x.title || x.text).map((x) => `<div class="sh">${ICON.doc} ${esc(x.title || 'Notes')}</div><p class="pre small">${esc(x.text)}</p>`).join('')}
    ${who === 'player' && defs.some((d) => (d.levels || []).length || d.desc) ? `<button class="btn ghost block" data-sact="levels" style="margin-top:14px">What the stats and levels mean</button>` : ''}
    <div class="row end" style="margin-top:14px"><button class="btn ghost" data-sact="copy">${ICON.copy} Copy</button><button class="btn" data-sact="edit">${ICON.edit} Edit</button><button class="btn primary" data-close>Close</button></div>`;
  const w = sheetModal(`${name} · Character sheet`, view(), null);
  const body = $('.mbody', w);
  const holder = { sheet: sh };
  let editing = false;
  const showEdit = () => { body.innerHTML = `<p class="muted small" style="margin-top:0">Fixes here change this playthrough only. The narrator normally handles growth.</p>${sheetEditor(P.story, sh, 'sheet')}<div class="row end" style="margin-top:14px"><button class="btn primary" data-sact="done">Done</button></div>`; };
  bindForm(body, holder, () => { editing = true; });
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sact],[data-act]'); if (!b) return;
    const a = b.dataset.sact || b.dataset.act;
    if (a === 'levels') return openStatPanel();
    if (a === 'copy') { try { await navigator.clipboard.writeText(`${name}\n${sheetText(sh) || '(empty sheet)'}`); toast('Sheet copied'); } catch (_) { toast('Copy is blocked here.'); } }
    if (a === 'edit') showEdit();
    if (a === 'add') { getPath(holder, b.dataset.list).push(TEMPLATES[b.dataset.tpl]()); showEdit(); }
    if (a === 'rm') { getPath(holder, b.dataset.list).splice(+b.dataset.i, 1); editing = true; showEdit(); }
    if (a === 'done') { body.innerHTML = view(); if (editing) { await PlayStore.saveMeta(); toast('Sheet saved'); editing = false; } }
  });
  w.onclose = () => { if (editing) PlayStore.saveMeta(); };
}

/* ---------- playthrough settings ---------- */
const modelLine = (id) => (!id || id === 'default' ? `Default (${modelName(PLATFORM.modelFor('')) || 'from Settings'})` : modelName(id));
function openPlaySettings() {
  const st = P.p.settings;
  const personas = P.story.personas;
  const html = `<div class="form">
    <div class="field"><span>Narrator model</span><button class="btn block mpick" type="button" id="stModel"><span class="grow">${esc(modelLine(st.model))}</span>${ICON.chev || '⌄'}</button><span class="hint">For this playthrough only. Add more AI services in Settings → Models.</span></div>
    ${field(st, 'Reply length', 'length', { kind: 'select', options: [['short', 'Short · 200-350 words'], ['medium', 'Medium · 350-600 words (OOC)'], ['long', 'Long · 600-900 words']] })}
    ${personas.length > 1 ? field({ personaId: P.p.personaId }, 'Playing as', 'personaId', { kind: 'select', options: personas.map((x) => [x.id, x.name]) }) : ''}
    ${field(st, 'Guidance for the next reply', 'guidance', { kind: 'area', rows: 3, hint: 'Used once, then cleared.', ph: 'e.g. Have Riley bring up the ranking test.' })}
    ${field(st, 'Continue may act for me', 'continueMayAct', { kind: 'toggle', hint: 'When you send an empty message, the narrator continues the scene. With this on it may also have your character take small, in-character actions.' })}
    <label class="toggle"><input type="checkbox" id="stPhone" ${phoneOn(P.p) ? 'checked' : ''}><span class="sw" aria-hidden="true"></span><span><b>Text messages</b><br><span class="faint small">Adds a 📱 button. Text people who have one in the story, and they answer as themselves.</span></span></label>
    <div class="sh">${ICON.pulse} Background jobs</div>
    ${field(st, 'Pause all background jobs', 'paused', { kind: 'toggle', hint: 'Summaries, the wiki and memories stop updating until you turn this off.' })}
    <div class="row">${field(st, 'Archivist every … replies', 'archivistEvery', { kind: 'number', cls: 'grow' })}${field(st, 'Checks and ideas every … replies', 'auditEvery', { kind: 'number', cls: 'grow' })}</div>
    <div class="list">${Object.entries(JOBS).map(([k, j]) => { const s = P.p.jobState?.[k]; return `<div class="item jobrow"><label class="toggle"><input type="checkbox" data-job="${k}" ${st.jobsOff?.[k] ? '' : 'checked'}><span class="sw" aria-hidden="true"></span><span><b>${esc(j.label)}</b><span class="hint">${esc(j.desc)}${s?.autoPaused && st.jobsOff?.[k] ? ' · paused after errors' : ''}${s?.err ? ' · last error: ' + esc(s.err) : ''}</span></span></label>
      <select data-jobmodel="${k}" aria-label="${esc(j.label)} model">${[{ id: 'job', label: 'Background model (Settings)' }, ...MODELS.filter((m) => m.id !== 'default')].map((m) => `<option value="${m.id}" ${(MODELS.some((x) => x.id === (st.jobs?.[k] || JOB_MODELS[k])) ? (st.jobs?.[k] || JOB_MODELS[k]) : 'job') === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>`; }).join('')}</div>
  </div>`;
  let changed = false;
  const w = sheetModal('Playthrough settings', html, null);
  $('#stModel', w).onclick = () => pickModelDlg('Narrator model', st.model === 'default' ? '' : st.model, `Default (${modelName(PLATFORM.modelFor('')) || 'from Settings'})`, async (id) => {
    st.model = id || 'default'; changed = true; $('#stModel span', w).textContent = modelLine(st.model);
    const pill = $('#modelBtn span'); if (pill) pill.textContent = modelShort(); await PlayStore.saveMeta();
  });

  $('#stPhone', w).onchange = (e) => { phoneOf(P.p).on = e.target.checked; changed = true; phoneBadge(); };
  bindForm($('.mbody', w), st, (path, v) => { changed = true; if (path === 'personaId') { P.p.personaId = v; delete st.personaId; } });
  $('.mbody', w).addEventListener('change', (e) => {
    const j = e.target.closest('[data-job]'), jm = e.target.closest('[data-jobmodel]');
    st.jobsOff = st.jobsOff || {}; st.jobs = st.jobs || {};
    if (j) { if (j.checked) { delete st.jobsOff[j.dataset.job]; const s = P.p.jobState?.[j.dataset.job]; if (s) { s.fails = 0; s.autoPaused = false; } } else st.jobsOff[j.dataset.job] = true; changed = true; }
    if (jm) { st.jobs[jm.dataset.jobmodel] = jm.value; changed = true; }
  });
  w.onclose = async () => { if (changed) { await PlayStore.saveMeta(); toast('Settings saved'); renderFeed(false); } };
}
