'use strict';
/* =========================================================
   Claude's change queue
   Claude (from chat) writes small instructions into storage ('claudeq'); the app shows
   each one with Apply / Dismiss and carries it out with its own tested tools (with Undo).
   Item: { id, play, op, at?, match?, text?, char?, value?, blurb?, why }
     op: 'delete-from' | 'delete-one' | 'edit' | 'rel' | 'canon'
     at: message number (0-based); match: the start of that message, checked before applying
   ========================================================= */
const Q = { items: [], loaded: false };
async function loadQueue() { Q.items = (await Store.get('claudeq').catch(() => null)) || []; Q.loaded = true; return Q.items; }
async function saveQueue() { await Store.put('claudeq', Q.items); }
/* a change's big payload: carried inside the item (data) when it came in a bundle from Claude, else a file link */
async function qPayload(it, what) {
  if (it.data !== undefined) return typeof it.data === 'string' ? safeJson(it.data) : it.data;
  if (!/^\/_blob\/[a-z0-9]+$/i.test(it.url || '')) throw new Error('That ' + what + ' link is not valid.');
  const r = await fetch(it.url); if (!r.ok) throw new Error('Could not read the ' + what + ' (' + r.status + ').');
  return safeJson(await r.text());
}
const qNorm = (s) => String(s || '').replace(/\[\[(?:img|place)[^\]]*\]\]/g, '').replace(/[┃｢｣「」｜*"“”]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

function queueHtml(items, here) {
  if (!items.length) return '';
  return items.map((it) => {
    const pl = Lib.index.plays.find((x) => x.id === it.play) || Lib.index.stories.find((x) => x.id === it.story);
    return `<div class="cut qitem"><span><b>Change from Claude</b>${!here && pl ? ` · ${esc(pl.name || pl.title)}` : ''}<br>${esc(it.why || it.op)}</span>
      <button class="btn sm ghost" data-q="no" data-id="${esc(it.id)}">Dismiss</button><button class="btn sm primary" data-q="yes" data-id="${esc(it.id)}">Apply</button></div>`;
  }).join('');
}
async function paintQueue() {
  if (!Q.loaded) await loadQueue();
  const lib = $('#qLib'); if (lib) lib.innerHTML = queueHtml(Q.items, false);
  const pb = $('#qPlay'); if (pb && P.p) pb.innerHTML = queueHtml(Q.items.filter((x) => x.play === P.p.id || (x.story && x.story === P.p.storyId)), true);
}
async function onQueueClick(e) {
  const b = e.target.closest('[data-q]'); if (!b) return false;
  const it = Q.items.find((x) => x.id === b.dataset.id); if (!it) return true;
  if (b.dataset.q === 'no') { Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue(); toast('Dismissed'); return true; }
  if (P.busy) { toast('Wait for the reply to finish.'); return true; }
  if (it.op === 'settings') {
    const lm = loadingModal('Updating settings…');
    try {
      const ids = Lib.index.plays.filter((x) => (it.play ? x.id === it.play : x.storyId === it.story)).map((x) => x.id);
      const prevs = [];
      for (const id of ids) {
        const live = P.p && P.p.id === id ? P.p : await PlayStore.meta(id); if (!live) continue;
        prevs.push([id, clone(live.settings)]);
        Object.assign(live.settings, clone(it.set || {}));
        await putPlay(live);
      }
      Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue(); lm.close();
      if (P.p && ids.includes(P.p.id)) { try { assemble(); } catch (_) {} renderFeed(false); }
      undoBar('Settings updated', async () => { for (const [id, s] of prevs) { const live = P.p && P.p.id === id ? P.p : await PlayStore.meta(id); if (live) { live.settings = s; await putPlay(live); } } toast('Settings change undone'); });
    } catch (err) { lm.close(); Diag.error('queue.settings', err); toast(err.message || 'That change could not be applied.', 7000); }
    return true;
  }
  if (it.op === 'phone') {   // text messages in a playthrough: {play | story, set: {on, name, about, open}, contacts: [castId]}
    try {
      const ids = Lib.index.plays.filter((x) => (it.play ? x.id === it.play : x.storyId === it.story)).map((x) => x.id), prevs = [];
      if (!ids.length) throw new Error('That playthrough is not on this device.');
      for (const id of ids) {
        const live = P.p && P.p.id === id ? P.p : await PlayStore.meta(id); if (!live) continue;
        prevs.push([id, clone(live.phone ?? null)]);
        const h = phoneOf(live); Object.assign(h, clone(it.set || {}));
        for (const c of it.contacts || []) h.who[c] = h.who[c] || { n: live.msgCount || 0, src: 'you' };
        await putPlay(live);
      }
      Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue(); phoneBadge(); if (route === 'play') renderFeed(false);
      undoBar('Text messages updated', async () => { for (const [id, h] of prevs) { const live = P.p && P.p.id === id ? P.p : await PlayStore.meta(id); if (live) { live.phone = h || undefined; await putPlay(live); } } phoneBadge(); toast('Change undone'); });
    } catch (err) { Diag.error('queue.phone', err); toast(err.message || 'That change could not be applied.', 7000); }
    return true;
  }
  if (it.op === 'threads') {
    const lm = loadingModal('Adding the planned storylines…');
    try {
      const prev = await applyThreads(it);
      Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue(); lm.close();
      undoBar('Storylines added', async () => { await Lib.saveStory(prev); if (P.story && P.story.id === prev.id) P.story = prev; toast('Storylines removed'); });
    } catch (err) { lm.close(); Diag.error('queue.threads', err); toast(err.message || 'That change could not be applied.', 7000); }
    return true;
  }
  if (it.op === 'transcript') {
    let lm = loadingModal('Copying the playthrough…');
    try {
      const prog = (k, n) => lm.update('Copying messages', `Part ${k} of ${n}`);
      let r;
      try { r = await applyTranscript(it, prog); }
      catch (e) {
        if (!e.played) throw e;
        lm.close();
        if (!(await dialog({ title: 'Played here since the last copy', body: 'You kept playing this story here after Claude\'s last copy, so the new turns from OOC can\'t be added to it without overwriting your progress. Add them as a separate playthrough instead? Your current one stays exactly as it is.', ok: 'Add separately', cancel: 'Not now' }))) return true;
        lm = loadingModal('Copying the playthrough…');
        r = await applyTranscript(it, prog, true);
      }
      Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue(); lm.close();
      toast(r.added ? `Added ${r.added} new messages` : 'Already up to date');
      if (route === 'play' && P.p && P.p.id === r.id) await openPlay(r.id); else renderLibrary();
    } catch (err) { lm.close(); Diag.error('queue.transcript', err); toast(err.message || 'That change could not be applied.', 7000); }
    return true;
  }
  if (it.op === 'story') {
    const lm = loadingModal('Updating the story…');
    try {
      const prev = await applyStoryEdits(it);
      Q.items = Q.items.filter((x) => x !== it); await saveQueue(); paintQueue();
      lm.close();
      undoBar('Story updated', async () => { await Lib.saveStory(prev); if (P.story && P.story.id === prev.id) P.story = prev; toast('Story change undone'); });
    } catch (err) { lm.close(); Diag.error('queue.story', err); toast(err.message || 'That change could not be applied.', 7000); }
    return true;
  }
  const lm = loadingModal('Applying the change…');
  try {
    if (route !== 'play' || !P.p || P.p.id !== it.play) await openPlay(it.play);
    if (!P.p || P.p.id !== it.play) throw new Error('That playthrough could not be opened.');
    if (it.op === 'review-lines') lm.close();
    await applyQueued(it);
    Q.items = Q.items.filter((x) => x !== it); await saveQueue();
    lm.close();
    renderFeed(false); paintQueue();
    undoBar('Change applied');
  } catch (err) { lm.close(); Diag.error('queue.apply', err); toast(err.message || 'That change could not be applied.', 7000); }
  return true;
}
/* a playthrough transcribed by Claude from another app (e.g. OOC): {key, title, msgs, status, choices, rels}
   First time: a new playthrough. Later: the same playthrough is brought up to date, as long as it
   hasn't been played here since (then nothing is overwritten). */
async function applyTranscript(it, onProgress, asCopy) {
  const t0 = await qPayload(it, 'transcript');
  const t = asCopy ? { ...t0, key: t0.key + '-copy-' + Date.now().toString(36), title: (t0.title || 'Playthrough') + ' (from OOC)' } : t0;
  if (!t || !Array.isArray(t.msgs) || !t.msgs.length) throw new Error('The transcript has no messages.');
  const story = await Lib.loadStory(it.story || t.story); if (!story) throw new Error('Import the story first.');
  const card = Lib.index.plays.find((x) => x.importKey === t.key && x.storyId === story.id);
  let p = card ? await PlayStore.meta(card.id) : null;
  const msgs = t.msgs.map((m) => newMsg(m.role, String(m.text || ''), { at: m.at || 0, ...(m.st ? { st: m.st } : {}), ...(m.choices ? { choices: m.choices } : {}), ...(m.cont ? { cont: true } : {}) }));
  let from = 0;
  if (p) {
    const had = p.importedFrom?.count || 0;
    if (msgs.length <= had) return { id: p.id, added: 0 };   // this copy is already in the playthrough
    if (p.msgCount !== had) { const e = new Error('This playthrough was played here after the last copy, so Claude\'s copy was not applied.'); e.played = true; throw e; }
    from = msgs.length > had ? Math.floor(had / BLOCK) : -1;
  } else {
    p = newPlay(story, null, t.title || story.title + ' · copied');
    p.lastArchivist = msgs.length; p.lastAudit = msgs.length;
  }
  const nb = from < 0 ? 0 : Math.ceil(msgs.length / BLOCK);
  for (let n = Math.max(from, 0); n < nb; n++) { onProgress && onProgress(n - from + 1, nb - from); await putBlock(p.id, n, msgs.slice(n * BLOCK, n * BLOCK + BLOCK)); }
  const added = msgs.length - (p.msgCount || 0);
  p.msgCount = msgs.length;
  if (t.status) p.status = t.status;
  p.choices = Array.isArray(t.choices) ? t.choices.slice(0, 3) : [];
  for (const [id, r] of Object.entries(t.rels || {})) if (story.cast.some((c) => c.id === id)) {
    const rd = story.relDefault || {}, prev = p.rels[id] || { log: [] }, log = [...(prev.log || [])];
    for (const x of r.log || []) if (x && x.why && !log.some((y) => y.why === x.why)) log.push({ delta: Number(x.delta) || 0, why: String(x.why).slice(0, 200), day: x.day || '', at: Date.now() });
    p.rels[id] = { ...prev, log, value: clamp(Number(r.value) || 0, rd.min ?? 0, rd.max ?? 100), blurb: String(r.blurb || '') };
  }
  const gone = new Set((t.drop || []).map(String));   // lines from an earlier copy that are no longer true
  if (gone.size) {
    p.canon = (p.canon || []).filter((x) => !gone.has(x.text));
    for (const e of Object.values(p.wiki.chars || {})) for (const k of ['known', 'hidden']) if (Array.isArray(e[k])) e[k] = e[k].filter((x) => !gone.has(x));
  }
  if (t.wiki) {   // what Jim knows about people and places; Claude's copy only adds, never removes
    const w = p.wiki;
    for (const [id, e] of Object.entries(t.wiki.chars || {})) {
      if (!story.cast.some((c) => c.id === id)) continue;
      const cur = w.chars[id] = w.chars[id] || { known: [], hidden: [] };
      for (const k of ['known', 'hidden']) for (const x of e[k] || []) if (!cur[k].includes(x)) cur[k].push(x);
    }
    for (const k of ['side', 'places']) for (const x of t.wiki[k] || []) { const i = w[k].findIndex((y) => y.name === x.name); const y = { name: x.name, desc: x.desc || x.text || '' }; if (i >= 0) w[k][i] = y; else w[k].push(y); }
    for (const k of ['log', 'menu']) for (const x of t.wiki[k] || []) if (!w[k].some((y) => y.text === x.text)) w[k].push(x);
  }
  for (const c of t.canon || []) if (!p.canon.some((x) => x.text === c)) p.canon.push({ id: uid('c'), text: c, from: null });
  p.goals = p.goals || [];
  for (const g of t.goals || []) if (!p.goals.some((x) => goalKey(x.text) === goalKey(g))) p.goals.push({ id: uid('g'), text: String(g).slice(0, 160), done: false, src: 'story', at: Date.now(), day: p.status?.date || '' });
  for (const g of t.done || []) { const x = p.goals.find((y) => goalKey(y.text) === goalKey(g)); if (x && !x.done) { x.done = true; x.doneAt = Date.now(); } }
  if (t.sheet) p.sheets = { ...p.sheets, player: { ...(p.sheets.player || newSheet()), ...t.sheet } };
  for (const [id, list] of Object.entries(t.memories || {})) {   // what each character knows; only adds
    if (!story.cast.some((c) => c.id === id)) continue;
    const was = (await Store.get(`cm-${p.id}-${id}`).catch(() => null)) || [], have = was.filter((x) => !gone.has(x.text));
    const add = (list || []).filter((m) => m && m.text && !have.some((x) => x.text === m.text)).map((m) => ({ ...newMemory(String(m.text), Number(m.importance) || 2, 'play'), keys: (m.keys || []).map(String), day: p.status?.date || '' }));
    if (add.length || have.length !== was.length) { await Store.put(`cm-${p.id}-${id}`, [...have, ...add]); if (P.banks) delete P.banks[p.id + ':' + id]; }
  }
  if (t.wiki) { p.lastArchivist = msgs.length; p.lastAudit = msgs.length; }   // these messages are already in the wiki
  if (Array.isArray(p.met)) for (const id of Object.keys(t.wiki?.chars || {})) if (!p.met.includes(id) && story.cast.some((c) => c.id === id)) p.met.push(id);
  p.importedFrom = { app: t.app || 'transcript', key: t.key, count: msgs.length, at: Date.now() };
  p.updatedAt = Date.now();
  await putPlay(p);
  const i = Lib.index.plays.findIndex((x) => x.id === p.id);
  const c = playCard(p);
  if (i >= 0) Lib.index.plays[i] = c; else Lib.index.plays.unshift(c);
  await Lib.saveIndex();
  return { id: p.id, added };
}
/* Claude found wiki/memory lines that may need removing; you review them and remove the ticked ones */
async function reviewLines(it) {
  const p = P.p, cid = it.char, words = (it.words || []).map((w) => String(w).toLowerCase()).filter(Boolean);
  const hit = (t) => words.some((w) => String(t || '').toLowerCase().includes(w));
  const w = wikiOf(p), e = w.chars[cid] || { known: [], hidden: [] };
  const bank = cid ? await bankOf(p, cid) : null;
  const found = [
    ...arrU(e.known).map((t, i) => ({ where: 'What you know', t, k: ['known', i] })),
    ...arrU(e.hidden).map((t, i) => ({ where: 'Narrator notes', t, k: ['hidden', i] })),
    ...(bank ? bank.play.map((m, i) => ({ where: 'Their memories', t: m.text, k: ['bank', i] })) : []),
    ...arrU(w.log).filter((x) => !it.name || String(x.text || '').toLowerCase().includes(String(it.name).toLowerCase())).map((x) => ({ where: 'Timeline' + (x.day ? ' · ' + x.day : ''), t: x.text, k: ['log', w.log.indexOf(x)] }))
  ].filter((x) => hit(x.t));
  if (!found.length) { toast('Nothing matching was found. The change is done.'); return; }
  const pick = await new Promise((resolve) => {
    const m = document.createElement('div'); m.className = 'modal sheet';
    m.innerHTML = `<div class="modal-card wide" role="dialog" aria-modal="true"><h3>Review before removing</h3><p class="muted small">${esc(it.why || '')}<br>Untick anything that should stay.</p>
      <div class="list">${found.map((x, i) => `<label class="rvl"><input type="checkbox" data-r="${i}" checked><span><b class="faint small">${esc(x.where)}</b><br>${esc(x.t)}</span></label>`).join('')}</div>
      <div class="row end" style="margin-top:12px"><button class="btn ghost" data-x="0">Cancel</button><button class="btn danger" data-x="1">Remove ticked</button></div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (ev) => { const b = ev.target.closest('[data-x]'); if (!b) return; const sel = [...m.querySelectorAll('[data-r]:checked')].map((c) => found[+c.dataset.r]); m.remove(); resolve(b.dataset.x === '1' ? sel : null); });
  });
  if (!pick) throw new Error('Nothing was removed. The change is still waiting in the list.');
  snapshot('Claude change');
  const drop = (arr, kind) => arr.filter((_, i) => !pick.some((x) => x.k[0] === kind && x.k[1] === i));
  e.known = drop(arrU(e.known), 'known'); e.hidden = drop(arrU(e.hidden), 'hidden'); if (cid) w.chars[cid] = e;
  w.log = drop(arrU(w.log), 'log');
  if (bank) { bank.play = drop(bank.play, 'bank'); await saveBank(p, cid); }
  await PlayStore.saveMeta();
  toast(`Removed ${pick.length} line${pick.length === 1 ? '' : 's'}`);
}
/* 'cast.@sera.speech' → 'cast.3.speech': '@id' finds a list item by its id */
function idPath(s, path) {
  const out = [];
  for (const k of String(path).split('.')) {
    if (k[0] !== '@') { out.push(k); continue; }
    const l = getPath(s, out.join('.')), i = Array.isArray(l) ? l.findIndex((x) => x && x.id === k.slice(1)) : -1;
    if (i < 0) throw new Error(`The story has no "${k.slice(1)}" any more, so nothing was applied.`);
    out.push(String(i));
  }
  return out.join('.');
}
/* story settings edits: [{path, set} | {path, find, replace} | {path, append} | {path, push}] */
async function applyStoryEdits(it) {
  const s = await Lib.loadStory(it.story);
  if (!s) throw new Error('That story is not in your library.');
  const prev = clone(s);
  let edits = it.edits || [];
  if (it.url || it.data !== undefined) {   // big edits live in a file
    edits = (await qPayload(it, 'change file')) || [];
  }
  for (const id of Object.keys(it.blobs || {})) {   // new pictures the edits point to: {id: {type, data: base64}}
    const x = it.blobs[id]; await PLATFORM.putBlob(id, new Blob([Uint8Array.from(atob(x.data), (ch) => ch.charCodeAt(0))], { type: x.type || 'image/webp' }));
  }
  /* a playthrough's own sheet, found by the key it was copied with: {playSheet: {key, stats: {id: {…}}, custom: [{title, text}]}} */
  const ps = it.playSheet, pc = ps && Lib.index.plays.find((x) => x.importKey === ps.key);
  if (ps && !pc && Q.items.some((x) => x.op === 'transcript' && x.story === it.story)) throw new Error('Apply the playthrough card first, then this one.');
  for (const e0 of edits) {
    if (e0.app) continue;   // {app: "1.11.4"}: first edit of a card that needs this version or newer; older ones stop here with an error and change nothing
    if (e0.maybe) {   // tidy-up of text he may have changed: skipped when it isn't there
      let t; try { t = getPath(s, idPath(s, e0.path)); } catch (_) { continue; }
      if (typeof t !== 'string') continue;
      setPath(s, idPath(s, e0.path), e0.dropLine ? t.split('\n').filter((l) => !l.includes(e0.dropLine)).join('\n') : t.replace(e0.find, e0.replace ?? '')); continue;
    }
    const e = { ...e0, path: idPath(s, e0.path) };
    if ('push' in e) {   // add to a list, once
      const l = getPath(s, e.path); if (!Array.isArray(l)) throw new Error(`The story has no list at ${e.path}.`);
      const i = e.push && e.push.id ? l.findIndex((x) => x && x.id === e.push.id) : l.indexOf(e.push);
      if (i < 0) l.push(clone(e.push)); else l[i] = clone(e.push);
      continue;
    }
    if ('set' in e) { setPath(s, e.path, clone(e.set)); continue; }
    const cur = String(getPath(s, e.path) ?? '');
    if (e.find != null) {
      if (!cur.includes(e.find)) throw new Error(`The story's ${e.path} changed since Claude wrote this, so nothing was applied.`);
      setPath(s, e.path, cur.replace(e.find, e.replace ?? ''));
    } else if (e.append != null) setPath(s, e.path, cur + e.append);
  }
  s.rev = (s.rev || 1) + 1;
  await Lib.saveStory(s);
  if (P.story && P.story.id === s.id) { P.story = s; P.cmap = castMap(s); }
  /* corrects single lines of what was recorded: {playSheet: {key, fix: {canon: [text], known: {id: [[was, now]]}, memories: {id: [[was, now]]}}}}. Lines that aren't there are left alone; now = '' removes one */
  if (pc && ps.fix) {
    const live = P.p && P.p.id === pc.id ? P.p : await PlayStore.meta(pc.id), w = wikiOf(live), x = ps.fix;
    const swap = (t, pairs) => pairs.reduce((a, [was, now]) => a.replace(was, () => now), String(t));
    for (const [id, pairs] of Object.entries(x.known || {})) for (const k of ['known', 'hidden']) if (w.chars[id]?.[k]) w.chars[id][k] = w.chars[id][k].map((t) => swap(t, pairs).trim()).filter(Boolean);
    for (const [id, pairs] of Object.entries(x.memories || {})) { const b = await bankOf(live, id); for (const m of b.play) m.text = swap(m.text, pairs).trim(); b.play = b.play.filter((m) => m.text); await saveBank(live, id); }
    for (const c of x.canon || []) if (!live.canon.some((y) => y.text === c)) live.canon.push({ id: uid('c'), text: c, from: null });
    await putPlay(live);
  }
  /* what the player knows, added to that playthrough's wiki: {playSheet: {key, wiki: {chars: {id: {known, hidden}}, side, places}}} */
  if (pc && ps.wiki) {
    const live = P.p && P.p.id === pc.id ? P.p : await PlayStore.meta(pc.id), w = wikiOf(live);
    for (const [id, e] of Object.entries(ps.wiki.chars || {})) {
      if (!s.cast.some((c) => c.id === id)) continue;
      const cur = w.chars[id] = w.chars[id] || { known: [], hidden: [] };
      for (const k of ['known', 'hidden']) for (const x of e[k] || []) if (!(cur[k] = cur[k] || []).includes(x)) cur[k].push(x);
    }
    for (const k of ['side', 'places']) for (const x of ps.wiki[k] || []) { const y = w[k].find((z) => z.name === x.name); if (y) y.desc = x.desc; else w[k].push({ name: x.name, desc: x.desc }); }
    await putPlay(live);
  }
  if (pc && ps.act) { const live = P.p && P.p.id === pc.id ? P.p : await PlayStore.meta(pc.id), i = actsOf(live, s).findIndex((b) => b.key === ps.act); if (i >= 0 && !live.act?.key) { live.act = { key: ps.act, by: 'auto', at: live.msgCount || 0, log: [] }; await putPlay(live); } }
  if (pc) {
    const live = P.p && P.p.id === pc.id ? P.p : await PlayStore.meta(pc.id), sh = live && live.sheets && live.sheets.player;
    if (sh) {
      for (const [id, v] of Object.entries(ps.stats || {})) if (sh.stats[id] && sh.stats[id].pts == null && Number(sh.stats[id].base) === v.base) Object.assign(sh.stats[id], v);
      for (const c of ps.custom || []) { const x = (sh.custom = sh.custom || []).find((y) => y.title === c.title); if (!x) sh.custom.push({ title: c.title, text: c.text }); else if (c.was == null || x.text === c.was) x.text = c.text; }
      await putPlay(live);
    }
  }
  return prev;
}
/* reads the old app's save file and puts its unfinished story threads in an always-on Keyword Book entry */
async function applyThreads(it) {
  const save = await qPayload(it, 'old save');
  const threads = (save?.story?.threads || save?.threads || []).filter((t) => t && t.title && !/^(done|resolved|closed|complete|completed|dropped)$/i.test(t.status || ''));
  if (!threads.length) throw new Error('The old save has no open storylines.');
  const s = await Lib.loadStory(it.story); if (!s) throw new Error('That story is not in your library.');
  const prev = clone(s);
  const body = 'Open storylines from the original Hunter Academy app. Push one main thread per scene and touch one or two others lightly; plans are narrator-only and change with the player\'s choices.\n\n'
    + threads.map((t) => {
      const cut = (x, n) => { x = String(x || '').trim(); return !it.compact || x.length <= n ? x : x.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
      const active = !/^(setup|later|dormant)$/i.test(t.status || '');
      return `### ${t.title} (${t.status || 'active'})\n${t.public ? 'Now: ' + cut(t.public, 260) + '\n' : ''}${t.plan && (!it.compact || active) ? 'Plan: ' + cut(t.plan, 320) + '\n' : ''}${t.next ? 'Next beat: ' + cut(t.next, 200) + '\n' : ''}`;
    }).join('\n');
  const entry = { id: 'k_threads', keys: ['Story threads'], body: body.trim(), always: true };
  const i = s.keywords.findIndex((k) => k.id === 'k_threads');
  if (i >= 0) s.keywords[i] = entry; else s.keywords.push(entry);
  s.rev = (s.rev || 1) + 1;
  await Lib.saveStory(s);
  if (P.story && P.story.id === s.id) P.story = s;
  return prev;
}
/* makes sure message abs is loaded */
async function loadUntil(abs) {
  while (P.base > abs) {
    const n = P.base / BLOCK - 1;
    P.msgs = (await PlayStore.block(P.p.id, n)).concat(P.msgs); P.base = n * BLOCK;
  }
  P.shown = Math.max(P.shown, P.base + P.msgs.length - abs + 10);
}
function checkMatch(it) {
  const m = msgAt(it.at);
  if (!m) throw new Error(`Message ${it.at + 1} no longer exists, so this change was not applied.`);
  if (it.match && !qNorm(m.role === 'narrator' ? narrProse(m.text, false) : m.text).startsWith(qNorm(it.match)))
    throw new Error(`The story changed since Claude wrote this (message ${it.at + 1} is different now), so it was not applied.`);
  return m;
}
async function applyQueued(it) {
  if (it.op === 'multi') {   // several changes on one card, undone together
    const n = Undo.stack.length; snapshot('Claude change'); const s = Undo.stack[Undo.stack.length - 1];
    for (const x of it.steps || []) await applyQueued({ ...x, play: it.play });
    Undo.stack.splice(Math.min(n, Undo.stack.lastIndexOf(s)) + 1); return;
  }
  if (it.op === 'checks') {   // drop wrong corrections from the continuity checker: {drop: [part of the text]}
    snapshot('Claude change'); const c = P.p.continuity = P.p.continuity || { issues: [], corrections: [] };
    const bad = (t) => (it.drop || []).some((d) => d && String(t || '').includes(d));
    c.corrections = arrU(c.corrections).filter((x) => !bad(x)); c.issues = arrU(c.issues).filter((x) => !bad(x.problem) && !bad(x.fix));
    await PlayStore.saveMeta(); return;
  }
  if (it.op === 'review-lines') return reviewLines(it);
  if (it.op === 'delete-from' || it.op === 'delete-one' || it.op === 'edit') { await loadUntil(it.at); checkMatch(it); }
  if (it.op === 'delete-from' || it.op === 'delete-one') { snapshot('Claude change'); await applyDelete(it.at, it.op === 'delete-one' ? 'one' : 'from'); return; }
  if (it.op === 'edit') {
    if (!it.text || !String(it.text).trim()) throw new Error('That change has no new text.');
    snapshot('Claude change');
    const m = msgAt(it.at); m.text = String(it.text); m.edited = Date.now();
    markStale(P.p, it.at, 'edit');
    await PlayStore.saveBlockOf(it.at); await PlayStore.saveMeta(); return;
  }
  if (it.op === 'rel') {
    const c = P.story.cast.find((x) => x.id === it.char) || findChar(it.char); if (!c) throw new Error('Unknown character: ' + it.char);
    snapshot('Claude change');
    const R = relOf(c), sc = relScale();
    if (it.value != null) R.value = clamp(Math.round(Number(it.value)), sc.min, sc.max);
    if (it.blurb != null) R.blurb = String(it.blurb).slice(0, 160);
    await PlayStore.saveMeta(); return;
  }
  if (it.op === 'stat') {   // set a stat's value directly: {stat, value, who?, cur?}
    const def = (P.story.statDefs || []).find((d) => d.id === it.stat); if (!def) throw new Error('Unknown stat: ' + it.stat);
    snapshot('Claude change');
    const sh = sheetFor(it.who || 'player'), st = sh.stats[def.id] = sh.stats[def.id] || { base: def.start ?? 0, mod: 0 };
    if (it.value != null) st.base = clamp(Math.round(Number(it.value)), def.min ?? 0, maxOf(def));
    if (it.cur != null && def.pool) st.cur = Math.round(Number(it.cur));
    await PlayStore.saveMeta(); return;
  }
  if (it.op === 'status') {   // catch a playthrough up on missed STATUS blocks: {status:{time, location, …, stats, money, items, rel}, custom:[{title, text}], atCount}
    snapshot('Claude change');
    const st = { ...(it.status || {}) };
    const moved = it.atCount != null && (P.base + P.msgs.length) !== it.atCount;
    if (moved) for (const k of STATUS_KEEP) delete st[k];   // played on since: newer replies already set time and place
    const idx = P.base + P.msgs.length - 1, nm = P.msgs[P.msgs.length - 1];
    if (nm && nm.role === 'narrator' && !moved) { const before = nm.d; applyStatus(nm, st, idx); if (before && nm.d !== before) { const m = { ...before }; for (const k in nm.d) m[k] = [...(before[k] || []), ...nm.d[k]]; nm.d = m; } nm.st = clone(P.p.status); await PlayStore.saveBlockOf(idx); }
    else applyChanges(st, idx);
    const sh = sheetFor('player');
    for (const g of it.goals || []) { const x = (P.p.goals || []).find((y) => y.text.includes(g.match)); if (x) { if (g.text) x.text = String(g.text); if (g.done != null) x.done = !!g.done; } }
    for (const c of it.custom || []) { const x = sh.custom.find((y) => y.title === c.title); if (x) x.text = String(c.text); else sh.custom.push({ title: c.title, text: String(c.text) }); }
    await PlayStore.saveMeta(); return;
  }
  if (it.op === 'replace-lines') {   // fix wording across canon, wiki and memory summaries: pairs [{find, replace}]
    const pairs = (it.pairs || []).filter((x) => x && x.find); let n = 0;
    const fix = (t) => { let o = String(t ?? ''); for (const x of pairs) { const parts = o.split(x.find); if (parts.length > 1) { n += parts.length - 1; o = parts.join(String(x.replace ?? '')); } } return o; };
    snapshot('Claude change');
    const p = P.p, w = wikiOf(p);
    for (const c of p.canon || []) c.text = fix(c.text);
    for (const e of Object.values(w.chars || {})) { e.known = arrU(e.known).map(fix); e.hidden = arrU(e.hidden).map(fix); }
    for (const k of ['side', 'places', 'log', 'menu']) for (const x of arrU(w[k])) x.text = fix(x.text);
    const mem = memOf(p); for (const x of [...mem.chapters, ...mem.arcs]) if (x && x.text) x.text = fix(x.text);
    if (mem.saga && mem.saga.text) mem.saga.text = fix(mem.saga.text); else if (typeof mem.saga === 'string') mem.saga = fix(mem.saga);
    if (it.banks) for (const c of P.story.cast) { const b = await bankOf(p, c.id), was = n; for (const m of b.play) m.text = fix(m.text); if (n !== was) await saveBank(p, c.id); }
    const at = (it.msgs || []).map(Number).filter((i) => i >= 0 && i < (p.msgCount || 0));
    if (at.length) { await loadUntil(Math.min(...at)); for (const i of at) { const m = msgAt(i); if (!m) continue; const t = fix(m.text); if (t !== m.text) { m.text = t; m.edited = Date.now(); await PlayStore.saveBlockOf(i); } } }
    await PlayStore.saveMeta(); toast(`Updated ${n} spot${n === 1 ? '' : 's'}`); return;
  }
  if (it.op === 'canon') { snapshot('Claude change'); (P.p.canon = P.p.canon || []).push({ id: uid('c'), text: String(it.text || ''), from: null, ...(it.ooc ? { ooc: true } : {}) }); await PlayStore.saveMeta(); return; }
  throw new Error('Unknown change type: ' + it.op);
}

/* one-time backfill of message indexes for older playthroughs (runs quietly in the background) */
async function ensureIndex(p) {
  if (p.ixv === 1) return;
  const last = Math.ceil(p.msgCount / BLOCK) - 1;
  for (let n = 0; n <= last; n++) {
    if (!P.p || P.p.id !== p.id) return;                      // left the playthrough: finish another time
    const have = await Store.get(`ix-${p.id}-${n}`).catch(() => null);
    if (have) continue;
    const b = await PlayStore.block(p.id, n);
    await Store.put(`ix-${p.id}-${n}`, b.map((m, k) => ixEntry(m, n * BLOCK + k)));
  }
  pOf(p).ixv = 1; await putPlay(pOf(p));
}
