'use strict';
/* =========================================================
   STEP 6: message tools
   edit, delete (one / from here), copy, lock as canon, regenerate with
   instructions, undo, out-of-character asides, branching
   Every change keeps relationships, sheets and status consistent by
   undoing the changes recorded on removed messages (msg.d).
   ========================================================= */
const Undo = { stack: [] };
const total = () => P.base + P.msgs.length;
const msgAt = (abs) => P.msgs[abs - P.base];

function snapshot(label) {
  Undo.stack.push({ label, msgs: clone(P.msgs), base: P.base, p: clone(P.p), count: total() });
  if (Undo.stack.length > 10) Undo.stack.shift();
}
async function undoLast() {
  if (P.busy) return toast('Wait for the reply to finish.');
  const s = Undo.stack.pop();
  if (!s || !P.p || s.p.id !== P.p.id) return toast('Nothing to undo.');
  const before = total();
  const ph = P.p.phone;   // undoing a reply doesn't unsend texts; phoneTrim drops what belonged to it
  P.msgs = s.msgs; P.base = s.base; P.p = s.p;
  if (ph) { P.p.phone = ph; phoneTrim(P.p); }
  await persistFrom(P.base, before);
  toast('Undone: ' + s.label);
  renderFeed(false);
}
function undoBar(label, onUndo) {
  const t = $('#toast'); if (!t) return;
  t.innerHTML = `<span class="tl">${esc(label)}</span><button class="btn sm ghost" id="undoNow">Undo</button>`;
  t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 8000);
  $('#undoNow').onclick = () => { t.hidden = true; (onUndo || undoLast)(); };
}

/* rewrites every block from message i to the end and removes blocks past the new end */
async function persistFrom(i, oldTotal) {
  const id = P.p.id, n0 = Math.max(Math.floor(i / BLOCK), P.base / BLOCK), last = Math.ceil(total() / BLOCK) - 1;
  for (let n = n0; n <= last; n++) await putBlock(id, n, P.msgs.slice(n * BLOCK - P.base, n * BLOCK - P.base + BLOCK));
  for (let n = last + 1; n <= Math.ceil(oldTotal / BLOCK) - 1; n++) await delBlock(id, n);
  await PlayStore.saveMeta();
}
/* status and choices follow the newest narrator message that is left */
function resyncStatus() {
  const lastNar = [...P.msgs].reverse().find((m) => m.role === 'narrator' && m.st);
  if (lastNar) P.p.status = clone(lastNar.st);
  const l = P.msgs[P.msgs.length - 1];
  P.p.choices = l && l.role === 'narrator' && !l.partial ? (l.choices || []) : [];
}

/* ---------- per-message tool row ---------- */
let openTools = null;
function toolsHtml(m, abs) {
  const last = abs === total() - 1;
  const locked = (P.p.canon || []).some((c) => c.from === abs);
  const b = (act, icon, label, cls = '') => `<button class="tbtn ${cls}" data-tool="${act}" data-i="${abs}" aria-label="${label}" title="${label}">${icon}</button>`;
  const items = [b('edit', ICON.edit, 'Edit')];
  if (m.role === 'narrator') {
    if (last && abs > 0) items.push(b('regen', ICON.spark, 'Regenerate'));
    items.push(b('canon', ICON.key, locked ? 'Canon ✓' : 'Lock as canon'));
  }
  if (abs > 0) items.push(b('del', ICON.trash, 'Delete', 'bad'));
  const by = m.role === 'narrator' && m.model && m.model !== 'default' ? `<span class="faint small" style="flex:1 1 100%;padding:2px">Written by ${esc(modelName(m.model))}${m.cost ? ' · ' + (m.cost.usd ? cents(m.cost.usd) : 'free') : ''}</span>` : '';
  return `<div class="tools" style="flex-wrap:wrap">${items.join('')}${by}</div>`;
}
function toggleTools(el) {
  const abs = +el.dataset.i;
  $$('.tools', $('#feed')).forEach((t) => t.remove());
  if (openTools === abs) { openTools = null; return; }
  openTools = abs;
  const m = msgAt(abs); if (!m) return;
  el.insertAdjacentHTML('beforeend', toolsHtml(m, abs));
}
async function onTool(act, abs) {
  if (P.busy) return toast('Wait for the reply to finish.');
  const m = msgAt(abs); if (!m) return;
  openTools = null;
  if (act === 'copy') return copyText(narrProse(m.text, false));
  if (act === 'edit') return editMsg(abs);
  if (act === 'regen') return regenerate();
  if (act === 'canon') return lockCanon(abs);
  if (act === 'branch') return branchFrom(abs);
  if (act === 'del') return deleteMsg(abs);
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Copied'); }
  catch (_) { await dialog({ title: 'Copy', body: 'Copying is blocked here. Select the text below and copy it.', input: t, multiline: true, ok: 'Done', cancel: '' }); }
}

/* ---------- edit ---------- */
async function editMsg(abs) {
  const m = msgAt(abs);
  const v = await dialog({ title: m.role === 'player' ? 'Edit your message' : 'Edit the narration', input: m.text, multiline: true, ok: 'Save' });
  if (v == null || v === m.text) return renderFeed(false);
  snapshot('edit');
  m.text = v; m.edited = Date.now();
  markStale(P.p, abs, 'edit');
  await PlayStore.saveBlockOf(abs);
  await PlayStore.saveMeta();
  renderFeed(false);
  const next = msgAt(abs + 1);
  if (m.role === 'player' && next && next.role === 'narrator' && abs + 1 === total() - 1) {
    if (await confirmDlg('Rewrite the reply too?', 'The narrator can write a new reply to your edited message.', 'Regenerate')) return regenerate('', true);
  }
  undoBar('Message edited');
}

/* ---------- delete ---------- */
async function deleteMsg(abs) {
  const isLast = abs === total() - 1;
  const v = await new Promise((resolve) => {
    const w = document.createElement('div'); w.className = 'modal';
    w.innerHTML = `<div class="modal-card"><h3>Delete</h3><p class="muted">Removing a reply also takes back the relationship, stat, skill and item changes it made.</p>
      <button class="btn danger block" data-d="one">Delete this message</button>
      ${isLast ? '' : `<button class="btn danger block" data-d="from">Delete this and everything after it</button>`}
      <button class="btn ghost block" data-d="">Cancel</button></div>`;
    document.body.appendChild(w);
    w.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b && e.target !== w) return; w.remove(); resolve(b ? b.dataset.d : ''); };
  });
  if (!v) return renderFeed(false);
  snapshot(v === 'one' ? 'delete' : 'rewind');
  const before = await withLoading('Deleting…', () => applyDelete(abs, v));
  renderFeed(false);
  undoBar(v === 'one' ? 'Message deleted' : `${before - abs} messages deleted`);
}
/* deletes one message ('one') or it and everything after ('from'); returns the old message count */
async function applyDelete(abs, v) {
  const before = total();
  if (v === 'one') {
    undoChanges(msgAt(abs).d);
    P.msgs.splice(abs - P.base, 1);
    P.p.canon = (P.p.canon || []).map((c) => (c.from === abs ? { ...c, from: null } : c.from > abs ? { ...c, from: c.from - 1 } : c));
    markStale(P.p, abs, 'delete');
  } else {
    for (let k = before - 1; k >= abs; k--) undoChanges(msgAt(k).d);
    P.msgs.splice(abs - P.base);
    P.p.canon = (P.p.canon || []).filter((c) => c.from == null || c.from < abs);
    markStale(P.p, abs, 'rewind');
  }
  resyncStatus();
  await persistFrom(abs, before);
  return before;
}

/* ---------- regenerate (last reply), with optional instructions ---------- */
async function regenerate(preset, skipAsk) {
  let extra = preset || '';
  if (!skipAsk) {
    const v = await dialog({ title: 'Regenerate reply', body: 'Optional: say what should be different this time.', input: '', multiline: true, ok: 'Regenerate' });
    if (v == null) return renderFeed(false);
    extra = v.trim();
  }
  snapshot('regenerate');
  await retryReply(extra);
}

/* ---------- canon ---------- */
async function lockCanon(abs) {
  P.p.canon = P.p.canon || [];
  const have = P.p.canon.find((c) => c.from === abs);
  const m = msgAt(abs);
  const seed = have ? have.text : narrProse(m.text, false).replace(/\[\[(?:img|place)[^\]]*\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const v = await dialog({ title: have ? 'Edit locked canon' : 'Lock as canon', body: 'Write the fact the narrator must never contradict. Keep it to one or two sentences.', input: seed, multiline: true, ok: 'Lock' });
  if (v == null) return renderFeed(false);
  snapshot('canon');
  if (have) { if (v.trim()) have.text = v.trim(); else P.p.canon.splice(P.p.canon.indexOf(have), 1); }
  else if (v.trim()) P.p.canon.push({ id: uid('c'), text: v.trim(), from: abs });
  await PlayStore.saveMeta();
  renderFeed(false);
  toast(v.trim() ? 'Locked as canon' : 'Canon removed');
}
/* ---------- user note: standing instructions for the narrator, sent with every reply ---------- */
const NOTE_MAX = 2000;
function openUserNote() {
  const p = P.p, L = () => (p.canon = p.canon || []);
  const listHtml = () => { const o = L().filter((c) => c.ooc);
    return o.length ? `<h4 class="nth">Noted from your OOC messages</h4><div class="list">${o.map((c) => `<div class="item"><div class="pre small">${esc(c.text)}</div>
      <div class="row end" style="margin-top:8px"><button class="btn ghost sm" data-n="edit" data-id="${esc(c.id)}">Edit</button><button class="btn ghost sm" data-n="rm" data-id="${esc(c.id)}">Remove</button></div></div>`).join('')}</div>` : ''; };
  const on = () => p.settings.noteOn !== false;
  const w = sheetModal('User note', `<p class="muted small" style="margin:0 0 10px">Tell the narrator how to run this story. It follows this in every reply until you change it.</p>
    <label class="toggle" style="margin:0 0 12px"><span class="grow" id="unState"></span><input type="checkbox" id="unOn" ${on() ? 'checked' : ''} aria-label="Use this note"><span class="sw"></span></label>
    <textarea id="unote" rows="9" maxlength="${NOTE_MAX}" aria-label="User note" placeholder="e.g. Keep the war moving and skip new mysteries.&#10;Let characters tease each other more.&#10;Don't write dialogue for me.">${esc(p.settings.standingRule || '')}</textarea>
    <div class="row"><span class="faint small grow" id="unSaved"></span><span class="faint small" id="unCount"></span></div>
    <div id="unList">${listHtml()}</div>`);
  const ta = $('#unote', w), saved = $('#unSaved', w), count = () => { $('#unCount', w).textContent = `${ta.value.length} / ${NOTE_MAX}`; };
  const paint = () => { $('#unState', w).textContent = on() ? 'On: sent with every reply' : 'Off: kept here, not sent'; ta.classList.toggle('dim', !on()); };
  $('#unOn', w).onchange = async (e) => { p.settings.noteOn = e.target.checked; paint(); await putPlay(p); };
  paint();
  let t = null;
  const save = async () => { clearTimeout(t); t = null; p.settings.standingRule = ta.value.trim(); await putPlay(p); saved.textContent = 'Saved'; };
  ta.addEventListener('input', () => { count(); saved.textContent = ''; clearTimeout(t); t = setTimeout(save, 600); });
  w.onclose = () => { if (t) save(); };
  $('#unList', w).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-n]'); if (!b) return;
    const c = L().find((x) => x.id === b.dataset.id); if (!c) return;
    if (b.dataset.n === 'rm') { snapshot('note'); L().splice(L().indexOf(c), 1); }
    else { const v = await promptDlg('Edit note', c.text, true); if (!v || !v.trim()) return; snapshot('note'); c.text = v.trim(); }
    await putPlay(p); $('#unList', w).innerHTML = listHtml();
  });
  count();
}
function openCanon() {
  const list = P.p.canon = P.p.canon || [];
  const body = () => `${list.some((c) => !c.ooc) ? `<div class="list">${list.map((c, i) => c.ooc ? '' : `<div class="item"><div class="pre small">${esc(c.text)}</div>
      <div class="row end" style="margin-top:8px"><span class="faint small grow">${c.from != null ? 'From message ' + (c.from + 1) : 'Added by you'}</span>
      <button class="btn ghost sm" data-c="edit" data-i="${i}">Edit</button><button class="btn ghost sm" data-c="rm" data-i="${i}">Remove</button></div></div>`).join('')}</div>`
    : '<p class="muted">Nothing locked yet. Use "Lock as canon" on a message, or add a fact here.</p>'}
    <button class="btn ghost sm" data-c="add" style="margin-top:12px">${ICON.plus} Add a fact</button>`;
  const w = sheetModal('Locked canon', body(), null);
  const mb = $('.mbody', w);
  mb.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const i = +b.dataset.i;
    if (b.dataset.c === 'rm') { snapshot('canon'); list.splice(i, 1); }
    if (b.dataset.c === 'edit') { const v = await promptDlg('Edit fact', list[i].text, true); if (v == null) return; snapshot('canon'); list[i].text = v.trim() || list[i].text; }
    if (b.dataset.c === 'add') { const v = await promptDlg('Add a fact', '', true, 'The narrator will never contradict this.'); if (!v || !v.trim()) return; snapshot('canon'); list.push({ id: uid('c'), text: v.trim(), from: null }); }
    await PlayStore.saveMeta(); mb.innerHTML = body(); renderFeed(false);
  });
}

/* ---------- branching ---------- */
async function branchFrom(abs) {
  if (!(await confirmDlg('Branch from here?', 'This makes a new playthrough that ends at this message, with relationships, sheets and status as they were at that point. This one stays as it is.', 'Branch'))) return renderFeed(false);
  const lm = loadingModal('Making the branch…');
  try {
    const src = P.p, id = src.id;
    const p2 = clone(src);
    P.p = p2;                                          // undoChanges works on P.p
    for (let k = total() - 1; k > abs; k--) undoChanges(msgAt(k).d);
    P.p = src;
    const kept = P.msgs.slice(0, abs - P.base + 1);
    const lastNar = [...kept].reverse().find((m) => m.role === 'narrator' && m.st);
    p2.id = uid('p'); p2.createdAt = Date.now(); p2.updatedAt = Date.now();
    p2.name = `${src.name} · branch`; p2.branchOf = { id, at: abs };
    p2.msgCount = abs + 1;
    if (lastNar) p2.status = clone(lastNar.st);
    const lm = msgAt(abs);
    p2.choices = lm.role === 'narrator' && !lm.partial ? (lm.choices || []) : [];
    p2.canon = (src.canon || []).filter((c) => c.from == null || c.from <= abs);
    p2.draft = '';
    phoneTrim(p2, abs + 1, true);
    markStale(p2, abs + 1, 'rewind');
    const lastN = Math.floor(abs / BLOCK);
    for (let n = 0; n <= lastN; n++) {
      let blk = n * BLOCK >= P.base ? P.msgs.slice(n * BLOCK - P.base, n * BLOCK - P.base + BLOCK) : await PlayStore.block(id, n);
      if (n === lastN) blk = blk.slice(0, abs - n * BLOCK + 1);
      await putBlock(p2.id, n, blk);
    }
    for (const c of P.story.cast) {
      const bank = await Store.get(`cm-${id}-${c.id}`).catch(() => null);
      if (Array.isArray(bank) && bank.length) await Store.put(`cm-${p2.id}-${c.id}`, bank.filter((m) => m.msg == null || m.msg <= abs));
    }
    if (p2.lastArchivist > abs + 1) p2.lastArchivist = abs + 1;
    await putPlay(p2);
    Lib.index.plays.unshift(playCard(p2));
    await Lib.saveIndex();
    lm.close();
    toast('Branch made');
    await openPlay(p2.id);
  } catch (e) { lm.close(); Diag.error('branch', e); toast('Branching failed: ' + (e.message || e)); renderFeed(false); }
}

/* ---------- out-of-character asides ---------- */
const OOC_RX = /^\s*(?:\/ooc\b|ooc:|\(\(|\[ooc\])\s*/i;
async function askOOC(text, shown) {
  text = String(text || '').replace(OOC_RX, '').replace(/\)\)\s*$/, '').trim();
  if (!text) return;
  const sample = await getSample();
  if (!sample) return toast('The narrator is not available in this view.');
  snapshot('aside');
  P.busy = true; P.t0 = Date.now();
  P.msgs.push(newMsg('ooc', shown || text));
  const rm = newMsg('ooc-reply', '', { partial: true });
  P.msgs.push(rm);
  const idx = total() - 1;
  P.ctl = new AbortController();
  renderFeed(true);
  const recentAsides = P.msgs.slice(-12, -2).filter((m) => m.role === 'ooc' || m.role === 'ooc-reply').map((m) => (m.role === 'ooc' ? 'Player: ' : 'You: ') + m.text).join('\n');
  const turns = assemble(false, '', (recentAsides ? 'Earlier out-of-character notes:\n' + recentAsides + '\n\n' : '') + 'The player asks or says, outside the story:\n' + text).turns;
  try {
    const res = await sample(turns, { ...modelOpts(P.p.settings.model), cache: false, job: 'ooc', signal: P.ctl.signal, onWait: (w) => { P.wait = w; }, onText: ({ text: t }) => { rm.text = t.replace(/<{1,3}(?:[A-Z][\s\S]*)?$/, '').trimEnd(); paintStream(rm.text); } });
    const [say, rest] = res.text.split(/<<<\s*SET\s*>>>/i);
    rm.text = say.replace(/<<<[\s\S]*$/, '').trim(); delete rm.partial;
    if (rest) {
      const x = safeJson(rest.split('<<<')[0]), d = x && !Array.isArray(x) ? applySets(x, idx) : null;
      if (d) rm.d = d; else toast('Nothing was changed.', 5000);
      if (!rm.text) rm.text = d ? 'Done.' : 'I could not make that change.';
    }
  } catch (e) {
    rm.text = (e?.text || rm.text || '').trim();
    if (e?.code !== 'cancelled') { Diag.error('ooc', e); toast(sampleMsg(e), 6000); }
    if (!rm.text) P.msgs.pop(); else rm.partial = true;
  }
  P.busy = false; P.ctl = null;
  try { await persistFrom(idx - 1, idx); } catch (e) { Diag.error('ooc.save', e); }
  renderFeed(false);
}
