'use strict';
/* =========================================================
   STEP 10: bring a playthrough over from the old Hunter Academy artifact
   The old app sends its whole save as a file; this turns it into a playthrough
   of the "Hunter Academy" story already in the library.
   ========================================================= */
const LEGACY_STORY = 's_hunteracademy';
const LIKE = /💗|❤|💕|💖|💘|💞|😍|🥰|😘|💓/u, WARM = /😊|🙂|🤝|😄|😁|☺|😌|🫶|👍|😆|🤗/u, COLD = /😤|😠|😒|🙄|😡|💢|😑|😾|👿/u;
const STATUS_FIELDS = ['date', 'weekday', 'time', 'location', 'event', 'schedule', 'present'];
const pick = (o, ks) => { const r = {}; for (const k of ks) if (o && o[k] !== undefined) r[k] = o[k]; return r; };
const asList = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const textOf = (x) => (typeof x === 'string' ? x : x && (x.text || x.desc || x.note || x.summary || x.title || x.name) ? String(x.text || x.desc || x.note || x.summary || [x.title, x.name].filter(Boolean).join(': ')) : '');

/* old emoji + "Opinion of Jim" (0-4) + tags -> a number on the 0-100 scale and a short line */
function relFromOld(emoji, knows, tags) {
  const e = String(emoji || '');
  let v = 20 + (Number(knows) || 0) * 8;
  if (LIKE.test(e)) v += 30; else if (WARM.test(e)) v += 12;
  if (COLD.test(e)) v -= 12;
  v = clamp(Math.round(v), 0, 100);
  const blurb = [e.trim(), (Array.isArray(tags) ? tags : []).slice(0, 3).join(', ')].filter(Boolean).join(' ').slice(0, 160);
  return { value: v, blurb };
}

function convertLegacy(save, story) {
  if (!save || !save.run || !Array.isArray(save.run.turns)) throw new Error("That file isn't a Hunter Academy save.");
  const turns = save.run.turns.slice().sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const msgs = [];
  for (const t of turns) {
    const text = String(t.text || '');
    if (!text.trim()) continue;
    const ooc = t.kind === 'ooc' || /^\/?ooc/i.test(t.mode || '');
    if (t.type === 'player') { msgs.push(newMsg(ooc ? 'ooc' : 'player', ooc ? text.replace(/^\/ooc\s*/i, '') : text, { at: t.at || 0, seq: t.seq })); continue; }
    const m = newMsg(ooc ? 'ooc-reply' : 'narrator', text, { at: t.at || 0, seq: t.seq, turn: t.turn });
    if (t.status) m.st = pick(t.status, STATUS_FIELDS);
    if (Array.isArray(t.choices)) m.choices = t.choices.slice(0, 4);
    msgs.push(m);
  }
  if (!msgs.length) throw new Error('The save has no story messages.');
  // the newest status: run.status if present, else the last narrator status
  const lastSt = [...msgs].reverse().find((m) => m.st)?.st || {};
  const runSt = save.run.status || {};
  const status = { ...lastSt, ...pick(runSt, STATUS_FIELDS) };
  const lastNar = [...msgs].reverse().find((m) => m.role === 'narrator');
  if (lastNar) { lastNar.st = clone(status); lastNar.choices = lastNar.choices || asList(save.run.suggestedReplies).map(String).slice(0, 3); }

  const p = newPlay(story, null, 'Hunter Academy · from the old app');
  p.settings.model = 'claude-opus-5-5';
  p.status = status;
  p.choices = lastNar?.choices || [];
  p.msgCount = msgs.length;
  p.lastArchivist = msgs.length; p.lastAudit = msgs.length; p.lastReflectDay = status.date || '';
  p.importedFrom = { app: 'hunter-academy-artifact', at: Date.now(), turns: turns.length };

  // relationships: newest status list, then character fields from newer saves
  const relList = asList(runSt.relationships).length ? asList(runSt.relationships)
    : asList([...turns].reverse().find((t) => t.status && asList(t.status.relationships).length)?.status.relationships);
  const oldChars = asList(save.story?.characters);
  const castById = new Map(story.cast.map((c) => [c.id, c]));
  const find = (k) => castById.get(k) || story.cast.find((c) => c.name.toLowerCase() === String(k || '').toLowerCase() || c.name.split(' ')[0].toLowerCase() === String(k || '').toLowerCase());
  for (const oc of oldChars) {
    const c = find(oc.id) || find(oc.name); if (!c) continue;
    const fromStatus = relList.find((r) => find(r.id || r.name) === c);
    if (oc.met === null && !fromStatus) continue;
    const emoji = fromStatus?.emoji || oc.rel || '';
    if (!emoji && oc.knows == null && !fromStatus) continue;
    const r = relFromOld(emoji, oc.knows, fromStatus?.tags || oc.tags);
    p.rels[c.id] = { value: r.value, blurb: r.blurb, log: asList(oc.timeline).slice(-10).map((x) => ({ at: null, delta: 0, why: `${x.rel || ''} ${x.note || ''}`.trim() })) };
  }
  for (const r of relList) {
    const c = find(r.id || r.name); if (!c || p.rels[c.id]) continue;
    const v = relFromOld(r.emoji, null, r.tags); p.rels[c.id] = { value: v.value, blurb: v.blurb, log: [] };
  }

  // wiki: what Jim knows, narrator notes, places, menu, log
  const w = p.wiki;
  for (const oc of oldChars) {
    const c = find(oc.id) || find(oc.name); if (!c) continue;
    const known = [...asList(oc.known).map(textOf), ...asList(oc.moments).map(textOf)].filter(Boolean);
    const hidden = asList(oc.hidden).map(textOf).filter(Boolean);
    if (known.length || hidden.length) w.chars[c.id] = { known: known.slice(-40), hidden: hidden.slice(-30) };
  }
  const ow = save.wiki || {};
  w.places = asList(ow.places).map((x) => (typeof x === 'string' ? { name: x, desc: '' } : { name: String(x.name || x.title || ''), desc: String(x.desc || x.text || x.summary || '') })).filter((x) => x.name);
  w.side = asList(ow.orgs).map((x) => (typeof x === 'string' ? { name: x, desc: '' } : { name: String(x.name || x.title || ''), desc: String(x.desc || x.text || x.summary || '') })).filter((x) => x.name);
  w.menu = asList(ow.menu).map((x) => ({ day: x.date || x.day || '', text: textOf(x) })).filter((x) => x.text).slice(-100);
  w.log = asList(ow.log).map((x) => ({ day: x.date || x.day || '', text: textOf(x) })).filter((x) => x.text).slice(-200);

  // canon: the playthrough's own canon and active continuity corrections
  const runCanon = [...asList(save.runCanon), ...asList(save.run.canon)].map(textOf).filter(Boolean);
  p.canon = runCanon.map((t) => ({ id: uid('c'), text: t, from: null }));
  const corr = asList(save.continuity?.corrections).map(textOf).filter(Boolean).slice(-5);
  p.continuity = { issues: [], corrections: corr };

  // Jim's named techniques become skills on his sheet
  const me = story.personas[0];
  const sheet = clone(me?.sheet || newSheet());
  sheet.skills = sheet.skills || [];
  for (const t of asList(save.run.jimTechniques || save.wiki?.jimTechniques)) {
    if (t && t.name && !sheet.skills.some((s) => s.name === t.name)) sheet.skills.push({ name: String(t.name), desc: String(t.desc || '') });
  }
  p.sheets = { player: sheet };
  return { p, msgs };
}

async function importLegacySave(save, onProgress) {
  const story = await Lib.loadStory(LEGACY_STORY);
  if (!story) throw new Error('Import the Hunter Academy story first.');
  const { p, msgs } = convertLegacy(save, story);
  const nb = Math.ceil(msgs.length / BLOCK);
  for (let n = 0; n < nb; n++) { onProgress && onProgress(n + 1, nb); await putBlock(p.id, n, msgs.slice(n * BLOCK, n * BLOCK + BLOCK)); }
  await putPlay(p);
  Lib.index.plays.unshift(playCard(p));
  await Lib.saveIndex();
  return p;
}
