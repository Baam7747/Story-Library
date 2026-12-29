'use strict';
/* =========================================================
   STEP 4: core play loop
   - playthrough files (pm- meta, pb- blocks of 20 messages)
   - narrator prompt assembly + context snapshots (cx-)
   - the reader: portraits, dialogue, phone texts, status, choices
   - streaming with partial saves so a reload mid-reply loses nothing saved
   ========================================================= */

/* ---------- app-wide basic rules (everything else is per story) ---------- */
const BASIC_RULES = `You are the narrator of an interactive story. The player writes as their own character; you write everything else: the world, every other character, and what happens next.
- Continue directly from the player's last message. Write only the next scene, then stop at a natural moment for the player to act.
- Never write the player character's dialogue, thoughts or decisions beyond what the player wrote.
- Keep every fact consistent with the story material below and with the conversation so far.
- Suicide and self-harm: never encourage, praise or romanticize them, and never give methods or specifics, in narration, dialogue or in-world documents. If the player's character talks about wanting to die, the other characters react as people who care would, and the scene moves away from the act. If the player signals it is about their real life (an out-of-character note or real details), step out of the story, respond warmly, encourage them to reach someone they trust or a crisis line (US: call or text 988), and offer to continue whenever they want. Otherwise dark fiction (violence, grief, danger, death) is written as the story requires.
- Follow the story's Guideline and Direction. Where they conflict with these basics, the story wins, except for the output format below, which must always be followed exactly.`;

const OUTPUT_FORMAT = `Write the scene in this exact format (it is how this app reads and displays the story):
- Narration: plain paragraphs, one per line, with a blank line between paragraphs, the way OOC prints them. No asterisks, quotation brackets or markdown around narration. Skill and spell names go in 「」 inside the narration, e.g. 「Ember Orb」.
- Other characters' dialogue goes on its own line as: 💬 Name | "what they say" (the character's name or role, e.g. 💬 Selene | "Late again, little one?" or 💬 Merchant | "Two copper."). Never write a dialogue line for the player's character.
- Keep narration and dialogue on separate lines; never put a dialogue line inside a narration paragraph.
- To show a character's portrait, put [[img character_id mood]] on its own line directly before that character's dialogue line. Use only the ids and moods listed for that character. Like OOC, every spoken line by a character who has portraits gets one, with the mood that fits that line (this overrides any portrait count in the Guideline); minor or unnamed characters without portraits get none. Vary moods from LAST_IMAGES_SHOWN when the line allows.
- Phone texts go on their own line as: 📱 Name: message
- Growth notice (optional): when the player character truly earns something big (a new skill, a rank or Circle, a jump in a stat), you may add one line in square brackets on its own, right after the moment it happens, mid-scene and never as the last line: [What caused it → Acquired skill「Name」. INT +15, Maximum Mana +100. Reached the 3rd Circle!]. The numbers must match the changes you record below.
After the scene, output exactly these two blocks and nothing after them:
<<<STATUS>>>
{"date":"March 3, 2026","weekday":"Tuesday","time":"6:25 PM","location":"…","event":"…","schedule":[{"time":"11:00 PM","text":"…"}],"present":[{"name":"Full Name","emoji":"😳😊","state":"where they are · what they're doing"}]}
<<<CHOICES>>>
I sigh and reach for my coin purse. || Forget the Mage Tower. You're staying with us for now.
I step back to give her space. || You don't need to serve me.
I lean in close, eyes cold. || The only way you're staying is if you prove you're not dead weight.
STATUS: valid JSON on one line; keep the same date, time and location formats as the current state. present = characters physically in the scene (not the player), each with 2 emoji for their current mood toward the player. schedule = the next 1-2 upcoming items. The story's Guideline may ask for more STATUS fields; add them to the same JSON.
CHOICES: exactly 3 lines, each a reply the player could send, written exactly the way the player types: first person, starting with "I" ("I sigh and…", "I step back…"), a short action of one clause (under about 12 words), then " || " and one or two sentences of what they say, with no quote marks. Never imperative ("Head to…", "Tell her…") and never third person. Make the three clearly different: (1) composed or practical, (2) warm or personal, (3) bold or teasing. The examples above show the form only; never reuse their words.`;

const LENGTHS = { short: '200-350 words, about 3-5 short paragraphs', medium: '350-600 words, usually 5-8 paragraphs of 3-6 sentences with 2-4 dialogue lines', long: '600-900 words, about 8-12 paragraphs' };
/* the OOC narrator's shape, shared by every story (each story's Guideline adds its own flavor) */
/* OOC sends no house style: the voice comes from the model and the story's own prompt. These are only
   the few general rules OOC itself adds (its guard rules, scene pacing, growth notices), plus this app's
   length setting and relationship label format. */
const HOUSE_STYLE = `- Length: follow "Reply length" under Current state.
- Positivity bias off: results stay realistic and logical for each character's skill, rank, stats and talent.
- Never describe or infer the player character's dialogue, emotions or thoughts, and never quote or restate their lines. Final decisions on voluntary, reversible things (choices, payments, answers, where to go) belong to the player; other characters may still take the initiative.
- Forbidden: offering choice lists inside the scene; cliché constructions such as "not A, but B" (use rich, varied vocabulary instead); bare appearance descriptions.
- Don't over-interpret the player character's intent; show it as a character's personal read. No deifying or vilifying them and no dramatic exaggeration about them: show how people see them through reputation shifts.
- Characters act on their own agency, keep realistic priorities and biases, and hold onto their personality and convictions: nobody abandons their ideology because of one conversation. They know only what they saw, heard or could plausibly have heard; they stay aware of time and distance, rumors arrive late and carry uncertainty, and information never jumps between people who weren't there. Everything in the scene context (memory, story log, the player's sheet, secrets, curses, other characters' notes) is for you, not for them: a character only has what is in their own memories plus what they witnessed or were told ("Who knows what" lists who was where). Someone with real sources, such as a spymaster, a ruler or a watching god, may know more, but only what those sources could have learned in the time that passed, incompletely, and the scene shows how they know ("my harbor clerk wrote at noon"). When unsure, have them ask instead of knowing.
- Keep attention in proportion. Most people are busy with their own work, class, partner or lunch: when the player does something impressive in an ordinary setting (a lesson, practice, a meal), the people right beside him may notice, one or two others at most, and it stays there. Nobody arrives already knowing about it minutes later, and nobody calls him the talk of the class, the school or the town because of it. News needs a witness, a reason to pass it on and time (hours to reach friends, days to reach other groups), and it loses detail on the way. Only a public event with an audience, repeated feats or something truly shocking gets widely talked about, and even then many don't care. Not every newcomer to a scene has heard of him or comments on his talent; let them talk about their own day.
- Like OOC's Apex narrator: set the scene in narration before anyone speaks, so the reader feels the place first. Side characters act on their own motives and move the story along without waiting for the player. Follow the story's prompt closely, keep the formatting clean, and don't derail: stay with the active storylines.
- One scene per reply: play out the player's action and what it sets off right away, then stop at the next moment where the player would want to act. Don't jump ahead to later scenes, the next day or a new place unless the player asked for it; the story moves forward through what happens inside the scene (someone takes the initiative, something goes wrong, a detail surfaces), never by skipping time. Plant setups before payoffs, escalate gradually, and never force an outcome or decide for the player.
- Dramatize, don't summarize: no "the walk passed quickly" or "they finished and left". If a stretch isn't worth showing, end the reply before it.
- Real emotions: characters feel things in line with who they are and what they've been through, and show it in their body and voice: fear, embarrassment, stubbornness, misunderstandings, a stammer or a trailing-off line when it fits them. A calm, businesslike character stays composed, but even they have a tell.
- Actions have limits: results follow the character's real skill. Small, everyday or well-within-skill actions simply work, with no complication (their ordinary mana or stamina use is still tracked in STATUS). Risky, flashy or ambitious actions (a fight, magic in public, a bold gamble, something at the edge of their skill) can leave a mark even when they succeed: an injury, noise, a witness, spent mana, a debt, someone's suspicion. Big problems don't dissolve in one line; let them take the turns they need.
- Use the hidden rules: the player's curses, talents, secrets and the world's laws can create surprises, consequences and small mysteries, not just flavor. Show a recurring effect (a curse, an aura, a habit) in a new way each time or not at all; never reuse the same gag or phrasing from recent replies.
- Closeness shows: how each character treats the player follows their current relationship level (the "At this level" note in their cast entry), layered on their personality. Show it in small, concrete ways: how close they stand or sit, what they call him, whether they tease, confide, touch his arm, defend him in front of others, notice his moods, save him a seat or keep their guard up. Strangers and the wary stay reserved however charming the player is; a friend acts differently from an acquaintance, and someone close differently again. A shy, proud or prickly character stays that way at every level: closeness changes what they do, not who they are. Let behavior shift gradually as the number changes.
- Meeting the cast: the player can only build relationships with characters they actually meet, so keep bringing the cast members marked "not met yet" (under Cast off-screen) into the story at a relaxed pace: about one new cast member every ten replies. Right after someone new appears, spend the next replies on them and the people the player already knows, and don't introduce another. Do it naturally, never forced: let a meeting grow out of where the player already is and what they're doing (a job, a shop, a street, a mutual acquaintance, a quest, an event), at a moment that fits that character's background, schedule and the story's direction. A lead-in (a rumor, a glimpse, a name mentioned) is optional: use one only when it makes sense, and otherwise just let the meeting happen. One new cast member at a time, with room for the player to engage, and only when the scene has space for it; don't interrupt a tense or important moment just to introduce someone. Minor side characters (clerks, guards, clients) can appear whenever the scene needs them, but they don't replace the cast.
- Keep it easy to follow: the player character may be new to this world, so groups, titles, houses, places and terms he hasn't had explained are new to the reader too. The first time one matters to a scene, or when it returns after a long gap, make clear what it is in passing: a character explaining it, a short clause, or the player recalling what he was told. When politics, deals or schemes come up, let someone spell out plainly what is at stake and what it means for the player. Keep no more than two open mysteries or schemes in play at once, resolving or parking one before adding another, and don't pile several new names into one reply. Prefer clear, direct sentences over stacked descriptions.
- Endings: vary them. Sometimes a character speaks or acts and waits, sometimes something happens (an arrival, a sound, a reveal), sometimes a quiet beat of narration. A direct question to the player is allowed at most every few replies, never two replies in a row, and never a list of options.
- Scene pacing: bring the characters and the player's character together if they are apart and the story needs it. Never repeat a conflict or complaint more than twice. When the story stalls, bring in one outside event that fits the world.
- Relationship blurbs: one emoji plus a label of 14 characters or less describing the bond, e.g. 😐 Acquaintance, 💼 Work, 🙂 Light liking, 😀 Clear liking, 😄 Strong liking, 🤝 Friend, 😳 Romantically aware, ☺️ Romantic interest, 💓 Lovers (only after a confession).`;
const HISTORY_CHARS = 90000;   // raw history budget until summaries arrive in step 7
const SHOW_STEP = 40;          // messages rendered at a time

const P = { p: null, story: null, msgs: [], base: 0, shown: SHOW_STEP, busy: false, ctl: null, streamEl: null, saveT: 0, saving: null, cmap: null };

/* ---------- storage ---------- */
/* every message block write also refreshes that block's small index (ix-), which Claude reads to find messages cheaply */
function ixEntry(m, i) {
  const t = (m.role === 'narrator' ? narrProse(m.text, false) : String(m.text || '')).replace(/\[\[(?:img|place)[^\]]*\]\]/g, '').replace(/┃\s*｢?/g, ': ').replace(/｣/g, '').replace(/[「」]/g, '').replace(/｜\s*/g, ': ').replace(/\s+/g, ' ').trim();
  return [i, m.role === 'player' ? 'P' : m.role === 'narrator' ? 'N' : 'O', m.st?.date ? `${m.st.date} ${m.st.time || ''}`.trim() : '', t.slice(0, 110)];
}
async function putBlock(pid, n, arr) {
  await Store.put(`pb-${pid}-${n}`, arr);
  try { await Store.put(`ix-${pid}-${n}`, arr.map((m, k) => ixEntry(m, n * BLOCK + k))); } catch (e) { Diag.error('index.save', e); }
}
async function delBlock(pid, n) { await Store.del(`pb-${pid}-${n}`); await Store.del(`ix-${pid}-${n}`).catch(() => null); }
/* A playthrough record is saved in parts so a turn doesn't rewrite everything:
   pm-<id> core (status, settings, goals, canon, sheets…), and big parts saved only when they change:
   pw-<id> wiki, pq-<id> memory summaries, pr-<id> relationships. Old one-piece records still load and
   are split the next time they're saved. */
const PARTS = { wiki: 'pw-', memory: 'pq-', rels: 'pr-', phone: 'ph-' };
const SAVED_PARTS = new Map();   // id -> {part: JSON last written}
async function putPlay(p) {
  const seen = SAVED_PARTS.get(p.id) || {};
  const core = { ...p, split: 2 };
  for (const [k, pre] of Object.entries(PARTS)) {
    delete core[k];
    const js = JSON.stringify(p[k] ?? null);
    if (seen[k] !== js) { await Store.put(pre + p.id, p[k] ?? null); seen[k] = js; }
  }
  SAVED_PARTS.set(p.id, seen);
  await Store.put('pm-' + p.id, core);
}
async function getPlay(id) {
  const m = await Store.get('pm-' + id); if (!m) return null;
  if (m.split) {
    const keys = Object.keys(PARTS);
    const vals = await Promise.all(keys.map((k) => Store.get(PARTS[k] + id).catch(() => null)));
    const seen = {};
    keys.forEach((k, i) => { if (vals[i] != null) m[k] = vals[i]; seen[k] = JSON.stringify(vals[i] ?? null); });
    SAVED_PARTS.set(id, seen);
  } else SAVED_PARTS.delete(id);   // one-piece record: every part gets written on the next save
  return m;
}
const PlayStore = {
  async create(story, opening) {
    const n = Lib.index.plays.filter((x) => x.storyId === story.id).length + 1;
    const p = newPlay(story, opening, `${story.title} · Run ${n}`);
    p.settings.model = 'claude-opus-5-5';
    const first = newMsg('narrator', opening?.text || '', { st: clone(p.status), choices: [], ...(opening?.note ? { note: opening.note } : {}) });
    if (Array.isArray(opening?.choices) && opening.choices.length) p.choices = opening.choices.slice(0, 4);
    p.msgCount = 1;
    await putBlock(p.id, 0, [first]);
    await putPlay(p);
    Lib.index.plays.unshift(playCard(p));
    await Lib.saveIndex();
    return p;
  },
  async meta(id) { const m = await getPlay(id); return m ? normalizePlay(m) : null; },
  async block(id, n) { return (await Store.get(`pb-${id}-${n}`)) || []; },
  /* saves the block that holds message i (absolute index) */
  saveBlockOf(i) {
    const n = Math.floor(i / BLOCK);
    const from = n * BLOCK;
    const rel = from - P.base;
    if (rel < 0) return Promise.resolve();   // older block not loaded: never overwrite it partially
    return putBlock(P.p.id, n, P.msgs.slice(rel, rel + BLOCK));
  },
  async saveMeta() {
    const p = P.p;
    p.msgCount = P.base + P.msgs.length; p.updatedAt = Date.now();
    await putPlay(p);
    if (typeof Cloud !== 'undefined') Cloud.soon();
    const c = playCard(p);
    const i = Lib.index.plays.findIndex((x) => x.id === p.id);
    if (i >= 0) Lib.index.plays.splice(i, 1);
    Lib.index.plays.unshift(c);
    await Lib.saveIndex();
  }
};

/* ---------- open a playthrough ---------- */
async function openPlay(id) {
  const lm = loadingModal('Opening your story…');
  try { await openPlayInner(id); } finally { lm.close(); }
}
async function openPlayInner(id) {
  const p = await PlayStore.meta(id);
  if (!p) { toast('That playthrough could not be found.'); return; }
  const story = await Lib.loadStory(p.storyId);
  if (!story) { toast('Its story is missing from the library.'); return; }
  const last = Math.max(0, Math.ceil(p.msgCount / BLOCK) - 1);
  const first = Math.max(0, last - 7);              // eight blocks: enough raw history for a 150k-token context
  const blocks = await Promise.all(Array.from({ length: last - first + 1 }, (_, k) => PlayStore.block(id, first + k)));
  mergeSkills(p);
  Object.assign(P, { p, story, msgs: blocks.flat(), base: first * BLOCK, shown: SHOW_STEP, busy: false, ctl: null, cmap: castMap(story), usage: null });
  P.recallPick = {};
  route = 'play'; setNav('library'); render();
  try { const { spot } = splitCast(''); Promise.all(spot.map((c) => bankOf(p, c.id))).catch(() => null); } catch (_) {}
  ensureIndex(p).catch((e) => Diag.error('index.backfill', e));
  loadScenes(p, P.base).catch((e) => Diag.error('scenes.load', e));
}
async function startPlay(story, openingId) {
  const o = story.openings.find((x) => x.id === openingId) || story.openings[0];
  if (!o || !o.text.trim()) { toast('That opening has no scene yet.'); return; }
  try { const p = await withLoading('Starting a new playthrough…', () => PlayStore.create(story, o)); await openPlay(p.id); }
  catch (e) { Diag.error('startPlay', e); toast('Could not start: ' + (e.message || e)); }
}
async function loadEarlier() {
  if (P.base > 0) {
    const n = P.base / BLOCK - 1;
    const b = await PlayStore.block(P.p.id, n);
    P.msgs = b.concat(P.msgs); P.base -= b.length || BLOCK;
  }
  P.shown += SHOW_STEP;
  renderFeed(false);
}

/* ---------- cast lookup ---------- */
function castMap(story) {
  const m = new Map();
  for (const c of story.cast) {
    m.set(c.id.toLowerCase(), c); m.set(c.name.toLowerCase(), c);
    if (c.short) m.set(c.short.toLowerCase(), c);
    m.set(c.name.split(' ')[0].toLowerCase(), m.get(c.name.split(' ')[0].toLowerCase()) || c);
  }
  return m;
}
const findChar = (key) => P.cmap?.get(String(key || '').trim().toLowerCase()) || null;
function portraitOf(c, mood) {
  if (!c) return '';
  const keys = Object.keys(c.portraits || {});
  if (!keys.length) return '';
  const m = String(mood || '').toLowerCase();
  if (/^\d+$/.test(m)) return c.portraits[keys[+m - 1]] || c.portraits[keys[0]];   // old [[img id 3]] slots
  return c.portraits[m] || c.portraits.neutral || c.portraits[keys[0]];
}
/* ---------- places with pictures ---------- */
const storyPlaces = () => (P.story?.locations || []).filter((l) => l && l.image);
function findPlace(key) {
  const k = String(key || '').trim().toLowerCase();
  return storyPlaces().find((l) => l.id.toLowerCase() === k || (l.name || '').toLowerCase() === k) || null;
}
/* the place picture that fits a status location: longest name or keyword found in it */
function placeForLocation(loc) {
  const t = String(loc || '').toLowerCase(); if (!t) return null;
  let best = null, len = 0;
  for (const l of storyPlaces()) for (const w of [l.name, ...(l.keys || [])]) {
    const x = String(w || '').trim().toLowerCase();
    if (x.length > len && t.includes(x)) { best = l; len = x.length; }
  }
  return best;
}
function lastPlaceShown() {
  for (let i = P.msgs.length - 1; i >= Math.max(0, P.msgs.length - 8); i--) {
    const m = P.msgs[i]; if (m.role !== 'narrator') continue;
    const all = [...String(m.text || '').matchAll(/\[\[place\s+([\w-]+)\s*\]\]/gi)];
    if (all.length) return all[all.length - 1][1];
  }
  return 'None';
}
function placesBlock() {
  const ls = storyPlaces(); if (!ls.length) return '';
  return `These places have a picture. When the scene opens in or moves to one of them (an arrival, a time skip, a change of scene), put [[place id]] on its own line where the new place is first described, before anyone speaks there. Only on arrival: not every reply, and never the place already shown last (LAST_PLACE_SHOWN) while the scene stays there. Use only these ids; places not listed get no marker.\n` +
    ls.map((l) => `- ${l.id}: ${l.name}${(l.keys || []).length ? ' (also: ' + l.keys.join(', ') + ')' : ''}${l.desc ? ' — ' + l.desc : ''}`).join('\n');
}
const persona = () => P.story.personas.find((x) => x.id === P.p.personaId) || P.story.personas[0] || null;

/* ---------- OOC-style text ----------
   New replies (OOC style): plain narration paragraphs, dialogue as 💬 Name | "…"; older replies used *「…」* and Name｜"…". Older stored text used Name┃｢…｣ and bare paragraphs;
   toOOC converts it when it is sent to the narrator, and the reader shows both the same way. */
const RX_DLG_OLD = /^([^┃｢\n]{1,60})┃\s*｢?([\s\S]*?)｣?\s*$/;
const RX_DLG_NEW = /^\*{0,2}(?:💬\s*)?([^｜|"“「」*\n]{1,40}?)\*{0,2}\s*[｜|]\s*["“]([\s\S]*?)["”]?\s*$/;
function dlgOf(line) {
  let m = line.includes('┃') && line.match(RX_DLG_OLD); if (m) return { name: m[1].replace(/^\*+|\*+$/g, '').trim(), text: m[2] };
  m = /[｜|]\s*["“]/.test(line) && !/^\*?「/.test(line) && line.match(RX_DLG_NEW); if (m) return { name: m[1].trim(), text: m[2].replace(/["”]$/, '') };
  return null;
}
const unwrapNarr = (line) => line.replace(/^\*?「\s*/, '').replace(/\s*」\*?$/, '').replace(/」\*?\s*\*?「/g, ' ');
function toOOC(text) {
  return String(text || '').split('\n').map((raw) => {
    const line = raw.trim(); if (!line) return raw;
    if (/^\[/.test(line) || /^📱/.test(line)) return line;
    const d = dlgOf(line); if (d) return `💬 ${d.name} | "${d.text}"`;
    if (/^\*?「/.test(line) && /」\*?$/.test(line)) return unwrapNarr(line);   // older *「…」* narration
    return line.replace(/^\*(.+)\*$/, '$1');
  }).join('\n');
}
const fmtNote = (t) => String(t || '').replace(/,? by at most 5,/g, ', sized as the output format says,')   /* older guidelines had a flat limit */.replace(/`?Full Name┃｢(?:line|what they say)｣`?/g, '💬 Name | "line"').replace(/┃｢/g, ' | "').replace(/｣/g, '"');

/* ---------- the reader ---------- */
const RX_IMG = /^\[\[img\s+([\w-]+)\s+([\w-]+)\s*\]\]$/i;
const RX_PLACE = /^\[\[place\s+([\w-]+)\s*\]\]$/i;
const RX_NOTE = /^\[(?!\[)[^\]]{3,}\]$/;
const RX_TXT = /^📱\s*([^:：]{1,40})[:：]\s*(.*)$/u;

/* prose part of a narrator reply (drops STATUS/CHOICES; while streaming hides a half-written tag) */
function narrProse(raw, streaming) {
  let t = String(raw || '');
  const cut = t.search(/<<<\s*(STATUS|CHOICES)/);
  if (cut >= 0) t = t.slice(0, cut);
  if (streaming) t = t.replace(/(\n|^)[^\n]*$/, (line) => (/^\n?\s*(\[\[|<<|<$)/.test(line) ? '' : line));
  return t.trimEnd();
}
function moodName(c, mood) {
  const keys = Object.keys(c?.portraits || {});
  const m = String(mood || '').toLowerCase();
  const k = /^\d+$/.test(m) ? keys[+m - 1] : (c?.portraits?.[m] ? m : (c?.portraits?.neutral ? 'neutral' : keys[0]));
  return k ? k.charAt(0).toUpperCase() + k.slice(1) : '';
}
/* portraits sit in the flow of the text, full width, with a "Name · Mood" caption */
function readerHtml(text) {
  const out = [];
  const youName = (persona()?.name || '').toLowerCase();
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(RX_PLACE))) {
      const l = findPlace(m[1]);
      if (l?.image) out.push(`<figure class="splace"><img src="${esc(imgUrl(l.image))}" alt="${esc(l.name)}" loading="lazy" data-zoom="${esc(l.image)}" data-cap="${esc(l.name)}"><figcaption>📍 ${esc(l.name)}</figcaption></figure>`);
      continue;
    }
    if ((m = line.match(RX_IMG))) {
      const c = findChar(m[1]); const id = portraitOf(c, m[2]);
      if (c && id) {
        const cap = `${c.name} · ${moodName(c, m[2])}`;
        out.push(`<figure class="sport"><img src="${esc(imgUrl(id))}" alt="${esc(cap)}" loading="lazy" data-zoom="${esc(id)}" data-cap="${esc(cap)}" data-who="${esc(c.id)}"><figcaption><b>${esc(c.name)}</b> · ${esc(moodName(c, m[2]))}</figcaption></figure>`);
      }
      continue;
    }
    const d = dlgOf(line);
    if (d) {
      const you = youName && d.name.toLowerCase() === youName;
      out.push(`<p class="say${you ? ' you' : ''}"><span class="spk">💬 ${esc(d.name)}</span><span class="bar"> | </span>"${inlineFmt(d.text)}"</p>`);
      continue;
    }
    if ((m = line.match(RX_TXT))) {
      out.push(`<div class="ptext"><span class="pi">📱</span><div><b>${esc(m[1].trim())}</b><div>${inlineFmt(m[2])}</div></div></div>`);
      continue;
    }
    if (RX_NOTE.test(line)) { out.push(`<blockquote class="sysnote">${inlineFmt(line)}</blockquote>`); continue; }
    if (/^[A-Z][A-Z'’-]*[.!…—–-]*$/.test(line) && /[A-Z]{2}/.test(line) && line.length <= 18) { out.push(`<p class="sfx">${esc(line)}</p>`); continue; }
    out.push(`<p>${inlineFmt(unwrapNarr(line))}</p>`);
  }
  return out.join('');
}
/* player messages: *action* in italics, "speech" highlighted */
function playerHtml(text) {
  return String(text || '').split(/\n+/).filter((l) => l.trim()).map((l) =>
    `<p>${esc(l).replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/(&quot;|“)(.+?)(&quot;|”)/g, '<q>$2</q>')}</p>`).join('');
}

/* ---------- STATUS / CHOICES parsing ---------- */
const STATUS_KEEP = ['date', 'weekday', 'time', 'location', 'event', 'schedule', 'present'];
function parseReply(raw) {
  const s = String(raw || '');
  const si = s.search(/<<<\s*STATUS\s*>>>/), ci = s.search(/<<<\s*CHOICES\s*>>>/);
  let status = null, choices = [];
  if (si >= 0) {
    const body = s.slice(si, ci > si ? ci : undefined).replace(/<<<\s*STATUS\s*>>>/, '').replace(/```(json)?/g, '').trim();
    status = safeJson(body) || safeJson(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
  }
  if (ci >= 0) {
    choices = s.slice(ci).replace(/<<<\s*CHOICES\s*>>>/, '').replace(/```/g, '').split('\n')
      .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    const withBar = choices.filter((l) => l.includes('||'));
    choices = (withBar.length ? withBar : choices).slice(0, 4);
  }
  return { prose: narrProse(s, false), status, choices };
}
function splitChoice(c) {
  const parts = String(c || '').split('||');
  let action = (parts[0] || '').trim().replace(/^\*|\*$/g, '');
  let speech = (parts[1] || '').trim().replace(/^["“]|["”]$/g, '');
  if (parts.length < 2) { speech = ''; }
  return { action, speech };
}
const choiceToInput = (c) => { const { action, speech } = splitChoice(c); return `${action ? '*' + action + '* ' : ''}${speech ? '"' + speech + '"' : ''}`.trim(); };

/* ---------- prompt assembly ---------- */
function recentText(extra = '') { return P.msgs.slice(-4).map((m) => m.text || '').join(' ') + ' ' + extra; }
function lastImagesShown() {
  const map = {};
  for (const m of P.msgs.slice(-8)) {
    if (m.role !== 'narrator') continue;
    for (const x of String(m.text || '').matchAll(/\[\[img\s+([\w-]+)\s+([\w-]+)\s*\]\]/gi)) map[x[1].toLowerCase()] = x[2];
  }
  const e = Object.entries(map);
  return e.length ? e.map(([k, v]) => `${k} ${v}`).join(', ') : 'None';
}
function splitCast(input) {
  const st = P.p.status || {};
  const present = (Array.isArray(st.present) ? st.present : []).map((x) => String(typeof x === 'string' ? x : x.name || '').toLowerCase());
  const recent = recentText(input).toLowerCase();
  const spot = [], roster = [];
  for (const c of P.story.cast) {
    const keys = [c.name, c.short, c.name.split(' ')[0]].filter(Boolean).map((k) => k.toLowerCase());
    const here = present.some((n) => keys.includes(n) || keys.some((k) => n.startsWith(k + ' ')));
    const said = keys.some((k) => new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(recent)) || recent.includes('[[img ' + c.id);
    (here || said ? spot : roster).push(c);
  }
  return { spot, roster };
}
const clipAt = (t, n) => { t = String(t || '').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
function knowsLine(c) {
  const me = persona()?.name?.split(' ')[0] || 'the player character', a = acquaintance(P.p, c);
  if (!a) return `Has not met ${me} yet.`;
  return `Already knows ${me}${a.n ? (a.name ? ' by name' : ' by sight, but not by name') : ''}: recognizes him at once and treats him as someone they've dealt with, never as a stranger.`;
}
/* a character's role with her current tier: roles are written once ("Knight Dept. · Expert Mid"), tiers rise during play */
function roleNow(p, c) {
  let role = c.role || '';
  for (const d of P.story?.statDefs || []) {
    const now = p?.sheets?.[c.id]?.stats?.[d.id], was = c.sheet?.stats?.[d.id];
    if (!now || !isLadder(d) || statEff({ stats: { [d.id]: now } }, d) === statEff({ stats: { [d.id]: was || {} } }, d)) continue;
    const a = was ? lvName({ stats: { [d.id]: was } }, d) : '', b = lvName({ stats: { [d.id]: now } }, d); if (!b) continue;
    role = a && role.includes(a) ? role.replace(a, b) : `${role}${role ? ' · ' : ''}${b}`;
  }
  return role;
}
/* her tiers and grades right now, for stories that have them */
function strengthNow(p, c) {
  const sh = p?.sheets?.[c.id] || c.sheet; if (!sh?.stats) return '';
  return (P.story?.statDefs || []).filter((d) => sh.stats[d.id] && (d.graded || isLadder(d))).map((d) => `${d.name} ${statShow(sh, d)}`).join(', ');
}
/* one line for each character who isn't in the scene. The ones who know the player carry enough to walk in and pick up where they left off */
function rosterLine(p, c) {
  const role = roleNow(p, c), head = `${c.name} (id: ${c.id})${role ? ' · ' + role : ''}`;
  if (!castMet(p, c)) return head + ' · not met yet';
  const me = persona()?.name?.split(' ')[0] || 'the player', a = acquaintance(p, c), r = p.rels?.[c.id];
  return `${head}${c.appearance ? ' · ' + clipAt(c.appearance.split(/[;(]/)[0], 60) : ''}${r ? ` · relationship ${r.value}${r.blurb ? ' ' + r.blurb : ''}` : ''}${r && r.value >= 25 && strengthNow(p, c) ? ` · now ${strengthNow(p, c)}` : ''} · KNOWS ${me.toUpperCase()}${a.n && !a.name ? ' (not his name)' : ''}${a.last ? `; last memory: "${clipAt(a.last, 150)}"` : ''}`;
}
function castBlock(c, recent = '') {
  const moods = Object.keys(c.portraits || {});
  const role = roleNow(P.p, c), own = sheetHas(P.p.sheets?.[c.id]), str = own ? '' : strengthNow(P.p, c);
  return [`• ${c.name} (id: ${c.id})${role ? ' — ' + role : ''}`,
    c.appearance && `  Appearance: ${c.appearance}`, c.personality && `  Personality: ${c.personality}`,
    c.speech && `  Speech: ${c.speech}`, c.background && `  Background: ${c.background}`,
    `  ${knowsLine(c)}`,
    `  Relationship with the player: ${relText(c, true)}`,
    own && `  Sheet: ${sheetText(P.p.sheets[c.id]).replace(/\n/g, '\n  ')}`, str && `  Strength now: ${str}`,
    c.secret && `  Narrator secret (never reveal directly): ${c.secret}`,
    wikiForChar(P.p, c, recent),
    moods.length ? `  Portrait moods: ${moods.join(', ')}` : `  No portraits.`].filter(Boolean).join('\n');
}
function triggeredKeywords(input) {
  const recent = recentText(input).toLowerCase();
  return P.story.keywords.filter((k) => k.body && (k.always || (k.keys || []).some((w) => w && recent.includes(String(w).toLowerCase()))));
}
function statusLine(st) {
  const present = (Array.isArray(st.present) ? st.present : []).map((x) => typeof x === 'string' ? x : `${x.name || ''}${x.emoji ? ' ' + x.emoji : ''}${x.state ? ' — ' + x.state : ''}`).join('; ');
  const sched = (Array.isArray(st.schedule) ? st.schedule : []).map((x) => typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`.trim()).join(' | ');
  return [`Date: ${st.date || '?'} (${st.weekday || '?'}) | Time: ${st.time || '?'}`, `Location: ${st.location || '?'}`,
    st.event && `Event: ${st.event}`, sched && `Schedule: ${sched}`, `Present: ${present || 'nobody else'}`].filter(Boolean).join('\n');
}
/* who was there for each recent scene, worked out from the STATUS and dialogue of past replies, so the narrator
   doesn't let someone talk about a scene they weren't in. Costs no extra AI call */
function speakersIn(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) { const m = line.match(/^\s*💬\s*([^|┃｜\n]{1,40}?)\s*[|┃｜]/) || line.match(/^\s*([^|┃｜\n]{1,40}?)\s*[┃｜]/); if (m) out.push(m[1].replace(/[*_]/g, '').trim()); }
  return out;
}
function knowledgeBlock(p) {
  const me = persona()?.name || 'the player character';
  const canon = (n) => { const k = String(n || '').trim().toLowerCase(); const c = P.story.cast.find((x) => [x.name, x.short, x.name.split(' ')[0]].filter(Boolean).some((y) => y.toLowerCase() === k)); return c ? c.name.split(' ')[0] : String(n || '').trim(); };
  const mine = new Set([me, me.split(' ')[0]].map((x) => x.toLowerCase()));
  const scenes = [];
  for (const m of P.msgs.slice(-80)) {
    if (m.role !== 'narrator' || !m.st) continue;
    const loc = m.st.location || '?', who = new Set();
    for (const x of Array.isArray(m.st.present) ? m.st.present : []) who.add(canon(typeof x === 'string' ? x : x.name));
    for (const x of speakersIn(m.text)) who.add(canon(x));
    let g = scenes[scenes.length - 1];
    if (!g || g.loc !== loc) scenes.push(g = { loc, day: String(m.st.date || '').split('|')[0].trim(), who: new Set() });
    for (const x of who) if (x && !mine.has(x.toLowerCase())) g.who.add(x);
  }
  if (!scenes.length) return '';
  return `Who was there for each recent scene (oldest first; the last one is the current scene):
${scenes.slice(-14).map((g) => `- ${g.day ? g.day + ', ' : ''}${g.loc}: ${[...g.who].join(', ') || 'only ' + me}`).join('\n')}
Before writing a line for anyone, check this list. If they weren't there, they don't know what happened, what was said, who was present or what ${me} did or carried, unless it was told to them in a scene above. They can react to what they see, smell or hear now, guess (and guess wrong), or ask.
Anyone who isn't in the list above hasn't been with ${me} lately and has not heard about any scene in this list, but they still remember every earlier meeting: anyone marked as knowing ${me} recognizes him and never treats him as a stranger, however long it has been. Someone marked as not knowing his name doesn't use it until they hear it. A secret ${me} keeps, or was asked to keep, stays unknown to the people it's kept from.`;
}
/* when the player hasn't met anyone new for a while, put a few unmet cast members' full profiles in front of
   the narrator with a nudge to work one in. Rotates through the unmet cast so it isn't always the same three */
const SPOT_AFTER = 20, SPOT_ROTATE = 20;   // in messages: about 10 turns without a new face, new candidates every 10 turns
function castMet(p, c) { return hasMet(p, c); }
function spotlightBlock(p) {
  const n = P.base + P.msgs.length, cast = P.story.cast;
  const unmet = cast.filter((c) => !castMet(p, c)), metN = cast.length - unmet.length;
  const sp = p.spot && typeof p.spot === 'object' ? p.spot : (p.spot = { met: metN, mark: n, ids: [], since: n, tried: [] });
  if (sp.met !== metN) { sp.met = metN; sp.mark = n; sp.ids = []; sp.since = n; }   // someone new was met: reset the clock
  if (!unmet.length || n - sp.mark < SPOT_AFTER) return '';
  let pick = unmet.filter((c) => sp.ids.includes(c.id));
  if (pick.length < Math.min(3, unmet.length) || n - sp.since >= SPOT_ROTATE) {
    sp.tried = [...new Set([...(sp.tried || []), ...sp.ids])];
    let fresh = unmet.filter((c) => !sp.tried.includes(c.id));
    if (fresh.length < 3) { sp.tried = []; fresh = unmet; }
    // likeliest first: tied to where the player is now, or named early in the story's direction; rulers and dark lords last
    const loc = String((p.status || {}).location || '').toLowerCase().split(/[^a-z']+/).filter((w) => w.length > 3);
    const ia = actIndex(p), dir = String(ia >= 0 ? actsOf(p)[ia].text : P.story.direction || '').slice(0, ia >= 0 ? 6000 : 900).toLowerCase();   // people named in the current act come first
    const score = (c) => { const txt = [c.role, c.background, c.short].join(' ').toLowerCase(); let v = 0;
      if (loc.some((w) => txt.includes(w))) v += 3;
      if (dir.includes(c.name.split(' ')[0].toLowerCase())) v += 2;
      if (/demon (lord|king)|emperor|empress|\bking\b|\bqueen\b|sealed|dark lord/.test(txt)) v -= 5;
      return v; };
    fresh = fresh.map((c, i) => [c, score(c), i]).sort((x, y) => y[1] - x[1] || x[2] - y[2]).map((x) => x[0]);
    pick = fresh.slice(0, 3); sp.ids = pick.map((c) => c.id); sp.since = n;
  }
  return `It has been ${Math.floor((n - sp.mark) / 2)} turns since the player met anyone new from the cast. In this reply or the next, work ONE of these unmet characters into the scene naturally: pick whoever fits the current place, time and situation best (someone whose life would plausibly cross the player's here), and give them a real moment with the player. If none could plausibly appear right now, have the scene move toward a place or event where one of them would be. Skip anyone whose role makes a meeting implausible at this point in the story.\n\n` + pick.map((c) => castBlock(c)).join('\n\n');
}
/* builds what the narrator reads. history = messages to send (ending on the player's message) */
function buildPrompt(history, cont, extra, ooc) {
  const s = P.story, p = P.p, me = persona();
  const input = history.length && history[history.length - 1].role === 'player' ? history[history.length - 1].text : '';
  const { spot, roster } = splitCast(input);
  /* only the entries the scene mentions: Google's caching on Gemini Helium proved unreliable (tested Dec 22 2026), so sending the whole book costs full price */
  const kwAll = false;
  const kw = kwAll ? s.keywords.filter((k) => k.body) : triggeredKeywords(input);
  const sections = [
    ['Basic rules', BASIC_RULES],
    ['Output format', OUTPUT_FORMAT + '\n' + changeFormat()],
    ['Narrator rules', HOUSE_STYLE],
    ['Plot', s.plot],
    ['Guideline', fmtNote(s.guideline)],
    ['Player character', me ? `${me.name}${me.desc ? '\n' + me.desc : ''}${sheetText(sheetFor('player')) ? '\n\nCHARACTER SHEET\n' + sheetText(sheetFor('player')) : ''}${statLevelPrompts(sheetFor('player')) ? '\n' + statLevelPrompts(sheetFor('player')) : ''}` : ''],
    ['Style samples (the target voice: match their energy, cadence, reactions and kind of detail; never reuse their events or lines)', s.styleSamples.filter(Boolean).map((x, i) => `--- Sample ${i + 1} ---\n${toOOC(x)}`).join('\n\n')],
    ['Keyword Book (background: use an entry when it is relevant)', kw.filter((k) => kwAll || k.always).map((k) => `[${(k.keys || []).join(', ')}]\n${k.body}`).join('\n\n')],
    ['Keyword Book', kw.filter((k) => !kwAll && !k.always).map((k) => `[${(k.keys || []).join(', ')}]\n${k.body}`).join('\n\n')],
    ...memorySections(p),
    ['Cast off-screen (if one marked KNOWS walks in, they recognize the player character on sight, use what they remember and pick up where they left off; keep the look given here)', roster.map((c) => rosterLine(p, c)).join('\n')],
    ['Cast in scene or just mentioned', spot.map((c) => castBlock(c, recentText(input))).join('\n\n') || 'None.'],
    ['Unmet cast to introduce soon', ooc ? '' : spotlightBlock(p)],
    ['Who knows what', knowledgeBlock(p)],
    ['Location pictures', placesBlock()],
    ...wikiSections(p, recentText(input)),
    ['Current state', `${statusLine(p.status || {})}\nReply length: ${LENGTHS[p.settings.length] || LENGTHS.medium}\nLAST_IMAGES_SHOWN: ${lastImagesShown()}${storyPlaces().length ? '\nLAST_PLACE_SHOWN: ' + lastPlaceShown() : ''}`],
    ['Locked canon (never contradict; narrator knowledge, characters don\'t automatically know it)', (p.canon || []).filter((c) => !c.ooc).map((c) => '- ' + c.text).join('\n')],
    /* kept out of the cached part, so adding one doesn't make the whole prompt full price again */
    ['Notes from the player (said out of character; true and in force from now on, over the plot, guideline and direction where they differ; never quote them)', (p.canon || []).filter((c) => c.ooc).map((c) => '- ' + c.text).join('\n')],
    [`${me?.name || 'The player character'}'s goals (open; push one forward when the scene allows, never force or resolve one off-screen)`, goalsText(p)],
    ['Text messages', ooc ? '' : phoneText(p, spot)],
    ['Direction (narrator only, never shown)', directionNow(p)],
    ['Growth check (narrator only; never mention it or its numbers)', ooc ? '' : growthText(p)],
    ['Old scenes that may matter (word for word from earlier in the story; they already happened. Use their details if the player means them, ignore them if not; only those who were there know them)', oldScenesText(ooc || input)],
    ['User note from the player (standing instructions: follow them in every reply; they win over the guideline, plot, direction and default style where they differ; never mention or quote them)', p.settings.noteOn === false ? '' : p.settings.standingRule],
    ['Guidance from the player for this reply', p.settings.guidance],
    ['The player asked, out of character, for this in the next scene (make it happen; never quote it)', nextWishes()],
    ['The player\'s command for this reply (follow it; never mention or quote it)', P.dir || ''],
    ['The player asked for this reply to be rewritten. What should be different', extra]
  ].filter(([h, t]) => t && String(t).trim() && !(P.skip || []).some((x) => h.startsWith(x)));
  /* Gemini: the parts that rarely change go in the system instruction and the history follows unchanged,
     so Google's automatic caching can reuse that prefix turn after turn (cached tokens cost far less).
     The parts that change every turn ride along with the latest message instead. */
  const STATIC = new Set(['Basic rules', 'Output format', 'Narrator rules', 'Plot', 'Guideline', 'Direction (narrator only, never shown)']);
  /* these change only now and then (a new chapter, a new canon fact), so they sit at the end of the cached part */
  const SLOW = ['Location pictures', 'Keyword Book (background', 'Locked canon', 'Story so far (oldest events)', 'Earlier arcs', 'Recent chapters'];
  const isSlow = (h) => SLOW.some((x) => h.startsWith(x));
  const fmt = (list) => list.map(([h, t]) => `=== ${h.toUpperCase()} ===\n${t}`).join('\n\n');
  const fixedPart = sections.filter(([h]) => STATIC.has(h) || h.startsWith('Style samples'));
  const slowPart = SLOW.flatMap((x) => sections.filter(([h]) => h.startsWith(x)));
  const livePart = sections.filter(([h]) => !(STATIC.has(h) || h.startsWith('Style samples') || isSlow(h)));
  const system = `<narrator_instructions>\n${fmt(fixedPart)}\n</narrator_instructions>\n\n${slowPart.length ? `<story_memory>\n${fmt(slowPart)}\n</story_memory>\n\n` : ''}You are the narrator described above. The turns that follow are the recent story: my messages are the player's actions, yours are your earlier narration. <story_memory> holds what happened earlier and the locked facts. My latest message also carries <scene_context> (cast, current state, who knows what and goals for this reply). Use both, never quote them. Reply to my last message with the next scene, following the OUTPUT FORMAT exactly.`;
  const live = `<scene_context>\n${fmt(livePart)}\n</scene_context>`;
  const head = system + '\n\n' + live;
  const tail = `\n\n(Narrator: write the next scene now in the OOC format, narration as plain paragraphs and dialogue as 💬 Name | "…"${s.reminder ? '. Reminder: ' + fmtNote(s.reminder) : ''}. Characters speak only from what they themselves saw or were told. End with <<<STATUS>>> and <<<CHOICES>>>.)`;
  const turns = [{ role: 'user', content: '(The story so far.)' }];
  /* every past reply keeps its STATUS block, always: Google only reuses (and discounts) finished turns that are sent back exactly as before,
     so nothing that depends on how recent a reply is may change its text here (tested Dec 24 2026) */
  for (const m of history) {
    const role = m.role === 'player' ? 'user' : 'assistant';
    let text = m.role === 'narrator' ? toOOC(narrProse(m.text, false)) : String(m.text || '');
    if (m.role === 'narrator' && m.st) {
      const st = {}; for (const k of STATUS_KEEP) if (m.st[k] !== undefined) st[k] = m.st[k];
      const d = m.d || {};   // the changes it recorded, in the shape it writes them
      if (d.rel) st.rel = d.rel.map((r) => ({ id: r.id, delta: r.delta, ...(Math.abs(r.delta) > REL_BIG ? { size: 'life' } : Math.abs(r.delta) > CAP ? { size: 'big' } : {}), blurb: r.blurb, why: r.why }));
      if (d.stats) st.stats = d.stats.map((x) => ({ who: x.who, stat: x.stat, [x.field === 'cur' ? 'cur' : 'delta']: x.delta, why: x.why }));
      for (const k of ['skills', 'items']) if (d[k]) st[k] = d[k].map((x) => ({ who: x.who, op: x.op, name: x.name }));
      if (d.money) st.money = d.money.map((x) => ({ who: x.who, delta: x.delta, why: x.why }));
      if (d.custom) st.custom = d.custom.map((x) => ({ who: x.who, title: x.title, text: x.text }));
      text += `\n\n<<<STATUS>>>\n${JSON.stringify(st)}${(m.choices || []).length ? '\n<<<CHOICES>>>\n' + m.choices.join('\n') : ''}`;
    }
    if (!text.trim()) continue;
    const last = turns[turns.length - 1];
    if (last.role === role) last.content += '\n\n' + text; else turns.push({ role, content: text });
  }
  const meta = { system, sections, head, histCount: history.length, histChars: history.reduce((a, m) => a + String(m.text || '').length, 0) };
  if (ooc) {
    const q = `${live}\n\nOUT OF CHARACTER. Pause the story.\n${ooc}\n\nAnswer as the narrator speaking to the player directly, briefly and plainly. Do not continue the story, and do not write STATUS or CHOICES.\n\n${setFormat()}`;
    if (turns[turns.length - 1].role === 'user' && turns.length > 1) turns[turns.length - 1].content += '\n\n' + q; else turns.push({ role: 'user', content: q });
    return { turns, ...meta };
  }
  if (turns[turns.length - 1].role !== 'user' || cont || turns.length === 1) turns.push({ role: 'user', content: cont ? (p.settings.continueMayAct ? '(Continue the scene. You may have my character take small, in-character actions.)' : '(Continue the scene without writing any action, dialogue, thought or decision for my character.)') : '(Continue the scene.)' });
  turns[turns.length - 1].content += '\n\n' + live + tail;
  return { turns, ...meta };
}
async function saveContext(pr, model) {
  try {
    const list = (await Store.get('cx-' + P.p.id).catch(() => null)) || [];
    list.unshift({ at: Date.now(), msg: P.base + P.msgs.length, model, histCount: pr.histCount, histChars: pr.histChars, trimmed: pr.trimmed, usage: pr.usage,
      total: pr.turns.reduce((a, t) => a + t.content.length, 0) + (pr.system || '').length, sections: pr.sections.map(([h, t]) => ({ h, t })) });
    await Store.put('cx-' + P.p.id, list.slice(0, 3));
  } catch (e) { Diag.error('context.save', e); }
}

/* ---------- calling Claude ---------- */
let sampleFn;
async function getSample() { if (sampleFn === undefined) { const c = await caps(); sampleFn = c.sample || null; } return sampleFn; }
function modelOpts(id) {
  if (!id || id === 'default') return { modelTier: 'default' };
  return { model: id, modelTier: /opus|fable/.test(id) ? 'complex' : 'default' };
}
function sampleMsg(e) {
  const c = e && e.code, who = (e && e.who) || 'Gemini';
  if (c === 'no_key' || c === 'not_granted') return `Add your ${who} API key in Settings → Models first.`;
  if (c === 'no_credit') return `Your ${who} balance or key limit doesn't cover this reply. Check both on its website, or switch models in Settings → Models.`;
  if (c === 'no_access') return `Your ${who} key works, but it isn't allowed to be used by apps. Turn on "OpenAI-compatible access" for it on the ${who} website.`;
  if (c === 'privacy') return `Your ${who} privacy settings block this model. Pick another model, or change them on its website.`;
  if (c === 'free_off') return `Free models aren't available to your ${who} account yet. Check its website, or pick a paid model.`;
  if (c === 'free_daily') return `${who}'s free models are used up for now. Pick another model, or try again later.`;
  if (c === 'max_output') return `This ${who} model can't write replies long enough for a story. Pick another in Settings → Models.`;
  if (c === 'busy') return `${who} can't run this model right now${e.tries ? ` (tried ${e.tries} times)` : ''}. Tap Retry in a minute, or pick another model.`;
  if (c === 'bad_key') return `${who} rejected your API key. Check it in Settings → Models.`;
  if (c === 'bad_model') return `That ${who} model isn't available to your key. Pick another in Settings → Models.`;
  if (c === 'offline') return `Couldn't reach ${who}. Check your internet connection, then tap Retry.`;
  if (c === 'rate_limited') return e.reason === 'usage_limit' ? "You've hit your Gemini quota. Wait, or add billing in Google AI Studio." : e.who ? `${who} is turning requests away because it's too busy${e.tries ? ` (tried ${e.tries} times)` : ''}. Wait ${e.after > 60 ? 'about ' + Math.ceil(e.after / 60) + ' minutes' : 'a minute'} and tap Retry, or pick another model.` : 'Too many requests at once. Wait a moment, then tap Retry.';
  if (c === 'prompt_too_large') return 'The story context is too big for one request. Open the context viewer to see what is largest.';
  if (c === 'refused') return who === 'Gemini' ? "Gemini's safety filter stopped that reply. Try rephrasing, or lower the filter in Settings → Story." : `${who} declined to write that reply. Try rephrasing, or use another model for this scene.`;
  if (c === 'empty_completion') return 'The narrator returned nothing. Tap Retry.';
  if (c === 'bad_json') return (e.message || 'The background model returned something unreadable.') + ' Tap Retry.';
  if (c === 'upstream_error') return "The narrator's connection dropped. Tap Retry." + (e.message && !/dropped/.test(e.message) ? ' (' + String(e.message).slice(0, 120) + ')' : '');
  return (e && e.message) ? String(e.message).slice(0, 200) : 'Something went wrong. Tap Retry.';
}

/* player sends a message (text) -> narrator reply */
async function sendTurn(text) {
  if (P.busy) return;
  text = String(text || '').trim();
  if (!text) return;
  const pm = newMsg('player', text);
  P.msgs.push(pm);
  P.p.choices = [];
  P.busy = true; P.t0 = Date.now();
  try { await PlayStore.saveBlockOf(P.base + P.msgs.length - 1); }
  catch (e) { Diag.error('player.save', e); }
  await narrate();
}
/* writes a narrator reply after the last player message (also used by Retry) */
async function narrate(cont = false, extra = '') {
  P.busy = true; P.t0 = Date.now();
  const sample = await getSample();
  if (!sample) { P.busy = false; P.dir = ''; P.dirLabel = ''; toast('Add an API key in Settings → Models first.', 7000); renderFeed(true); return; }
  const model = P.p.settings.model;
  await loadMetBanks(P.p).catch(() => null);
  const pr = assemble(cont, extra);
  if (pr.short && P.shortTold !== P.p.id + model) { P.shortTold = P.p.id + model; toast('This model has a short memory, so the narrator sees less of your older story. Nothing is deleted.', 7000); }
  saveContext(pr, model);
  const nm = newMsg('narrator', '', { model, partial: true });
  if (cont) nm.cont = true;
  if (P.dir) { nm.dir = P.dir; nm.cmd = P.dirLabel || ''; }
  const usedGuidance = P.p.settings.guidance;
  const prevDate = P.p.status?.date || '';
  P.msgs.push(nm);
  const idx = P.base + P.msgs.length - 1;
  if (P.bgFor && P.bgFor.cost) P.bgFor.cost.bg = PLATFORM.bgUsd() - P.bgFrom;   // what the background jobs after the last reply cost
  P.bgFor = nm; P.bgFrom = PLATFORM.bgUsd();
  P.busy = true; P.t0 = Date.now(); P.ctl = new AbortController();
  renderFeed(true);
  let lastSave = 0;
  const persistPartial = () => {
    if (P.saving) return;
    lastSave = Date.now();
    P.saving = PlayStore.saveBlockOf(idx).catch((e) => Diag.error('partial.save', e)).finally(() => { P.saving = null; });
  };
  try {
    const res = await sample(pr.turns, {
      ...modelOpts(model), system: pr.system, cache: false, signal: P.ctl.signal, onWait: (w) => { P.wait = w; },
      onText: ({ text }) => {
        nm.text = narrProse(text, true); nm.raw = text;
        paintStream(nm.text);
        if (Date.now() - lastSave > 2500) persistPartial();
      }
    });
    nm.model = res.model || model;   // the model that really wrote it, not "Default"
    const cost = PLATFORM.costOf(res.model || model, res.usage); if (cost) nm.cost = cost;
    const { prose, status, choices } = parseReply(res.text);
    await typerDrain();   // let the reveal finish before the final render
    nm.text = prose; delete nm.raw; delete nm.partial;
    if (res.truncated) nm.partial = true;
    markSpeakers(P.p, nm.text);
    if (status && typeof status === 'object') applyStatus(nm, status, idx);
    else if (!res.truncated) nm.noStatus = true;
    nm.st = clone(P.p.status);
    await phoneTick(nm, idx, status).catch((e) => Diag.error('phone.tick', e));
    nm.choices = choices; P.p.choices = choices;
    if (usedGuidance && P.p.settings.guidance === usedGuidance) P.p.settings.guidance = '';
  } catch (e) {
    if (e && e.code === 'cancelled') { nm.text = narrProse(e.text || nm.raw || nm.text, false); }
    else { Diag.error('narrate', e, { what: 'Writing the next reply', next: 'Tap Retry on that reply.' }); nm.text = narrProse(e?.text || nm.raw || nm.text, false); nm.err = sampleMsg(e); }
    delete nm.raw;
    nm.partial = true;
    if (!nm.text.trim() && e?.code !== 'cancelled') { /* keep an empty, retryable placeholder */ }
  }
  typerReset();
  P.busy = false; P.ctl = null; P.wait = null; P.dir = ''; P.dirLabel = '';
  if (P.saving) await P.saving;
  if (!nm.text.trim()) P.msgs.pop();                 // nothing written: drop the empty reply, keep the player's message
  try { await PlayStore.saveBlockOf(idx); await PlayStore.saveMeta(); }
  catch (e) { Diag.error('turn.save', e); toast('Saving failed. Your last reply may not be stored.'); }
  if (nm.err) toast(nm.err, 6000);
  renderFeed(false);   // stay where the player is reading
  afterReply();
  if (!nm.partial && nm.text) afterReplyJobs(prevDate).catch((e) => Diag.error('jobs', e));
  if (!nm.partial && nm.text && nm.noStatus) fillStatus(nm).catch((e) => Diag.error('status', e, { what: 'Reading scores and changes from the last reply', next: 'The reply is kept, but its score changes may be missing.' }));
  if (!nm.partial && nm.text && !(nm.choices || []).length && !nm._chTried) { nm._chTried = true; fillChoices(nm).catch((e) => Diag.error('choices', e, { what: 'Suggesting three replies', next: 'Only the suggestions are missing. You can type your own.' })); }
}
function applyStatus(nm, status, idx) {
  const keep = {}; for (const k of STATUS_KEEP) if (status[k] !== undefined) keep[k] = status[k];
  P.p.status = { ...(P.p.status || {}), ...keep };
  const d = applyChanges({ ...status, rel: mealForAll(status.rel || status.relationships, nm.text, P.p.status.present, idx) }, idx);
  if (d) nm.d = d;
  const extra = {}; for (const k of Object.keys(status)) if (!STATUS_KEEP.includes(k) && !['phone', 'rel', 'relationships', 'stats', 'skills', 'items'].includes(k)) extra[k] = status[k];
  if (Object.keys(extra).length) nm.x = extra;   // story-specific STATUS fields
}
/* the narrator sometimes leaves off its STATUS block (time, place, HP/Mana, money, relationships):
   the background model reads the reply and writes it, like OOC's separate status step */
async function fillStatus(nm) {
  const sample = await getSample(); if (!sample || !sample.json) return;
  const idx = P.base + P.msgs.indexOf(nm); if (idx < P.base) return;
  const me = persona(), name = me?.name || 'the player';
  const prev = P.msgs[P.msgs.indexOf(nm) - 1];
  const sheet = sheetText(sheetFor('player')) || '';
  const q = `You keep the bookkeeping for an interactive story. The narrator just wrote the scene below but forgot its STATUS block. Write it.

CURRENT STATE BEFORE THIS SCENE (JSON):
${JSON.stringify(P.p.status || {})}

${name.toUpperCase()}'S SHEET BEFORE THIS SCENE:
${sheet.slice(0, 6000)}

CAST IDS: ${P.story.cast.map((c) => c.id + ' = ' + c.name).join(', ')}

THE PLAYER'S MESSAGE:
${String(prev?.text || '').slice(0, 2000)}

THE SCENE:
${String(nm.text || '').slice(0, 9000)}

Return one JSON object with the scene's end state: ${STATUS_KEEP.map((k) => '"' + k + '"').join(', ')} in the same shapes as the current state (advance the time realistically; update location, event, schedule and who is present).
${changeFormat()}
Only record changes the scene actually shows. HP and Mana: spells, skills and exertion spend Mana, wounds cost HP, sized to the effort; small everyday actions cost nothing. Return JSON only.`;
  const out = await sample.json([{ role: 'user', content: q }], { model: 'job', job: 'stats' });
  if (!out || typeof out !== 'object' || Array.isArray(out) || !P.msgs.includes(nm) || P.msgs[P.msgs.length - 1] !== nm) return;
  applyStatus(nm, out, idx); nm.st = clone(P.p.status); delete nm.noStatus;
  await phoneTick(nm, idx, out).catch((e) => Diag.error('phone.tick', e));
  try { await PlayStore.saveBlockOf(idx); await PlayStore.saveMeta(); } catch (_) {}
  renderFeed(false);
}
/* the narrator sometimes forgets its CHOICES block: write the three suggestions separately (OOC does this as its own step too) */
async function fillChoices(nm) {
  const me = persona(), name = me?.name || 'the player';
  const recent = P.msgs.slice(-3).map((m) => `${m.role === 'player' ? name + ' (player)' : 'Narrator'}: ${String(narrProse(m.text || '', false)).slice(-2500)}`).join('\n\n');
  const sample = await getSample(); if (!sample || !sample.json) return;
  const out = await sample.json([{ role: 'user', content: `Story so far (latest turns):\n${recent}\n\nWrite three replies ${name}'s player could send next. Each is first person, starting with "I", a short action of one clause (under about 12 words), then " || " and one or two sentences of what ${name} says, no quote marks. Make them clearly different: (1) composed or practical, (2) warm or personal, (3) bold or teasing. Never speak for other characters.\nReturn JSON: {"choices":["I ... || ...","I ... || ...","I ... || ..."]}` }], { job: 'choices', model: 'job' });
  const ch = (out && Array.isArray(out.choices) ? out.choices : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 3);
  if (!ch.length || P.msgs[P.msgs.length - 1] !== nm) return;
  nm.choices = ch; P.p.choices = ch;
  try { await PlayStore.saveBlockOf(P.base + P.msgs.length - 1); await PlayStore.saveMeta(); } catch (_) {}
  renderFeed(false);
}
async function retryReply(extra = '') {
  if (P.busy) return;
  P.busy = true; P.t0 = Date.now();
  const last = P.msgs[P.msgs.length - 1];
  if (last && (last.role === 'ooc' || last.role === 'ooc-reply')) { P.busy = false; toast('Retry works on story replies.'); return; }
  let cont = false;
  if (last && last.role === 'narrator') {
    if (P.msgs.length === 1 && P.base === 0) { P.busy = false; toast('The opening can\'t be rewritten here.'); return; }
    cont = !!last.cont;
    if (last.dir) { P.dir = last.dir; P.dirLabel = last.cmd || ''; }
    undoChanges(last.d);
    P.msgs.pop(); await PlayStore.saveBlockOf(P.base + P.msgs.length);
  }
  if (!cont && (!P.msgs.length || P.msgs[P.msgs.length - 1].role !== 'player')) { P.busy = false; toast('Write something first.'); renderFeed(true); return; }
  await narrate(cont, extra);
}
async function keepReply() {
  const last = P.msgs[P.msgs.length - 1];
  if (!last || last.role !== 'narrator') return;
  delete last.partial; delete last.err;
  await PlayStore.saveBlockOf(P.base + P.msgs.length - 1);
  renderFeed(true);
}

/* ---------- play screen ---------- */
function renderPlay() {
  const s = P.story, p = P.p;
  document.body.classList.add('playing');
  topbar(P.story?.title || p.name, () => leavePlay(), `<button class="mpill" id="modelBtn" aria-label="Narrator model and playthrough settings"><i></i><span>${esc(modelShort())}</span>${ICON.chev || '⌄'}</button>${P.story?.statDefs?.length || hasMoney() ? `<button class="icon-btn statbtn" id="statBtn" aria-label="My stats">${ICON.user}</button>` : ''}<button class="icon-btn" id="menuBtn" aria-label="Menu">${ICON.menu}</button>`);
  $('#modelBtn').onclick = () => openPlaySettings();
  $('#menuBtn').onclick = () => playMenu();
  if ($('#statBtn')) $('#statBtn').onclick = () => openSheet('player');
  view().innerHTML = `<div id="qPlay"></div><div id="feed" class="feed"></div><div id="chips" class="chips"></div>
  <div class="composer" id="composer">
    <button id="toLatest" class="tolatest" aria-label="Back to the latest message" hidden>↓ Latest</button>
    <div id="cmdList" class="cmdlist" hidden></div>
    <div class="cbar ooc-box"><textarea id="say" rows="1" placeholder="What do you do?" aria-label="Your action"></textarea>
    <div class="crow"><button class="icon-btn slash star" id="starBtn" aria-label="Action (asterisks)" title="Action">✱</button><button class="icon-btn slash" id="slashBtn" aria-label="Commands" title="Commands">/</button><button class="oocbtn" id="oocBtn" aria-pressed="false" title="Out-of-character aside">OOC</button><button class="icon-btn slash phbtn" id="phoneBtn" title="Messages" hidden>📱</button><span class="grow"></span>
    <button class="icon-btn send" id="sendBtn" aria-label="Send">${ICON.send}</button></div></div>
  </div>`;
  /* appears only when far from the end, and only moves the page when tapped */
  const vw = view(), tl = $('#toLatest');
  const far = () => { if (tl.isConnected) tl.hidden = vw.scrollHeight - vw.scrollTop - vw.clientHeight < vw.clientHeight * 1.5; };
  vw.onscroll = far; tl.onclick = () => { vw.scrollTop = vw.scrollHeight; far(); };
  const say = $('#say');
  const box = document.querySelector('.ooc-box');
  const compact = () => box && box.classList.toggle('compact', document.activeElement !== say && !say.value.trim());
  say.addEventListener('focus', compact); say.addEventListener('blur', () => setTimeout(compact, 150)); say.addEventListener('input', compact);
  setTimeout(compact, 0);
  $('#starBtn').onclick = () => {   // like OOC's ✱: wrap the selection (or start) an *action*
    const a = say.selectionStart ?? say.value.length, b = say.selectionEnd ?? a, v = say.value;
    say.value = v.slice(0, a) + '*' + v.slice(a, b) + '*' + v.slice(b);
    const c = b > a ? b + 2 : a + 1; say.focus(); say.setSelectionRange(c, c); say.dispatchEvent(new Event('input'));
  };
  const grow = () => { say.style.height = 'auto'; say.style.height = Math.min(160, say.scrollHeight) + 'px'; };
  say.value = p.draft || '';
  say.addEventListener('input', () => { grow(); p.draft = say.value; sendLook(); paintCmdList(); });
  say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); $('#sendBtn').click(); } });
  $('#sendBtn').onclick = async () => {
    if (P.busy) { P.ctl?.abort(); return; }
    const t = say.value;
    const ooc = $('#oocBtn').getAttribute('aria-pressed') === 'true' || OOC_RX.test(t);
    if (!t.trim()) { const l = P.msgs[P.msgs.length - 1]; if (!ooc && l && (l.role === 'narrator' || l.role === 'ooc-reply') && !l.partial) { snapshot('continue'); return narrate(true); } return; }
    if (ooc) { say.value = ''; p.draft = ''; grow(); $('#oocBtn').setAttribute('aria-pressed', 'false'); say.placeholder = 'What do you do?'; return askOOC(t); }
    const cmd = await parseCommand(t);
    if (cmd) { say.value = ''; p.draft = ''; grow(); paintCmdList(); return runCommand(cmd.c, cmd.arg); }
    snapshot('send');
    say.value = ''; p.draft = ''; grow();
    await sendTurn(t);
  };
  $('#feed').addEventListener('click', (e) => {
    const sc = e.target.closest('[data-scene]');
    if (sc) { e.stopPropagation(); const i = +sc.closest('[data-i]').dataset.i - P.base; const m = P.msgs[i]; return openScenePanel((m && m.st) || P.p.status || {}); }
    onFeedClick(e);
  });
  $('#phoneBtn').onclick = () => openPhone(); phoneBadge();
  $('#slashBtn').onclick = () => openCommandSheet();
  $('#cmdList').onclick = (e) => { const b = e.target.closest('[data-cmd]'); if (!b) return; pickCommand(b.dataset.cmd); };
  $('#qPlay').onclick = onQueueClick; paintQueue();
  $('#oocBtn').onclick = () => { const on = $('#oocBtn').getAttribute('aria-pressed') !== 'true'; $('#oocBtn').setAttribute('aria-pressed', on); say.placeholder = on ? 'Ask or tell the narrator, outside the story…' : 'What do you do?'; sendLook(); say.focus(); };
  $('#chips').addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { if (P.busy) return; say.value = choiceToInput(P.p.choices[+g.dataset.go]); p.draft = say.value; return $('#sendBtn').click(); }
    const b = e.target.closest('[data-choice]'); if (!b) return;
    say.value = choiceToInput(P.p.choices[+b.dataset.choice]); grow(); say.focus(); p.draft = say.value;
  });
  grow();
  renderFeed(true);
}
function leavePlay() {
  if (P.busy) { toast('Wait for the reply to finish, or tap Stop.'); return; }
  document.body.classList.remove('playing');
  P.p = null; go('library');
}
/* ---------- stats panel (from My sheet) ---------- */
const BAR_COLORS = ['#f87171', '#a78bfa', '#fb923c', '#4ade80', '#60a5fa', '#f472b6', '#facc15', '#2dd4bf'];
function barDefs() {
  const defs = P.story?.statDefs || [];
  const flagged = defs.filter((d) => d.bar);
  if (flagged.length) return flagged;
  const lv = defs.filter((d) => (d.levels || []).some((l) => l && l.name));
  return (lv.length ? lv : defs).slice(0, 6);
}
function levelBand(d, v) {
  const ls = [...(d.levels || [])].filter((l) => l && l.name).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const cur = levelFor(d.levels, v); const i = cur ? ls.indexOf(cur) : -1;
  const lo0 = cur ? (cur.at ?? 0) : (d.min ?? 0), lo = lo0 < 0 && v >= 0 ? 0 : lo0, hi = ls[i + 1] ? ls[i + 1].at : (d.max ?? 100);
  return { cur, ls, pct: clamp(Math.round(100 * (v - lo) / Math.max(1, hi - lo)), 0, 100) };
}
function openStatPanel(focus) {
  const sh = sheetFor('player');
  const pinned = barDefs(), all = P.story.statDefs || [];
  const order = [...pinned, ...all.filter((d) => !pinned.includes(d))];
  const cards = order.map((d, i) => {
    const v = statEff(sh, d), b = levelBand(d, v), col = BAR_COLORS[i % BAR_COLORS.length];
    const mn = (d.min ?? 0) < 0 && v >= 0 ? 0 : (d.min ?? 0), open = maxOf(d) === Infinity, cur = d.pool ? poolCur(sh, d) : v;
    const pct = d.graded ? Number(sh.stats[d.id]?.pts) || 0 : d.pool ? clamp(Math.round(100 * cur / Math.max(1, v)), 0, 100) : open ? 0 : clamp(Math.round(100 * (v - mn) / Math.max(1, maxOf(d) - mn)), 0, 100);
    return `<div class="spc" id="spc-${esc(d.id)}" style="--c:${col}"><div class="row"><span class="si">${esc(d.icon || d.name.charAt(0))}</span><b class="grow">${esc(d.name)}</b><span class="faint small">${d.graded ? esc(statShow(sh, d)) : isLadder(d) ? `${esc(b.cur?.name || v)} / ${esc(b.ls[b.ls.length - 1].name)}` : `${d.pool ? `${cur} / ${v}` : open || (d.max ?? 100) >= 10000 ? v.toLocaleString('en-US') : `${v} / ${d.max ?? 100}`}${d.unit ? ' ' + esc(d.unit) : ''}`}</span></div>
      ${open && !d.pool ? '' : `<div class="st big"><i style="width:${Math.max(2, pct)}%"></i></div>`}
      ${b.ls.length ? `<details class="lvd"><summary><span class="dot"></span><span class="grow">${esc(b.cur?.name || '—')}</span><span class="chev">⌄</span></summary>
        <div class="lvls">${levelRows(sh, d)}</div>
        ${d.desc ? `<p class="lvdesc">${esc(d.desc)}</p>` : ''}</details>` : (d.desc ? `<p class="faint small" style="margin:8px 0 0">${esc(d.desc)}</p>` : '')}</div>`;
  }).join('');
  const w = sheetModal('Stats', `<div class="spanel">${cards}${hasMoney() ? `<div class="spc" style="--c:#fcd34d"><div class="row"><span class="si">💰</span><b class="grow">${esc(P.story.currency.name || 'Money')}</b><span class="small">${esc(fmtMoney(sh.money))}</span></div></div>` : ''}</div>
    <div class="row end" style="margin-top:14px"><button class="btn ghost" data-full>Full character sheet</button><button class="btn primary" data-close>Close</button></div>`,
    (w2) => w2.addEventListener('click', (e) => { if (e.target.closest('[data-full]')) { w2.remove(); openSheet('player'); } }));
  if (focus) setTimeout(() => w.querySelector('#spc-' + CSS.escape(focus))?.scrollIntoView({ block: 'center' }), 30);
}
/* the OOC-style status line at the top of a narrator message */
function stLine(st) {
  const parts = [st.date, st.time, st.weekday, st.location].map((x) => String(x || '').trim()).filter((x) => x && x !== '-');
  return parts.length ? `<button class="stline" data-scene>${esc(parts.join(' | '))}</button>` : '';
}
/* OOC-style INFO box, filled from the live sheet with the story's template */
function infoText() {
  const tpl = P.story?.infoTemplate; if (!tpl) return '';
  const sh = sheetFor('player'), defs = P.story.statDefs || [];
  const def = (id) => defs.find((d) => d.id === id);
  const cust = (t) => (sh.custom || []).find((x) => (x.title || '').toLowerCase() === t.toLowerCase())?.text || '-';
  const rels = () => {
    const met = P.story.cast.filter((c) => hasMet(P.p, c)).map((c) => ({ c, r: relOf(c) })).sort((a, b) => b.r.value - a.r.value).slice(0, 12);
    return met.length ? met.map(({ c, r }) => `${c.short || c.name} ${r.value}`).join(', ') : '-';
  };
  const st = P.p.status || {};
  const rellines = () => {
    const met = P.story.cast.filter((c) => hasMet(P.p, c)).map((c) => ({ c, r: relOf(c) })).sort((a, b) => b.r.value - a.r.value);
    return met.length ? met.map(({ c, r }) => { const rk = (c.role || '').match(/Rank\s+([A-Z+\-]+)/); return `${c.short || c.name}｜${rk ? rk[1] + '｜' : ''}${r.blurb || r.value}`; }).join('\n') : '-';
  };
  return tpl.replace(/\{(stat|level|custom|money|skills|items|rels|rellines|date|time|weekday|place|schedule|event)(?::([^}]+))?\}/g, (_, k, a) => {
    if (k === 'rellines') return rellines();
    if (['date', 'time', 'weekday', 'schedule', 'event'].includes(k)) { const v = st[k]; return (Array.isArray(v) ? v.map((x) => typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`.trim()).join('; ') : v) || '-'; }
    if (k === 'place') return st.location || '-';
    if (k === 'stat') { const d = def(a); return d ? statShow(sh, d) : '-'; }
    if (k === 'level') { const d = def(a); if (!d) return '-'; if (d.graded) return statShow(sh, d); const lv = levelFor(d.levels, statEff(sh, d)); return lv?.name || String(statEff(sh, d)); }
    if (k === 'custom') return cust(a);
    if (k === 'money') return hasMoney() ? fmtMoney(sh.money) : '-';
    if (k === 'skills') return sh.skills.length ? sh.skills.map((x) => x.name).join(', ') : '-';
    if (k === 'items') return sh.items.length ? sh.items.map((x) => x.name + ((x.qty ?? 1) !== 1 ? ' ×' + x.qty : '')).join(', ') : '-';
    if (k === 'rels') return rels();
    return '';
  });
}
function infoHtml() {
  const t = infoText(); if (!t) return '';
  return `<div class="infobox" data-info><div class="ih">INFO</div>${t.split('\n').map((l) => /^-{3,}\s*$/.test(l) ? '<div class="isep"></div>' : `<div class="il${l.length > 150 ? ' long' : ''}">${esc(l).replace(/(^|\|\s*)([^:|]{1,24}):/g, '$1<b>$2:</b>')}</div>`).join('')}</div>`;
}
function openScenePanel(st) {
  const present = (Array.isArray(st.present) ? st.present : []).map((x) => typeof x === 'string' ? { name: x } : x);
  const pl = placeForLocation(st.location);
  sheetModal(st.location || 'Scene', `${pl ? `<div class="splace" style="margin-top:0"><img src="${esc(imgUrl(pl.image))}" alt="${esc(pl.name)}"><figcaption>📍 ${esc(pl.name)}</figcaption></div>` : ''}
    <div class="kv"><dt>When</dt><dd>${esc([st.date, st.weekday, st.time].filter(Boolean).join(' · ') || '—')}</dd><dt>Where</dt><dd>${esc(st.location || '—')}</dd>${st.event ? `<dt>Event</dt><dd>${esc(st.event)}</dd>` : ''}</div>
    ${(Array.isArray(st.schedule) && st.schedule.length) || (typeof st.schedule === 'string' && st.schedule) ? `<div class="sh">Schedule</div><div class="sched">${(Array.isArray(st.schedule) ? st.schedule : [st.schedule]).map((x) => `<span class="pill s">${esc(typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`)}</span>`).join(' ')}</div>` : ''}
    ${present.length ? `<div class="sh">Here</div><div class="here">${present.map((x) => { const c = findChar(x.name); return `<div class="hc">${avatar(c ? portraitOf(c, 'neutral') : '', x.name, 40)}<div><b>${esc(x.name || '')} ${esc(x.emoji || '')}</b><div class="faint small">${esc(x.state || '')}</div></div></div>`; }).join('')}</div>` : ''}`, null);
}
function msgHtml(m, i, isLast) {
  const abs = P.base + i;
  const canon = (P.p.canon || []).some((c) => c.from === abs) ? `<span class="pill v lock">🔒 Canon</span>` : '';
  const edited = m.edited ? '<span class="faint small"> · edited</span>' : '';
  const streaming = isLast && P.busy;
  if (m.role === 'player') return `<div class="msg me" data-i="${abs}">${playerHtml(m.text)}${edited ? `<div class="meta">${edited}</div>` : ''}</div>`;
  if (m.role === 'ooc') return `<div class="msg me ooc" data-i="${abs}"><div class="olab">OOC</div><p>${inlineFmt(m.text)}</p></div>`;
  if (m.role === 'ooc-reply') return `<div class="msg aside ooc${streaming ? ' live' : ''}" data-i="${abs}"><div class="olab">Narrator · out of character</div><div class="rbody">${m.text ? readerHtml(m.text) : THINK_HTML('Thinking…')}</div>${streaming ? '' : changePills(m.d)}</div>`;
  if (m.role !== 'narrator') return `<div class="msg aside" data-i="${abs}"><p>${inlineFmt(m.text)}</p></div>`;
  const cmd = m.cmd ? `<span class="pill s cmdp">${esc(m.cmd)}</span>` : '';
  const sl = stLine(m.st || (isLast ? P.p.status || {} : {}));
  return `<div class="msg nar${streaming ? ' live' : ''}" data-i="${abs}">${sl}${canon || edited || cmd ? `<div class="meta">${cmd}${canon}${edited}</div>` : ''}
    <div class="rbody">${m.text ? readerHtml(m.text) : (streaming ? THINK_HTML() : '')}</div>
    ${m.note && !streaming ? `<div class="onote">${esc(m.note).replace(/\n/g, '<br>')}</div>` : ''}
    ${isLast && !streaming ? infoHtml() : ''}
    ${streaming ? '' : changePills(m.d)}
    ${isLast && !P.busy && m.partial ? `<div class="cut"><span>${esc(m.err || 'This reply was cut off.')}</span><button class="btn sm ghost" data-act="keep">Keep it</button><button class="btn sm primary" data-act="retry">Retry</button></div>` : ''}
  </div>`;
}
function renderFeed(stick) {
  const feed = $('#feed'); if (!feed) return;
  const start = Math.max(0, P.msgs.length - P.shown);
  const more = start > 0 || P.base > 0;
  const lastPlayerWaiting = !P.busy && P.msgs.length && P.msgs[P.msgs.length - 1].role === 'player';
  feed.innerHTML = (more ? `<button class="btn ghost sm block" data-act="earlier">Load earlier messages</button>` : '')
    + P.msgs.slice(start).map((m, k) => msgHtml(m, start + k, start + k === P.msgs.length - 1) + phoneMark(P.base + start + k + 1)).join('')
    + (lastPlayerWaiting ? `<div class="cut"><span>No reply yet.</span><button class="btn sm primary" data-act="retry">Get the reply</button></div>` : '')
    + '<div id="memWarn"></div>';
  P.streamEl = feed.querySelector('.msg.live .rbody');
  if (P.usage == null) { try { assemble(); } catch (_) {} }
  paintMemPill(); paintBg();
  const chips = $('#chips');
  const lastM = P.msgs[P.msgs.length - 1];
  const isAside = lastM && (lastM.role === 'ooc' || lastM.role === 'ooc-reply');
  if (lastM && lastM.role === 'narrator' && !lastM.partial && !P.busy && lastM.text && !(P.p.choices || []).length && !(lastM.choices || []).length && !lastM._chTried) {
    lastM._chTried = true; fillChoices(lastM).catch((e) => Diag.error('choices', e));   // also covers replies saved before this existed
  }
  chips.innerHTML = P.busy || !lastM || isAside || lastM.role !== 'narrator' || lastM.partial ? '' : (P.p.choices || []).map((c, i) => { const { action, speech } = splitChoice(c); return `<div class="chip"><button class="cedit" data-choice="${i}" aria-label="Edit this choice">${ICON.edit}</button><div class="cbody"><button class="ctext" data-choice="${i}">${action ? `<i>${esc(action)}</i> ` : ''}${speech ? `<q>${esc(speech)}</q>` : ''}</button><button class="cgo" data-go="${i}" aria-label="Send this choice">↑</button></div></div>`; }).join('');
  const send = $('#sendBtn');
  sendLook();
  if (stick) requestAnimationFrame(() => { const v = document.getElementById('view'); v.scrollTo(0, v.scrollHeight); });
}
/* send button: Stop while writing, Continue when the box is empty after a reply, otherwise Send */
function sendLook() {
  const send = $('#sendBtn'), say = $('#say'); if (!send || !say) return;
  const l = P.msgs[P.msgs.length - 1];
  const ooc = $('#oocBtn')?.getAttribute('aria-pressed') === 'true';
  const cont = !P.busy && !ooc && !say.value.trim() && l && (l.role === 'narrator' || l.role === 'ooc-reply') && !l.partial;
  send.innerHTML = P.busy ? ICON.stop : cont ? ICON.cont : ICON.send;
  send.setAttribute('aria-label', P.busy ? 'Stop' : cont ? 'Continue the scene' : 'Send');
  send.title = send.getAttribute('aria-label');
  send.classList.toggle('stop', P.busy);
}
let paintQ = null;
/* 'thinking' placeholder with a live seconds counter (P.t0 is set when a reply starts) */
const THINK_HTML = (label = 'The narrator is thinking…') => `<p class="think"><span class="tlab" data-l="${esc(label)}">${esc(label)}</span> <span class="tsec">${P.t0 ? Math.floor((Date.now() - P.t0) / 1000) : 0}s</span></p>`;
setInterval(() => { if (!P.busy || !P.t0) return; const s = Math.floor((Date.now() - P.t0) / 1000) + 's'; document.querySelectorAll('.think .tsec').forEach((e) => { e.textContent = s; });
  const w = P.wait, t = !w ? '' : w.queued ? 'Waiting for a background job to finish…' : `${w.who} is busy. Trying again in ${Math.max(0, Math.ceil((w.until - Date.now()) / 1000))}s…`;
  document.querySelectorAll('.think .tlab').forEach((e) => { const x = t || e.dataset.l; if (e.textContent !== x) e.textContent = x; }); document.querySelectorAll('.think .tsec').forEach((e) => { e.hidden = !!t; }); }, 250);
/* Gemini streams in large chunks, so the reply would land in a few big jumps. Reveal it at a steady
   reading pace instead: the shown length eases toward what has arrived, a little faster when far behind. */
const Typer = { target: '', shown: 0, raf: 0, waiters: [] };
function typerReset() { Typer.target = ''; Typer.shown = 0; if (Typer.raf) cancelAnimationFrame(Typer.raf); Typer.raf = 0; Typer.waiters.splice(0).forEach((f) => f()); }
function typerCut(t, n) {
  let s = t.slice(0, n);
  const open = s.lastIndexOf('[['); if (open > s.lastIndexOf(']]')) s = s.slice(0, open);   // never show half a picture tag
  return s;
}
function typerStep() {
  Typer.raf = 0;
  const left = Typer.target.length - Typer.shown;
  if (left > 0) {
    Typer.shown += Math.max(3, Math.ceil(left / 24));   // ~60 fps: catches up in well under a second
    paintNow(typerCut(Typer.target, Typer.shown));
  }
  if (Typer.shown < Typer.target.length) Typer.raf = requestAnimationFrame(typerStep);
  else Typer.waiters.splice(0).forEach((f) => f());
}
function typerDrain(ms = 2500) { return Typer.shown >= Typer.target.length ? Promise.resolve() : new Promise((res) => { Typer.waiters.push(res); setTimeout(res, ms); }); }
function paintStream(text) {
  if (text.length < Typer.shown) Typer.shown = 0;   // a new reply
  Typer.target = text;
  if (!Typer.raf) Typer.raf = requestAnimationFrame(typerStep);
}
function paintNow(text) {
  if (paintQ) { paintQ.text = text; return; }
  paintQ = { text };
  requestAnimationFrame(() => {
    const t = paintQ.text; paintQ = null;
    if (!P.streamEl) return;
    // update only the paragraphs that changed, so pictures already shown aren't rebuilt (no flicker)
    const tpl = document.createElement('template'); tpl.innerHTML = readerHtml(t) || THINK_HTML();
    const next = [...tpl.content.childNodes], el = P.streamEl;
    next.forEach((n, i) => { const cur = el.childNodes[i]; if (!cur) el.appendChild(n); else if (cur.nodeType !== n.nodeType || (cur.outerHTML ?? cur.textContent) !== (n.outerHTML ?? n.textContent)) cur.replaceWith(n); });
    while (el.childNodes.length > next.length) el.lastChild.remove();
  });
}
/* tapping a portrait in the story: who this is and where you stand with them */
function openWho(id, img, cap) {
  const c = P.story.cast.find((x) => x.id === id); if (!c) return;
  const met = hasMet(P.p, c), r = met ? relOf(c) : null, sc = relScale(), lv = r ? levelFor(sc.levels, r.value) : null, last = r?.log[r.log.length - 1];
  const mood = String(cap || '').split(' · ').pop();
  const w = sheetModal(c.name, `<img class="whoimg" src="${esc(imgUrl(img))}" alt="${esc(cap || c.name)}">
    <p class="muted small" style="margin:10px 0 0">${esc([c.role, mood && `Looks ${mood.toLowerCase()} here`].filter(Boolean).join(' · '))}</p>
    ${r ? `<div class="row" style="margin-top:12px"><b class="grow">${esc(lv?.name || 'Relationship')}</b><span class="rv">${r.value}<span class="faint">/${sc.max}</span></span></div>
    ${relBar(r.value)}${r.blurb ? `<p style="margin:10px 0 0">${esc(r.blurb)}</p>` : ''}
    ${last && last.why ? `<p class="muted small" style="margin:8px 0 0">Last change: ${last.delta ? `<b class="${last.delta < 0 ? 'neg' : 'posv'}">${last.delta > 0 ? '+' : ''}${last.delta}</b> ` : ''}${esc(last.why)}</p>` : ''}` : '<p class="muted" style="margin:12px 0 0">You haven\'t spoken with them yet.</p>'}
    <button class="btn primary block" data-wiki style="margin-top:16px">${ICON.book} Open wiki page</button>`);
  $('[data-wiki]', w).onclick = () => { w.remove(); openWiki('char', id); };
}
function onFeedClick(e) {
  const mb = e.target.closest('[data-mem]');
  if (mb) return runMemory(P.p);
  const tx = e.target.closest('[data-text]');
  if (tx) { e.stopPropagation(); return openPhone(tx.dataset.text); }
  const tb = e.target.closest('[data-tool]');
  if (tb) return onTool(tb.dataset.tool, +tb.dataset.i);
  const a = e.target.closest('[data-act]');
  if (a) {
    if (a.dataset.act === 'earlier') return loadEarlier();
    if (a.dataset.act === 'retry') return retryReply();
    if (a.dataset.act === 'keep') return keepReply();
  }
  const z = e.target.closest('[data-zoom]');
  if (z && z.dataset.who) return openWho(z.dataset.who, z.dataset.zoom, z.dataset.cap);
  if (z) {
    const w = document.createElement('div'); w.className = 'modal zoom';
    w.innerHTML = `<figure class="zfig"><img src="${esc(imgUrl(z.dataset.zoom))}" alt=""><figcaption>${esc(z.dataset.cap || '')}</figcaption></figure>`;
    w.onclick = () => w.remove(); document.body.appendChild(w);
    return;
  }
  if (P.busy || e.target.closest('button,a,summary,.chg')) return;
  if (window.getSelection && String(window.getSelection()).length) return;
  const il = e.target.closest('.infobox .il'); if (il && (il.classList.contains('long') || il.dataset.open)) { il.classList.toggle('long'); il.dataset.open = '1'; return; }
  const mel = e.target.closest('.msg[data-i]');
  if (mel) toggleTools(mel);
}
/* the model pill in the top bar, like OOC's "Basic ⌄" */
function modelShort() {
  const id = typeof PLATFORM !== 'undefined' ? PLATFORM.modelFor(P.p?.settings?.model || '') : '';
  const m = ((typeof PLATFORM !== 'undefined' && [...PLATFORM.cfg().models, ...PROVIDERS.models()]) || []).find((x) => x.id === id);
  if (PROVIDERS.split(id)) return String(m?.label || PROVIDERS.split(id).id).replace(/^[^:]*:\s*/, '').replace(/^.*\//, '').replace(/^Claude\s+/i, '').replace(/\s*\(.*\)$/, '');   // "Anthropic: Claude Sonnet 5.6" -> "Sonnet 5.6"
  const nm = String(m?.label || id || '').replace(/^gemini[\s-]+/i, '').replace(/-/g, ' ').replace(/^\d+(\.\d+)?\s+(?!flash|pro)/i, '').trim();   // "gemini-4-helium" -> "Helium", "Gemini 3.6 Flash" -> "3.6 Flash"
  return nm.replace(/\b[a-z]/g, (c) => c.toUpperCase()) || 'Narrator';
}
/* one line in the menu: is the latest turn in the cloud yet? */
function cloudLine() {
  const st = Cloud.state(); if (!st.on) return '';
  const t = st.at ? new Date(st.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const txt = { wait: 'Saving to the cloud…', busy: 'Saving to the cloud…', err: 'Last cloud save failed', pause: 'Autosave is paused: another device saved newer progress' }[st.s] || (t ? `Saved to the cloud at ${t}` : 'Cloud save is on');
  return `<div class="cline ${st.s || 'ok'}"><i></i><span class="grow">${txt}</span>${st.s === 'err' ? '<button class="link" data-m="cloud">Try again</button>' : ''}</div>`;
}
const cents = (usd) => (usd * 100).toFixed(usd < .1 ? 1 : 0) + '¢';
/* what the last reply cost, and the average of the last ten */
function costLine() {
  const paid = P.msgs.filter((m) => m.cost), by = paid.length ? paid[paid.length - 1].model : '', cs = paid.filter((m) => m.model === by).slice(-10).map((m) => m.cost); if (!cs.length) return '';   // the average covers one model only
  const c = cs[cs.length - 1], avg = cs.reduce((a, x) => a + x.usd, 0) / cs.length;
  const bs = P.msgs.filter((m) => m.cost && m.cost.bg != null).slice(-20).map((m) => m.cost.bg), bg = bs.reduce((a, x) => a + x, 0) / (bs.length || 1);
  return `<div class="cline cost"><span class="grow">Last reply${by && by !== 'default' ? ' (' + esc(modelName(by)) + ')' : ''} <b>${c.usd ? cents(c.usd) : 'free'}</b> · ${Math.round(100 * c.hit / (c.in || 1))}% cached${cs.length > 2 ? ` · average <b>${cents(avg)}</b>` : ''}${bs.length > 7 ? `<br>With background work: about <b>${cents(avg + bg)}</b> a turn` : ''}</span></div>`;
}
async function playMenu() {
  const w = document.createElement('div'); w.className = 'modal';
  w.innerHTML = `<div class="modal-card pmenu"><h3>${esc(P.p.name)}</h3>
    ${cloudLine()}${costLine()}
    <h4>Story</h4>
    <button class="btn block" data-m="wiki">${ICON.book} Wiki</button>
    <button class="btn block" data-m="rel">${ICON.heart} Relationships</button>
    <button class="btn block" data-m="sheet">${ICON.user} My sheet</button>
    <button class="btn block" data-m="goals">✓ Goals${openGoals(P.p).length ? ` (${openGoals(P.p).length})` : ''}</button>
    ${hasPlan(P.p) ? `<button class="btn block full" data-m="plan">${ICON.book} Story plan${esc(planLabel(P.p))}</button>` : ''}
    <button class="btn block full" data-m="note">${ICON.edit} User note${(P.p.settings.standingRule || '').trim() ? (P.p.settings.noteOn === false ? ' · off' : ' · on') : ''}</button>
    <h4>Memory</h4>
    <button class="btn block" data-m="mem">${ICON.brain} Memory</button>
    <button class="btn block" data-m="canon">${ICON.key} Canon</button>
    <button class="btn block full" data-m="ctx">${ICON.brain} Narrator context</button>
    <h4>This playthrough</h4>
    <button class="btn block" data-m="set">${ICON.gear} Settings</button>
    <button class="btn block" data-m="undo" ${Undo.stack.length ? '' : 'disabled'}>↶ Undo${Undo.stack.length ? ' ' + esc(Undo.stack[Undo.stack.length - 1].label) : ''}</button>
    <button class="btn block" data-m="rename">${ICON.edit} Rename</button>
    <button class="btn block" data-m="story">${ICON.book} Open story</button>
    <button class="btn danger block full" data-m="del">${ICON.trash} Delete playthrough</button>
    <button class="btn ghost block full" data-m="x">Close</button></div>`;
  document.body.appendChild(w);
  w.onclick = async (e) => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== w) return;
    w.remove(); const m = b?.dataset.m;
    if (m === 'cloud') Cloud.soon(0);
    if (m === 'ctx') openContextViewer();
    if (m === 'set') openPlaySettings();
    if (m === 'undo') undoLast();
    if (m === 'canon') openCanon();
    if (m === 'note') openUserNote();
    if (m === 'goals') openGoals_();
    if (m === 'plan') openPlan();
    if (m === 'mem') openMemory();
    if (m === 'wiki') openWiki();
    if (m === 'rel') openRelPanel();
    if (m === 'sheet') openSheet('player');
    if (m === 'rename') { const n = await promptDlg('Rename playthrough', P.p.name); if (n && n.trim()) { P.p.name = n.trim(); await PlayStore.saveMeta(); $('#topbar .title').textContent = P.p.name; } }
    if (m === 'story') { if (P.busy) return toast('Wait for the reply to finish.'); document.body.classList.remove('playing'); const st = P.story; P.p = null; await openStory(st.id); }
    if (m === 'del') {
      if (P.busy) return toast('Wait for the reply to finish.');
      if (!(await confirmDlg('Delete this playthrough?', `"${P.p.name}" and all its messages will be deleted. This can't be undone.`, 'Delete', true))) return;
      const id = P.p.id; document.body.classList.remove('playing'); P.p = null;
      await withLoading('Deleting the playthrough…', () => Lib.deletePlay(id)); toast('Playthrough deleted'); go('library');
    }
  };
}

/* ---------- narrator context viewer ---------- */
async function openContextViewer() {
  const saved = (await Store.get('cx-' + P.p.id).catch(() => null)) || [];
  const next = assemble();
  const views = [{ label: 'Next reply (preview)', at: Date.now(), model: P.p.settings.model, histCount: next.histCount, histChars: next.histChars, trimmed: next.trimmed, usage: next.usage,
    total: next.turns.reduce((a, t) => a + t.content.length, 0), sections: next.sections.map(([h, t]) => ({ h, t })) },
    ...saved.map((x, i) => ({ ...x, label: i === 0 ? 'Last reply' : `${i + 1} replies ago` }))];
  const w = document.createElement('div'); w.className = 'modal sheet';
  const tok = (n) => '~' + Math.round(n / 4).toLocaleString() + ' tokens';
  const body = (v) => {
    const max = Math.max(...v.sections.map((s) => s.t.length), v.histChars, 1);
    return `<dl class="kv"><dt>Model</dt><dd>${esc(typeof PLATFORM !== 'undefined' ? PLATFORM.modelFor(v.model || '') : (v.model || 'auto'))}</dd>
      <dt>Total sent</dt><dd>${v.total.toLocaleString()} characters · ${tok(v.total)}</dd>
      <dt>Story history</dt><dd>${v.histCount} raw messages · ${v.histChars.toLocaleString()} characters${v.trimmed ? ` · ${v.trimmed} older left out` : ''}</dd>
      ${v.usage != null ? `<dt>Context used</dt><dd>${Math.round(v.usage * 100)}% of ${limitOf(P.p).toLocaleString()} tokens</dd>` : ''}
      <dt>When</dt><dd>${esc(new Date(v.at).toLocaleString())}</dd></dl>
      <div class="cxlist">${v.sections.map((s, i) => `<details><summary><span class="grow">${esc(s.h)}</span><span class="faint">${tok(s.t.length)}</span>
        <span class="bar"><i style="width:${Math.max(2, Math.round(100 * s.t.length / max))}%"></i></span></summary><div class="log">${esc(s.t)}</div></details>`).join('')}
        <details><summary><span class="grow">Story history (raw messages)</span><span class="faint">${tok(v.histChars)}</span><span class="bar"><i style="width:${Math.max(2, Math.round(100 * v.histChars / max))}%"></i></span></summary><p class="muted" style="margin:8px 4px">The newest ${v.histCount} messages, sent as they appear in the chat.</p></details></div>`;
  };
  w.innerHTML = `<div class="modal-card wide" role="dialog" aria-modal="true"><div class="row"><h3 class="grow">Narrator context</h3><button class="icon-btn" data-x aria-label="Close">✕</button></div>
    <div class="scroll-tabs">${views.map((v, i) => `<button class="tab" data-v="${i}" aria-selected="${i === 0}">${esc(v.label)}</button>`).join('')}</div>
    <div id="cxBody">${body(views[0])}</div></div>`;
  document.body.appendChild(w);
  w.onclick = (e) => {
    if (e.target === w || e.target.closest('[data-x]')) return w.remove();
    const t = e.target.closest('[data-v]');
    if (t) { $$('[data-v]', w).forEach((b) => b.setAttribute('aria-selected', b === t)); $('#cxBody', w).innerHTML = body(views[+t.dataset.v]); }
  };
}
