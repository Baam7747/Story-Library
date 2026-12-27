'use strict';
/* ---------- story detail and story editor ---------- */
const Ed = { story: null, tab: 'profile', charId: null, mem: null, timer: null, memTimer: null, saving: false };
const TABS = [['profile', 'Profile'], ['story', 'Story'], ['cast', 'Cast'], ['world', 'World'], ['places', 'Places'], ['stats', 'Stats'], ['openings', 'Openings']];

function saveState(t) { const el = $('#saveState'); if (el) { el.textContent = t; el.dataset.s = t; } }
function queueSave() {
  saveState('Saving…');
  clearTimeout(Ed.timer);
  Ed.timer = setTimeout(flushStory, 700);
}
async function flushStory() {
  clearTimeout(Ed.timer); Ed.timer = null;
  if (!Ed.story) return;
  try { await Lib.saveStory(Ed.story); saveState('Saved'); }
  catch (e) { Diag.error('saveStory', e); saveState('Not saved'); toast('Could not save: ' + e.message); }
}
function queueMemSave() {
  saveState('Saving…');
  clearTimeout(Ed.memTimer);
  Ed.memTimer = setTimeout(flushMem, 700);
}
async function flushMem() {
  clearTimeout(Ed.memTimer); Ed.memTimer = null;
  if (!Ed.story || !Ed.charId || !Ed.mem) return;
  try { await Lib.saveMemories(Ed.story.id, Ed.charId, Ed.mem); saveState('Saved'); }
  catch (e) { Diag.error('saveMem', e); saveState('Not saved'); }
}
async function leaveEditor() { if (Ed.timer) await flushStory(); if (Ed.memTimer) await flushMem(); }

async function openStory(id, next = 'story') {
  await leaveEditor();
  if (!Ed.story || Ed.story.id !== id) {
    view().innerHTML = `<div class="boot"><div class="spinner"></div></div>`;
    Ed.story = await Lib.loadStory(id);
    if (!Ed.story) { toast('That story could not be opened.'); return go('library'); }
  }
  goTo(next);
}

function topbar(title, back, extra = '') {
  $('#topbar').innerHTML = back
    ? `<button class="icon-btn" id="backBtn" aria-label="Back">${ICON.back}</button><div class="title">${esc(title)}</div>${extra}`
    : `<div class="brand"><i aria-hidden="true">✦</i><span>Story Library</span></div>`;
  if (back) $('#backBtn').onclick = back;
}

/* ---------- story detail ---------- */
const plainScene = (t) => String(t || '').replace(/\[\[(?:img|place)[^\]]*\]\]/g, '').replace(/┃\s*｢?/g, ': ').replace(/｣/g, '').replace(/[「」]/g, '').replace(/｜\s*/g, ': ').replace(/\s+/g, ' ').trim();
function renderStoryDetail() {
  const s = Ed.story;
  const plays = Lib.index.plays.filter((p) => p.storyId === s.id);
  topbar(s.title, () => { Ed.story = null; go('library'); }, `<button class="icon-btn" id="editBtn" aria-label="Edit story">${ICON.edit}</button>`);
  $('#editBtn').onclick = () => { Ed.tab = 'profile'; goTo('edit'); };
  view().innerHTML = `
  <section class="dhero" style="${s.cover ? `--cover:url('${esc(imgUrl(s.cover))}')` : ''}">
    <div class="dshade"></div>
    <div class="dtext">
      <div class="row">${(s.tags || []).slice(0, 4).map((t) => `<span class="pill v">${esc(t)}</span>`).join('')}</div>
      <h1>${esc(s.title)}</h1>
      ${s.tagline ? `<p>${esc(s.tagline)}</p>` : ''}
    </div>
  </section>
  ${plays.length ? `<div class="sec-h" style="margin-top:22px">${ICON.chat} Playthroughs</div>
  <div class="list">${plays.map((p) => playRow(p, s)).join('')}</div>` : ''}
  ${s.cast.length ? `<div class="sec-h" style="margin-top:22px">${ICON.user} Cast</div>
  <div class="castrow">${s.cast.map((c) => `<div class="cchip">${avatar(c.portraits[Object.keys(c.portraits)[0]], c.name, 64)}<span>${esc(c.short || c.name)}</span></div>`).join('')}</div>` : ''}
  <div class="sec-h" style="margin-top:22px">${ICON.flag} Openings</div>
  ${s.openings.length ? `<div class="list">${s.openings.map((o) => `
    <div class="item"><h4>${esc(o.title || 'Opening')}</h4><p class="muted clamp3 oblurb">${esc(String(o.text || '').replace(/\[\[(?:img|place)[^\]]*\]\]\n?/g, '').replace(/┃\s*｢?/g, ': ').replace(/｣/g, '').replace(/[「」]/g, '').replace(/｜\s*/g, ': ').replace(/\n{3,}/g, '\n\n').trim() || 'No scene written yet.')}</p>${plainScene(o.text).length > 160 ? `<button class="link omore" data-more>Read more</button>` : ''}${o.note ? `<details class="onoted"><summary class="link">Tips</summary><p class="muted small" style="white-space:pre-line;margin:6px 0 0">${esc(o.note)}</p></details>` : ''}
    <button class="btn primary block" data-start="${esc(o.id)}" ${o.text.trim() ? '' : 'disabled'}>${ICON.play} Start</button></div>`).join('')}</div>`
    : `<div class="card"><p class="muted" style="margin:0">No openings yet. Add a starting scene in the editor's Openings tab.</p></div>`}
`;
  view().onclick = (e) => {
    const mo = e.target.closest('[data-more]');
    if (mo) { const p = mo.previousElementSibling; const open = p.classList.toggle('clamp3'); mo.textContent = open ? 'Read more' : 'Show less'; return; }
    const st = e.target.closest('[data-start]'); if (st) { st.disabled = true; return startPlay(s, st.dataset.start); }
    const r = e.target.closest('[data-play]'); if (r) openPlay(r.dataset.play);
  };
}

/* ---------- editor ---------- */
function renderEditor() {
  const s = Ed.story;
  topbar('Edit story', async () => { await leaveEditor(); goTo('story'); }, `<span class="savestate" id="saveState">Saved</span>`);
  view().innerHTML = `
  <div class="tabs scroll-tabs" role="tablist">${TABS.map(([k, t]) => `<button class="tab" role="tab" data-tab="${k}" aria-selected="${Ed.tab === k}">${t}</button>`).join('')}</div>
  <div id="tabBody" class="tabbody"></div>`;
  $$('[data-tab]').forEach((b) => b.onclick = () => { Ed.tab = b.dataset.tab; renderEditor(); });
  const body = $('#tabBody');
  body.innerHTML = ({ profile: tabProfile, story: tabStory, cast: tabCast, world: tabWorld, places: tabPlaces, stats: tabStats, openings: tabOpenings })[Ed.tab](s);
  bindForm(body, s, (path, v, type) => { if (/\.(base|mod)$/.test(path)) refreshEff(body); queueSave(); if (type === 'change' && /^(title)$/.test(path)) {} });
  body.addEventListener('click', onEditorClick);
}
function refreshEff(root) {
  $$('.tbl .tr', root).forEach((tr) => {
    const ins = $$('input', tr); const eff = $('.eff', tr);
    if (ins.length === 2 && eff) eff.textContent = (Number(ins[0].value) || 0) + (Number(ins[1].value) || 0);
  });
}

function tabProfile(s) {
  return `
  <div class="card glow">
    <div class="coverbox" style="${s.cover ? `background-image:url('${esc(imgUrl(s.cover))}')` : ''}">${s.cover ? '' : `<span class="muted">${ICON.image} No cover yet</span>`}</div>
    <div class="row" style="margin-top:12px"><button class="btn primary grow" data-act="cover">${ICON.image} ${s.cover ? 'Change cover' : 'Upload cover'}</button>${s.cover ? `<button class="btn ghost" data-act="uncover">Remove</button>` : ''}</div>
  </div>
  <div class="card form">
    ${field(s, 'Title', 'title')}
    ${field(s, 'Tagline', 'tagline', { hint: 'One line on the library card.' })}
    ${field(s, 'Tags', 'tags', { kind: 'tags', ph: 'Academy, Action, Romance', hint: 'Separate with commas.' })}
  </div>
  <div class="card form">
    <div class="sh">${ICON.copy} Manage</div>
    <div class="row"><button class="btn ghost grow" data-act="dup">${ICON.copy} Duplicate story</button><button class="btn danger grow" data-act="delStory">${ICON.trash} Delete story</button></div>
  </div>`;
}
function tabStory(s) {
  return `
  <div class="card form">
    ${field(s, 'Plot', 'plot', { kind: 'area', rows: 9, hint: 'The what: the world, the premise, who the player is, the key relationships and what people want from each other.' })}
    ${field(s, 'Guideline', 'guideline', { kind: 'area', rows: 9, hint: 'The how: narrator voice, pacing, point of view, romance rules and hard "never do" lines.' })}
    ${field(s, 'Reminder', 'reminder', { kind: 'area', rows: 2, hint: 'One or two sentences sent closest to every reply: the feeling this story must deliver.' })}
    ${field(s, 'Direction (hidden plan)', 'direction', { kind: 'area', rows: 6, hint: 'Optional long-term plan. The narrator follows it but never reveals it. Start parts with "Act 1 · …", "Act 2 · …" and it only sees the current one.' })}
  </div>
  <div class="card form">
    <div class="sh">${ICON.doc} Style samples <span class="faint">${s.styleSamples.length}/3</span></div>
    <p class="muted small">Passages written the way you want the narrator to write.</p>
    ${s.styleSamples.map((x, i) => `<div class="item sub">${field(s, 'Sample ' + (i + 1), 'styleSamples.' + i, { kind: 'area', rows: 6 })}<div class="row end"><button class="btn ghost sm" data-act="rm" data-list="styleSamples" data-i="${i}">Remove</button></div></div>`).join('')}
    ${s.styleSamples.length < 3 ? `<button class="btn ghost sm add" data-act="add" data-list="styleSamples" data-tpl="sample">${ICON.plus} Add sample</button>` : ''}
  </div>
  <div class="card form">
    <div class="sh">${ICON.user} Player personas</div>
    <p class="muted small">Who the player can be. Each persona has its own character sheet.</p>
    ${s.personas.map((p, i) => `<details class="item sub"><summary><b>${esc(p.name || 'Persona')}</b></summary>
      ${field(s, 'Name', `personas.${i}.name`)}${field(s, 'Description', `personas.${i}.desc`, { kind: 'area', rows: 4 })}
      ${sheetEditor(s, p.sheet || (p.sheet = newSheet()), `personas.${i}.sheet`)}
      <div class="row end"><button class="btn danger sm" data-act="rm" data-list="personas" data-i="${i}" data-confirm="Delete this persona?">Delete persona</button></div></details>`).join('')}
    <button class="btn ghost sm add" data-act="add" data-list="personas" data-tpl="persona">${ICON.plus} Add persona</button>
  </div>`;
}
function tabCast(s) {
  return `
  <div class="castgrid">${s.cast.map((c) => `
    <button class="ccard" data-act="char" data-id="${esc(c.id)}">${avatar(c.portraits[Object.keys(c.portraits)[0]], c.name, 72)}
      <span><b>${esc(c.name)}</b><small class="muted">${esc(c.role || 'No role yet')}</small><small class="faint">${Object.keys(c.portraits).length} portraits</small></span></button>`).join('')}
    <button class="ccard add" data-act="addChar">${ICON.plus}<span><b>Add character</b></span></button>
  </div>`;
}
function tabWorld(s) {
  return `
  <div class="card form">
    <div class="sh">${ICON.key} Keyword Book</div>
    <p class="muted small">Lore that loads only when one of its keywords comes up in the scene. "Always on" entries are sent every turn.</p>
    ${s.keywords.map((k, i) => `<details class="item sub" ${k.body ? '' : 'open'}><summary><b>${esc((k.keys || []).join(', ') || 'New entry')}</b>${k.always ? ' <span class="pill s">Always on</span>' : ''}</summary>
      ${field(s, 'Keywords', `keywords.${i}.keys`, { kind: 'tags', ph: 'White Night, guild', hint: 'Words or names that trigger this entry, separated by commas.' })}
      ${field(s, 'Entry', `keywords.${i}.body`, { kind: 'area', rows: 4 })}
      ${field(s, 'Always on', `keywords.${i}.always`, { kind: 'toggle' })}
      <div class="row end"><button class="btn danger sm" data-act="rm" data-list="keywords" data-i="${i}" data-confirm="Delete this entry?">Delete</button></div></details>`).join('')}
    <button class="btn ghost sm add" data-act="add" data-list="keywords" data-tpl="keyword">${ICON.plus} Add entry</button>
  </div>`;
}
function tabPlaces(s) {
  const ls = s.locations || (s.locations = []);
  return `
  <div class="banner info">Places with a picture. The narrator shows a place's picture when the scene arrives there (it writes [[place id]], which you can also use in openings), and the status bar uses it as a backdrop when the location matches its name or keywords. Leave this empty and the story plays without location pictures.</div>
  ${ls.map((l, i) => `<div class="card form">
    <div class="placebox${l.image ? '' : ' empty'}" data-act="placeimg" data-i="${i}" role="button" aria-label="Upload a picture of this place" style="${l.image ? `background-image:url('${esc(imgUrl(l.image))}')` : ''}">${l.image ? '' : `<span class="muted">${ICON.image} Upload picture</span>`}</div>
    ${field(s, 'Name', `locations.${i}.name`, { ph: 'Grand Hall' })}
    ${field(s, 'Id (what the narrator writes)', `locations.${i}.id`, { hint: 'Letters, numbers, - and _ only, no spaces.' })}
    ${field(s, 'Also matches', `locations.${i}.keys`, { kind: 'tags', ph: 'great hall, ceremony hall', hint: 'Other names for this place, separated by commas. Used to match the status location.' })}
    ${field(s, 'Short description (for the narrator)', `locations.${i}.desc`, { kind: 'area', rows: 2 })}
    <div class="row end">${l.image ? `<button class="btn ghost sm" data-act="placeimg" data-i="${i}">Change picture</button>` : ''}<button class="btn danger sm" data-act="rm" data-list="locations" data-i="${i}" data-confirm="Delete this place?">Delete place</button></div>
  </div>`).join('')}
  <button class="btn primary block" data-act="add" data-list="locations" data-tpl="location">${ICON.plus} Add place</button>`;
}
function levelsEditor(s, base, levels) {
  return `${levels.map((l, i) => `<div class="item sub lvl">
      <div class="row">${field(s, 'At or above', `${base}.levels.${i}.at`, { kind: 'number', cls: 'w90' })}${field(s, 'Level name', `${base}.levels.${i}.name`, { cls: 'grow' })}</div>
      ${field(s, 'How they act at this level', `${base}.levels.${i}.prompt`, { kind: 'area', rows: 2 })}
      <div class="row end"><button class="btn ghost sm" data-act="rm" data-list="${base}.levels" data-i="${i}">Remove level</button></div></div>`).join('')}
    ${levels.length < 4 ? `<button class="btn ghost sm add" data-act="add" data-list="${base}.levels" data-tpl="level">${ICON.plus} Add level</button>` : ''}`;
}
function tabStats(s) {
  return `
  <div class="banner info">The narrator awards growth on these stats as the story goes (5 at most per scene unless a stat sets its own limit), and each level's prompt tells it how that level shows. Leave this empty and the story plays without stats.</div>
  <div class="card form">
    <div class="sh">${ICON.chat} Relationship scale</div>
    <p class="muted small">Each character's feeling toward the player is a number on this scale plus a short blurb.</p>
    <div class="row">${field(s, 'Min', 'relDefault.min', { kind: 'number', cls: 'w90' })}${field(s, 'Max', 'relDefault.max', { kind: 'number', cls: 'w90' })}${field(s, 'Start', 'relDefault.start', { kind: 'number', cls: 'w90' })}</div>
    ${levelsEditor(s, 'relDefault', s.relDefault.levels || (s.relDefault.levels = []))}
  </div>
  <div class="card form">
    <div class="sh">● Currency</div>
    <p class="muted small">Name a currency to give every sheet a money balance. The narrator records each purchase, payment and reward. Leave both names empty to turn money off.</p>
    <div class="row">${field(s, 'Name', 'currency.name', { cls: 'grow', ph: 'Gold' })}${field(s, 'Symbol', 'currency.symbol', { cls: 'w90', ph: 'G' })}${field(s, 'Start', 'currency.start', { kind: 'number', cls: 'w90' })}</div>
    ${field(s, 'Prices and scale (for the narrator)', 'currency.note', { kind: 'area', rows: 2, ph: 'A commoner lives on about 5G a month…' })}
  </div>
  <div class="card form">
    <div class="sh">${ICON.doc} INFO box</div>
    <p class="muted small">An OOC-style status box shown under the latest reply, filled from the player's sheet. Use {stat:id}, {level:id}, {custom:Section}, {money}, {skills}, {items}, {rels} (one line) or {rellines} (one per person), and the status fields {date}, {time}, {weekday}, {place}, {schedule}, {event}; a line of dashes draws a divider. Leave empty for no box.</p>
    ${field(s, 'Template', 'infoTemplate', { kind: 'area', rows: 8, ph: 'Rank: {custom:Rank} | 💰: {money}' })}
  </div>
  <div class="card form">
    <div class="sh">${ICON.bars} Character stats</div>
    <p class="muted small">Stats every character sheet shows, like Mana Control or Agility. The narrator grows them as the story goes.</p>
    ${s.statDefs.map((d, i) => `<details class="item sub"><summary><b>${esc((d.icon ? d.icon + ' ' : '') + (d.name || 'Stat'))}</b> <span class="faint">${d.max == null || d.max === '' ? `${d.min}+ (no cap)` : `${d.min}–${d.max}`}</span></summary>
      <div class="row">${field(s, 'Icon', `statDefs.${i}.icon`, { cls: 'w90', ph: '⚡' })}${field(s, 'Name', `statDefs.${i}.name`, { cls: 'grow' })}</div>
      <div class="row">${field(s, 'Min', `statDefs.${i}.min`, { kind: 'number', cls: 'w90' })}${field(s, 'Max', `statDefs.${i}.max`, { kind: 'number', cls: 'w90' })}${field(s, 'Start', `statDefs.${i}.start`, { kind: 'number', cls: 'w90' })}${field(s, 'Unit', `statDefs.${i}.unit`, { cls: 'w90' })}</div>
      ${field(s, 'Has a current value (like HP 75/100)', `statDefs.${i}.pool`, { kind: 'toggle', hint: 'The stat is the maximum; spells, wounds and rest move the current amount. Leave Max empty for no cap.' })}
      ${field(s, 'Letter grades (like C, progress 5/100)', `statDefs.${i}.graded`, { kind: 'toggle', hint: 'Shows the level name and progress to the next one, never a number. Each level is one grade.' })}
      ${field(s, 'Biggest change per scene', `statDefs.${i}.step`, { kind: 'number', cls: 'w90', hint: 'Empty or 0 means 5. Raise it for big-number stats like fame or gold-like scores.' })}
      ${field(s, 'What it measures and what changes it', `statDefs.${i}.desc`, { kind: 'area', rows: 3 })}
      ${levelsEditor(s, `statDefs.${i}`, d.levels || (d.levels = []))}
      <div class="row end"><button class="btn danger sm" data-act="rm" data-list="statDefs" data-i="${i}" data-confirm="Delete this stat from the story?">Delete stat</button></div></details>`).join('')}
    <button class="btn ghost sm add" data-act="add" data-list="statDefs" data-tpl="stat">${ICON.plus} Add stat</button>
  </div>
  <div class="card form">
    <div class="sh">${ICON.doc} Custom sheet sections</div>
    <p class="muted small">Names offered for free-form sheet sections, like Special Traits.</p>
    ${s.sheetSections.map((x, i) => `<div class="row">${field(s, 'Section ' + (i + 1), 'sheetSections.' + i, { cls: 'grow' })}<button class="btn ghost sm" data-act="rm" data-list="sheetSections" data-i="${i}">Remove</button></div>`).join('')}
    <button class="btn ghost sm add" data-act="add" data-list="sheetSections" data-tpl="section">${ICON.plus} Add section name</button>
  </div>`;
}
function tabOpenings(s) {
  return `
  ${s.openings.map((o, i) => `<div class="card form">
    <div class="sh">${ICON.flag} Opening ${i + 1}</div>
    ${field(s, 'Title', `openings.${i}.title`)}
    ${field(s, 'First scene', `openings.${i}.text`, { kind: 'area', rows: 10, hint: 'The narrator\'s opening message, written to the player.' })}
    <div class="row">${field(s, 'Date', `openings.${i}.status.date`, { cls: 'grow', ph: 'March 2, 2026' })}${field(s, 'Weekday', `openings.${i}.status.weekday`, { cls: 'grow', ph: 'Monday' })}</div>
    <div class="row">${field(s, 'Time', `openings.${i}.status.time`, { cls: 'grow', ph: '8:00 AM' })}${field(s, 'Location', `openings.${i}.status.location`, { cls: 'grow' })}</div>
    ${field(s, 'Note under the scene', `openings.${i}.note`, { kind: 'area', rows: 3, hint: 'Shown in a grey box after the opening, like OOC\'s tips. Not part of the story.' })}
    ${field(s, 'Suggested first moves', `openings.${i}.choices`, { kind: 'tags', hint: 'Separated by commas. Shown as choices under the opening.' })}
    <div class="row end"><button class="btn danger sm" data-act="rm" data-list="openings" data-i="${i}" data-confirm="Delete this opening?">Delete opening</button></div>
  </div>`).join('')}
  <button class="btn primary block" data-act="add" data-list="openings" data-tpl="opening">${ICON.plus} Add opening</button>`;
}

async function onEditorClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const s = Ed.story; const act = b.dataset.act;
  if (act === 'add') {
    let list = getPath(s, b.dataset.list); if (!Array.isArray(list)) { list = []; setPath(s, b.dataset.list, list); }
    list.push(TEMPLATES[b.dataset.tpl]());
    queueSave(); return rerender();
  }
  if (act === 'rm') {
    if (b.dataset.confirm && !(await confirmDlg(b.dataset.confirm, '', 'Delete', true))) return;
    getPath(s, b.dataset.list).splice(Number(b.dataset.i), 1);
    queueSave(); return rerender();
  }
  if (act === 'placeimg') {
    const f = await pickFile(); if (!f) return;
    try {
      toast('Uploading…', 8000);
      s.locations[+b.dataset.i].image = await uploadImage(f, 1400);
      toast('Picture saved'); queueSave(); rerender();
    } catch (err) { Diag.error('upload', err); toast(err.message); }
    return;
  }
  if (act === 'cover' || act === 'portrait') {
    const f = await pickFile(); if (!f) return;
    try {
      toast('Uploading…', 8000);
      const id = await uploadImage(f, act === 'cover' ? 1400 : 900);
      if (act === 'cover') s.cover = id;
      else { const c = s.cast.find((x) => x.id === Ed.charId); c.portraits[b.dataset.mood] = id; }
      toast('Image saved'); queueSave(); rerender();
    } catch (err) { Diag.error('upload', err); toast(err.message); }
    return;
  }
  if (act === 'export') {
    await flushStory();
    try {
      const data = JSON.stringify(await Lib.exportStory(s.id), null, 1);
      const c = await caps();
      const name = slug(s.title) + '.story.json';
      if (c.downloads && typeof c.downloads.save === 'function') { await c.downloads.save({ filename: name, data }); toast('Story file saved'); }
      else { await navigator.clipboard.writeText(data); toast('Story file copied to the clipboard'); }
    } catch (err) { Diag.error('export', err); toast('Export failed: ' + err.message); }
    return;
  }
  if (act === 'uncover') { s.cover = ''; queueSave(); return rerender(); }
  if (act === 'dup') { await flushStory(); const n = await withLoading('Duplicating the story…', () => Lib.duplicateStory(s.id)); Ed.story = n; toast('Duplicated'); Ed.tab = 'profile'; return goTo('edit'); }
  if (act === 'delStory') {
    const typed = await dialog({ title: 'Delete this story?', body: `This deletes "${s.title}", its cast, memories and every playthrough. Type DELETE to confirm.`, input: '', ok: 'Delete', danger: true });
    if (typed !== 'DELETE') return;
    clearTimeout(Ed.timer); Ed.timer = null;
    await withLoading('Deleting the story…', () => Lib.deleteStory(s.id)); Ed.story = null; toast('Story deleted'); return go('library');
  }
  if (act === 'addChar') {
    const name = await promptDlg('New character', '', false, 'Full name');
    if (!name) return;
    const c = newCastMember(name.trim()); s.cast.push(c); queueSave();
    Ed.charId = c.id; return goTo('char');
  }
  if (act === 'char') { Ed.charId = b.dataset.id; return goTo('char'); }
}
function rerender() { const y = window.scrollY; (route === 'char' ? renderChar : renderEditor)(); window.scrollTo(0, y); }

/* ---------- character editor ---------- */
async function renderChar() {
  const s = Ed.story; const ci = s.cast.findIndex((x) => x.id === Ed.charId); const c = s.cast[ci];
  if (!c) return goTo('edit');
  topbar(c.name || 'Character', async () => { await leaveEditor(); Ed.mem = null; Ed.tab = 'cast'; goTo('edit'); }, `<span class="savestate" id="saveState">Saved</span>`);
  if (!Ed.mem || Ed.mem.__for !== c.id) {
    const m = await Lib.loadMemories(s.id, c.id).catch(() => []);
    Ed.mem = m; Ed.mem.__for = c.id;
  }
  const p = `cast.${ci}`;
  const moods = Object.keys(c.portraits);
  view().innerHTML = `<div id="charBody" class="tabbody">
  <div class="card glow chead">${avatar(c.portraits[moods[0]], c.name, 84)}<div><h2>${esc(c.name)}</h2><p class="muted" style="margin:4px 0 0">${esc(c.role || 'Add a role below')}</p></div></div>
  <div class="card form">
    <div class="sh">${ICON.user} Profile</div>
    <div class="row">${field(s, 'Full name', `${p}.name`, { cls: 'grow' })}${field(s, 'Short name', `${p}.short`, { cls: 'w140' })}</div>
    ${field(s, 'Role', `${p}.role`, { ph: 'Year 1, Class A · #1 in Year' })}
    ${field(s, 'Appearance', `${p}.appearance`, { kind: 'area', rows: 3 })}
    ${field(s, 'Personality', `${p}.personality`, { kind: 'area', rows: 3 })}
    ${field(s, 'Speech', `${p}.speech`, { kind: 'area', rows: 2, hint: 'How they talk: tone, habits, catchphrases.' })}
    ${field(s, 'Background', `${p}.background`, { kind: 'area', rows: 4 })}
    ${field(s, 'Secret (narrator only)', `${p}.secret`, { kind: 'area', rows: 3, hint: 'Never shown to the player.' })}
  </div>
  <div class="card form">
    <div class="sh">${ICON.image} Portraits by mood</div>
    <div class="moods">${moods.map((m) => `<div class="mood"><button class="mpic${c.portraits[m] ? '' : ' empty'}" data-act="portrait" data-mood="${esc(m)}" ${c.portraits[m] ? `style="background-image:url('${esc(imgUrl(c.portraits[m]))}')"` : ''} aria-label="Upload ${esc(m)} portrait">${c.portraits[m] ? '' : ICON.image}</button><span>${esc(m)}</span><button class="link" data-act="rmMood" data-mood="${esc(m)}">Remove</button></div>`).join('')}
      <button class="mood addm" data-act="addMood">${ICON.plus}<span>Add mood</span></button></div>
  </div>
  <div class="card form">
    <div class="sh">${ICON.chat} Starting relationship</div>
    <div class="row">${field(s, `Value (${s.relDefault.min}–${s.relDefault.max})`, `${p}.rel`, { kind: 'number', cls: 'w140', ph: String(s.relDefault.start) })}${field(s, 'Blurb', `${p}.relBlurb`, { cls: 'grow', ph: 'Wary of the newcomer' })}</div>
  </div>
  <div class="card form"><div class="sh">${ICON.doc} Character sheet</div>${sheetEditor(s, c.sheet, `${p}.sheet`)}</div>
  <div class="card form" id="memCard">
    <div class="sh">${ICON.brain} Starting memories <span class="faint">${Ed.mem.length}</span></div>
    <p class="muted small">What this character already remembers when the story begins, from their point of view. Saved in its own file and loaded only when they're in a scene.</p>
    ${Ed.mem.map((m, i) => `<div class="item sub">
      ${field(m, 'Memory', 'text', { kind: 'area', rows: 3, prefix: `${i}` }).replace('data-bind="' + i + '.text"', 'data-mem="' + i + '.text"')}
      <div class="row">${field(m, 'Keywords', 'keys', { kind: 'tags', ph: 'names, places' }).replace('data-bind="keys"', 'data-mem="' + i + '.keys"')}
      ${field(m, 'Importance', 'importance', { kind: 'select', options: [[1, 'Low'], [2, 'Normal'], [3, 'Key']] }).replace('data-bind="importance"', 'data-mem="' + i + '.importance"')}</div>
      <div class="row end"><button class="btn ghost sm" data-act="rmMem" data-i="${i}">Remove</button></div></div>`).join('')}
    <button class="btn ghost sm add" data-act="addMem">${ICON.plus} Add memory</button>
  </div>
  <button class="btn danger block" data-act="delChar" style="margin-top:8px">${ICON.trash} Delete ${esc(c.short || c.name)}</button></div>`;
  const root = $('#charBody');
  bindForm(root, s, (path) => { if (/\.(base|mod)$/.test(path)) refreshEff(root); queueSave(); });
  root.addEventListener('input', onMemInput); root.addEventListener('change', onMemInput);
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'addMood') { const m = await promptDlg('Mood name', '', false, 'For example: happy, angry, shy'); if (!m) return; const key = slug(m); if (!c.portraits[key]) c.portraits[key] = ''; queueSave(); return renderChar(); }
    if (act === 'rmMood') { delete c.portraits[b.dataset.mood]; queueSave(); return renderChar(); }
    if (act === 'addMem') { Ed.mem.push(newMemory('', 2, 'start')); queueMemSave(); return rerender(); }
    if (act === 'rmMem') { Ed.mem.splice(Number(b.dataset.i), 1); queueMemSave(); return rerender(); }
    if (act === 'delChar') {
      if (!(await confirmDlg('Delete ' + c.name + '?', 'Their sheet, portraits list and starting memories are removed from this story.', 'Delete', true))) return;
      s.cast.splice(ci, 1); clearTimeout(Ed.memTimer); Ed.memTimer = null; await Store.del('sm-' + s.id + '-' + c.id); Ed.mem = null;
      await flushStory(); Ed.tab = 'cast'; return goTo('edit');
    }
    return onEditorClick(e);
  });
}
function onMemInput(e) {
  const el = e.target.closest('[data-mem]'); if (!el) return;
  const [i, k] = el.dataset.mem.split('.');
  let v = el.value;
  if (k === 'keys') v = v.split(',').map((x) => x.trim()).filter(Boolean);
  if (k === 'importance') v = Number(v);
  Ed.mem[Number(i)][k] = v;
  queueMemSave();
}
