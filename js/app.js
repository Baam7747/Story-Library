'use strict';
/* ---------- app shell ---------- */
const APP_VERSION = '1.12.5';
const view = () => $('#view');
let route = 'library';



function setNav(r) { $$('#nav button').forEach((b) => { if (b.dataset.go === r) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); }
async function go(r) { if (r === 'continue') r = 'library'; await Builder.flush(); document.body.classList.remove('playing'); if (Ed.timer || Ed.memTimer) await leaveEditor(); if (['library', 'settings'].includes(r)) { Ed.story = null; Ed.mem = null; topbar(); } route = r; setNav(['story', 'edit', 'char'].includes(r) ? 'library' : r); render(); window.scrollTo(0, 0); }
function goTo(r) { route = r; setNav('library'); render(); window.scrollTo(0, 0); }

function render() {
  view().onclick = null; view().oninput = null;
  if (route === 'library') return renderLibrary();
  if (route === 'settings') return renderSettings();
  if (route === 'story') return renderStoryDetail();
  if (route === 'edit') return renderEditor();
  if (route === 'char') return renderChar();
  if (route === 'play') return P.p ? renderPlay() : renderLibrary();
  if (route === 'wiki') return renderWiki();
  if (route === 'notes') return Builder.render();
  if (route === 'note') return Builder.renderNote();
}

function storageBanner() {
  if (Store.mode === 'cloud') return '';
  return `<div class="banner">Saving is off: this browser blocked on-device storage. Open the app from Safari or the Home Screen icon, not a private tab.</div>`;
}

/* ---------- home: playthroughs first, then the stories ---------- */
/* the newest playthrough, one tap away */
function continueCard(plays, stories) {
  const p = [...plays].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]; if (!p) return '';
  const s = stories.find((x) => x.id === p.storyId); if (!s) return '';
  return `<button class="contc" id="contBtn" ${s.cover ? `style="--cv:url('${esc(imgUrl(s.cover))}')"` : ''}>
    <span class="pill">Continue</span><b>${esc(s.title)}</b><span class="cw">${esc([p.where, fmtDate(p.updatedAt)].filter(Boolean).join(' · '))}</span><span class="cplay" aria-hidden="true">${ICON.play}</span></button>`;
}
function renderLibrary() {
  const { stories, plays } = Lib.index;
  const top = continueCard(plays, stories), rest = [...plays].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(top ? 1 : 0);
  const cards = stories.map((s) => `
    <article class="scard" data-open="${esc(s.id)}" tabindex="0" role="button" aria-label="Open ${esc(s.title)}">
      <div class="scover" style="${s.cover ? `background-image:url('${esc(imgUrl(s.cover))}')` : ''}"></div>
      <div class="sbody"><h3>${esc(s.title)}</h3><p class="muted">${esc(s.tagline || '')}</p>
      <div class="row">${(s.tags || []).slice(0, 3).map((t) => `<span class="pill v">${esc(t)}</span>`).join('')}<span class="pill">${((n) => `${n} ${n === 1 ? 'run' : 'runs'}`)(plays.filter((p) => p.storyId === s.id).length)}</span></div></div>
    </article>`).join('');
  view().innerHTML = `
  <style>
    .hero{position:relative;overflow:hidden;border-radius:24px;min-height:300px;padding:26px;display:flex;flex-direction:column;justify-content:flex-end;gap:12px;
      background:radial-gradient(60% 80% at 80% 10%,rgba(244,114,182,.45),transparent 60%),radial-gradient(70% 90% at 10% 100%,rgba(139,92,246,.55),transparent 60%),linear-gradient(160deg,#241a4d,#120e29);box-shadow:var(--glow)}
    .hero>*{position:relative} .hero .pill{align-self:flex-start} .hero h1{font-size:clamp(32px,7vw,48px);max-width:14ch;text-shadow:0 2px 18px rgba(12,10,26,.6)}
    .hero p{margin:0;max-width:36ch;color:#e6dcff}
    .hero svg.sky{z-index:0;position:absolute!important;inset:0;width:100%;height:100%;pointer-events:none}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(160px,100%),1fr));gap:12px;margin-top:14px}
    .scard{background:var(--card);border-radius:var(--r);overflow:hidden;box-shadow:inset 0 0 0 1px var(--line);cursor:pointer}
    .scover{aspect-ratio:16/10;background:linear-gradient(150deg,#3b2470,#1a1236) center/cover}
    .sbody{padding:12px 14px 14px;display:grid;gap:6px} .sbody h3{font-size:16px;line-height:1.25} .sbody p{margin:0;font-size:13px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .sbody .pill.v{display:none} @media (min-width:700px){.sbody .pill.v{display:inline-flex}}
    .empty{margin-top:14px;text-align:center;padding:30px 18px}
  </style>
  ${storageBanner()}
  ${top || `<section class="hero">
    <svg class="sky" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle cx="318" cy="70" r="34" fill="#ffe6f6" opacity=".92"/><circle cx="334" cy="60" r="32" fill="#2a1d55"/>
      ${Array.from({ length: 26 }, (_, i) => `<circle cx="${(i * 97) % 400}" cy="${(i * 53) % 190}" r="${(i % 3) * .6 + .6}" fill="#fff" opacity="${.35 + (i % 4) * .15}"/>`).join('')}
      <path d="M0 286 Q90 268 180 282 T360 276 T400 280 V300 H0Z" fill="#0f0b22" opacity=".85"/>
    </svg>
    <span class="pill">Your library</span>
    <h1>Step into your stories</h1>
    <p>Every world you play lives here, with its cast, memories and runs, and loads only when you open it.</p>
  </section>`}
  ${rest.length ? `<div class="sec-h" style="margin-top:22px">${ICON.chat} Other playthroughs</div><div class="list">${rest.map((p) => playRow(p, stories.find((s) => s.id === p.storyId))).join('')}</div>` : ''}
  <div class="row" style="margin-top:22px"><div class="sec-h grow" style="margin:0">${ICON.book} Your stories</div><button class="btn primary" id="newStory">${ICON.plus} Add new story</button></div>
  <div id="sbHome"></div>
  <div id="inbox"></div><div id="builtBox"></div><div id="qLib"></div>
  ${stories.length ? `<div class="grid">${cards}</div>` : `
  <div class="card empty">
    <h2 style="font-size:22px">No stories yet</h2>
    <p class="muted">Tap Add new story to rebuild one from OOC or write your own.</p>
  </div>`}`;
  renderInbox(); Builder.paintBuilt(); Builder.paintHome();
  paintQueue(); $('#qLib').onclick = onQueueClick;
  $('#contBtn')?.addEventListener('click', () => openPlay([...Lib.index.plays].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0].id));
  view().onclick = (e) => { const r = e.target.closest('[data-play]'); if (r) openPlay(r.dataset.play); };
  $('#newStory').onclick = () => Builder.add(async () => { const s = await Lib.createStory(); Ed.story = s; Ed.tab = 'profile'; goTo('edit'); });
  $$('[data-open]').forEach((el) => { const open = () => openStory(el.dataset.open); el.onclick = open; el.onkeydown = (e) => { if (e.key === 'Enter') open(); }; });
}

/* inbox: story files waiting to be imported, each {url, title}; filled from outside the app (e.g. by Claude) */
async function renderInbox() {
  const box = $('#inbox'); if (!box) return;
  const inbox = (await Store.get('inbox').catch(() => null)) || [];
  if (!inbox.length) { box.innerHTML = ''; return; }
  box.innerHTML = inbox.map((it, i) => `<div class="banner" style="margin-top:12px;display:flex;gap:10px;align-items:center">
    <div class="grow"><b>Ready to import:</b> ${esc(it.title || 'story file')}</div>
    <button class="btn sm ghost" data-inbox-skip="${i}">Dismiss</button>
    <button class="btn sm primary" data-inbox-go="${i}">Import</button></div>`).join('');
  box.onclick = async (e) => {
    const go = e.target.closest('[data-inbox-go]'), skip = e.target.closest('[data-inbox-skip]');
    if (!go && !skip) return;
    const i = +(go || skip).dataset[go ? 'inboxGo' : 'inboxSkip'];
    const it = inbox[i];
    if (go) {
      try {
        if (!/^\/_blob\/[a-z0-9]+$/i.test(it.url)) throw new Error('That import link is not a file of this app.');
        const r = await fetch(it.url); if (!r.ok) throw new Error('Could not download the story file (' + r.status + ').');
        if (it.kind === 'hunter-save') {
          const lm = loadingModal('Bringing your playthrough over…');
          let p;
          try { const save = safeJson(await r.text()); p = await importLegacySave(save, (k, n) => lm.update('Copying messages', `Part ${k} of ${n}`)); }
          finally { lm.close(); }
          inbox.splice(i, 1); await Store.put('inbox', inbox);
          toast(`Imported ${p.msgCount} messages`);
          return openPlay(p.id);
        }
        const ok = await importStoryFile(new File([await r.blob()], 'inbox.json'));
        if (!ok) return;
      } catch (err) { Diag.error('inbox', err); toast(err.message); return; }
    }
    inbox.splice(i, 1); await Store.put('inbox', inbox); renderLibrary();
  };
}

async function importStoryFile(f) {
  try {
    const obj = safeJson(await f.text());
    if (!obj) throw new Error('That file could not be read as JSON.');
    const src = obj.kind === 'story' ? obj.story : obj;
    let asCopy = false;
    if (src && Lib.card(src.id)) {
      const replace = await dialog({ title: 'Story already in your library', body: `"${src.title}" is already here. Replace it, or import as a separate copy?`, ok: 'Replace', cancel: 'Import as copy' });
      asCopy = !replace;
    }
    const s = await withLoading('Importing the story…', () => Lib.importStory(obj, { asCopy }));
    toast('Imported ' + s.title);
    renderLibrary();
    return true;
  } catch (err) { Diag.error('import', err); toast(err.message); return false; }
}

/* ---------- playing ---------- */
function playRow(p, s) {
  return `<button class="prow" data-play="${esc(p.id)}">${avatar(s?.cover || '', s?.title || '?', 52)}
    <div class="grow"><b>${esc(p.name)}</b><div class="muted">${esc(s?.title || 'Missing story')} · ${p.msgCount} messages${p.where ? ' · ' + esc(p.where) : ''}</div><div class="faint">${esc(fmtDate(p.updatedAt))}</div></div>${ICON.play}</button>`;
}

/* ---------- settings and diagnostics ---------- */
function screenInfo() {
  const pr = document.createElement('div'); pr.style.cssText = 'position:fixed;left:0;top:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);visibility:hidden';
  document.body.appendChild(pr); const cs = getComputedStyle(pr); const top = cs.paddingTop, bot = cs.paddingBottom; pr.remove();
  const nav = document.querySelector('.nav')?.getBoundingClientRect();
  const vv = window.visualViewport;
  return [`standalone: ${!!(navigator.standalone || matchMedia('(display-mode: standalone)').matches)}`,
    `screen: ${screen.width}x${screen.height}  inner: ${innerWidth}x${innerHeight}  outer: ${outerHeight}`,
    `visualViewport: ${vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) + ' offsetTop ' + Math.round(vv.offsetTop) : 'n/a'}`,
    `doc clientHeight: ${document.documentElement.clientHeight}  body: ${document.body.clientHeight}`,
    `safe area top ${top} bottom ${bot}`,
    `nav: ${nav ? `top ${Math.round(nav.top)} bottom ${Math.round(nav.bottom)} height ${Math.round(nav.height)}` : 'none'}`, `full height: ${window.tallState || 'n/a'}`, `bar shift: ${getComputedStyle(document.documentElement).getPropertyValue('--vgap').trim() || '0px'}`].join('\n');
}
const SET_TABS = [['story', 'Story'], ['models', 'Models'], ['saves', 'Saves'], ['adv', 'Advanced']];
let setTab = 'story';
async function renderSettings() {
  const boot = await Store.get('diag-boot').catch(() => null);
  const st = await Store.get('selftest').catch(() => null);
  const c = PLATFORM.cfg(), tab = c.key ? setTab : 'models';
  view().innerHTML = `${storageBanner()}
  <div class="tabs settabs" style="margin-bottom:22px" role="tablist" aria-label="Settings">${SET_TABS.map(([k, l]) => `<button class="tab" role="tab" data-st="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>
  <section data-set="story">${storySet()}</section>
  <section data-set="models">${modelSet()}</section>
  <section data-set="saves">${backupCard()}${claudeCard()}</section>
  <section data-set="adv">
  <div class="sec-h">${ICON.db} Storage</div>
  <div class="card glow">
    <div class="stat-trio">
      <div><b>${Lib.index.stories.length}</b><span>Stories</span></div>
      <div><b>${Lib.index.plays.length}</b><span>Runs</span></div>
      <div><b>${Lib.index.plays.reduce((a, p) => a + (p.msgCount || 0), 0).toLocaleString()}</b><span>Messages</span></div>
    </div>
    <dl class="kv" style="margin:16px 4px 0">
      <dt>Saving</dt><dd>${Store.mode === 'cloud' ? '<span class="pill g">On · saved on this device</span>' : '<span class="pill b">Off in this view</span>'}</dd>
      <dt>App version</dt><dd>${APP_VERSION} · data format ${FORMAT}</dd>
      <dt>Last start</dt><dd>${boot ? esc(new Date(boot.at).toLocaleString()) + ' · ' + boot.ms + ' ms · ' + (boot.ok ? 'OK' : 'failed') : 'none yet'}</dd>
    </dl>
  </div>

  <details class="diag"${Diag.errors.length ? ' open' : ''}><summary class="sec-h" style="margin-top:26px">${ICON.pulse} Diagnostics${Diag.errors.length ? ` <span class="pill b">${Diag.errors.length} error${Diag.errors.length === 1 ? '' : 's'}</span>` : ''}</summary>
  <div class="sec-h" style="margin-top:16px">${ICON.shield} Save safety test</div>
  <div class="card">
    <p class="muted" style="margin-top:0">Writes a large test record, makes a restore point, saves a newer copy, then cuts a save off halfway on purpose. It passes if the app still loads the last good copy and the restore point.</p>
    <button class="btn primary block" id="runTest" ${Store.mode === 'cloud' ? '' : 'disabled'}>${ICON.spark} Run save test</button>
    <div id="testOut" class="list" style="margin-top:14px"></div>
    <p class="faint" style="font-size:14px;margin-bottom:0">Reload the app afterwards: the reload count (now ${st?.runs || 0}) should go up by one each time, which shows the test record survived.</p>
  </div>

  <div class="sec-h" style="margin-top:26px">${ICON.pulse} Screen</div>
  <div class="card"><div class="log" id="scrInfo">${esc(screenInfo())}</div></div>
  <div class="sec-h" style="margin-top:26px">${ICON.pulse} Startup check</div>
  <div class="card"><div class="log">${esc((boot?.steps || Diag.steps).map((s) => `${String(s.t).padStart(5)} ms  ${s.step}${s.info ? '  ' + JSON.stringify(s.info) : ''}`).join('\n'))}</div></div>

  <div class="sec-h" style="margin-top:26px">${ICON.pulse} Error log</div>
  <div class="card">${Diag.errors.length ? `<div class="log" style="white-space:pre-wrap">${esc(Diag.text())}</div><div class="row end" style="margin-top:12px"><button class="btn" id="errClear">Clear</button><button class="btn primary" id="errCopy">${ICON.copy} Copy</button></div>` : '<p class="muted" style="margin:0">No errors recorded.</p>'}</div>
  </details></section>`;
  if ($('#errCopy')) $('#errCopy').onclick = async () => { try { await navigator.clipboard.writeText(Diag.text()); toast('Error log copied'); } catch (_) { toast('Copy is blocked here. Select the text instead.'); } };
  if ($('#errClear')) $('#errClear').onclick = async () => { await Diag.clear(); toast('Error log cleared'); renderSettings(); };
  const showTab = (k) => { $$('[data-set]').forEach((x) => { x.hidden = x.dataset.set !== k; }); $$('[data-st]').forEach((b) => b.setAttribute('aria-selected', b.dataset.st === k)); };
  showTab(tab);
  $$('[data-st]').forEach((b) => { b.onclick = () => { setTab = b.dataset.st; showTab(setTab); window.scrollTo(0, 0); }; });
  $('#runTest')?.addEventListener('click', runSelfTest);
  bindGemini(); bindClaude(); bindBackup(); bindCloud();
}

/* ---------- Settings → Gemini ---------- */
const SAFETY_LEVELS = [['BLOCK_NONE', 'Off (only Google\'s fixed limits)'], ['BLOCK_ONLY_HIGH', 'Lenient (block only clearly harmful)'], ['BLOCK_MEDIUM_AND_ABOVE', 'Standard'], ['BLOCK_LOW_AND_ABOVE', 'Strict']];
function storySet() {
  const c = PLATFORM.cfg();
  return `<div class="sec-h">${ICON.book} Writing</div>
  <div class="card glow">
    <label class="field"><span>Safety filter</span><select id="gSafe">${SAFETY_LEVELS.map(([v, l]) => `<option value="${v}" ${c.safety === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="hint">Gemini only: how readily it blocks a reply. The story's own rules (fade to black, adults only) still apply.</span></label>
    <label class="field"><span>Narrator thinking</span><select id="gThink">${[['minimal', 'Off (like OOC: fastest, cheapest)'], ['low', 'Light (faster, cheaper)'], ['default', 'Deep (slower, may plan scenes better)']].map(([v, l]) => `<option value="${v}" ${(c.thinking || 'minimal') === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="hint">Some models think before they write, and it's billed like output. A few can't turn it off, so they think as little as they allow. Background jobs always use the least.</span></label>
    <p class="faint" style="font-size:14px;margin-bottom:0">Reply length, memory and background jobs are set per playthrough: open one, then ☰ → Settings.</p>
  </div>`;
}
/* ---------- Settings → Models: any mix of services ---------- */
const allModels = () => [...PLATFORM.cfg().models.map((m) => ({ ...m, group: 'Google Gemini' })), ...PROVIDERS.models()];
const modelName = (id) => { if (!id) return ''; const m = allModels().find((x) => x.id === id); return m ? m.label : id.replace(/^\w+:/, ''); };
/* a typical story reply here: about 40,000 tokens in, three quarters of them reused, 1,500 out */
function replyCost(id) { const x = PLATFORM.priceOf(id); if (x && x.in === 0 && x.out === 0) return 0; if (!x || !(x.in || x.out)) return null;
  const usd = (10000 * x.in + 30000 * x.hit + 1500 * x.out) / 1e6;
  return /claude/.test(id) ? usd * 1.3 + 2500 * x.in / 1e6 : usd; }   // Claude counts about 30% more tokens for the same text and charges extra to store new ones
const costTxt = (id) => { const c = replyCost(id); return c == null ? '' : c === 0 ? 'free' : c < .001 ? 'under 0.1¢ a reply' : `about ${(c * 100).toFixed(1)}¢ a reply`; };
function pickModelDlg(title, cur, blank, onPick) {
  const list = allModels(), rx = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
  const w = sheetModal(title, `<input id="mpQ" type="search" placeholder="Search ${list.length} models" autocomplete="off" spellcheck="false" aria-label="Search models"><p class="faint small" style="margin:8px 2px">Costs are rough: a normal reply, with the discount for reused story text where the service lists one.</p><div id="mpL"></div>`);
  const draw = () => {
    const q = rx($('#mpQ', w).value), hit = list.filter((m) => { const t = (m.label + ' ' + m.id + ' ' + m.group).toLowerCase(); return q.every((x) => t.includes(x)); });
    const groups = [...new Set(hit.map((m) => m.group))], LIM = q.length ? 80 : 40;
    $('#mpL', w).innerHTML = (blank && !q.length ? `<button class="mprow${cur ? '' : ' on'}" data-id=""><b>${esc(blank)}</b></button>` : '') + (groups.map((g) => {
      const ms = hit.filter((m) => m.group === g), show = ms.slice(0, LIM);
      return `<h4 class="nth">${esc(g)}</h4>${show.map((m) => `<button class="mprow${m.id === cur ? ' on' : ''}" data-id="${esc(m.id)}"><b>${esc(m.label)}</b><span class="faint small">${esc(costTxt(m.id) || 'price not known')}${m.cx && m.cx < 60000 ? ' · short memory' : ''}</span></button>`).join('')}${ms.length > LIM ? `<p class="faint small" style="margin:6px 2px">${ms.length - LIM} more. Search to find them.</p>` : ''}`;
    }).join('') || '<p class="muted">Nothing matches.</p>');
  };
  $('#mpQ', w).oninput = draw; draw();
  $('#mpL', w).onclick = async (e) => {
    const b = e.target.closest('.mprow'); if (!b) return; const id = b.dataset.id; w.remove();
    const picked = [...new Set([id, ...(PLATFORM.cfg().picked || [])])].filter((x) => /^(open|anon)router:/.test(x)).slice(0, 12);
    await PLATFORM.saveCfg({ picked }); setModels(PLATFORM.cfg().models); await onPick(id);
  };
}
function serviceRow(p) {
  const S = PROVIDERS.LIST[p], c = PROVIDERS.conf(p), on = PROVIDERS.ready(p);
  return `<details class="item svc" data-svc="${p}"><summary><b class="grow">${esc(S.name)}</b><span class="pill ${on ? 'g' : ''}">${on ? 'On' : 'Not set up'}</span></summary>
    <p class="muted small" style="margin:10px 0">${esc(S.about)}${S.site ? ` Get a key at ${esc(S.site)}.` : ''}</p>
    ${p === 'custom' ? `<label class="field"><span>Address</span><input data-url type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://example.com/v1" value="${esc(c.url || '')}"></label>` : ''}
    <label class="field"><span>API key${p === 'custom' ? ' (if it needs one)' : ''}</span><input data-key type="password" autocomplete="off" spellcheck="false" placeholder="${c.key ? 'Saved · ••••' + esc(c.key.slice(-4)) : 'Paste your key'}"></label>
    <div class="keyrow"><button class="btn primary" data-act="save">${ICON.key} ${on ? 'Check again' : 'Save and check'}</button>${on ? '<button class="btn ghost" data-act="off">Remove</button>' : ''}</div>
    <p class="faint small" data-out style="margin:10px 2px 0">${on ? (c.models || []).length + ' models available' + ((c.small || []).length ? '. Free ones left out because they hold too little text for a story: ' + esc(c.small.join(', ')) : '') : ''}</p></details>`;
}
function modelSet() {
  const c = PLATFORM.cfg(), has = !!c.key, any = allModels().length > 0, u = PLATFORM.lastUsage();
  const pick = (id, label, cur, blank, hint) => `<div class="field"><span>${label}</span><button class="btn block mpick" id="${id}"><span class="grow">${esc(cur ? modelName(cur) : blank)}</span>${ICON.chev || '⌄'}</button><span class="hint">${id === 'gNarr' && cur && costTxt(cur) ? esc(costTxt(cur).replace(/^a/, 'A').replace(/^u/, 'U')) + '. ' : ''}${hint}</span></div>`;
  const key = `
    <p class="muted small" style="margin:10px 0">Google's own API. Get a key at aistudio.google.com → Get API key.</p>
    <label class="field"><span>API key</span><input id="gKey" type="password" autocomplete="off" spellcheck="false" placeholder="${has ? 'Saved · ' + esc('••••' + c.key.slice(-4)) : 'Paste your key'}"></label>
    <div class="keyrow"><button class="btn primary" id="gSave">${ICON.key} ${has ? 'Replace' : 'Save key'}</button><button class="btn ghost" id="gTest" ${has ? '' : 'disabled'}>${ICON.pulse} Test</button></div>
    <div class="keymeta"><span id="gOut" class="faint">${has ? (c.models.length ? c.models.length + ' models available' : 'Tap Test to load your models') : 'No key yet'}</span>${has ? '<button class="link" id="gForget">Remove key</button>' : ''}</div>`;
  return `<div class="sec-h">${ICON.spark} Models</div>
  <div class="card glow">
    ${any ? pick('gNarr', 'Narrator model', c.narrator, 'Choose a model', 'Writes the story. A playthrough with its own model keeps it: tap the model name at the top of the story to change that one.') + pick('gJobs', 'Background model', c.jobs, 'Same as the narrator', 'Summaries, wiki, keywords and memory. A cheaper model is fine here.') : '<p class="muted" style="margin:0">Add a key for any service below, then choose your models here.</p>'}
  </div>
  <div class="sec-h" style="margin-top:26px">${ICON.key} AI services</div>
  <div class="card"><p class="muted small" style="margin-top:0">Set up one or several and mix them: say, one for the narrator and a cheaper one for background work. Keys stay on this device and, if you use cloud save, in your private save.</p>
    <div class="list"><details class="item" ${has || PROVIDERS.models().length ? '' : 'open'}><summary><b class="grow">Google Gemini</b><span class="pill ${has ? 'g' : ''}">${has ? 'On' : 'Not set up'}</span></summary>${key}</details>
    ${Object.keys(PROVIDERS.LIST).map(serviceRow).join('')}</div></div>
  <div class="sec-h" style="margin-top:26px">${ICON.pulse} Cost</div>
  <div class="card">
    ${u ? `<p class="faint" style="font-size:13px;margin-bottom:0">Last reply: ${esc(modelName(u.model))}${u.usage ? ' · ' + (u.usage.promptTokenCount || 0).toLocaleString() + ' in / ' + ((u.usage.candidatesTokenCount || 0) + (u.usage.thoughtsTokenCount || 0)).toLocaleString() + ' out tokens' : ''}${u.usd != null ? ' · about $' + u.usd.toFixed(3) : ''}</p>` : ''}
    <p class="faint" id="gSpend" style="font-size:13px;margin:4px 0 0"></p>
    <button class="btn ghost block" id="gLog" style="margin:10px 0 6px">${ICON.pulse} Cost log</button>
    <p class="faint" style="font-size:13px;margin:4px 0 0">Each playthrough's ☰ menu shows its own cost per reply.</p>
  </div>`;
}
/* after the list of models changes: forget choices that no longer exist */
async function tidyModels() {
  const ids = new Set(allModels().map((m) => m.id)), c = PLATFORM.cfg();
  await PLATFORM.saveCfg({ narrator: ids.has(c.narrator) ? c.narrator : '', jobs: ids.has(c.jobs) ? c.jobs : '' }); setModels(PLATFORM.cfg().models);
}
function bindServices() {
  document.querySelectorAll('[data-svc]').forEach((d) => d.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const p = d.dataset.svc, S = PROVIDERS.LIST[p], out = d.querySelector('[data-out]'), old = PROVIDERS.conf(p);
    const put = (v) => { const prov = { ...(PLATFORM.cfg().prov || {}) }; if (v) prov[p] = v; else delete prov[p]; return PLATFORM.saveCfg({ prov }); };
    if (b.dataset.act === 'off') {
      if (!(await dialog({ title: `Remove ${S.name}?`, body: 'Its key and models are removed. Your stories are not touched.', ok: 'Remove', danger: true }))) return;
      await put(null); await tidyModels(); return renderSettings();
    }
    const key = d.querySelector('[data-key]').value.trim() || old.key || '', url = p === 'custom' ? d.querySelector('[data-url]').value.trim() : undefined;
    if (p === 'custom' ? !url : !key) return toast(p === 'custom' ? 'Type the address first.' : 'Paste your key first.');
    out.textContent = 'Checking…'; b.disabled = true;
    try {
      const models = await PROVIDERS.check(p, { key, url });
      await put({ key, ...(url ? { url } : {}), models, small: models.small, ver: APP_VERSION, at: Date.now() }); setModels(PLATFORM.cfg().models);
      toast(`${S.name} works · ${models.length} models. Choose one above.`, 5000); renderSettings();
    } catch (x) { b.disabled = false; out.textContent = (x.code === 'offline' || x.code === 'bad_url' ? x.message : sampleMsg(x)) + (x.status && x.message ? ` (${String(x.message).slice(0, 140)})` : ''); }
  }));
}
function bindGemini() {
  const out = $('#gOut');
  const test = async () => {
    out.textContent = 'Checking your key…';
    try {
      const list = await PLATFORM.listModels();
      list.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
      const c = PLATFORM.cfg();
      const pro = list.find((m) => /pro/.test(m.id)) || list[0];
      const flash = list.find((m) => /flash/.test(m.id) && !/lite|preview|exp/.test(m.id)) || list.find((m) => /flash/.test(m.id)) || list[0];
      await PLATFORM.saveCfg({ models: list, narrator: c.narrator && (PROVIDERS.split(c.narrator) || list.some((m) => m.id === c.narrator)) ? c.narrator : (pro?.id || ''), jobs: c.jobs && (PROVIDERS.split(c.jobs) || list.some((m) => m.id === c.jobs)) ? c.jobs : (flash?.id || '') });
      setModels(list);
      toast('Key works · ' + list.length + ' models'); renderSettings();
    } catch (e) { out.textContent = sampleMsg(e) + (e.message && e.code ? ' (' + String(e.message).slice(0, 140) + ')' : ''); }
  };
  $('#gSave').onclick = async () => {
    const k = $('#gKey').value.trim();
    if (!k) return toast('Paste your key first.');
    await PLATFORM.saveCfg({ key: k }); $('#gKey').value = ''; await test();
  };
  if ($('#gTest')) $('#gTest').onclick = test;
  if ($('#gForget')) $('#gForget').onclick = async () => { if (await dialog({ title: 'Remove key?', body: 'Gemini models stop working until you add a key again. Your stories are not touched.', ok: 'Remove', danger: true })) { await PLATFORM.saveCfg({ key: '', models: [] }); await tidyModels(); renderSettings(); } };
  if ($('#gLog')) $('#gLog').onclick = () => Usage.open();
  if ($('#gNarr')) $('#gNarr').onclick = () => pickModelDlg('Narrator model', PLATFORM.cfg().narrator, '', async (id) => { await PLATFORM.saveCfg({ narrator: id }); renderSettings(); });
  if ($('#gJobs')) $('#gJobs').onclick = () => pickModelDlg('Background model', PLATFORM.cfg().jobs, 'Same as the narrator', async (id) => { await PLATFORM.saveCfg({ jobs: id }); renderSettings(); });
  bindServices();
  $('#gSafe').onchange = (e) => PLATFORM.saveCfg({ safety: e.target.value });
  $('#gThink').onchange = (e) => PLATFORM.saveCfg({ thinking: e.target.value, thinkSet: true });
  PLATFORM.spend().then((sp) => { const el = $('#gSpend'); if (el && sp && sp.month === new Date().toISOString().slice(0, 7)) el.textContent = `This month on this device: about $${sp.usd.toFixed(2)} over ${sp.calls} requests (an estimate; each service's website has the real bill).`; }).catch(() => {});
}

/* ---------- Settings → From Claude ---------- */
function claudeCard() {
  const has = !!PLATFORM.cfg().passphrase;
  return `<div class="sec-h" style="margin-top:26px">${ICON.chat} From Claude</div>
  <div class="card">
    <p class="muted" style="margin-top:0">Stories, transcripts and change cards that Claude sends arrive here automatically, locked with a passphrase Claude gives you in chat.</p>
    <label class="field"><span>Passphrase</span><input id="cpPass" type="password" autocomplete="off" spellcheck="false" placeholder="${has ? 'Saved' : 'Type the passphrase from Claude'}"></label>
    <div class="keyrow"><button class="btn primary" id="cpSave">${ICON.key} ${has ? 'Replace' : 'Save'}</button><button class="btn ghost" id="cpCheck">${ICON.pulse} Check now</button></div>
    <div id="cpOut" class="faint" style="margin:10px 2px 0;font-size:14px">Checking…</div>
  </div>`;
}
async function bindClaude() {
  const out = $('#cpOut');
  const show = async () => { const [all, done] = await Promise.all([Bundles.list(), Bundles.applied()]); const wait = all.filter((b) => !done.includes(b.id)); out.textContent = all.length ? `${done.filter((id) => all.some((b) => b.id === id)).length} added · ${wait.length} waiting${wait.length ? ': ' + wait.map((b) => b.title || b.id).join(', ') : ''}` : 'Nothing from Claude yet.'; };
  $('#cpSave').onclick = async () => { const v = $('#cpPass').value.trim(); if (!v) return toast('Type the passphrase first.'); await PLATFORM.saveCfg({ passphrase: v }); $('#cpPass').value = ''; await Bundles.run(); renderSettings(); };
  $('#cpCheck').onclick = async () => { await Bundles.run(); renderSettings(); };
  show();
}

/* ---------- Settings → Backup ---------- */
function backupCard() {
  return `<div class="sec-h" style="margin-top:26px">${ICON.shield} Cloud save</div>
  <div class="card" id="ghCard"></div>
  <div class="sec-h" style="margin-top:26px">${ICON.db} Backup file</div>
  <div class="card">
    <p class="muted" style="margin-top:0">One file with every story, playthrough, memory, wiki and picture, to keep in iCloud Drive or Files. With cloud save on this is only an extra copy. Restoring adds the file's contents to this device.</p>
    <div class="keyrow"><button class="btn primary" id="bkSave">${ICON.doc} Save backup</button><button class="btn ghost" id="bkLoad">${ICON.plus} Restore</button></div>
    <div id="bkOut" class="faint" style="margin:10px 2px 0;font-size:14px"></div>
  </div>
`;
}

/* ---------- Cloud save: one commit per save. save/library.json.gz holds every record; pictures are save/pictures/<id>, uploaded once ---------- */
/* app settings kept outside the records: Gemini key, models, thinking, safety, Claude passphrase, and which models refuse 'minimal' */
const SYNC_KV = ['gemini', 'noMinimal', 'bundlesApplied', 'spend'];
const Cloud = (() => {
  const API = 'https://api.github.com';
  const conf = async () => (await PLATFORM.kvGet('cloud')) || {};
  let say0 = () => {};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function gh(c, path, opt = {}, tries = 0) {
    let r;
    try { r = await fetch(`${API}/repos/${c.repo}${path}`, { ...opt, headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } }); }
    catch (e) { if (tries < 3) { say0('Connection dropped, retrying…'); await wait(2000 * (tries + 1)); return gh(c, path, opt, tries + 1); } throw new Error('Could not reach GitHub (' + (e.message || e) + '). Check your connection and tap Save again; finished parts are kept.'); }
    if ((r.status === 403 || r.status === 429) && tries < 4) {   // GitHub's rate limit: wait it out instead of failing
      let m = ''; try { m = (await r.clone().json()).message || ''; } catch (_) {}
      if (r.status === 429 || /rate limit/i.test(m) || r.headers.get('retry-after')) {
        const sec = Math.min(90, +r.headers.get('retry-after') || 30 * (tries + 1));
        say0(`GitHub asked us to slow down. Waiting ${sec} s…`); await wait(sec * 1000); return gh(c, path, opt, tries + 1);
      }
    }
    if (r.status >= 500 && tries < 3) { await wait(3000 * (tries + 1)); return gh(c, path, opt, tries + 1); }
    if (r.status === 404 && opt.soft) return null;
    if (r.status === 409 && opt.soft) return null;   // empty repository
    if (!r.ok) {
      let m = ''; try { m = (await r.json()).message || ''; } catch (_) {}
      if (r.status === 401) throw new Error('GitHub did not accept the token. Make a new one and paste it in.');
      if (r.status === 404) throw new Error(`Can't see ${c.repo}. Check the name, and that the token was given access to it.`);
      if (r.status === 403) throw new Error(/rate limit/i.test(m) ? 'GitHub rate limit. Wait a few minutes and tap Save again; finished parts are kept.' : 'The token is missing write access. Give it Contents: Read and write on this repository.');
      throw new Error(`GitHub ${r.status}: ${m}`);
    }
    return r.status === 204 ? null : r.json();
  }
  const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (b) => { const s = atob(b.replace(/\s/g, '')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const zip = async (text) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const unzip = async (u8) => new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  async function head(c, at) {
    const ref = at ? { object: { sha: at } } : await gh(c, `/git/ref/heads/${c.branch || 'main'}`, { soft: true });
    if (!ref) return null;
    const commit = await gh(c, `/git/commits/${ref.object.sha}`);
    const tree = await gh(c, `/git/trees/${commit.tree.sha}?recursive=1`);
    const files = {}; for (const t of tree.tree || []) if (t.type === 'blob') files[t.path] = t.sha;
    return { sha: ref.object.sha, tree: commit.tree.sha, files };
  }
  /* one commit; text files go inline in the tree (no separate upload). sha:null deletes a file. Big changes are split over several tree calls */
  async function commit(c, h, entries, message) {
    let tree = h.tree, batch = [], size = 0;
    const flush = async () => {
      if (!batch.length) return;
      tree = (await gh(c, '/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: tree, tree: batch.map((e) => ({ path: e.path, mode: '100644', type: 'blob', ...(e.content != null ? { content: e.content } : { sha: e.sha }) })) }) })).sha;
      batch = []; size = 0;
    };
    for (const e of entries) { batch.push(e); size += (e.content || '').length + 200; if (size > 2e6) await flush(); }
    await flush();
    const cm = await gh(c, '/git/commits', { method: 'POST', body: JSON.stringify({ message, tree, parents: [h.sha] }) });
    await gh(c, `/git/refs/heads/${c.branch || 'main'}`, { method: 'PATCH', body: JSON.stringify({ sha: cm.sha }) });
    h.sha = cm.sha; h.tree = tree;
  }
  const getText = async (c, sha) => new TextDecoder().decode(fromB64((await gh(c, `/git/blobs/${sha}`)).content));
  async function loadLib(c, h) {
    const sha = h.files['save/library.json.gz']; if (!sha) return null;
    const b = await gh(c, `/git/blobs/${sha}`);
    return JSON.parse(await unzip(fromB64(b.content)));
  }
  /* save/meta.json: save time, record count and where each picture lives (pictures are bundled into ~8 MB packs).
     Records are one file each under save/docs/, so a save only sends the ones that changed */
  async function readMeta(c, h) {
    if (h.files['save/meta.json']) return JSON.parse(await getText(c, h.files['save/meta.json']));
    if (!h.files['save/library.json.gz']) return null;
    const lib = await loadLib(c, h);   // saves made before packs existed
    return { at: lib.at, ids: lib.pictures || [], pics: {}, types: lib.types || {}, lib };
  }
  const DOCP = 'save/docs/';
  const SKIP = (k) => /\/o-cx-/.test(k) || /(diag-err|diag-boot|selftest)$/.test(k);   // last prompts and the error log belong to this device
  // one flat file per record: a record can be both 'x' and the folder of its parts 'x/c/…', which git can't store as paths
  const pathOf = (k) => DOCP + encodeURIComponent(k);
  const keyOf = (p) => decodeURIComponent(p.slice(DOCP.length));
  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  async function gitSha(text) {   // the id git gives a file, so unchanged records are spotted without downloading them
    const b = new TextEncoder().encode(text), hd = new TextEncoder().encode(`blob ${b.length}\0`);
    const all = new Uint8Array(hd.length + b.length); all.set(hd); all.set(b, hd.length);
    return hex(await crypto.subtle.digest('SHA-1', all));
  }
  const PACK = 8 * 1024 * 1024;
  const mb = (n) => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  let running = null;
  function save(say, opts = {}) {
    if (running) return running.then(() => save(say, opts));   // one save at a time
    mark('busy');
    running = doSave(say, opts).then((r) => { mark('ok', Date.now()); fails = 0; return r; }, (e) => { mark(e.newer ? 'pause' : 'err'); throw e; }).finally(() => { running = null; });
    return running;
  }
  async function doSave(say, opts) {
    say0 = say;
    const c = await conf(); if (!c.repo || !c.token) throw new Error('Sign in first.');
    await Store.flush();
    say('Checking the cloud…');
    let h = await head(c);
    if (!h) {   // brand-new empty repository: make a first commit so there is a branch
      await gh(c, '/contents/README.md', { method: 'PUT', body: JSON.stringify({ message: 'Start Story Library saves', content: btoa('Story Library cloud saves. Load them from the app: Settings, Cloud save.\n') }) });
      h = await head(c); if (!h) throw new Error('Could not start the repository.');
    }
    const prev = await readMeta(c, h);
    if (prev && prev.at && prev.at > (c.sync || 0) + 1000 && !opts.force) { const e = new Error('newer'); e.newer = prev.at; throw e; }
    const meta = { format: 3, at: prev ? prev.at : 0, pics: (prev && prev.pics) || {}, types: (prev && prev.types) || {}, ids: [] };
    const ids = await PLATFORM.blobIds();
    const need = ids.filter((id) => !meta.pics[id] && !h.files['save/pictures/' + id]);
    // bundle new pictures into packs: a few big uploads instead of one request per picture
    const packs = []; let cur = [], size = 0, total = 0;
    for (const id of need) { const bl = await PLATFORM.blobGet(id); if (!bl) continue; cur.push([id, bl]); size += bl.size; total += bl.size; if (size >= PACK) { packs.push(cur); cur = []; size = 0; } }
    if (cur.length) packs.push(cur);
    let sent = 0, done = 0;
    for (let i = 0; i < packs.length; i++) {
      const idx = {}, bufs = []; let off = 0;
      for (const [id, bl] of packs[i]) { const u = new Uint8Array(await bl.arrayBuffer()); idx[id] = { o: off, l: u.length, t: bl.type || 'image/webp' }; bufs.push(u); off += u.length; }
      const all = new Uint8Array(off); let q = 0; for (const u of bufs) { all.set(u, q); q += u.length; }
      say(`Uploading new pictures: ${mb(sent)} of ${mb(total)} (${done} of ${need.length})…`);
      const path = `save/packs/${Date.now().toString(36)}-${i}.bin`;
      const blob = await gh(c, '/git/blobs', { method: 'POST', body: JSON.stringify({ content: toB64(all), encoding: 'base64' }) });
      for (const id in idx) meta.pics[id] = { p: path, ...idx[id] };
      meta.ids = ids;
      await commit(c, h, [{ path, sha: blob.sha }, { path: 'save/meta.json', content: JSON.stringify(meta) }], `Upload pictures ${i + 1}/${packs.length}`);   // kept even if the save is interrupted
      h.files[path] = blob.sha; sent += off; done += packs[i].length;
    }
    say('Checking what changed…');
    const docs = await PLATFORM.docsAll(), entries = [], keep = new Set();
    let bytes = 0, count = 0;
    for (const k of Object.keys(docs)) {
      if (SKIP(k)) continue;
      const text = JSON.stringify(docs[k]), p = pathOf(k); keep.add(p); count++;
      if (h.files[p] !== await gitSha(text)) { entries.push({ path: p, content: text }); bytes += text.length; }
    }
    for (const p of Object.keys(h.files)) if (p.startsWith(DOCP) && !keep.has(p)) entries.push({ path: p, sha: null });
    const settings = {}; for (const k of SYNC_KV) { const v = await PLATFORM.kvGet(k); if (v != null) settings[k] = v; }
    const st = JSON.stringify(settings);
    if (h.files['save/settings.json'] !== await gitSha(st)) entries.push({ path: 'save/settings.json', content: st });
    if (h.files['save/library.json.gz']) entries.push({ path: 'save/library.json.gz', sha: null });   // old single-file format
    if (!entries.length && !packs.length && prev && prev.format === 3) {
      await PLATFORM.kvPut('cloud', { ...c, last: Date.now(), sync: prev.at });
      return 'Already up to date.';
    }
    say(`Uploading ${entries.length} changed record${entries.length === 1 ? '' : 's'} (${mb(bytes)})…`);
    const at = Date.now();
    Object.assign(meta, { at, ids, count, version: APP_VERSION });
    entries.push({ path: 'save/meta.json', content: JSON.stringify(meta) });
    await commit(c, h, entries, `${opts.auto ? 'Autosave' : 'Save'} ${new Date(at).toLocaleString()}`);
    await PLATFORM.kvPut('cloud', { ...c, last: at, sync: at });
    paused = false;
    try { await trim(c, h); } catch (e) { Diag.error('cloud trim', e); }   // housekeeping only; the save itself is done
    return `Saved: ${entries.length - 1} changed record${entries.length === 2 ? '' : 's'} (${mb(bytes)})${need.length ? `, ${need.length} new pictures` : ''}.`;
  }
  /* history: keep the newest 10 saves plus the last save of each of the 14 days before; rebuilt once it passes 40 */
  async function saves(c) {
    const list = await gh(c, `/commits?sha=${c.branch || 'main'}&per_page=100`);
    return (list || []).map((x) => ({ sha: x.sha, tree: x.commit.tree.sha, msg: x.commit.message, at: x.commit.committer && x.commit.committer.date })).filter((x) => /^(Save|Autosave) /.test(x.msg));
  }
  async function trim(c, h) {
    const all = await saves(c);
    if (all.length <= 40 || all[0].sha !== h.sha) return;
    const keep = all.slice(0, 10), days = new Set(keep.map((x) => new Date(x.at).toDateString()));
    for (const x of all.slice(10)) { const d = new Date(x.at).toDateString(); if (!days.has(d) && days.size < 25) { days.add(d); keep.push(x); } }
    let parent = null;
    for (const x of keep.reverse()) parent = (await gh(c, '/git/commits', { method: 'POST', body: JSON.stringify({ message: x.msg, tree: x.tree, parents: parent ? [parent] : [] }) })).sha;
    await gh(c, `/git/refs/heads/${c.branch || 'main'}`, { method: 'PATCH', body: JSON.stringify({ sha: parent, force: true }) });
    h.sha = parent;
  }
  async function peek(at) {
    const c = await conf(); if (!c.repo || !c.token) throw new Error('Sign in first.');
    const h = await head(c, at); const meta = h && await readMeta(c, h); if (!meta) throw new Error('No save in the cloud yet.');
    if (meta.format !== 3 && !meta.lib) meta.lib = await loadLib(c, h);
    if (meta.format !== 3 && !meta.lib) throw new Error('No save in the cloud yet.');
    const count = meta.format === 3 ? (meta.count || Object.keys(h.files).filter((p) => p.startsWith(DOCP)).length) : Object.keys(meta.lib.docs).length;
    return { c, h, meta, count, at: meta.at };
  }
  async function load({ c, h, meta }, say) {
    say0 = say; quiet = true;
    try {
      const miss = (meta.ids || []).filter((id) => !PLATFORM.blobUrl(id));
      const byPack = {}, single = [];
      for (const id of miss) { const m = meta.pics[id]; if (m && h.files[m.p]) (byPack[m.p] = byPack[m.p] || []).push(id); else if (h.files['save/pictures/' + id]) single.push(id); }
      let n = 0;
      for (const p in byPack) {
        say(`Downloading pictures ${n} / ${miss.length}…`);
        const all = fromB64((await gh(c, `/git/blobs/${h.files[p]}`)).content);
        for (const id of byPack[p]) { const m = meta.pics[id]; await PLATFORM.putBlob(id, new Blob([all.slice(m.o, m.o + m.l)], { type: m.t })); n++; }
      }
      for (const id of single) {   // saves made before packs existed
        const b = await gh(c, `/git/blobs/${h.files['save/pictures/' + id]}`);
        await PLATFORM.putBlob(id, new Blob([fromB64(b.content)], { type: (meta.types || {})[id] || 'image/webp' }));
        say(`Downloading pictures ${++n} / ${miss.length}…`);
      }
      let docs, settings;
      if (meta.format === 3) {
        // fetch only records that differ from this device, eight at a time
        const local = await PLATFORM.docsAll();
        const want = [];
        for (const p of Object.keys(h.files)) {
          if (!p.startsWith(DOCP)) continue;
          const k = keyOf(p);
          if (local[k] !== undefined && await gitSha(JSON.stringify(local[k])) === h.files[p]) continue;
          want.push([k, h.files[p]]);
        }
        docs = {}; let got = 0;
        const worker = async () => { while (want.length) { const [k, sha] = want.shift(); docs[k] = JSON.parse(await getText(c, sha)); say(`Downloading records ${++got}…`); } };
        await Promise.all(Array.from({ length: 8 }, worker));
        settings = h.files['save/settings.json'] ? JSON.parse(await getText(c, h.files['save/settings.json'])) : {};
      } else { docs = meta.lib.docs; settings = meta.lib.settings || {}; }
      say('Restoring stories and playthroughs…');
      const r = Object.keys(docs).length ? await PLATFORM.importAll({ app: 'story-library', docs, blobs: {} }) : { docs: 0 };
      for (const k of SYNC_KV) if (settings[k] != null) await PLATFORM.kvPut(k, settings[k]);
      await PLATFORM.kvPut('cloud', { ...(await conf()), sync: meta.at, last: meta.at });
      return `Loaded ${r.docs} changed records and ${n} pictures.`;
    } finally { quiet = false; }
  }
  /* other folders in the save repository (notes/ and built/), kept apart from save/ and in line with saves so the two never collide */
  function putFiles(make, message) {
    const job = (running || Promise.resolve()).catch(() => {}).then(async () => {
      const c = await conf(); if (!c.repo || !c.token) throw new Error('sign in under Settings → Saves first.');
      const up = async (bl) => (await gh(c, '/git/blobs', { method: 'POST', body: JSON.stringify({ content: toB64(new Uint8Array(await bl.arrayBuffer())), encoding: 'base64' }) })).sha;
      for (let i = 0; ; i++) {
        const h = await head(c); if (!h) throw new Error('make a cloud save first, under Settings → Saves.');
        const files = await make(h, up); if (!files.length) return;
        try { return await commit(c, h, files, message); } catch (e) { if (i >= 2 || !/GitHub (409|422)/.test(e.message)) throw e; }   // another device saved in between: start from its version
      }
    });
    const hold = job.catch(() => {}).finally(() => { if (running === hold) running = null; }); running = hold;
    return job;
  }
  async function readFiles(want) {
    const c = await conf(); if (!c.repo || !c.token) return [];
    const h = await head(c), out = []; if (!h) return out;
    for (const [path, sha] of Object.entries(h.files)) if (want(path, sha)) out.push({ path, sha, text: await getText(c, sha) });
    return out;
  }
  /* autosave: a few seconds after anything in a playthrough changes; flushed right away when the app is hidden */
  let quiet = false, timer = null, paused = false, fails = 0;
  const cur = { on: false, s: '', at: 0 };
  /* wait | busy | ok | err | pause: shown as a dot on the play screen's menu button */
  function mark(s, at) { cur.s = s; if (at) cur.at = at; document.body.dataset.cloud = cur.on ? s : ''; }
  async function autoOn() { const c = await conf(); return !!(c.token && c.repo && c.auto !== false); }
  function soon(ms = 4000) {
    if (quiet || paused) return;
    clearTimeout(timer); timer = setTimeout(runAuto, ms);
    autoOn().then((on) => { cur.on = on; if (on && !running && timer) mark('wait'); });
  }
  async function runAuto() {
    timer = null;
    cur.on = await autoOn();
    if (quiet || paused || !cur.on) return;
    try { await save(() => {}, { auto: true }); }
    catch (e) {
      if (e.newer) { paused = true; toast('Another device saved newer progress. Autosave is paused: open Settings → Saves and tap Load.'); return; }
      Diag.error('autosave', e);
      if (++fails <= 3) { clearTimeout(timer); timer = setTimeout(runAuto, 20000 * fails); }   // a dropped connection: try again by itself
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); runAuto(); } });
  /* on opening the app: offer the newer save another device made */
  async function checkNewer() {
    const c = await conf(); if (!c.token || !c.repo) return;
    const h = await head(c); const meta = h && h.files['save/meta.json'] ? JSON.parse(await getText(c, h.files['save/meta.json'])) : null;
    if (!meta || !meta.at || meta.at <= (c.sync || 0) + 1000) return;
    if (!(await dialog({ title: 'Newer save in the cloud', body: `Another device saved at ${new Date(meta.at).toLocaleString()}, after this device last synced. Load it now? It replaces matching data here.`, ok: 'Load', cancel: 'Not now' }))) { paused = true; return; }
    const lm = loadingModal('Loading the cloud save…');
    try { const got = await peek(); await load(got, (t) => lm.update(t, '')); lm.close(); location.reload(); }
    catch (e) { lm.close(); Diag.error('cloud load', e); toast('Load failed: ' + (e.message || e)); }
  }
  /* login: {repo, token} locked with your password (PBKDF2 + AES-GCM) in login.json on the site, so any device can sign in */
  const ITER = 600000;
  const enc = new TextEncoder();
  async function keyFrom(pw, salt) { const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  const siteRepo = () => { const o = location.hostname.match(/^([^.]+)\.github\.io$/), seg = location.pathname.split('/').filter(Boolean)[0]; return o && seg ? `${o[1]}/${seg}` : 'Baam7747/Story-Library'; };
  async function makeLogin(repo, token, pw) {
    const c = { repo, token };
    await gh(c, '');   // check the token can see the save repository
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pw, salt), enc.encode(JSON.stringify({ repo, token }))));
    const file = JSON.stringify({ v: 1, iter: ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) });
    const site = { repo: siteRepo(), token };
    const old = await gh(site, '/contents/login.json', { soft: true }).catch((e) => { throw new Error(`The token also needs Contents: Read and write on ${site.repo} (that is where the login is kept). ` + e.message); });
    await gh(site, '/contents/login.json', { method: 'PUT', body: JSON.stringify({ message: 'Update login', content: btoa(file), ...(old && old.sha ? { sha: old.sha } : {}) }) });
    await PLATFORM.kvPut('cloud', { ...(await conf()), repo, token });
  }
  async function signIn(pw) {
    const r = await fetch('login.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('No login has been set up yet. Use "Set up login" first.');
    const f = await r.json();
    let out;
    try { out = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(f.iv) }, await (async () => { const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: fromB64(f.salt), iterations: f.iter || ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']); })(), fromB64(f.data)))); }
    catch (_) { throw new Error('Wrong password.'); }
    await PLATFORM.kvPut('cloud', { ...(await conf()), repo: out.repo, token: out.token });
    return out.repo;
  }
  async function signOut() { const c = await conf(); await PLATFORM.kvPut('cloud', { last: c.last, sync: c.sync }); }
  autoOn().then((on) => { cur.on = on; }).catch(() => {});
  conf().then((c) => { cur.at = c.last || 0; }).catch(() => {});
  return { state: () => cur, conf, putFiles, readFiles, save, peek, load, saves, soon, checkNewer, makeLogin, signIn, signOut, unpause: () => { paused = false; } };
})();
function bindCloud() {
  const card = $('#ghCard'); if (!card) return;
  const inp = (id, ph, type = 'text') => `<input id="${id}" type="${type}" placeholder="${ph}" autocapitalize="off" autocorrect="off" spellcheck="false">`;
  const draw = async () => {
    const c = await Cloud.conf();
    const when = c.last ? 'Last synced ' + new Date(c.last).toLocaleString() : 'Not synced on this device yet.';
    card.innerHTML = c.token ? `
      <p class="muted" style="margin-top:0">Signed in · saving to <b>${esc(c.repo)}</b>. Saves include your stories, playthroughs, pictures, settings and API keys. Opening the app offers any newer save from another device.</p>
      <label class="check" style="display:flex;gap:10px;align-items:center;margin:4px 2px 12px"><input type="checkbox" style="width:22px;height:22px;flex:none;margin:0" id="ghAuto" ${c.auto !== false ? 'checked' : ''}> <span>Save automatically after every turn</span></label>
      <div class="keyrow"><button class="btn primary" id="ghSave">${ICON.doc} Save</button><button class="btn ghost" id="ghLoad">${ICON.plus} Load</button></div>
      <div id="ghOut" class="faint" style="margin:10px 2px 0;font-size:14px">${esc(when)}</div>
      <div class="keyrow" style="margin-top:12px"><button class="btn ghost" id="ghOld">Older saves</button><button class="btn ghost" id="ghOutBtn">Sign out</button><button class="btn ghost" id="ghPwBtn">Change password</button></div>`
    : `
      <p class="muted" style="margin-top:0">Sign in to save your stories and playthroughs and pick them up on any device.</p>
      <label class="field"><span>Password</span>${inp('ghPw', 'Your login password', 'password')}</label>
      <div class="keyrow"><button class="btn primary" id="ghIn">Sign in</button></div>
      <div id="ghOut" class="faint" style="margin:10px 2px 0;font-size:14px"></div>
      <details style="margin-top:14px"><summary class="faint">Set up login (first time only)</summary><div id="ghSetup"></div></details>`;
    const out = $('#ghOut'), say = (t) => { out.textContent = t; };
    const setup = $('#ghSetup') || null;
    const setupForm = (host, cur) => {
      host.innerHTML = `
        <label class="field"><span>Save repository (private)</span>${inp('ghRepo', 'Baam7747/story-saves')}</label>
        <label class="field"><span>GitHub token</span>${inp('ghTok', cur ? 'Leave empty to keep the current one' : 'github_pat_…', 'password')}</label>
        <label class="field"><span>New password (10+ characters)</span>${inp('ghP1', '', 'password')}</label>
        <label class="field"><span>Repeat password</span>${inp('ghP2', '', 'password')}</label>
        <div class="keyrow"><button class="btn primary" id="ghMake">Save login</button></div>
        <div id="ghMakeOut" class="faint" style="margin:10px 2px 0;font-size:14px"></div>`;
      if (cur) $('#ghRepo').value = cur.repo || '';
      $('#ghMake').onclick = async () => {
        const mo = $('#ghMakeOut');
        const repo = $('#ghRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), tok = $('#ghTok').value.trim() || (cur && cur.token) || '', p1 = $('#ghP1').value, p2 = $('#ghP2').value;
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return (mo.textContent = 'Repository should look like name/repo.');
        if (!tok) return (mo.textContent = 'Paste the GitHub token.');
        if (p1.length < 10) return (mo.textContent = 'Use at least 10 characters for the password.');
        if (p1 !== p2) return (mo.textContent = "The passwords don't match.");
        $('#ghMake').disabled = true; mo.textContent = 'Locking and saving the login…';
        try { await Cloud.makeLogin(repo, tok, p1); toast('Login saved. Other devices can sign in in about a minute.'); draw(); }
        catch (e) { Diag.error('cloud login', e); mo.textContent = 'Could not save the login: ' + (e.message || e); $('#ghMake').disabled = false; }
      };
    };
    if (!c.token) {
      setupForm(setup, null);
      $('#ghIn').onclick = async () => {
        const pw = $('#ghPw').value; if (!pw) return say('Type your password.');
        $('#ghIn').disabled = true; say('Signing in…');
        try {
          const repo = await Cloud.signIn(pw); await draw();
          const got = await Cloud.peek().catch(() => null);
          if (got && (await dialog({ title: 'Signed in', body: `There is a save from ${new Date(got.at).toLocaleString()} in ${repo}. Load it onto this device now? It replaces matching data here.`, ok: 'Load', cancel: 'Not now' }))) {
            const s2 = (t) => { $('#ghOut').textContent = t; };
            s2(await Cloud.load(got, s2) + ' Reopening…'); setTimeout(() => location.reload(), 900);
          }
        } catch (e) { Diag.error('cloud sign in', e); say(e.message || String(e)); $('#ghIn').disabled = false; }
      };
      return;
    }
    const busy = (on) => { $('#ghSave').disabled = on; $('#ghLoad').disabled = on; };
    const doSave = async (force) => {
      busy(true);
      try { say(await Cloud.save(say, { force })); }
      catch (e) {
        if (e.newer) {
          busy(false);
          if (await dialog({ title: 'The cloud has a newer save', body: `Another device saved at ${new Date(e.newer).toLocaleString()}, after this device last synced. Saving now replaces that save with this device's data (GitHub keeps the old one in its history). Usually you want Load first.`, ok: 'Save anyway', cancel: 'Cancel', danger: true })) return doSave(true);
          say('Not saved. Tap Load to get the newer save first.'); return;
        }
        Diag.error('cloud save', e); say('Save failed: ' + (e.message || e));
      }
      busy(false);
    };
    $('#ghSave').onclick = () => doSave(false);
    $('#ghAuto').onchange = async (e) => { await PLATFORM.kvPut('cloud', { ...(await Cloud.conf()), auto: e.target.checked }); if (e.target.checked) Cloud.soon(500); };
    $('#ghLoad').onclick = async () => {
      busy(true);
      try {
        say('Checking the cloud…');
        const got = await Cloud.peek();
        if (!(await dialog({ title: 'Load the cloud save?', body: `Saved ${new Date(got.at).toLocaleString()}: ${got.count} records, ${(got.meta.ids || []).length} pictures. Anything with the same name on this device is replaced, so progress here that you haven't saved is lost.`, ok: 'Load' }))) { say(when); busy(false); return; }
        say(await Cloud.load(got, say) + ' Reopening…');
        setTimeout(() => location.reload(), 900);
      } catch (e) { Diag.error('cloud load', e); say('Load failed: ' + (e.message || e)); busy(false); }
    };
    $('#ghOld').onclick = async () => {
      const b = $('#ghOld'); b.disabled = true;
      try {
        say('Looking up older saves…');
        const list = await Cloud.saves(c);
        const host = document.createElement('div'); host.className = 'oldsaves'; b.closest('.keyrow').after(host);
        host.innerHTML = list.length ? `<p class="faint small" style="margin:12px 2px 6px">Your last ${list.length} saves (at least the 10 newest are always kept). Loading one replaces matching data on this device; your next Save then asks before replacing the newest cloud save.</p>` + list.map((x, i) => `<div class="keyrow" style="margin-top:6px"><span class="small" style="flex:1">${esc(new Date(x.at).toLocaleString())}${i === 0 ? ' · newest' : ''}</span><button class="btn sm ghost" data-old="${esc(x.sha)}">Load</button></div>`).join('') : '<p class="faint small">No saves yet.</p>';
        say(when);
        host.onclick = async (e) => {
          const k = e.target.closest('[data-old]'); if (!k) return;
          busy(true);
          try {
            say('Opening that save…');
            const got = await Cloud.peek(k.dataset.old);
            if (!(await dialog({ title: 'Load this older save?', body: `Saved ${new Date(got.at).toLocaleString()}: ${got.count} records. Anything with the same name on this device is replaced, so progress here that you haven't saved is lost.`, ok: 'Load' }))) { say(when); busy(false); return; }
            say(await Cloud.load(got, say) + ' Reopening…'); setTimeout(() => location.reload(), 900);
          } catch (err) { Diag.error('cloud load old', err); say('Load failed: ' + (err.message || err)); busy(false); }
        };
      } catch (e) { Diag.error('cloud list', e); say('Could not list saves: ' + (e.message || e)); b.disabled = false; }
    };
    $('#ghOutBtn').onclick = async () => { if (await dialog({ title: 'Sign out on this device?', body: 'Your stories stay on this device. Sign in again with your password any time.', ok: 'Sign out' })) { await Cloud.signOut(); draw(); } };
    $('#ghPwBtn').onclick = () => { const host = document.createElement('div'); $('#ghPwBtn').closest('.keyrow').after(host); $('#ghPwBtn').disabled = true; setupForm(host, c); };
  };
  draw();
}
/* a story moved from the Claude version of the app: records saved through Store, index cards merged */
async function importRecords(pack, out) {
  const st = (pack.index && pack.index.stories) || [], pl = (pack.index && pack.index.plays) || [];
  const c = pack.counts || {};
  const clash = st.some((x) => Lib.card(x.id)) || pl.some((x) => Lib.index.plays.some((y) => y.id === x.id));
  if (!(await dialog({ title: `Add ${st.map((x) => x.title).join(', ') || 'this story'}?`, body: `${c.playthroughs ?? pl.length} playthroughs, ${c.messages ?? '?'} messages and ${Object.keys(pack.blobs || {}).length} pictures.${clash ? ' A copy already on this device will be replaced.' : ''}`, ok: 'Add' }))) { out.textContent = ''; return; }
  try {
    const r = await addRecords(pack, (t) => { out.textContent = t; });
    out.textContent = r.text; toast(r.good ? 'Story added' : 'Added, but some counts differ. See Settings → Saves.', 5000);
  } catch (e) { Diag.error('import.records', e); out.textContent = 'Could not add it: ' + (e.message || e); }
}
async function addRecords(pack, say) {
  const st = (pack.index && pack.index.stories) || [], pl = (pack.index && pack.index.plays) || [];
  const c = pack.counts || {};
  const bids = Object.keys(pack.blobs || {}); let i = 0;
  for (const id of bids) {
    const x = pack.blobs[id], bin = atob(x.data), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    await PLATFORM.putBlob(id, new Blob([u8], { type: x.type || 'image/webp' }));
    if (++i % 10 === 0) say(`Adding pictures ${i} / ${bids.length}…`);
  }
  const keys = Object.keys(pack.records || {}); i = 0;
  for (const k of keys) {
    if (k === 'cmds') { const mine = (await Store.get('cmds').catch(() => null)) || []; const add = (pack.records.cmds || []).filter((x) => !mine.some((y) => (y.id || y.name) === (x.id || x.name))); await Store.put('cmds', [...mine, ...add]); continue; }
    Store.forget(k); await Store.put(k, pack.records[k]);
    if (++i % 10 === 0) say(`Adding records ${i} / ${keys.length}…`);
  }
  for (const x of st) { const j = Lib.index.stories.findIndex((y) => y.id === x.id); if (j >= 0) Lib.index.stories[j] = x; else Lib.index.stories.push(x); }
  for (const x of pl) { const j = Lib.index.plays.findIndex((y) => y.id === x.id); if (j >= 0) Lib.index.plays[j] = x; else Lib.index.plays.push(x); }
  await Lib.saveIndex(); await Store.flush();
  let msgs = 0; for (const x of pl) { const m = await Store.get('pm-' + x.id).catch(() => null); msgs += (m && m.msgCount) || 0; }
  const okP = bids.every((id) => PLATFORM.blobUrl(id));
  const good = (c.messages == null || msgs === c.messages) && okP;
  return { good, msgs, pictures: bids.length, text: `${good ? 'Done' : 'Finished with differences'}: ${pl.length} playthroughs, ${msgs} messages${c.messages != null && msgs !== c.messages ? ` (the file said ${c.messages})` : ''}, ${bids.length} pictures.` };
}
function bindBackup() {
  const out = $('#bkOut');
  $('#bkSave').onclick = async () => {
    try {
      await Store.flush();
      const pack = await PLATFORM.exportAll((n, t) => { out.textContent = `Packing pictures ${n} / ${t}…`; });
      const d = new Date(), name = `Story Library backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
      out.textContent = 'Saving file…';
      await PLATFORM.kvPut('lastBackup', Date.now());
      const r = await (await claude.use('downloads')).save({ filename: name, data: JSON.stringify(pack), type: 'application/json' });
      out.textContent = r && r.cancelled ? 'Cancelled.' : `Backup ready: ${Object.keys(pack.docs).length} records, ${Object.keys(pack.blobs).length} pictures.`;
    } catch (e) { Diag.error('backup', e); out.textContent = 'Backup failed: ' + (e.message || e); }
  };
  $('#bkLoad').onclick = async () => {
    const f = await pickFile('application/json,.json'); if (!f) return;
    try {
      out.textContent = 'Reading file…';
      const pack = JSON.parse(await f.text());
      if (pack && pack.kind === 'records') return importRecords(pack, out);
      const n = Object.keys(pack.docs || {}).length;
      if (!(await dialog({ title: 'Restore this backup?', body: `${n} records and ${Object.keys(pack.blobs || {}).length} pictures. Anything with the same name on this device is replaced by the backup's copy.`, ok: 'Restore' }))) { out.textContent = ''; return; }
      const r = await PLATFORM.importAll(pack, (i, t) => { out.textContent = `Restoring pictures ${i} / ${t}…`; });
      out.textContent = `Restored ${r.docs} records and ${r.pictures} pictures. Reopening…`;
      setTimeout(() => location.reload(), 900);
    } catch (e) { Diag.error('restore', e); out.textContent = 'Restore failed: ' + (e.message || e); }
  };
}

async function runSelfTest() {
  const out = $('#testOut'); const btn = $('#runTest');
  btn.disabled = true; out.innerHTML = '';
  const line = (ok, text) => { out.insertAdjacentHTML('beforeend', `<div class="item"><span class="pill ${ok ? 'g' : 'b'}">${ok ? 'Pass' : 'Fail'}</span> <b>${esc(text)}</b></div>`); };
  const big = (tag) => ({ tag, body: Array.from({ length: 2600 }, (_, i) => `${tag} line ${i} ` + 'x'.repeat(90)) }); // ~260 KB, forces chunking
  const key = 'selftest-big';
  let allOk = true;
  const check = (ok, text) => { allOk = allOk && ok; line(ok, text); };
  try {
    await Store.put(key, big('v1'));
    Store.forget(key);
    check((await Store.get(key))?.tag === 'v1', 'Large record saved in pieces and read back');
    await Store.pin([key], 'rp-test');
    await Store.put(key, big('v2'));
    Store.forget(key);
    check((await Store.get(key))?.tag === 'v2', 'Newer copy saved');
    Store.setFailpoint('before-head');
    let threw = false;
    try { await Store.put(key, big('v3')); } catch (_) { threw = true; }
    Store.forget(key);
    const after = await Store.get(key);
    check(threw && after?.tag === 'v2', 'Save cut off halfway: last good copy still loads');
    check((await Store.getPinned(key, 'rp-test'))?.tag === 'v1', 'Restore point still opens the older copy');
    check((await Store.versions(key)).length >= 2, 'Previous versions are kept');
    await Store.unpin([key], 'rp-test');
    await Store.del(key);
    check((await Store.get(key)) === null, 'Test record cleaned up');
  } catch (e) { Diag.error('selftest', e); check(false, 'Test stopped: ' + (e.message || e)); }
  Diag.log('selftest', { ok: allOk });
  toast(allOk ? 'All save checks passed' : 'A save check failed. See the error log.');
  btn.disabled = false;
}

/* ---------- boot ---------- */
/* a newer version of the app on the site: offer it here instead of making the player close and reopen */
const Update = (() => {
  let last = 0, quiet = 0, retry = 0;   // quiet: until when Later was tapped
  const reg = () => (navigator.serviceWorker ? navigator.serviceWorker.getRegistration().catch(() => null) : Promise.resolve(null));
  /* resolves when a freshly found version has finished downloading (or failed to) */
  const settled = (r) => new Promise((ok) => { const w = r.installing; if (!w) return ok(); const f = () => { if (w.state !== 'installing') { w.removeEventListener('statechange', f); ok(); } }; w.addEventListener('statechange', f); setTimeout(ok, 60000); });
  async function check(now) {
    if ((!now && Date.now() - last < 60000) || Date.now() < quiet || !navigator.onLine) return; last = Date.now();
    const r = await fetch('sw.js?t=' + last, { cache: 'no-store' }).catch(() => null); if (!r || !r.ok) return;
    const v = ((await r.text()).match(/story-library-v([\d.]+)/) || [])[1], n = (x) => x.split('.').reduce((a, y) => a * 1000 + +y, 0); if (!v) return;
    const g = await reg();
    if (n(v) <= n(APP_VERSION)) { if (v === APP_VERSION && g && g.waiting) g.waiting.postMessage('use-now'); return; }   // these files are already running: just let the saved copy take over
    if (g) {   // offer it only once it's downloaded, so one tap is enough
      if (!g.waiting) { await g.update().catch(() => {}); await settled(g); }
      if (!g.waiting) { if (retry++ < 12) setTimeout(() => check(true).catch(() => {}), 45000); return; }
    }
    retry = 0; show(v);
  }
  function show(v) {
    const old = $('#upd'); if (old) old.remove();   // one notice at a time, always for the newest version
    const d = document.createElement('div'); d.id = 'upd'; d.setAttribute('role', 'status');
    d.innerHTML = `<span class="grow">Version ${esc(v)} is ready</span><button class="link" data-l>Later</button><button class="btn sm primary" data-u>Update</button>`;
    d.onclick = async (e) => {
      if (e.target.closest('[data-l]')) { d.remove(); quiet = Date.now() + 1800000; }
      const b = e.target.closest('[data-u]'); if (!b || b.disabled) return;
      if (P.busy) return toast('Wait for the reply to finish.');
      b.disabled = true; b.textContent = 'Updating…';
      const g = await reg(); let gone = false; const go = () => { if (!gone) { gone = true; location.reload(); } };
      if (!g || !g.waiting) return go();
      navigator.serviceWorker.addEventListener('controllerchange', go);
      g.waiting.postMessage('use-now'); setTimeout(go, 5000);
    };
    document.body.appendChild(d);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check().catch(() => {}); });
  setInterval(() => { if (document.visibilityState === 'visible') check().catch(() => {}); }, 300000);
  return { check };
})();
async function boot() {
  $('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
  const watchdog = setTimeout(() => { Diag.log('stuck', { ms: Diag.uptime }); $('#bootMsg') && ($('#bootMsg').textContent = 'Still opening… if this lasts, reload the app.'); }, 20000);
  let ok = false;
  try {
    Diag.log('caps.wait');
    await PLATFORM.ready; setModels(PLATFORM.cfg().models);
    const mode = await Store.init();
    Diag.log('store', { mode });
    await Diag.boot(APP_VERSION);
    await Lib.load();
    Diag.log('index', { stories: Lib.index.stories.length, plays: Lib.index.plays.length });
    if (mode === 'cloud') {
      const st = (await Store.get('selftest').catch(() => null)) || { runs: 0 };
      st.runs = (st.runs || 0) + 1; st.last = Date.now();
      await Store.put('selftest', st);
    }
    ok = true;
  } catch (e) { Diag.error('boot', e); }
  clearTimeout(watchdog);
  render();
  if (!ok) view().insertAdjacentHTML('afterbegin', `<div class="banner">The library didn't open cleanly. Details are in Settings → Advanced.</div>`);
  Diag.finish(ok);
  if (ok) setTimeout(() => Cloud.checkNewer().catch((e) => Diag.error('cloud check', e)), 1200);
  if (ok) setTimeout(() => PROVIDERS.refresh(APP_VERSION).then((n) => { if (n) setModels(PLATFORM.cfg().models); }).catch((e) => Diag.error('models', e)), 800);
  if (ok) setTimeout(() => Builder.check().catch((e) => Diag.log('built', { msg: String(e.message || e) })), 3000);
  if (ok) setTimeout(() => Update.check().catch(() => {}), 4000);
  if (ok) Bundles.run({ quiet: true }).then((r) => { if (r && r.needPass) toast(`Claude sent ${r.count} deliver${r.count === 1 ? 'y' : 'ies'}. Add your passphrase in Settings → Saves.`, 7000); }).catch((e) => Diag.error('bundles', e));
}
boot();
