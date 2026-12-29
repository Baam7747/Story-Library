'use strict';
/* =========================================================
   STEP 8: wiki, archivist, continuity, character memory
   Background jobs run one at a time after replies and never block sending:
     archivist   (every N replies)  wiki facts, side characters, places, events, menu, character memories
     keywords    (every M replies)  Keyword Book suggestions
     continuity  (every M replies)  audit against canon and the wiki -> corrections
     titles      (when the day ends) a title for the finished day
     reflection  (when the day ends) each character reflects on the day -> memories
     recall      (after replies)    picks which memories to bring up when too many match
   ========================================================= */
const JOBS = {
  archivist: { label: 'Archivist', desc: 'Wiki facts, people, places, events and character memories' },
  keywords: { label: 'Keyword Book ideas', desc: 'Suggests new Keyword Book entries' },
  continuity: { label: 'Continuity check', desc: 'Catches contradictions and adds corrections' },
  titles: { label: 'Day titles', desc: 'Names each finished day' },
  reflection: { label: 'Nightly reflection', desc: 'Characters reflect on the day and form memories' },
  recall: { label: 'Memory recall', desc: 'Picks the most relevant memories when many match' },
  chapter: { label: 'Chapter summaries', desc: 'Step 7 memory' }, arc: { label: 'Arc summaries', desc: 'Step 7 memory' }, saga: { label: 'Story so far', desc: 'Step 7 memory' }
};
const RECALL_MAX = 6;
const Bg = { q: [], running: false, now: '' };
const arrU = (a) => (Array.isArray(a) ? a : []);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function wikiOf(p) {
  const w = p.wiki = p.wiki || {};
  w.chars = w.chars || {}; w.side = arrU(w.side); w.places = arrU(w.places); w.log = arrU(w.log); w.menu = arrU(w.menu);
  w.titles = w.titles || {}; w.kwSuggest = arrU(w.kwSuggest);
  for (const l of [w.side, w.places]) for (const x of l) if (x && x.desc == null && x.text) { x.desc = x.text; delete x.text; }   // copies from OOC used "text"
  p.continuity = p.continuity || { issues: [], corrections: [] };
  p.jobState = p.jobState || {};
  p.settings.jobsOff = p.settings.jobsOff || {};
  return w;
}
const jobOn = (p, job) => !p.settings.paused && !p.settings.jobsOff?.[job];
function addUnique(list, items, key = (x) => norm(x)) {
  const have = new Set(list.map(key)); let n = 0;
  for (const it of items) { const k = key(it); if (!k || have.has(k)) continue; have.add(k); list.push(it); n++; }
  return n;
}

/* ---------- character memory banks ---------- */
P.banks = {};
async function bankOf(p, cid) {
  const key = p.id + ':' + cid;
  if (!P.banks[key]) {
    const [start, play] = await Promise.all([Store.get(`sm-${p.storyId}-${cid}`).catch(() => null), Store.get(`cm-${p.id}-${cid}`).catch(() => null)]);
    P.banks[key] = { start: arrU(start), play: arrU(play) };
  }
  return P.banks[key];
}
function bankCached(p, cid) { return P.banks[p.id + ':' + cid] || null; }
async function saveBank(p, cid) { await Store.put(`cm-${p.id}-${cid}`, (await bankOf(p, cid)).play); }
async function addMemories(p, list, from, msg) {
  const by = {};
  for (const m of arrU(list)) {
    const c = P.story.cast.find((x) => x.id === m.who) || findChar(m.who); if (!c || !m.text) continue;
    (by[c.id] = by[c.id] || []).push({ id: uid('m'), text: String(m.text).trim().slice(0, 400), keys: arrU(m.keys).map(String).slice(0, 6), importance: clamp(Number(m.importance) || 1, 1, 3), from, msg, day: p.status?.date || '', at: Date.now() });
  }
  let n = 0;
  for (const [cid, mems] of Object.entries(by)) {
    const b = await bankOf(p, cid);
    n += addUnique(b.play, mems, (x) => norm(x.text));
    if (b.play.length > 300) b.play = b.play.slice(-300);
    await saveBank(p, cid);
  }
  return n;
}
/* keyword recall: score = importance, keyword hits, name hits, recency; top RECALL_MAX */
function candidates(p, c, recent) {
  const b = bankCached(p, c.id); if (!b) return [];
  const all = [...b.start.map((m) => ({ ...m, from: 'start' })), ...b.play];
  const txt = norm(recent); const total = Math.max(1, p.msgCount);
  return all.map((m) => {
    const hits = arrU(m.keys).filter((k) => k && txt.includes(norm(k))).length;
    const rec = m.msg != null ? m.msg / total : 0;
    return { m, hits, score: (m.importance || 1) * 2 + hits * 4 + rec * 2 + (m.from === 'reflection' ? 0.5 : 0) };
  }).filter((x) => x.hits || (x.m.importance || 1) >= 3 || x.m.from === 'start').sort((a, b) => b.score - a.score);
}
/* a memory pick lasts for the scene it was made in: same place, same people, at most five replies */
function sceneKey(p) {
  const st = p.status || {};
  return [st.date, st.location, ...arrU(st.present).map((x) => (typeof x === 'string' ? x : x.name || '')).sort()].join('|');
}
function pickFor(p, c) {
  const k = P.recallPick?.[c.id];
  return k && k.scene === sceneKey(p) && lastNarIndex() - k.at < 10 ? k : null;
}
/* everyone the player has met: their memories are read in before each reply, so a returning character is never a blank */
async function loadMetBanks(p) { await Promise.all(P.story.cast.filter((c) => hasMet(p, c)).map((c) => bankOf(p, c.id).catch(() => null))); }
/* how a character already knows the player, from their own memories: {name: knows his name?, last: newest memory} */
function acquaintance(p, c) {
  if (!hasMet(p, c)) return null;
  const mems = arrU(bankCached(p, c.id)?.play), first = String(persona()?.name || '').split(' ')[0].toLowerCase();
  return { name: !!first && mems.some((m) => norm(m.text).split(' ').includes(norm(first))), n: mems.length, last: mems.length ? String(mems[mems.length - 1].text) : '' };
}
function recallFor(p, c, recent) {
  const out = recallPicks(p, c, recent);
  const play = arrU(bankCached(p, c.id)?.play);     // always the newest ones too, even when no keyword matches
  for (let i = play.length - 1; i >= 0 && i >= play.length - 2; i--) if (!out.some((m) => m.id === play[i].id)) { if (out.length >= RECALL_MAX) out.pop(); out.push(play[i]); }
  return out;
}
function recallPicks(p, c, recent) {
  const cand = candidates(p, c, recent);
  const pick = pickFor(p, c);
  if (pick) {
    const b = bankCached(p, c.id), byId = new Map([...(b?.start || []), ...(b?.play || [])].map((m) => [m.id, m]));
    const out = [];
    const add = (m) => { if (m && !out.some((x) => x.id === m.id)) out.push(m); };
    if (cand[0]?.hits) add(cand[0].m);            // whatever was just mentioned always gets a place
    pick.ids.forEach((id) => add(byId.get(id)));
    cand.forEach((x) => add(x.m));
    return out.slice(0, RECALL_MAX);
  }
  return cand.slice(0, RECALL_MAX).map((x) => x.m);
}
function lastNarIndex() { for (let i = P.msgs.length - 1; i >= 0; i--) if (P.msgs[i].role === 'narrator') return P.base + i; return -1; }

/* ---------- what the narrator gets from the wiki ---------- */
function wikiForChar(p, c, recent) {
  const w = wikiOf(p), e = w.chars[c.id];
  const mems = recallFor(p, c, recent);
  return [e?.known?.length && `  What the player knows about them: ${e.known.slice(-8).join(' / ')}`,
    e?.hidden?.length && `  Narrator notes (the player does not know): ${e.hidden.slice(-6).join(' / ')}`,
    mems.length && `  Their memories (their point of view; let these color how they act):\n${mems.map((m) => `   - ${m.text}`).join('\n')}`].filter(Boolean).join('\n');
}
function wikiSections(p, recent) {
  const w = wikiOf(p), txt = norm(recent);
  const side = w.side.filter((s) => s.name && txt.includes(norm(s.name.split(' ')[0])));
  const places = w.places.filter((s) => s.name && txt.includes(norm(s.name)));
  return [
    ['People and places mentioned', [...side.map((s) => `${s.name}: ${s.desc}`), ...places.map((s) => `${s.name} (place): ${s.desc}`)].join('\n')],
    ['Story log (latest events)', w.log.slice(-10).map((x) => `- ${x.day ? x.day + ': ' : ''}${x.text}`).join('\n')],
    ['Continuity corrections (must follow)', arrU(p.continuity?.corrections).map((x) => '- ' + x).join('\n')]
  ];
}

/* ---------- the job queue ---------- */
function enqueue(job, p, args = {}) {
  if (!jobOn(p, job)) return;
  if (Bg.q.some((x) => x.job === job && x.p.id === p.id)) return;
  Bg.q.push({ job, p, args });
  pump();
}
async function pump() {
  if (Bg.running) return;
  Bg.running = true;
  while (Bg.q.length) {
    const { job, p, args } = Bg.q.shift();
    if (!jobOn(p, job)) continue;
    Bg.now = JOBS[job].label; paintBg();
    const st = (wikiOf(pOf(p)), pOf(p).jobState[job] = pOf(p).jobState[job] || { fails: 0 });
    try {
      await RUN[job](pOf(p), args);
      st.fails = 0; st.last = Date.now(); st.err = '';
    } catch (e) {
      st.fails = (st.fails || 0) + 1; st.err = e?.code ? sampleMsg(e) : String(e?.message || e).slice(0, 160);
      const stop = st.fails >= 3 || e?.reason === 'usage_limit' || e?.code === 'free_daily';
      Diag.error('job.' + job, e, { what: JOBS[job].label, next: stop ? 'This job is now paused. Turn it back on in Playthrough settings.' : `Your story is not affected. It runs again after a later reply (failed ${st.fails} of 3 times before it pauses).` });
      if (stop) { pOf(p).settings.jobsOff[job] = true; st.autoPaused = true; toast(`${JOBS[job].label} paused after repeated errors. Turn it back on in Playthrough settings.`, 6000); }
    }
    try { await putPlay(pOf(p)); } catch (e) { Diag.error('job.save', e); }
  }
  Bg.running = false; Bg.now = ''; paintBg();
  refreshWikiPanel();
}
function paintBg() { paintBgInd(); }

/* text of messages a..b for a job (player + narration) */
function turnsText(from, to, cap = 60000) {
  const out = [];
  for (let i = Math.max(from, P.base); i <= to; i++) {
    const m = P.msgs[i - P.base]; if (!m || (m.role !== 'player' && m.role !== 'narrator')) continue;
    out.push(`[${i + 1}] ${m.role === 'player' ? 'PLAYER' : 'NARRATOR'}: ${m.role === 'narrator' ? narrProse(m.text, false) : m.text}`);
  }
  let t = out.join('\n\n'); if (t.length > cap) t = t.slice(t.length - cap);
  return t;
}
function castIds() { return P.story.cast.map((c) => `${c.id} (${c.name})`).join(', '); }
function wikiCompact(p) {
  const w = wikiOf(p);
  return [Object.entries(w.chars).map(([id, e]) => `${id}: known ${arrU(e.known).length}, notes ${arrU(e.hidden).length}; last known: ${arrU(e.known).slice(-3).join(' / ')}`).join('\n'),
    w.side.length && 'Side characters: ' + w.side.map((s) => s.name).join(', '),
    w.places.length && 'Places: ' + w.places.map((s) => s.name).join(', '),
    w.log.length && 'Recent events: ' + w.log.slice(-6).map((x) => x.text).join(' / ')].filter(Boolean).join('\n');
}
const jj = (p, job, prompt) => jobJson(p, job, prompt + '\n\nReply with only the JSON value.');

function addKwIdeas(p, list) {
  const w = wikiOf(p);
  addUnique(w.kwSuggest, arrU(list).filter((s) => s && arrU(s.keys).length && s.body).map((s) => ({ id: uid('ks'), keys: arrU(s.keys).map(String).slice(0, 5), body: String(s.body), why: String(s.why || '') })), (x) => norm(x.keys[0]));
  w.kwSuggest = w.kwSuggest.slice(-12);
}
const RUN = {
  async archivist(p) {
    const from = (p.lastArchivist || 0), to = total() - 1;
    if (to < from) return;
    const act = actAsk(p);
    const r = await jj(p, 'archivist', `You are the silent archivist for ${storyLine(p)}. Read the NEW TURNS and return only concrete facts newly established in them. Never repeat what the CURRENT WIKI already has. Never invent.
Cast ids: ${castIds()}
Return JSON:
{"chars":[{"id":"cast_id","known":["a fact the player character now knows about them"],"hidden":["a fact true in the story that the player has not learned"]}],
 "side":[{"name":"Full Name","desc":"who they are, one line"}],
 "places":[{"name":"Place","desc":"one line"}],
 "events":["one line per notable event, in order"],
 "menu":["food cooked or eaten, and by whom"],
 "memories":[{"who":"cast_id","text":"what they will remember, in first person from their point of view","keys":["2-4 short trigger words"],"importance":1}],
 "goals":{"add":["a concrete goal the player character clearly took on or the story clearly set for them, under 12 words"],"done":["the exact text of an OPEN GOAL that was achieved in these turns"]}${act ? act.field : ''}}
${act ? act.rule + '\n' : ''}side = named people who are NOT in the cast. goals: add only real, specific aims (a match to win, a promise to keep, a mystery to solve), at most 2, never duplicates of OPEN GOALS; done only when clearly achieved. memories only for cast characters who were there; each memory holds only what that character saw, heard or was told in these turns, never what happened in a scene they weren't in; importance 1 minor, 2 notable, 3 life-changing. Use empty arrays when nothing new.

CURRENT WIKI:
${wikiCompact(p) || '(empty)'}

OPEN GOALS:
${goalsText(p) || '(none)'}
${act ? '\n' + act.text + '\n' : ''}
NEW TURNS:
${turnsText(from, to)}`);
    if (!r || typeof r !== 'object') throw new Error('The archivist returned nothing usable.');
    const w = wikiOf(p), day = p.status?.date || '';
    for (const c of arrU(r.chars)) {
      const ch = P.story.cast.find((x) => x.id === c.id) || findChar(c.id); if (!ch) continue;
      const e = w.chars[ch.id] = w.chars[ch.id] || { known: [], hidden: [] };
      addUnique(e.known, arrU(c.known).map(String)); addUnique(e.hidden, arrU(c.hidden).map(String));
      e.known = e.known.slice(-40); e.hidden = e.hidden.slice(-30);
    }
    addUnique(w.side, arrU(r.side).filter((s) => s && s.name && !findChar(s.name)).map((s) => ({ name: String(s.name), desc: String(s.desc || '') })), (x) => norm(x.name));
    addUnique(w.places, arrU(r.places).filter((s) => s && s.name).map((s) => ({ name: String(s.name), desc: String(s.desc || '') })), (x) => norm(x.name));
    addUnique(w.log, arrU(r.events).map((t) => ({ day, text: String(t), at: to })), (x) => norm(x.text));
    addUnique(w.menu, arrU(r.menu).map((t) => ({ day, text: String(t) })), (x) => norm(x.text));
    w.log = w.log.slice(-200); w.menu = w.menu.slice(-100);
    await addMemories(p, r.memories, 'play', to);
    if (r.goals) applyGoalChanges(p, r.goals.add, r.goals.done);
    if (act) actAnswer(p, r.act);
    p.lastArchivist = to + 1;
  },
  async keywords(p) {
    const have = P.story.keywords.map((k) => arrU(k.keys).join('/')).join('; ');
    const r = await jj(p, 'keywords', `You help keep the Keyword Book for ${storyLine(p)}. A Keyword Book entry is background the narrator should be reminded of whenever one of its keywords comes up (a place, a group, a rule, an object, a recurring event).
Existing entries (keywords only): ${have || 'none'}
From the recent turns and wiki below, suggest up to 3 NEW entries that would help the narrator stay consistent. Skip anything already covered.
Return JSON: {"suggest":[{"keys":["keyword","alias"],"body":"2-4 sentences of background","why":"one line"}]}

WIKI:
${wikiCompact(p)}

RECENT TURNS:
${turnsText(Math.max(0, total() - 16), total() - 1, 40000)}`);
    addKwIdeas(p, r?.suggest);
  },
  async continuity(p, { kw } = {}) {
    const from = Math.max(p.lastAudit || 0, total() - 16), to = total() - 1;
    const canon = [...arrU(p.canon).map((c) => c.text), ...P.story.keywords.filter((k) => k.always).map((k) => k.body)].join('\n');
    const r = await jj(p, 'continuity', `You are the continuity checker for ${storyLine(p)}. Compare the RECENT TURNS with the LOCKED CANON, the CHARACTERS, the PLAYER'S SHEET and the WIKI. The story moves on: canon records what was true when it was written, so a rank, possession, injury or relationship that changed later in the story is not a contradiction, and the sheet's plates, items and newer events win over an older fact. When you can't tell which is right, don't list it. List real contradictions only (a wrong name, rank, date, relationship, injury, item, who knows what, a fact that conflicts with canon). Ignore style.
Return JSON: {"issues":[{"msg":12,"problem":"what is wrong","fix":"what is actually true"}],"corrections":["short rule the narrator must follow from now on"]${kw ? ',"suggest":[{"keys":["keyword","alias"],"body":"2-4 sentences of background","why":"one line"}]' : ''}}
At most 5 corrections, only for issues that could happen again. Empty arrays when everything is consistent.
${kw ? `suggest = up to 3 NEW Keyword Book entries: background worth reminding the narrator of whenever a keyword comes up (a place, a group, a rule, an object, a recurring event). Skip anything these entries already cover: ${P.story.keywords.map((k) => arrU(k.keys).join('/')).join('; ') || 'none'}\n` : ''}
LOCKED CANON:
${canon || '(none)'}

PLAYER'S SHEET (current):
${sheetText(sheetFor('player')) || '(none)'}

CHARACTERS (how they look; this is correct):
${P.story.cast.filter((c) => c.appearance && hasMet(p, c)).map((c) => `${c.name}: ${c.appearance}`).join('\n') || '(none)'}

WIKI:
${wikiCompact(p)}

CURRENT STATE:
${statusLine(p.status || {})}

RECENT TURNS (message numbers in brackets):
${turnsText(from, to, 60000)}`);
    const c = p.continuity;
    addUnique(c.issues, arrU(r?.issues).filter((x) => x && x.problem).map((x) => ({ id: uid('ci'), msg: Number(x.msg) || null, problem: String(x.problem), fix: String(x.fix || ''), at: Date.now() })), (x) => norm(x.problem));
    c.issues = c.issues.slice(-30);
    addUnique(c.corrections, arrU(r?.corrections).map(String));
    c.corrections = c.corrections.slice(-5);
    if (kw) addKwIdeas(p, r?.suggest);
    p.lastAudit = to + 1;
  },
  async titles(p, { day, from, to }) {
    const r = await jj(p, 'titles', `Give a short, evocative title (at most 6 words) for this day of ${storyLine(p)}: ${day}.
Return JSON: {"title":"…"}

THE DAY:
${turnsText(from, to, 30000)}`);
    if (r?.title) wikiOf(p).titles[day] = String(r.title).slice(0, 60);
  },
  async reflection(p, { day, from, to, who, title }) {
    if (!who.length) return;
    const r = await jj(p, 'reflection', `The day ${day} has ended in ${storyLine(p)}. For each character below, write 1-2 private reflections they would carry forward: how they now feel about the player character and what from today they will remember. First person, from their own point of view, in their own voice. Only what they actually saw, heard or were told: for scenes they weren't in, they know nothing beyond what someone told them.
Characters: ${who.map((id) => { const c = P.story.cast.find((x) => x.id === id); return `${id} (${c?.name}; ${c?.personality?.slice(0, 120) || ''})`; }).join('; ')}
Return JSON: {"memories":[{"who":"cast_id","text":"I …","keys":["2-4 trigger words"],"importance":2}]${title ? ',"title":"a short, evocative title for this day, at most 6 words"' : ''}}

THE DAY:
${turnsText(from, to, 60000)}`);
    if (title && r?.title) wikiOf(p).titles[day] = String(r.title).slice(0, 60);
    await addMemories(p, r?.memories, 'reflection', to);
    p.lastReflectDay = day;
  },
  /* one request for everyone in the scene, and only when the scene changed since the last pick */
  async recall(p) {
    const recent = recentText('');
    P.recallPick = P.recallPick || {};
    const { spot } = splitCast('');
    const need = [];
    for (const c of spot) {
      if (pickFor(p, c)) continue;
      await bankOf(p, c.id);
      const cand = candidates(p, c, recent);
      if (cand.length > RECALL_MAX + 4) need.push({ c, list: cand.slice(0, 30) });
    }
    if (!need.length) return;
    const r = await jj(p, 'recall', `For each character below, pick the ${RECALL_MAX} memories they would most naturally have in mind right now, given the current scene.
Scene: ${recent.slice(-3000)}

${need.map(({ c, list }) => `${c.id} (${c.name}):\n${list.map((x) => `${x.m.id}: ${x.m.text}`).join('\n')}`).join('\n\n')}

Return JSON: {"picks":{"character_id":["memory id", "…"]}}`);
    for (const { c } of need) P.recallPick[c.id] = { ids: arrU(r?.picks?.[c.id]).map(String), at: lastNarIndex(), scene: sceneKey(p) };
  }
};

/* ---------- after every reply ---------- */
async function afterReplyJobs(prevDate) {
  const p = P.p; if (!p || p.settings.paused) return;
  wikiOf(p);
  const { spot } = splitCast('');
  await Promise.all(spot.map((c) => bankOf(p, c.id).catch(() => null)));   // memory banks ready for the next prompt
  p.sinceArch = (p.sinceArch || 0) + 1; p.sinceAudit = (p.sinceAudit || 0) + 1;
  if (p.sinceArch >= (p.settings.archivistEvery || 4)) { p.sinceArch = 0; enqueue('archivist', p); }
  if (p.sinceAudit >= (p.settings.auditEvery || 8)) { p.sinceAudit = 0; if (jobOn(p, 'continuity')) enqueue('continuity', p, { kw: jobOn(p, 'keywords') }); else enqueue('keywords', p); }   // both read the same turns: one request
  const day = p.status?.date;
  if (prevDate && day && prevDate !== day && p.lastReflectDay !== prevDate) {
    let from = -1, to = -1; const who = new Set();
    P.msgs.forEach((m, i) => { if (m.role === 'narrator' && m.st?.date === prevDate) { if (from < 0) from = P.base + i; to = P.base + i; for (const x of arrU(m.st.present)) { const c = findChar(typeof x === 'string' ? x : x.name); if (c) who.add(c.id); } } });
    if (from >= 0) {
      enqueue('archivist', p);                                   // capture the day's facts first
      const both = who.size && jobOn(p, 'reflection') && jobOn(p, 'titles');   // both read the whole day: one request
      if (!both) enqueue('titles', p, { day: prevDate, from: Math.max(0, from - 1), to });
      enqueue('reflection', p, { day: prevDate, from: Math.max(0, from - 1), to, who: [...who], title: both });
    }
  }
  if (jobOn(p, 'recall')) enqueue('recall', p);
}

/* ---------- Wiki panel ---------- */
/* the Wiki is a full page now: see wikiui.js */
function refreshWikiPanel() { if (route === 'wiki' && typeof renderWiki === 'function') renderWiki(); }

/* ---------- one character's memory bank ---------- */
async function openBank(cid) {
  const p = P.p, c = P.story.cast.find((x) => x.id === cid);
  const b = await bankOf(p, cid);
  const w = sheetModal(`${c?.name || cid} · Memories`, '', null);
  const body = $('.mbody', w);
  const stars = (n) => '★'.repeat(n || 1) + '☆'.repeat(3 - (n || 1));
  const draw = () => {
    const rows = b.play.slice().reverse();
    body.innerHTML = `<p class="muted small" style="margin-top:0">What ${esc(c?.short || 'this character')} remembers, in their own words. The narrator brings up to ${RECALL_MAX} of these into a scene when their keywords come up or they matter most.</p>
      ${b.start.length ? `<details><summary class="small faint">From the story setup (${b.start.length})</summary><ul class="wl">${b.start.map((m) => `<li>${esc(m.text)}</li>`).join('')}</ul></details>` : ''}
      <div class="list" style="margin-top:10px">${rows.length ? rows.map((m) => `<div class="item"><div class="row"><span class="stars" title="Importance">${stars(m.importance)}</span><span class="faint small grow">${m.from === 'reflection' ? 'Reflection' : 'Played'}${m.day ? ' · ' + esc(m.day) : ''}</span></div>
        <p class="small" style="margin:6px 0">${esc(m.text)}</p>${m.keys?.length ? `<div class="faint small">Keys: ${esc(m.keys.join(', '))}</div>` : ''}
        <div class="row end"><button class="btn ghost sm" data-bm="edit" data-id="${m.id}">Edit</button><button class="btn ghost sm" data-bm="imp" data-id="${m.id}">Importance</button><button class="btn ghost sm" data-bm="rm" data-id="${m.id}">Remove</button></div></div>`).join('') : '<p class="faint small">No memories from play yet.</p>'}</div>
      <button class="btn ghost sm" data-bm="add" style="margin-top:10px">${ICON.plus} Add a memory</button>`;
  };
  draw();
  body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-bm]'); if (!t) return;
    const m = b.play.find((x) => x.id === t.dataset.id);
    if (t.dataset.bm === 'rm') b.play.splice(b.play.indexOf(m), 1);
    if (t.dataset.bm === 'imp') m.importance = (m.importance % 3) + 1;
    if (t.dataset.bm === 'edit') { const v = await promptDlg('Edit memory', m.text, true); if (v == null || !v.trim()) return; m.text = v.trim(); }
    if (t.dataset.bm === 'add') { const v = await promptDlg('Add a memory', '', true, `Write it from ${c?.short || 'their'} point of view.`); if (!v || !v.trim()) return; b.play.push({ id: uid('m'), text: v.trim(), keys: [], importance: 2, from: 'play', msg: total() - 1, day: p.status?.date || '', at: Date.now() }); }
    await saveBank(p, cid); draw();
  });
}
