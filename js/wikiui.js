'use strict';
/* =========================================================
   Wiki, laid out like a fandom wiki
   - home: search, sections (Characters / Side characters / Places / Timeline / Menu / Checks / Ideas)
   - character article: title, infobox (portrait with mood tabs + facts table + relationship),
     contents, then sections: Appearance, Personality, Speech, Background, What Jim knows,
     Relationship with Jim, Memories, Narrator notes (spoiler)
   ========================================================= */
const WK = { view: 'home', id: null, q: '', mood: null, cat: 'characters' };

function openWiki(view = 'home', id = null) {
  if (route === 'play') WK.top = $('#view').scrollTop;   // come back to the same spot in the story
  Object.assign(WK, { view, id, mood: null, direct: view === 'char' && route === 'play' });
  route = 'wiki'; render(); window.scrollTo(0, 0);
}
function wkBack() {
  if (WK.view !== 'home' && !WK.direct) { WK.view = 'home'; WK.id = null; renderWiki(); return window.scrollTo(0, 0); }
  WK.direct = false; route = 'play'; render();
  const t = WK.top; if (t != null) requestAnimationFrame(() => requestAnimationFrame(() => { $('#view').scrollTop = t; }));
}
const wkParas = (t) => String(t || '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${inlineFmt(x)}</p>`).join('');
const wkBullets = (arr) => `<ul class="wkl">${arr.map((x) => `<li>${inlineFmt(x)}</li>`).join('')}</ul>`;

async function renderWiki() {
  if (!P.p) { route = 'library'; return render(); }
  document.body.classList.remove('playing');
  const title = WK.view === 'char' ? (P.story.cast.find((c) => c.id === WK.id)?.name || 'Wiki') : `${P.story.title} Wiki`;
  topbar(title, wkBack);
  if (WK.view === 'char') return renderWikiChar(WK.id);
  const p = P.p, w = wikiOf(p);
  const met = (c) => hasMet(p, c);
  const q = WK.q.toLowerCase();
  const hit = (...xs) => !q || xs.some((x) => String(x || '').toLowerCase().includes(q));
  const cast = P.story.cast.filter((c) => hit(c.name, c.role, c.background));
  const groups = [
    ['Main cast', cast.filter((c) => met(c) && Object.keys(c.portraits || {}).length)],
    ['Family and others', cast.filter((c) => met(c) && !Object.keys(c.portraits || {}).length)],
    ['Not met yet', cast.filter((c) => !met(c))]
  ].filter(([, l]) => l.length);
  const side = w.side.filter((s) => hit(s.name, s.desc));
  const places = w.places.filter((s) => hit(s.name, s.desc));
  const days = [...new Set([...w.log.map((l) => l.day || ''), ...Object.keys(w.titles)])];
  const cats = [['characters', 'Characters', P.story.cast.length], ['side', 'Side characters', w.side.length], ['places', 'Places', w.places.length], ['timeline', 'Timeline', days.length], ['menu', 'Menu', w.menu.length], ['checks', 'Checks', p.continuity.issues.length + p.continuity.corrections.length], ['ideas', 'Ideas', w.kwSuggest.length]];
  const card = (c) => { const r = p.rels?.[c.id], lv = r ? levelFor(relScale().levels, r.value) : null;
    return `<button class="wkcard" data-wc="${esc(c.id)}">${portraitOf(c, 'neutral') ? `<img src="${esc(imgUrl(portraitOf(c, 'neutral')))}" alt="" loading="lazy">` : `<div class="wkph">${esc(c.name[0])}</div>`}
      <div class="wkcap"><b>${esc(c.short || c.name)}</b><span>${esc(roleNow(p, c))}</span>${r ? `<i class="wkrel">${r.value}${lv?.name ? ' · ' + esc(lv.name) : ''}</i>` : ''}</div></button>`; };
  let body = '';
  if (WK.cat === 'characters') body = groups.map(([h, l]) => `<h3 class="wkh">${esc(h)}</h3><div class="wkgrid">${l.map(card).join('')}</div>`).join('') || '<p class="muted">No matches.</p>';
  if (WK.cat === 'side') body = side.length ? `<div class="wktable">${side.map((s, i) => `<div class="wkrow"><div class="wkk">${esc(s.name)}</div><div class="wkv">${esc(s.desc || '—')}</div><button class="xbtn" data-wx="side" data-i="${w.side.indexOf(s)}" aria-label="Remove">✕</button></div>`).join('')}</div>` : '<p class="muted">Named people outside the main cast appear here as the archivist meets them.</p>';
  if (WK.cat === 'places') body = places.length ? `<div class="wkplaces">${places.map((s) => `<div class="wkplace"><b>${esc(s.name)}</b><p>${esc(s.desc || '')}</p><button class="xbtn" data-wx="places" data-i="${w.places.indexOf(s)}" aria-label="Remove">✕</button></div>`).join('')}</div>` : '<p class="muted">Places the story visits appear here.</p>';
  if (WK.cat === 'timeline') body = days.length ? `<div class="wktime">${days.slice().reverse().map((d) => `<div class="wkday"><div class="wkdot"></div><div><div class="wkdate">${esc(d || 'Earlier (no date recorded)')}</div>${w.titles[d] ? `<div class="wkdt">${esc(w.titles[d])}</div>` : ''}${wkBullets(w.log.filter((l) => (l.day || '') === d).map((l) => l.text))}</div></div>`).join('')}</div>` : '<p class="muted">Days and their events appear here.</p>';
  if (WK.cat === 'menu') body = w.menu.length ? `<div class="wktable">${w.menu.slice().reverse().map((m) => `<div class="wkrow"><div class="wkk">${esc(m.day || '—')}</div><div class="wkv">${esc(m.text)}</div></div>`).join('')}</div>` : '<p class="muted">Meals cooked and eaten appear here.</p>';
  if (WK.cat === 'checks') body = `<h3 class="wkh">Corrections sent to the narrator</h3>${p.continuity.corrections.length ? wkBullets(p.continuity.corrections) : '<p class="muted">None.</p>'}
    <h3 class="wkh">Problems found</h3>${p.continuity.issues.length ? p.continuity.issues.slice().reverse().map((c) => `<div class="wkplace">${c.msg ? `<span class="pill">Message ${c.msg}</span> ` : ''}<b>${esc(c.problem)}</b>${c.fix ? `<p>Actually: ${esc(c.fix)}</p>` : ''}<div class="row end"><button class="btn ghost sm" data-wi="${c.id}">Dismiss</button></div></div>`).join('') : '<p class="muted">Nothing found yet.</p>'}
    <button class="btn ghost sm" data-wrun="continuity" style="margin-top:12px">Check now</button>`;
  if (WK.cat === 'ideas') body = (w.kwSuggest.length ? w.kwSuggest.map((s) => `<div class="wkplace"><b>${esc(s.keys.join(', '))}</b><p>${esc(s.body)}</p>${s.why ? `<p class="faint small">${esc(s.why)}</p>` : ''}<div class="row end"><button class="btn ghost sm" data-wk="no" data-id="${s.id}">Dismiss</button><button class="btn primary sm" data-wk="yes" data-id="${s.id}">Add to Keyword Book</button></div></div>`).join('') : '<p class="muted">Keyword Book ideas appear here every few replies.</p>') + '<button class="btn ghost sm" data-wrun="keywords" style="margin-top:12px">Suggest now</button>';
  view().innerHTML = `<div class="wk">
    <div class="wkhero"><div class="wkbrand">${ICON.book}<span>${esc(P.story.title)} Wiki</span></div>
      <input class="wksearch" id="wkq" type="search" placeholder="Search characters and places" value="${esc(WK.q)}" aria-label="Search the wiki">
      <div class="faint small">${Bg.now ? `<span class="spin"></span> ${esc(Bg.now)}…` : `Updated by the archivist every ${p.settings.archivistEvery || 4} replies.`} <button class="linkbtn" data-wrun="archivist">Update now</button></div></div>
    <div class="tabs scroll-tabs wkcats">${cats.map(([k, t, n]) => `<button class="tab" data-cat="${k}" aria-selected="${WK.cat === k}">${t}${n ? ` <span class="faint">${n}</span>` : ''}</button>`).join('')}</div>
    <div class="wkbody">${body}</div></div>`;
  const qi = $('#wkq');
  qi.oninput = () => { WK.q = qi.value; const pos = qi.selectionStart; renderWiki().then(() => { const n = $('#wkq'); n.focus(); n.setSelectionRange(pos, pos); }); };
  view().onclick = onWikiClick;
}

async function onWikiClick(e) {
  const p = P.p, w = wikiOf(p);
  const c = e.target.closest('[data-wc]'); if (c) { WK.view = 'char'; WK.id = c.dataset.wc; WK.mood = null; window.scrollTo(0, 0); return renderWiki(); }
  const cat = e.target.closest('[data-cat]'); if (cat) { WK.cat = cat.dataset.cat; return renderWiki(); }
  const r = e.target.closest('[data-wrun]'); if (r) { const j = r.dataset.wrun; if (!jobOn(p, j)) return toast(`${JOBS[j].label} is off in Playthrough settings.`); enqueue(j, p); toast(`${JOBS[j].label} started`); return; }
  const mood = e.target.closest('[data-mood]'); if (mood) { WK.mood = mood.dataset.mood; return renderWiki(); }
  const mem = e.target.closest('[data-wm]'); if (mem) return openBank(mem.dataset.wm);
  const toc = e.target.closest('[data-toc]'); if (toc) { $('#' + toc.dataset.toc)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const rel = e.target.closest('[data-wrel]'); if (rel) return openRelPanel();
  let changed = false;
  const xb = e.target.closest('[data-wx]');
  if (xb) {
    const [kind, cid] = xb.dataset.wx.split(':'), i = +xb.dataset.i;
    if (kind === 'known' || kind === 'hidden') w.chars[cid][kind].splice(i, 1); else w[kind].splice(i, 1);
    changed = true;
  }
  const di = e.target.closest('[data-wi]'); if (di) { p.continuity.issues = p.continuity.issues.filter((x) => x.id !== di.dataset.wi); changed = true; }
  const k = e.target.closest('[data-wk]');
  if (k) {
    const s = w.kwSuggest.find((x) => x.id === k.dataset.id);
    w.kwSuggest = w.kwSuggest.filter((x) => x.id !== k.dataset.id);
    if (s && k.dataset.wk === 'yes') { P.story.keywords.push({ id: uid('k'), keys: s.keys, body: s.body, always: false }); P.story.rev = (P.story.rev || 1) + 1; await Lib.saveStory(P.story); toast('Added to the Keyword Book'); }
    changed = true;
  }
  if (changed) { await PlayStore.saveMeta(); renderWiki(); }
}

/* ---------- a character article ---------- */
async function renderWikiChar(cid) {
  const p = P.p, w = wikiOf(p), c = P.story.cast.find((x) => x.id === cid);
  if (!c) { WK.view = 'home'; return renderWiki(); }
  const b = await bankOf(p, cid).catch(() => null);
  const e = w.chars[cid] || { known: [], hidden: [] };
  const r = p.rels?.[cid], sc = relScale(), lv = r ? levelFor(sc.levels, r.value) : null;
  const moods = Object.keys(c.portraits || {});
  const mood = WK.mood && c.portraits[WK.mood] ? WK.mood : (moods.includes('neutral') ? 'neutral' : moods[0]);
  const bgParts = String(c.background || '').split(' · ').map((x) => x.trim()).filter(Boolean);
  const born = bgParts.find((x) => /^Born /i.test(x));
  let aff = false;
  const facts = [['Role', roleNow(p, c)], ...bgParts.filter((x) => x !== born).map((x) => {
    if (/\b[A-Z]{1,2}-rank\b|\brank\b/i.test(x) && x.length < 24) return ['Rank', x];
    if (!aff) { aff = true; return ['Affiliation', x]; }
    return ['Ability', x];
  }), born && ['Born', born.replace(/^Born /i, '')]].filter((x) => x && x[1]);
  const mems = b ? [...b.play].sort((x, y) => (y.importance || 1) - (x.importance || 1) || (y.msg || 0) - (x.msg || 0)) : [];
  const sections = [
    ['appearance', 'Appearance', c.appearance && wkParas(c.appearance)],
    ['personality', 'Personality', c.personality && wkParas(c.personality)],
    ['speech', 'Speech', c.speech && wkParas(c.speech)],
    ['known', `What ${esc(persona()?.name.split(' ')[0] || 'you')} knows`, e.known.length ? `<ul class="wkl">${e.known.map((k, i) => `<li>${esc(k)}<button class="xbtn" data-wx="known:${esc(cid)}" data-i="${i}" aria-label="Remove">✕</button></li>`).join('')}</ul>` : '<p class="muted">Nothing learned yet.</p>'],
    ['relationship', `Relationship with ${esc(persona()?.name.split(' ')[0] || 'you')}`, r ? `<div class="wkrelbox"><div class="row"><b class="grow">${lv?.name ? esc(lv.name) : 'Relationship'}</b><span class="rv">${r.value}<span class="faint">/${sc.max}</span></span></div>${relBar(r.value)}${r.blurb ? `<p>${esc(r.blurb)}</p>` : ''}</div>
      ${r.log.length ? `<h4 class="wkh4">History</h4><ul class="wkl wkhist">${r.log.slice().reverse().map((x) => `<li>${x.delta ? `<b class="${x.delta < 0 ? 'neg' : 'posv'}">${x.delta > 0 ? '+' : ''}${x.delta}</b> ` : ''}${esc(x.why || '')}</li>`).join('')}</ul>` : ''}<button class="btn ghost sm" data-wrel="1">Adjust in Relationships</button>` : '<p class="muted">Not met yet.</p>'],
    ['memories', 'Memories', `${mems.length ? `<ul class="wkl">${mems.slice(0, 6).map((m) => `<li><span class="stars">${'★'.repeat(m.importance || 1)}</span> ${esc(m.text)}${m.day ? ` <span class="faint small">(${esc(m.day)})</span>` : ''}</li>`).join('')}</ul>` : '<p class="muted">No memories from play yet.</p>'}<button class="btn ghost sm" data-wm="${esc(cid)}">${ICON.brain} All memories${b ? ` (${b.start.length + b.play.length})` : ''}</button>`],
    ['notes', 'Narrator notes', `<details class="spoiler"><summary>Spoilers · only the narrator knows these</summary>${c.secret ? `<p><b>Secret:</b> ${esc(c.secret)}</p>` : ''}${e.hidden.length ? `<ul class="wkl">${e.hidden.map((k, i) => `<li>${esc(k)}<button class="xbtn" data-wx="hidden:${esc(cid)}" data-i="${i}" aria-label="Remove">✕</button></li>`).join('')}</ul>` : ''}${!c.secret && !e.hidden.length ? '<p class="muted">None.</p>' : ''}</details>`]
  ].filter((s) => s[2]);
  view().innerHTML = `<article class="wk wkart">
    <aside class="wkinfo">
      ${mood ? `<figure class="wkimg"><img src="${esc(imgUrl(c.portraits[mood]))}" alt="${esc(c.name)} · ${esc(mood)}" data-zoom="${esc(c.portraits[mood])}"><figcaption>${esc(mood.charAt(0).toUpperCase() + mood.slice(1))}</figcaption></figure>
        ${moods.length > 1 ? `<div class="wkmoods">${moods.map((m) => `<button data-mood="${esc(m)}" aria-pressed="${m === mood}">${esc(m)}</button>`).join('')}</div>` : ''}` : ''}
      <div class="wkinfosec">Information</div>
      ${facts.map(([k, v]) => `<div class="wkrow"><div class="wkk">${esc(k)}</div><div class="wkv">${esc(v)}</div></div>`).join('')}
      ${r ? `<div class="wkinfosec">With ${esc(persona()?.name.split(' ')[0] || 'you')}</div><div class="wkrow"><div class="wkk">Standing</div><div class="wkv">${r.value}/${sc.max}${lv?.name ? ' · ' + esc(lv.name) : ''}</div></div>` : ''}
      ${p.status?.present?.some?.((x) => findChar(typeof x === 'string' ? x : x.name) === c) ? `<div class="wkrow"><div class="wkk">Now</div><div class="wkv">In the current scene</div></div>` : ''}
    </aside>
    <p class="wklead"><b>${esc(c.name)}</b>${c.role ? ` · ${esc(c.role)}` : ''}${r && lv?.name ? ` · <span class="pill v">${esc(lv.name)}</span>` : ''}</p>
    <nav class="wktoc"><div class="wktoch">Contents</div><ol>${sections.map(([id, h]) => `<li><button data-toc="wk-${id}">${h}</button></li>`).join('')}</ol></nav>
    ${sections.map(([id, h, html]) => `<section id="wk-${id}" class="wksec"><h2>${h}</h2>${html}</section>`).join('')}
  </article>`;
  view().onclick = (ev) => {
    const z = ev.target.closest('[data-zoom]');
    if (z) { const m = document.createElement('div'); m.className = 'modal zoom'; m.innerHTML = `<figure class="zfig"><img src="${esc(imgUrl(z.dataset.zoom))}" alt=""><figcaption>${esc(z.alt)}</figcaption></figure>`; m.onclick = () => m.remove(); document.body.appendChild(m); return; }
    onWikiClick(ev);
  };
}
