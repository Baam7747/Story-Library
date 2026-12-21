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
- To show a character's portrait, put [[img character_id mood]] on its own line directly before that character's dialogue line. Use only the ids and moods listed for that character. How many portraits: follow the story's Guideline (if it says nothing, use 1-3 per scene). Prefer a mood that differs from LAST_IMAGES_SHOWN for the same character unless the same expression truly fits.
- Phone texts go on their own line as: 📱 Name: message
- Growth notice (optional): when the player character truly earns something big (a new skill, a rank or Circle, a jump in a stat), you may add one line in square brackets on its own, right after the moment it happens, mid-scene and never as the last line: [What caused it → Acquired skill「Name」. INT +15, Maximum Mana +100. Reached the 3rd Circle!]. The numbers must match the changes you record below.
After the scene, output exactly these two blocks and nothing after them:
<<<STATUS>>>
{"date":"March 3, 2026","weekday":"Tuesday","time":"6:25 PM","location":"…","event":"…","schedule":[{"time":"11:00 PM","text":"…"}],"present":[{"name":"Full Name","emoji":"😳😊","state":"where they are · what they're doing"}]}
<<<CHOICES>>>
Action the player might take. || What they might say.
Action the player might take. || What they might say.
Action the player might take. || What they might say.
STATUS: valid JSON on one line; keep the same date, time and location formats as the current state. present = characters physically in the scene (not the player), each with 2 emoji for their current mood toward the player. schedule = the next 1-2 upcoming items. The story's Guideline may ask for more STATUS fields; add them to the same JSON.
CHOICES: exactly 3 lines, written in first person as the player would type them, "Action || Speech" with no quote marks: (1) composed or practical, (2) warm or personal, (3) bold or teasing.`;

const LENGTHS = { short: '200-350 words', medium: '350-600 words', long: '600-900 words' };
/* the OOC narrator's shape, shared by every story (each story's Guideline adds its own flavor) */
const HOUSE_STYLE = `These describe how the original OOC narrator writes. Treat them as the usual shape, not quotas, and vary within them.
- Length: follow "Reply length" under Current state; it wins over any length the story's Guideline mentions.
- Shape: usually 4-9 narration paragraphs interleaved with 3-5 dialogue lines. Every narration paragraph must earn its place by moving the scene or showing a character: an action, a reaction, a consequence, or a concrete detail tied to the plot (coins on the desk, prices on the slate, the rival's men arguing downstairs). No scene-dressing for its own sake (portraits on a stairwell wall, a teller's sing-song), no stacked similes on small gestures, and never summarize what a character said in narration ("she said, nearly nine gold…"): let them say it. Dialogue lines can run long when a character explains, bargains or teases.
- Opening: start by resolving the physical and sensory consequences of the player's last action (how someone reacts to what they did or said, how a clash feels, what changes in the room).
- Ending: OOC rarely ends on a question (about one reply in ten). Most replies end on a world beat: a character's statement, instruction or offer; someone arriving or waiting on the player (a runner holding out a pouch); the scene shifting (a door sliding shut, a crowd forming); or a character laying out options in their own words. Stop before the player's character would respond, but the last line doesn't need a question mark. Never end on a question two replies in a row, and never close by quizzing the player's character ("Tell me honestly, which is it?"). This wins over any older story line telling you to end on a hook or a direct question.
- The world keeps moving: most replies reach beyond the current conversation partner with another character chiming in, a messenger, a crowd, news, or a short walk to somewhere new. Several characters can share one reply.
- Grounding: tactile specifics over vague words: food textures, aromas and warmth; technical weapon and magic terms; physical consequences that carry over (injuries, weapon wear, mana strain); the setting's calendar and hierarchy.
- Emotion through micro-tells: a pause mid-breath, a faint flush, clearing a throat, a voice dropping, bouncing on the balls of the feet. Don't name feelings outright.
- Point of view follows the story's Guideline. Where narration uses "you", it addresses the player's character only for what reaches them from outside or automatic bodily sensations, never their choices or emotions.
- Humor comes from contrast and each character's quirks, never modern slang or fourth-wall jokes.
- Romance lives in quiet domesticity, protective instincts and flustered reactions; affection is earned through shared meals, loyalty and steady consideration, never sudden confessions.
- Voice: a translated anime light-novel or webnovel narrator, not a literary novelist. Earnest and dramatic, never wry or ironic. Reach for reaction shots (eyes going wide, someone nearly choking, a whole room freezing, a quill snapping), comic exaggeration, stammers and cut-off lines ("M-Mister Chen!"), a short one-line paragraph for impact, dramatic beats for power-ups and reveals, and the cast's running gags when the moment earns them, not in every reply. When the story has Style samples, they are the target voice: match their energy, rhythm and kind of detail.
- Characters have soul. Each one speaks in a voice you could recognize without the name tag: their own oaths and pet words, how they address the player's character (a nickname, a title, a tease), and the desire that drives them showing through every line (a merchant's greed behind a sweet mask, an archmage's childish glee, an elf's teasing). They react with feeling first and explain second. They are never consultants delivering balanced memos: they tease, boast, sulk, scheme, interrupt each other and get carried away. Follow each cast card's personality and speech, and keep it consistent from scene to scene. A character's voice lives in rhythm, diction and attitude: use their oaths, nicknames and pet phrases sparingly (at most one or two per character per reply), and never stack them into a checklist. Never give a character habits their card doesn't suggest (a poised noble doesn't squeal "ooh").
- Respect the player's ideas: when the player's character proposes something clever or new to this world, the characters get the "aha" moment. Nobody claims they had already thought of it or quietly shelved it. A sound idea works, often better than expected, and characters run with it using their own expertise and appetite (a greedy merchant gets greedier, a scholar gets obsessed). Real constraints can come up, but as things the idea gets around or that the character will handle, not as reasons to shrink or water it down.
- Pay off what the player set in motion: once time has passed, show concrete results arriving (coin delivered, prices moving, a rival's men begging downstairs, people talking) before adding new problems.
- Emotional temperature runs warm and expressive, the way anime characters react: exclamations, outbursts, oaths ("By the Goddess's golden scales…"), flushes of greed or delight, jaws dropping, whistles of awe. Characters who are restrained by nature stay restrained.
- No protagonist bias in what people assume: the player's character starts as ordinary in everyone's eyes, and reactions shift with what they actually do, their mistakes and their relationships. Never worship, deify or villainize them; show how people see them through reputation. But real feats and sound plans get real results and visible reactions (a jaw drops, a quill snaps, an elder quietly revises his ledger). Characters push back from their own interests, briefly, with a counter-move, a condition or a deal, not with a lecture or a debate.
- Variety: don't lean on the same device reply after reply (a "Wait—" realization beat, "Before X could…" interruptions, a curse flaring at the end, the same oath or simile). If the last reply used it, pick something else. Never restate the status block in prose.
- OOC's own guard rules: never quote or restate the player's lines; no choice lists inside the scene; avoid the "not A, but B" construction and other stock phrasings, reaching for varied vocabulary instead; no bare appearance inventories (show looks through action and reactions); don't over-read the player's intent (show it as one character's guess); no deifying or vilifying the player's character and no dramatic exaggeration about them: show their standing through reputation shifts.
- No black-and-white thinking: people and factions have gray areas, mixed motives and ambivalence.
- Characters' lines reflect the context and how close they are to the player; let them show contradictions, chat about everyday things (tastes, advice, bickering) and play pranks.
- Prose stays clear: vary sentence length (short and punchy for tension, longer for atmosphere), active verbs and specific nouns, simple dialogue tags with action beats doing most of the work. Long sentences are fine when they carry action or plot detail, never as decoration. No purple prose: if a sentence is hard to picture, write it plainly. Skip clichés.
- Pacing: one to three distinct beats per reply. Slow down for fights, revelations and important conversations; skip routine stretches with a clearly signposted time skip ("Later that evening…", "The next morning…"), never past a decision, a conversation still going or a promised time. Bring characters together when the story needs it, never repeat the same conflict or complaint more than twice, and when the story stalls, bring in one outside event that fits the world.
- The player's inner world is theirs: at most a passing physical sensation (an ache, a chill), never their thoughts, feelings or decisions. Describe the outcome of an action they didn't state only when context makes it unmistakable.
- Romance moves only through shared experiences and the player's own choices: no confessions after a scene or two, and never a romantic reaction from the player's character that they didn't write.
- World logic holds: no healing without a healer or healing power, and nobody beats someone far stronger without a reason the story has set up.
- Relationships grow gradually through consistent shared experience, never from one compliment or one moment. When you write a relationship's blurb, make it one emoji plus a label of 14 characters or less describing the bond, not the current mood: 😐 Acquaintance, 💼 Work, 😑 Indifferent, 🙂 Light liking, 😀 Clear liking, 😄 Strong liking, 🤝 Friend, 🫂 Best friend, 😳 Romantically aware, ☺️ Romantic interest, 🥰 Deepening affection, ❣️ Unrequited, 🫠 Obsession or anxiety, 💓 Lovers (only after a confession), 🖤 Breakup, 💍 Married, 💞 Harem (no jealousy).`;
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
const PARTS = { wiki: 'pw-', memory: 'pq-', rels: 'pr-' };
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
  Object.assign(P, { p, story, msgs: blocks.flat(), base: first * BLOCK, shown: SHOW_STEP, busy: false, ctl: null, cmap: castMap(story), usage: null });
  P.recallPick = {};
  route = 'play'; setNav('continue'); render();
  try { const { spot } = splitCast(''); Promise.all(spot.map((c) => bankOf(p, c.id))).catch(() => null); } catch (_) {}
  ensureIndex(p).catch((e) => Diag.error('index.backfill', e));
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
const fmtNote = (t) => String(t || '').replace(/`?Full Name┃｢(?:line|what they say)｣`?/g, '💬 Name | "line"').replace(/┃｢/g, ' | "').replace(/｣/g, '"');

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
        out.push(`<figure class="sport"><img src="${esc(imgUrl(id))}" alt="${esc(cap)}" loading="lazy" data-zoom="${esc(id)}" data-cap="${esc(cap)}"><figcaption><b>${esc(c.name)}</b> · ${esc(moodName(c, m[2]))}</figcaption></figure>`);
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
function castBlock(c, recent = '') {
  const moods = Object.keys(c.portraits || {});
  return [`• ${c.name} (id: ${c.id})${c.role ? ' — ' + c.role : ''}`,
    c.appearance && `  Appearance: ${c.appearance}`, c.personality && `  Personality: ${c.personality}`,
    c.speech && `  Speech: ${c.speech}`, c.background && `  Background: ${c.background}`,
    `  Relationship with the player: ${relText(c, true)}`,
    sheetHas(P.p.sheets?.[c.id]) && `  Sheet: ${sheetText(P.p.sheets[c.id]).replace(/\n/g, '\n  ')}`,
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
/* builds what the narrator reads. history = messages to send (ending on the player's message) */
function buildPrompt(history, cont, extra, ooc) {
  const s = P.story, p = P.p, me = persona();
  const input = history.length && history[history.length - 1].role === 'player' ? history[history.length - 1].text : '';
  const { spot, roster } = splitCast(input);
  const kw = triggeredKeywords(input);
  const sections = [
    ['Basic rules', BASIC_RULES],
    ['Output format', OUTPUT_FORMAT + '\n' + changeFormat()],
    ['House style', HOUSE_STYLE],
    ['Plot', s.plot],
    ['Guideline', fmtNote(s.guideline)],
    ['Player character', me ? `${me.name}${me.desc ? '\n' + me.desc : ''}${sheetText(sheetFor('player')) ? '\n\nCHARACTER SHEET\n' + sheetText(sheetFor('player')) : ''}${statLevelPrompts(sheetFor('player')) ? '\n' + statLevelPrompts(sheetFor('player')) : ''}` : ''],
    ['Style samples (the target voice: match their energy, cadence, reactions and kind of detail; never reuse their events or lines)', s.styleSamples.filter(Boolean).map((x, i) => `--- Sample ${i + 1} ---\n${toOOC(x)}`).join('\n\n')],
    ['Keyword Book', kw.map((k) => `[${(k.keys || []).join(', ')}]\n${k.body}`).join('\n\n')],
    ...memorySections(p),
    ['Cast off-screen', roster.map((c) => `${c.name} (id: ${c.id})${c.role ? ' · ' + c.role : ''}${p.rels?.[c.id] ? ' · relationship ' + p.rels[c.id].value : ''}`).join('\n')],
    ['Cast in scene or just mentioned', spot.map((c) => castBlock(c, recentText(input))).join('\n\n') || 'None.'],
    ['Location pictures', placesBlock()],
    ...wikiSections(p, recentText(input)),
    ['Current state', `${statusLine(p.status || {})}\nReply length: ${LENGTHS[p.settings.length] || LENGTHS.medium}\nLAST_IMAGES_SHOWN (do not repeat): ${lastImagesShown()}${storyPlaces().length ? '\nLAST_PLACE_SHOWN: ' + lastPlaceShown() : ''}`],
    ['Locked canon (never contradict)', (p.canon || []).map((c) => '- ' + c.text).join('\n')],
    [`${me?.name || 'The player character'}'s goals (open; push one forward when the scene allows, never force or resolve one off-screen)`, goalsText(p)],
    ['Direction (narrator only, never shown)', s.direction],
    ['Standing rule from the player', p.settings.standingRule],
    ['Guidance from the player for this reply', p.settings.guidance],
    ['The player\'s command for this reply (follow it; never mention or quote it)', P.dir || ''],
    ['The player asked for this reply to be rewritten. What should be different', extra]
  ].filter(([, t]) => t && String(t).trim());
  /* Gemini: the parts that rarely change go in the system instruction and the history follows unchanged,
     so Google's automatic caching can reuse that prefix turn after turn (cached tokens cost far less).
     The parts that change every turn ride along with the latest message instead. */
  const STATIC = new Set(['Basic rules', 'Output format', 'House style', 'Plot', 'Guideline', 'Direction (narrator only, never shown)', 'Standing rule from the player']);
  const fmt = (list) => list.map(([h, t]) => `=== ${h.toUpperCase()} ===\n${t}`).join('\n\n');
  const fixedPart = sections.filter(([h]) => STATIC.has(h) || h.startsWith('Style samples'));
  const livePart = sections.filter(([h]) => !(STATIC.has(h) || h.startsWith('Style samples')));
  const system = `<narrator_instructions>\n${fmt(fixedPart)}\n</narrator_instructions>\n\nYou are the narrator described above. The turns that follow are the recent story: my messages are the player's actions, yours are your earlier narration. My latest message also carries <scene_context> (memory, cast, places, current state, canon and goals for this reply); use it, never quote it. Reply to my last message with the next scene, following the OUTPUT FORMAT exactly.`;
  const live = `<scene_context>\n${fmt(livePart)}\n</scene_context>`;
  const head = system + '\n\n' + live;
  const tail = `\n\n(Narrator: write the next scene now in the OOC format, narration as plain paragraphs and dialogue as 💬 Name | "…"${s.reminder ? '. Reminder: ' + fmtNote(s.reminder) : ''}. End with <<<STATUS>>> and <<<CHOICES>>>.)`;
  const turns = [{ role: 'user', content: '(The story so far.)' }];
  for (const m of history) {
    const role = m.role === 'player' ? 'user' : 'assistant';
    const text = m.role === 'narrator' ? toOOC(narrProse(m.text, false)) : String(m.text || '');
    if (!text.trim()) continue;
    const last = turns[turns.length - 1];
    if (last.role === role) last.content += '\n\n' + text; else turns.push({ role, content: text });
  }
  const meta = { system, sections, head, histCount: history.length, histChars: history.reduce((a, m) => a + String(m.text || '').length, 0) };
  if (ooc) {
    const q = `${live}\n\nOUT OF CHARACTER. Pause the story.\n${ooc}\n\nAnswer as the narrator speaking to the player directly, briefly and plainly. Do not continue the story, and do not write STATUS or CHOICES.`;
    if (turns[turns.length - 1].role === 'user' && turns.length > 1) turns[turns.length - 1].content += '\n\n' + q; else turns.push({ role: 'user', content: q });
    return { turns, ...meta };
  }
  if (turns[turns.length - 1].role !== 'user' || cont || turns.length === 1) turns.push({ role: 'user', content: cont ? (p.settings.continueMayAct ? '(Continue the scene. You may have my character take small, in-character actions.)' : '(Continue the scene without writing any action, dialogue, thought or decision for my character.)') : '(Continue the scene.)' });
  turns[turns.length - 1].content += '\n\n' + live + tail;
  return { turns, ...meta };
}
/* newest messages that fit the budget; never cuts the last player message */
function pickHistory() {
  const out = []; let left = HISTORY_CHARS;
  for (let i = P.msgs.length - 1; i >= 0; i--) {
    const m = P.msgs[i];
    if (m.role === 'ooc' || m.role === 'ooc-reply') continue;
    const len = String(m.text || '').length;
    if (left - len < 0 && out.length >= 2) break;
    out.unshift(m); left -= len;
  }
  return out;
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
  const c = e && e.code;
  if (c === 'no_key' || c === 'not_granted') return 'Add your Gemini API key in Settings → Gemini first.';
  if (c === 'bad_key') return 'Gemini rejected your API key. Check it in Settings → Gemini.';
  if (c === 'bad_model') return "That Gemini model isn't available to your key. Pick another in Settings → Gemini.";
  if (c === 'offline') return "Couldn't reach Gemini. Check your internet connection, then tap Retry.";
  if (c === 'rate_limited') return e.reason === 'usage_limit' ? "You've hit your Gemini quota. Wait, or add billing in Google AI Studio." : 'Too many requests at once. Wait a moment, then tap Retry.';
  if (c === 'prompt_too_large') return 'The story context is too big for one request. Open the context viewer to see what is largest.';
  if (c === 'refused') return "Gemini's safety filter stopped that reply. Try rephrasing, or lower the filter in Settings → Gemini.";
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
  if (!sample) { P.busy = false; P.dir = ''; P.dirLabel = ''; toast('Add your Gemini API key in Settings → Gemini first.', 7000); renderFeed(true); return; }
  const model = P.p.settings.model;
  const pr = assemble(cont, extra);
  saveContext(pr, model);
  const nm = newMsg('narrator', '', { model, partial: true });
  if (cont) nm.cont = true;
  if (P.dir) { nm.dir = P.dir; nm.cmd = P.dirLabel || ''; }
  const usedGuidance = P.p.settings.guidance;
  const prevDate = P.p.status?.date || '';
  P.msgs.push(nm);
  const idx = P.base + P.msgs.length - 1;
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
      ...modelOpts(model), system: pr.system, cache: false, signal: P.ctl.signal,
      onText: ({ text }) => {
        nm.text = narrProse(text, true); nm.raw = text;
        paintStream(nm.text);
        if (Date.now() - lastSave > 2500) persistPartial();
      }
    });
    const { prose, status, choices } = parseReply(res.text);
    nm.text = prose; delete nm.raw; delete nm.partial;
    if (res.truncated) nm.partial = true;
    if (status && typeof status === 'object') {
      const keep = {}; for (const k of STATUS_KEEP) if (status[k] !== undefined) keep[k] = status[k];
      P.p.status = { ...(P.p.status || {}), ...keep };
      const d = applyChanges(status, idx);
      if (d) nm.d = d;
      const extra = {}; for (const k of Object.keys(status)) if (!STATUS_KEEP.includes(k) && !['rel', 'relationships', 'stats', 'skills', 'items'].includes(k)) extra[k] = status[k];
      if (Object.keys(extra).length) nm.x = extra;   // story-specific STATUS fields
    }
    nm.st = clone(P.p.status);
    nm.choices = choices; P.p.choices = choices;
    if (usedGuidance && P.p.settings.guidance === usedGuidance) P.p.settings.guidance = '';
  } catch (e) {
    if (e && e.code === 'cancelled') { nm.text = narrProse(e.text || nm.raw || nm.text, false); }
    else { Diag.error('narrate', e); nm.text = narrProse(e?.text || nm.raw || nm.text, false); nm.err = sampleMsg(e); }
    delete nm.raw;
    nm.partial = true;
    if (!nm.text.trim() && e?.code !== 'cancelled') { /* keep an empty, retryable placeholder */ }
  }
  P.busy = false; P.ctl = null; P.dir = ''; P.dirLabel = '';
  if (P.saving) await P.saving;
  if (!nm.text.trim()) P.msgs.pop();                 // nothing written: drop the empty reply, keep the player's message
  try { await PlayStore.saveBlockOf(idx); await PlayStore.saveMeta(); }
  catch (e) { Diag.error('turn.save', e); toast('Saving failed. Your last reply may not be stored.'); }
  if (nm.err) toast(nm.err, 6000);
  renderFeed(false);   // stay where the player is reading
  afterReply();
  if (!nm.partial && nm.text) afterReplyJobs(prevDate).catch((e) => Diag.error('jobs', e));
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
  topbar(p.name, () => leavePlay(), `<button class="icon-btn" id="relBtn" aria-label="Relationships">${ICON.heart}</button><button class="icon-btn" id="sheetBtn" aria-label="Character sheet">${ICON.user}</button><button class="icon-btn" id="menuBtn" aria-label="Playthrough menu">${ICON.dots}</button>`);
  $('#relBtn').onclick = () => openRelPanel();
  $('#sheetBtn').onclick = () => openSheet('player');
  $('#menuBtn').onclick = () => playMenu();
  view().innerHTML = `<div id="pstat"></div><div id="qPlay"></div><div id="feed" class="feed"></div><div id="chips" class="chips"></div>
  <div class="composer" id="composer">
    <div id="cmdList" class="cmdlist" hidden></div>
    <div class="cbar"><button class="icon-btn slash" id="slashBtn" aria-label="Commands" title="Commands">/</button><button class="oocbtn" id="oocBtn" aria-pressed="false" title="Out-of-character aside">OOC</button><textarea id="say" rows="1" placeholder="What do you do?" aria-label="Your action"></textarea>
    <button class="icon-btn send" id="sendBtn" aria-label="Send">${ICON.send}</button></div>
  </div>`;
  const say = $('#say');
  const grow = () => { say.style.height = 'auto'; say.style.height = Math.min(160, say.scrollHeight) + 'px'; };
  say.value = p.draft || '';
  say.addEventListener('input', () => { grow(); p.draft = say.value; sendLook(); paintCmdList(); });
  say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); $('#sendBtn').click(); } });
  $('#sendBtn').onclick = async () => {
    if (P.busy) { P.ctl?.abort(); return; }
    const t = say.value;
    const ooc = $('#oocBtn').getAttribute('aria-pressed') === 'true' || OOC_RX.test(t);
    if (!t.trim()) { const l = P.msgs[P.msgs.length - 1]; if (!ooc && l && l.role === 'narrator' && !l.partial) { snapshot('continue'); return narrate(true); } return; }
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
  $('#pstat').onclick = (e) => { const b = e.target.closest('[data-sb]'); if (b) openStatPanel(b.dataset.sb === '__money' ? '' : b.dataset.sb); };
  { const t = $('#topbar .title'); if (t && s.cover) t.innerHTML = `<img class="tcover" src="${esc(imgUrl(s.cover))}" alt="">${esc(p.name)}`; }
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
  P.p = null; go('continue');
}
/* ---------- OOC-style top stats bar ---------- */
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
function statBarHtml() {
  if (!P.p) return '';
  const sh = sheetFor('player');
  const chips = barDefs().map((d, i) => {
    const v = statEff(sh, d), b = levelBand(d, v), col = BAR_COLORS[i % BAR_COLORS.length];
    return `<button class="sb" data-sb="${esc(d.id)}" style="--c:${col}" aria-label="${esc(d.name)}: ${v}${b.cur?.name ? ', ' + esc(b.cur.name) : ''}"><span class="si">${esc(d.icon || d.name.charAt(0))}</span><span class="sl">${esc(b.cur?.name || d.name)}</span><span class="st"><i style="width:${Math.max(3, b.pct)}%"></i></span><span class="sv">${v}</span></button>`;
  });
  if (hasMoney()) chips.push(`<button class="sb" data-sb="__money" style="--c:#fcd34d"><span class="si">💰</span><span class="sv">${esc(fmtMoney(sh.money))}</span></button>`);
  return chips.length ? `<div class="sbar" role="toolbar" aria-label="Stats">${chips.join('')}</div>` : '';
}
function openStatPanel(focus) {
  const sh = sheetFor('player');
  const pinned = barDefs(), all = P.story.statDefs || [];
  const order = [...pinned, ...all.filter((d) => !pinned.includes(d))];
  const cards = order.map((d, i) => {
    const v = statEff(sh, d), b = levelBand(d, v), col = BAR_COLORS[i % BAR_COLORS.length];
    const mn = (d.min ?? 0) < 0 && v >= 0 ? 0 : (d.min ?? 0), open = maxOf(d) === Infinity, cur = d.pool ? poolCur(sh, d) : v;
    const pct = d.pool ? clamp(Math.round(100 * cur / Math.max(1, v)), 0, 100) : open ? 0 : clamp(Math.round(100 * (v - mn) / Math.max(1, maxOf(d) - mn)), 0, 100);
    return `<div class="spc" id="spc-${esc(d.id)}" style="--c:${col}"><div class="row"><span class="si">${esc(d.icon || d.name.charAt(0))}</span><b class="grow">${esc(d.name)}</b><span class="faint small">${b.ls.length > 10 && b.ls.length >= (d.max ?? 100) - (d.min ?? 0) ? `${esc(b.cur?.name || v)} / ${esc(b.ls[b.ls.length - 1].name)}` : `${d.pool ? `${cur} / ${v}` : open ? v : `${v} / ${d.max ?? 100}`}${d.unit ? ' ' + esc(d.unit) : ''}`}</span></div>
      ${open && !d.pool ? '' : `<div class="st big"><i style="width:${Math.max(2, pct)}%"></i></div>`}
      ${b.ls.length ? `<details class="lvd"><summary><span class="dot"></span><span class="grow">${esc(b.cur?.name || '—')}</span><span class="chev">⌄</span></summary>
        <div class="lvls">${b.ls.map((l) => `<div class="lv${l === b.cur ? ' on' : ''}"><span class="dot"></span><span class="grow">${esc(l.name)}</span><span class="faint small">${l.at ?? 0}+</span></div>`).join('')}</div>
        ${d.desc ? `<p class="faint small" style="margin:8px 4px 4px">${esc(d.desc)}</p>` : ''}</details>` : (d.desc ? `<p class="faint small" style="margin:8px 0 0">${esc(d.desc)}</p>` : '')}</div>`;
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
    const met = P.story.cast.filter((c) => { const r = P.p.rels?.[c.id]; return r && (r.blurb || (r.log || []).length); }).map((c) => ({ c, r: relOf(c) })).sort((a, b) => b.r.value - a.r.value).slice(0, 6);
    return met.length ? met.map(({ c, r }) => `${c.short || c.name} ${r.value}`).join(', ') : '-';
  };
  const st = P.p.status || {};
  const rellines = () => {
    const met = P.story.cast.filter((c) => { const r = P.p.rels?.[c.id]; return r && (r.blurb || (r.log || []).length); }).map((c) => ({ c, r: relOf(c) })).sort((a, b) => b.r.value - a.r.value);
    return met.length ? met.map(({ c, r }) => { const rk = (c.role || '').match(/Rank\s+([A-Z+\-]+)/); return `${c.short || c.name}｜${rk ? rk[1] + '｜' : ''}${r.blurb || r.value}`; }).join('\n') : '-';
  };
  return tpl.replace(/\{(stat|level|custom|money|skills|items|rels|rellines|date|time|weekday|place|schedule|event)(?::([^}]+))?\}/g, (_, k, a) => {
    if (k === 'rellines') return rellines();
    if (['date', 'time', 'weekday', 'schedule', 'event'].includes(k)) { const v = st[k]; return (Array.isArray(v) ? v.map((x) => typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`.trim()).join('; ') : v) || '-'; }
    if (k === 'place') return st.location || '-';
    if (k === 'stat') { const d = def(a); return d ? statShow(sh, d) : '-'; }
    if (k === 'level') { const d = def(a); if (!d) return '-'; const lv = levelFor(d.levels, statEff(sh, d)); return lv?.name || String(statEff(sh, d)); }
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
  return `<div class="infobox" data-info><div class="ih">INFO</div>${t.split('\n').map((l) => /^-{3,}\s*$/.test(l) ? '<div class="isep"></div>' : `<div class="il">${esc(l).replace(/(^|\|\s*)([^:|]{1,24}):/g, '$1<b>$2:</b>')}</div>`).join('')}</div>`;
}
function openScenePanel(st) {
  const present = (Array.isArray(st.present) ? st.present : []).map((x) => typeof x === 'string' ? { name: x } : x);
  const pl = placeForLocation(st.location);
  sheetModal(st.location || 'Scene', `${pl ? `<div class="splace" style="margin-top:0"><img src="${esc(imgUrl(pl.image))}" alt="${esc(pl.name)}"><figcaption>📍 ${esc(pl.name)}</figcaption></div>` : ''}
    <div class="kv"><dt>When</dt><dd>${esc([st.date, st.weekday, st.time].filter(Boolean).join(' · ') || '—')}</dd><dt>Where</dt><dd>${esc(st.location || '—')}</dd>${st.event ? `<dt>Event</dt><dd>${esc(st.event)}</dd>` : ''}</div>
    ${(Array.isArray(st.schedule) && st.schedule.length) || (typeof st.schedule === 'string' && st.schedule) ? `<div class="sh">Schedule</div><div class="sched">${(Array.isArray(st.schedule) ? st.schedule : [st.schedule]).map((x) => `<span class="pill s">${esc(typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`)}</span>`).join(' ')}</div>` : ''}
    ${present.length ? `<div class="sh">Here</div><div class="here">${present.map((x) => { const c = findChar(x.name); return `<div class="hc">${avatar(c ? portraitOf(c, 'neutral') : '', x.name, 40)}<div><b>${esc(x.name || '')} ${esc(x.emoji || '')}</b><div class="faint small">${esc(x.state || '')}</div></div></div>`; }).join('')}</div>` : ''}`, null);
}
function statusHtml(st) {
  const present = (Array.isArray(st.present) ? st.present : []).map((x) => typeof x === 'string' ? { name: x } : x);
  const pl = placeForLocation(st.location);
  return `<details class="pstat${pl ? ' hasbg' : ''}"${pl ? ` style="--pbg:url('${esc(imgUrl(pl.image))}')"` : ''}><summary><span class="when">${esc([st.date, st.weekday, st.time].filter(Boolean).join(' · '))}</span><span class="where grow">${esc(st.location || '')}</span>${P.p && hasMoney() ? `<span class="purse">● ${esc(fmtMoney(sheetFor('player').money))}</span>` : ''}</summary>
    ${st.event ? `<div class="ev">${esc(st.event)}</div>` : ''}
    ${(Array.isArray(st.schedule) && st.schedule.length) ? `<div class="sched">${st.schedule.map((x) => `<span class="pill s">${esc(typeof x === 'string' ? x : `${x.time || ''} ${x.text || ''}`)}</span>`).join('')}</div>` : ''}
    ${present.length ? `<div class="here">${present.map((x) => { const c = findChar(x.name); return `<div class="hc">${avatar(c ? portraitOf(c, 'neutral') : '', x.name, 40)}<div><b>${esc(x.name || '')} ${esc(x.emoji || '')}</b><div class="faint">${esc(x.state || '')}</div></div></div>`; }).join('')}</div>` : ''}
  </details>`;
}
function msgHtml(m, i, isLast) {
  const abs = P.base + i;
  const canon = (P.p.canon || []).some((c) => c.from === abs) ? `<span class="pill v lock">🔒 Canon</span>` : '';
  const edited = m.edited ? '<span class="faint small"> · edited</span>' : '';
  const streaming = isLast && P.busy;
  if (m.role === 'player') return `<div class="msg me" data-i="${abs}">${playerHtml(m.text)}${edited ? `<div class="meta">${edited}</div>` : ''}</div>`;
  if (m.role === 'ooc') return `<div class="msg me ooc" data-i="${abs}"><div class="olab">OOC</div><p>${inlineFmt(m.text)}</p></div>`;
  if (m.role === 'ooc-reply') return `<div class="msg aside ooc${streaming ? ' live' : ''}" data-i="${abs}"><div class="olab">Narrator · out of character</div><div class="rbody">${m.text ? readerHtml(m.text) : THINK_HTML('Thinking…')}</div></div>`;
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
  $('#pstat').innerHTML = statBarHtml();
  const start = Math.max(0, P.msgs.length - P.shown);
  const more = start > 0 || P.base > 0;
  const lastPlayerWaiting = !P.busy && P.msgs.length && P.msgs[P.msgs.length - 1].role === 'player';
  feed.innerHTML = (more ? `<button class="btn ghost sm block" data-act="earlier">Load earlier messages</button>` : '')
    + P.msgs.slice(start).map((m, k) => msgHtml(m, start + k, start + k === P.msgs.length - 1)).join('')
    + (lastPlayerWaiting ? `<div class="cut"><span>No reply yet.</span><button class="btn sm primary" data-act="retry">Get the reply</button></div>` : '')
    + '<div id="memWarn"></div>';
  P.streamEl = feed.querySelector('.msg.live .rbody');
  if (P.usage == null) { try { assemble(); } catch (_) {} }
  paintMemPill(); paintBg();
  const chips = $('#chips');
  const lastM = P.msgs[P.msgs.length - 1];
  const isAside = lastM && (lastM.role === 'ooc' || lastM.role === 'ooc-reply');
  chips.innerHTML = P.busy || !lastM || isAside || lastM.role !== 'narrator' || lastM.partial ? '' : (P.p.choices || []).map((c, i) => { const { action, speech } = splitChoice(c); return `<div class="chip"><button class="cedit" data-choice="${i}" aria-label="Edit this choice">${ICON.edit}</button><button class="ctext" data-choice="${i}">${action ? `<i>${esc(action)}</i> ` : ''}${speech ? `<q>${esc(speech)}</q>` : ''}</button><button class="cgo" data-go="${i}" aria-label="Send this choice">↑</button></div>`; }).join('');
  const send = $('#sendBtn');
  sendLook();
  if (stick) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
}
/* send button: Stop while writing, Continue when the box is empty after a reply, otherwise Send */
function sendLook() {
  const send = $('#sendBtn'), say = $('#say'); if (!send || !say) return;
  const l = P.msgs[P.msgs.length - 1];
  const ooc = $('#oocBtn')?.getAttribute('aria-pressed') === 'true';
  const cont = !P.busy && !ooc && !say.value.trim() && l && l.role === 'narrator' && !l.partial;
  send.innerHTML = P.busy ? ICON.stop : cont ? ICON.cont : ICON.send;
  send.setAttribute('aria-label', P.busy ? 'Stop' : cont ? 'Continue the scene' : 'Send');
  send.title = send.getAttribute('aria-label');
  send.classList.toggle('stop', P.busy);
}
let paintQ = null;
/* 'thinking' placeholder with a live seconds counter (P.t0 is set when a reply starts) */
const THINK_HTML = (label = 'The narrator is thinking…') => `<p class="think">${label} <span class="tsec">${P.t0 ? Math.floor((Date.now() - P.t0) / 1000) : 0}s</span></p>`;
setInterval(() => { if (!P.busy || !P.t0) return; const s = Math.floor((Date.now() - P.t0) / 1000) + 's'; document.querySelectorAll('.think .tsec').forEach((e) => { e.textContent = s; }); }, 250);
function paintStream(text) {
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
function onFeedClick(e) {
  const mb = e.target.closest('[data-mem]');
  if (mb) return runMemory(P.p);
  const tb = e.target.closest('[data-tool]');
  if (tb) return onTool(tb.dataset.tool, +tb.dataset.i);
  const a = e.target.closest('[data-act]');
  if (a) {
    if (a.dataset.act === 'earlier') return loadEarlier();
    if (a.dataset.act === 'retry') return retryReply();
    if (a.dataset.act === 'keep') return keepReply();
  }
  const z = e.target.closest('[data-zoom]');
  if (z) {
    const w = document.createElement('div'); w.className = 'modal zoom';
    w.innerHTML = `<figure class="zfig"><img src="${esc(imgUrl(z.dataset.zoom))}" alt=""><figcaption>${esc(z.dataset.cap || '')}</figcaption></figure>`;
    w.onclick = () => w.remove(); document.body.appendChild(w);
    return;
  }
  if (P.busy || e.target.closest('button,a,summary,.chg')) return;
  if (window.getSelection && String(window.getSelection()).length) return;
  const mel = e.target.closest('.msg[data-i]');
  if (mel) toggleTools(mel);
}
async function playMenu() {
  const w = document.createElement('div'); w.className = 'modal';
  w.innerHTML = `<div class="modal-card pmenu"><h3>${esc(P.p.name)}</h3>
    <button class="btn block" data-m="set">${ICON.gear} Playthrough settings</button>
    <button class="btn block" data-m="rel">${ICON.heart} Relationships</button>
    <button class="btn block" data-m="sheet">${ICON.user} Character sheet</button>
    <button class="btn block" data-m="undo" ${Undo.stack.length ? '' : 'disabled'}>↶ Undo ${Undo.stack.length ? esc(Undo.stack[Undo.stack.length - 1].label) : ''}</button>
    <button class="btn block" data-m="wiki">${ICON.book} Wiki</button>
    <button class="btn block" data-m="mem">${ICON.brain} Memory and summaries</button>
    <button class="btn block" data-m="canon">${ICON.key} Locked canon</button>
    <button class="btn block" data-m="goals">✓ Goals${openGoals(P.p).length ? ` (${openGoals(P.p).length})` : ''}</button>
    <button class="btn block" data-m="ctx">${ICON.brain} Narrator context</button>
    <button class="btn block" data-m="rename">${ICON.edit} Rename</button>
    <button class="btn block" data-m="story">${ICON.book} Open the story</button>
    <button class="btn danger block full" data-m="del">${ICON.trash} Delete playthrough</button>
    <button class="btn ghost block full" data-m="x">Close</button></div>`;
  document.body.appendChild(w);
  w.onclick = async (e) => {
    const b = e.target.closest('[data-m]'); if (!b && e.target !== w) return;
    w.remove(); const m = b?.dataset.m;
    if (m === 'ctx') openContextViewer();
    if (m === 'set') openPlaySettings();
    if (m === 'undo') undoLast();
    if (m === 'canon') openCanon();
    if (m === 'goals') openGoals_();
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
      await withLoading('Deleting the playthrough…', () => Lib.deletePlay(id)); toast('Playthrough deleted'); go('continue');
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
    return `<dl class="kv"><dt>Model</dt><dd>${esc(MODELS.find((m) => m.id === v.model)?.label || v.model || 'auto')}</dd>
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
