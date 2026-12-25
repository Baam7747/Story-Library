'use strict';
/* =========================================================
   DATA FORMATS (locked in step 1; FORMAT bumps only with a converter)

   Storage keys (all under the user's private area):
     idx                       library index: story cards and playthrough cards
     st-<storyId>              story setup (one file per story)
     sm-<storyId>-<charId>     a character's starting memories
     pm-<playId>               playthrough meta (state, settings, summaries)
     pb-<playId>-<n>           messages n*20 .. n*20+19 of a playthrough
     cm-<playId>-<charId>      a character's memories made during play
     cx-<playId>               narrator context snapshots (last few replies)
     rp-<playId>               restore point list for a playthrough
     prefs                     app-wide preferences
     diag-boot / diag-err      startup check and error log
   No story data ever lives in the app's code.
   ========================================================= */
const FORMAT = 1;
const BLOCK = 20; // messages per stored block = messages per chapter

const MODELS = [
  { id: 'default', label: 'Default narrator', desc: 'from Settings' }
];
/* filled from the Gemini models your key can use (Settings → Gemini) */
function setModels(list) {
  MODELS.length = 1;
  for (const m of list || []) MODELS.push({ id: m.id, label: m.label, desc: m.desc || '' });
  if (typeof PROVIDERS === 'undefined') return;
  /* OpenRouter and AnonRouter list hundreds, so the short menus show only the ones picked before */
  const seen = PLATFORM.cfg().picked || [];
  for (const m of PROVIDERS.models()) if (!/router$/.test(m.p) || seen.includes(m.id)) MODELS.push({ id: m.id, label: m.label, desc: m.group });
}
/* default models for background jobs (each can be changed per playthrough) */
const JOB_MODELS = {
  chapter: 'job', arc: 'job', saga: 'job', continuity: 'job', reflection: 'job',
  archivist: 'job', keywords: 'job', titles: 'job', recall: 'job'
};

/* ---------- story ---------- */
function newStory() {
  return {
    format: FORMAT, id: uid('s'), rev: 1,
    title: 'Untitled story', tagline: '', cover: '', tags: [],
    plot: '', guideline: '', reminder: '', direction: '',
    styleSamples: [],                 // up to 3 strings
    personas: [],                     // [{id, name, desc, sheet}]
    cast: [],                         // [castMember]
    keywords: [],                     // [{id, keys:[..], body, always}]
    locations: [],                    // [{id, name, keys:[..], image: assetId, desc}] places with a picture
    openings: [],                     // [{id, title, text, status}]
    statDefs: [],                     // [statDef]; empty = stats off
    relDefs: [],                      // [statDef] tracked per character toward the player; empty = plain number + blurb
    relDefault: { min: 0, max: 100, start: 20, levels: [] },
    sheetSections: [],                // custom section names offered on sheets, e.g. "Special Traits"
    currency: { name: '', symbol: '', start: 0, note: '' }, // money on sheets; off while name and symbol are empty
    infoTemplate: '',                 // OOC-style INFO box under the latest reply (empty = none)
    createdAt: Date.now(), updatedAt: Date.now()
  };
}
function newCastMember(name = 'New character') {
  return {
    id: slug(name) + '_' + Math.random().toString(36).slice(2, 5),
    name, short: String(name).split(' ')[0], role: '', appearance: '', personality: '', speech: '',
    background: '', secret: '', portraits: {},   // {mood: assetId}
    rel: null, relBlurb: '',                      // starting relationship (null = story default)
    sheet: newSheet()
  };
}
/* a stat definition, shared by player stats and relationship stats */
function newStatDef(name = 'Stat') {
  return { id: slug(name), name, icon: '', min: 0, max: 100, start: 10, unit: '', desc: '', step: 0, levels: [] }; // levels: [{at, name, prompt}] up to 4; step: biggest change per scene (0 = default 5)
}
/* character sheet (player and cast use the same shape) */
function newSheet() {
  return { stats: {}, skills: [], items: [], custom: [] };
  // stats:  {statId: {base, mod}}            effective = base + mod
  // skills: [{name, desc}]
  // items:  [{name, desc, qty}]
  // custom: [{title, text}]
  // money:  number (only used when the story has a currency)
}
function newMemory(text, importance = 2, from = 'start') {
  return { id: uid('m'), text, keys: [], importance, from, at: Date.now() }; // importance 1-3; from: start | play | reflection
}

/* ---------- playthrough ---------- */
function newPlay(story, opening, name) {
  return {
    format: FORMAT, id: uid('p'), storyId: story.id, storyRev: story.rev,
    name: name || (story.title + ' run'), createdAt: Date.now(), updatedAt: Date.now(),
    msgCount: 0, branchOf: null, personaId: story.personas[0]?.id || null,
    settings: {
      model: 'default', length: 'medium', continueMayAct: false,
      guidance: '', standingRule: '', contextLimit: 60000,
      detail: 'balanced', autoSummarize: true, arcSize: 10,
      jobs: { ...JOB_MODELS }, archivistEvery: 4, auditEvery: 8, paused: false
    },
    status: opening?.status ? clone(opening.status) : {},
    rels: {},          // {charId: {value, blurb}} (or {charId: {statId: value}} when relDefs exist) - rebuilt from messages
    sheets: {},        // {'player' | charId: sheet} - rebuilt from messages
    canon: [],         // [{id, text, from: msgIndex|null}]
    wiki: { chars: {}, side: [], places: [], log: [], menu: [], titles: {} },
    memory: { chapters: [], arcs: [], saga: null },
    // chapter: {id, from, to, title, text, detail, enabled, stale, arc}
    // arc:     {id, chapters:[ids], title, text, enabled, stale}
    // saga:    {text, arcs:[ids], at}
    goals: [],         // [{id, text, done, src: 'you'|'story', at, doneAt}]
    continuity: null, lastArchivist: 0, lastAudit: 0, lastReflectDay: '',
    choices: []
  };
}

/* ---------- message record ----------
   {role, text, at, model?, edited?, partial?, choices?, st?, d?}
   role: player | narrator | ooc | ooc-reply
   st:   status after this message (narrator)
   d:    changes this message made, replayed to rebuild state:
     rel:    [{id, delta, blurb, why}]            or with relDefs: [{id, stat, delta, why}]
     stats:  [{who, stat, delta, mod?, why}]      who = 'player' | charId
     skills: [{who, op, name, desc}]              op = add | update | remove
     items:  [{who, op, name, desc, qty}]
     custom: [{who, op, title, text}]
     canon:  [{op, text}]                         op = add | remove
     mem:    [{who, text, importance}]            character memories formed
*/
function newMsg(role, text, extra = {}) { return { role, text, at: Date.now(), ...extra }; }

/* ---------- index card helpers ---------- */
function storyCard(s) { return { id: s.id, title: s.title, tagline: s.tagline, cover: s.cover, tags: s.tags || [], updatedAt: Date.now() }; }
function playCard(p) { return { id: p.id, storyId: p.storyId, name: p.name, msgCount: p.msgCount, where: p.status?.location || '', updatedAt: Date.now(), ...(p.importedFrom?.key ? { importKey: p.importedFrom.key } : {}) }; }

/* ---------- upgrade older or partial files to the current shape ---------- */
function normalizeStory(s) {
  const d = newStory();
  const out = { ...d, ...s };
  for (const k of ['tags', 'styleSamples', 'personas', 'cast', 'keywords', 'locations', 'openings', 'statDefs', 'relDefs', 'sheetSections']) if (!Array.isArray(out[k])) out[k] = [];
  out.relDefault = { ...d.relDefault, ...(s.relDefault || {}) };
  out.currency = { ...d.currency, ...(s.currency || {}) };
  out.cast = out.cast.map((c) => ({ ...newCastMember(c.name || 'Character'), ...c, sheet: { ...newSheet(), ...(c.sheet || {}) } }));
  out.format = FORMAT;
  return out;
}
function normalizePlay(p) {
  const d = newPlay({ id: p.storyId, rev: 1, title: '', personas: [] });
  const out = { ...d, ...p };
  out.settings = { ...d.settings, ...(p.settings || {}), jobs: { ...JOB_MODELS, ...((p.settings || {}).jobs || {}) } };
  if (Number(out.settings.contextLimit) === 150000) out.settings.contextLimit = 60000;   // undo a short-lived 150k default
  out.wiki = { ...d.wiki, ...(p.wiki || {}) };
  out.memory = { ...d.memory, ...(p.memory || {}) };
  out.format = FORMAT;
  return out;
}
