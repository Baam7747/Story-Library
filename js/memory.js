'use strict';
/* =========================================================
   STEP 7: memory
   - chapter = one stored block of 20 messages; the newest 20 messages always stay raw
   - arc = 5-10 chapters; story so far = rolling summary of all but the newest arcs
   - auto-summarize when the narrator's context reaches 75% of the limit; warn at 90%
   - edits and deletes flag affected summaries as stale
   ========================================================= */
const DETAIL = {
  concise: { label: 'Concise', saved: '~90% saved', ratio: 0.10 },
  balanced: { label: 'Balanced', saved: '~75% saved', ratio: 0.25 },
  detailed: { label: 'Detailed', saved: '~50% saved', ratio: 0.50 }
};
const ARCS_SENT = 3;            // newest arcs sent in full; older ones live in "story so far"
const LIMIT_MIN = 16000, LIMIT_MAX = 300000, LIMIT_DEFAULT = 60000;   // tokens; higher is allowed but costs more per turn
const M = { busy: false, step: '', err: '' };

const tokOf = (chars) => Math.round(chars / 4);
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
function memOf(p) { p.memory = p.memory || {}; const m = p.memory; m.chapters = m.chapters || []; m.arcs = m.arcs || []; if (m.saga === undefined) m.saga = null; return m; }
function rawKeepOf(p) { return Number(p.settings.rawKeep) === 10 ? 10 : 20; }
function limitOf(p) { return clamp(Number(p.settings.contextLimit) || LIMIT_DEFAULT, LIMIT_MIN, LIMIT_MAX); }

/* ---------- what the narrator reads from memory ---------- */
function coveredUntil(p) {
  let c = 0;
  for (const ch of memOf(p).chapters) if (ch.text) c = Math.max(c, ch.to + 1);
  return c;
}
function memorySections(p) {
  const m = memOf(p);
  const arcs = m.arcs.filter((a) => a.text).sort((a, b) => a.n - b.n);
  const sagaIds = new Set(m.saga?.text ? m.saga.arcs || [] : []);
  const liveArcs = arcs.filter((a) => a.enabled !== false && !sagaIds.has(a.id));
  const inArc = new Set(arcs.flatMap((a) => a.chapters));
  const chs = m.chapters.filter((c) => c.text && c.enabled !== false && !inArc.has(c.id)).sort((a, b) => a.n - b.n);
  return [
    ['Story so far (oldest events)', m.saga?.text && m.saga.enabled !== false ? m.saga.text : ''],
    ['Earlier arcs', liveArcs.map((a) => `--- Arc ${a.n + 1}: ${a.title || ''} (messages ${a.from + 1}-${a.to + 1}) ---\n${a.text}`).join('\n\n')],
    ['Recent chapters', chs.map((c) => `--- Chapter ${c.n + 1}: ${c.title || ''} (messages ${c.from + 1}-${c.to + 1}) ---\n${c.text}`).join('\n\n')]
  ];
}
/* builds the next prompt within the context limit; trims the oldest raw messages if needed */
function assemble(cont, extra, ooc) {
  P.skip = null;
  const pr = assembleFull(cont, extra, ooc);
  const max = PROVIDERS.fits(PLATFORM.modelFor(P.p.settings.model));
  return max && sizeOf(pr) > max ? squeeze(pr, max, cont, extra, ooc) : pr;
}
const sizeOf = (pr) => pr.turns.reduce((a, t) => a + t.content.length, 0) + (pr.system || '').length;
/* a model with little room: leave out the least important parts one by one until about 3,000 tokens of recent story fit, then send as many recent messages as there is room for.
   Only this request is shortened; the saved story, its summaries and the "context is full" meter are untouched */
const SHED = ['Style samples', 'Old scenes', 'Earlier arcs', 'Location pictures', 'Unmet cast', 'Story so far', 'Story log', 'Keyword Book', 'Recent chapters', 'Cast off-screen'];
function squeeze(full, max, cont, extra, ooc) {
  try {
    P.skip = [];
    while (sizeOf(buildPrompt([], cont, extra, ooc)) > max - 12000 && P.skip.length < SHED.length) P.skip.push(SHED[P.skip.length]);
    const raw = P.msgs.filter((m) => m.role !== 'ooc' && m.role !== 'ooc-reply').slice(-20);
    let out = raw, pr = buildPrompt(out, cont, extra, ooc);
    while (sizeOf(pr) > max && out.length > 2) { out = out.slice(1); pr = buildPrompt(out, cont, extra, ooc); }
    return Object.assign(pr, { trimmed: full.trimmed + Math.max(0, full.histCount - out.length), usage: full.usage, short: true });
  } finally { P.skip = null; }
}
function assembleFull(cont, extra, ooc) {
  const p = P.p;
  P.rawFrom = 0;
  const fixed = buildPrompt([], cont, extra, ooc);
  const fixedChars = fixed.turns.reduce((a, t) => a + t.content.length, 0) + (fixed.system || '').length
    - ((fixed.sections || []).find(([h]) => h.startsWith('Keyword Book (background'))?.[1].length || 0);   // the cached Keyword Book doesn't eat into the room for story
  const budget = limitOf(p) * 4 - fixedChars;
  const from = coveredUntil(p);
  const raw = P.msgs.filter((m, i) => P.base + i >= from && m.role !== 'ooc' && m.role !== 'ooc-reply');
  const rawChars = raw.reduce((a, m) => a + String(m.text || '').length, 0);
  const out = []; let left = budget;
  for (let i = raw.length - 1; i >= 0; i--) {
    const len = String(raw[i].text || '').length;
    if (left - len < 0 && out.length >= 6) break;
    out.unshift(raw[i]); left -= len;
  }
  P.rawFrom = out.length ? P.base + P.msgs.indexOf(out[0]) : 0;   // anything older is no longer in the prompt word for word
  const pr = buildPrompt(out, cont, extra, ooc);
  pr.trimmed = raw.length - out.length;
  pr.usage = (fixedChars + rawChars) / (limitOf(p) * 4);
  if (from < P.base) { pr.usage = Math.max(pr.usage, 1); pr.trimmed += P.base - from; }   // older messages not summarized yet and not loaded
  P.usage = pr.usage;
  return pr;
}

/* ---------- which chapters can be summarized ---------- */
function eligible(p) {
  const total = p.msgCount, have = new Set(memOf(p).chapters.map((c) => c.n));
  const out = [];
  const keep = rawKeepOf(p);
  for (let n = 0; (n + 1) * BLOCK <= total - keep; n++) if (!have.has(n)) out.push(n);
  return out;
}
async function blockMsgs(p, n) {
  if (P.p && P.p.id === p.id && n * BLOCK >= P.base) return P.msgs.slice(n * BLOCK - P.base, n * BLOCK - P.base + BLOCK);
  return PlayStore.block(p.id, n);
}
const pOf = (p) => (P.p && P.p.id === p.id ? P.p : p);   // the live object, in case undo swapped it

/* ---------- the three summary jobs ---------- */
async function jobJson(p, job, prompt) {
  const sample = await getSample();
  if (!sample) throw { code: 'not_granted' };
  if (typeof sample.json === 'function') return sample.json(prompt, { ...modelOpts(p.settings.jobs?.[job] || JOB_MODELS[job]), cache: false, job });
  const r = await sample(prompt, { ...modelOpts(p.settings.jobs?.[job] || JOB_MODELS[job]), cache: false, job });
  return safeJson(r.text) || safeJson(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
}
function storyLine(p) { const me = P.story.personas.find((x) => x.id === p.personaId) || P.story.personas[0]; return `an interactive story called "${P.story.title}"${me ? `. The player character is ${me.name}` : ''}`; }
async function summarizeChapter(p, n, detail) {
  const msgs = await blockMsgs(p, n);
  if (!msgs.length) throw new Error('Chapter ' + (n + 1) + ' has no messages.');
  const body = msgs.filter((m) => m.role === 'player' || m.role === 'narrator')
    .map((m) => (m.role === 'player' ? '[Player] ' : '[Narrator] ') + (m.role === 'narrator' ? narrProse(m.text, false) : m.text)).join('\n\n');
  const d = DETAIL[detail || p.settings.detail] || DETAIL.balanced;
  const target = Math.max(60, Math.round(words(body) * d.ratio));
  const prev = memOf(p).chapters.find((c) => c.n === n - 1 && c.text);
  const prompt = `You are the archivist for ${storyLine(p)}.
${prev ? `The previous chapter, for continuity only:\n${prev.text}\n` : ''}
Summarize CHAPTER ${n + 1} (messages ${n * BLOCK + 1}-${n * BLOCK + msgs.length}) below in about ${target} words: past tense, third person, plain everyday words.
Keep, in order: who was there, what happened, what the player decided and said, promises, secrets revealed, relationship shifts, injuries, items gained or lost, places, dates and times, and anything left unresolved. Use full names the first time. No commentary or judgement.
Also give the chapter a title of at most 6 words.
Reply with only JSON: {"title":"…","text":"…"}

--- CHAPTER ${n + 1} ---
${body}`;
  const r = await jobJson(p, 'chapter', prompt);
  if (!r || !r.text) throw new Error('The summary came back empty.');
  return { title: String(r.title || '').slice(0, 80), text: String(r.text).trim(), detail: detail || p.settings.detail };
}
async function summarizeArc(p, chs, n) {
  const src = chs.map((c) => `Chapter ${c.n + 1}: ${c.title}\n${c.text}`).join('\n\n');
  const target = clamp(Math.round(words(src) * 0.4), 150, 700);
  const prompt = `You are the archivist for ${storyLine(p)}.
Combine these ${chs.length} chapter summaries into ONE arc summary (Summarize ARC ${n + 1}) of about ${target} words: past tense, third person, plain words. Keep every fact a later scene could need (names, promises, secrets, relationship turns, injuries, items, places, dates, open threads); drop moment-to-moment detail. Give the arc a title of at most 6 words.
Reply with only JSON: {"title":"…","text":"…"}

${src}`;
  const r = await jobJson(p, 'arc', prompt);
  if (!r || !r.text) throw new Error('The arc summary came back empty.');
  return { title: String(r.title || '').slice(0, 80), text: String(r.text).trim() };
}
async function summarizeSaga(p, arcs) {
  const m = memOf(p);
  const prompt = `You are the archivist for ${storyLine(p)}.
Write the STORY SO FAR: one rolling summary, at most 700 words, past tense, plain words, that covers everything below in order. Keep the facts a later scene could need (names, relationships, promises, secrets, injuries, items, places, dates, open threads).
Reply with only JSON: {"text":"…"}

${m.saga?.text && !m.saga.stale ? `Current story so far (rewrite it to include the arcs after it):\n${m.saga.text}\n\n` : ''}${arcs.map((a) => `Arc ${a.n + 1}: ${a.title}\n${a.text}`).join('\n\n')}`;
  const r = await jobJson(p, 'saga', prompt);
  if (!r || !r.text) throw new Error('The story so far came back empty.');
  return String(r.text).trim();
}

/* ---------- running memory work ---------- */
async function runMemory(p, { force = false } = {}) {
  if (M.busy) return;
  M.busy = true; M.err = ''; M.doing = ''; M.prog = 0; M.step = 'Getting ready to summarize'; paintMemPill(); refreshMemPanel();
  try {
    const todo = eligible(p);
    for (const [k, n] of todo.entries()) {
      M.step = `Summarizing chapter ${k + 1} of ${todo.length}`; M.prog = k / todo.length; M.doing = `Summary of chapter ${n + 1} (messages ${n * BLOCK + 1} to ${(n + 1) * BLOCK})`; paintMemPill();
      const r = await summarizeChapter(p, n);
      const m = memOf(pOf(p));
      if (!m.chapters.some((c) => c.n === n)) m.chapters.push({ id: uid('ch'), n, from: n * BLOCK, to: n * BLOCK + BLOCK - 1, ...r, enabled: true, stale: false, at: Date.now() });
      m.chapters.sort((a, b) => a.n - b.n);
      await putPlay(pOf(p));
    }
    await makeArcs(pOf(p));
    await foldSaga(pOf(p), force);
  } catch (e) {
    M.err = e?.code ? sampleMsg(e) : (e.message || String(e)); Diag.error('memory', e, { what: M.doing || M.step, next: 'Nothing is lost: your messages and earlier summaries are kept, and it tries again after a later reply or when you tap Try again.' });
  }
  M.busy = false; M.step = '';
  if (P.p && P.p.id === p.id) { try { assemble(); } catch (_) {} renderFeed(false); }
  paintMemPill();
  refreshMemPanel();
}
async function makeArcs(p) {
  const m = memOf(p), size = clamp(Number(p.settings.arcSize) || 10, 5, 10);
  const inArc0 = new Set(m.arcs.flatMap((a) => a.chapters));
  const totalArcs = Math.floor(m.chapters.filter((c) => c.text && !inArc0.has(c.id)).length / size);
  let made = 0;
  for (;;) {
    const inArc = new Set(m.arcs.flatMap((a) => a.chapters));
    const free = m.chapters.filter((c) => c.text && !inArc.has(c.id)).sort((a, b) => a.n - b.n);
    if (free.length < size) return;
    const chs = free.slice(0, size), n = m.arcs.length;
    M.step = `Writing arc ${made + 1} of ${totalArcs}`; M.prog = made / Math.max(1, totalArcs); made++; M.doing = `Summary of arc ${n + 1} (chapters ${chs[0].n + 1} to ${chs[chs.length - 1].n + 1})`; paintMemPill();
    const r = await summarizeArc(p, chs, n);
    const live = memOf(pOf(p));
    live.arcs.push({ id: uid('arc'), n, chapters: chs.map((c) => c.id), from: chs[0].from, to: chs[chs.length - 1].to, ...r, enabled: true, stale: false, at: Date.now() });
    await putPlay(pOf(p));
  }
}
async function foldSaga(p, force) {
  const m = memOf(p);
  const arcs = m.arcs.filter((a) => a.text).sort((a, b) => a.n - b.n);
  const toFold = arcs.slice(0, Math.max(0, arcs.length - ARCS_SENT));
  if (!toFold.length) return;
  const have = new Set(m.saga?.arcs || []);
  if (!force && !m.saga?.stale && toFold.every((a) => have.has(a.id))) return;
  M.step = M.doing = 'Updating the story so far'; M.prog = null; paintMemPill();
  const fresh = m.saga?.text && !m.saga.stale && !force ? toFold.filter((a) => !have.has(a.id)) : toFold;
  const text = await summarizeSaga(p, fresh);
  memOf(pOf(p)).saga = { text, arcs: toFold.map((a) => a.id), at: Date.now(), enabled: m.saga?.enabled !== false, stale: false };
  await putPlay(pOf(p));
}
/* called after every reply */
function afterReply() {
  const p = P.p; if (!p) return;
  try { assemble(); } catch (_) {}
  paintMemPill();
  if (p.settings.autoSummarize !== false && (P.usage || 0) >= 0.75 && eligible(p).length) runMemory(p);
}

/* ---------- stale flags (edits and deletes) ---------- */
function markStale(p, abs, kind) {
  const m = memOf(p);
  if (kind === 'rewind') {
    const gone = new Set(m.chapters.filter((c) => c.from >= abs).map((c) => c.id));
    m.chapters = m.chapters.filter((c) => !gone.has(c.id));
    m.arcs = m.arcs.filter((a) => !a.chapters.some((id) => gone.has(id)));
  }
  for (const c of m.chapters) if (kind === 'edit' ? (abs >= c.from && abs <= c.to) : c.to >= abs) c.stale = true;
  const staleCh = new Set(m.chapters.filter((c) => c.stale).map((c) => c.id));
  for (const a of m.arcs) if (a.chapters.some((id) => staleCh.has(id))) a.stale = true;
  if (m.saga && (m.arcs.some((a) => a.stale && (m.saga.arcs || []).includes(a.id)) || (m.saga.arcs || []).some((id) => !m.arcs.find((a) => a.id === id)))) m.saga.stale = true;
}

/* ---------- memory pill + warning on the play screen ---------- */
function paintMemPill() {
  paintBgInd(); refreshMemPanelProgress();
  if (!P.p) return;
  const u = Math.round(100 * (P.usage || 0));
  const warn = $('#memWarn');
  if (warn) warn.innerHTML = !M.busy && u >= 90 ? `<div class="cut"><span>The narrator's context is ${u}% full, so the oldest raw messages are being left out. Summarize to keep them.</span><button class="btn sm primary" data-mem="now">Summarize now</button></div>`
    : M.err ? `<div class="cut"><span>Summarizing stopped: ${esc(M.err)}</span><button class="btn sm ghost" data-mem="now">Try again</button></div>` : '';
}

/* ---------- progress: the small background indicator and the panel's progress bar ---------- */
function memProgHtml() {
  if (M.busy) return `<div class="prog"><div class="row"><span class="spin"></span><b class="grow">${esc(M.step || 'Summarizing…')}</b>${M.prog != null ? `<span class="faint">${Math.round(M.prog * 100)}%</span>` : ''}</div>${M.prog != null ? `<div class="meter"><i style="width:${Math.max(3, Math.round(M.prog * 100))}%"></i></div>` : ''}<div class="faint small">Runs in the background; you can keep playing or close this.</div></div>`;
  return M.err ? `<div class="banner">${esc(M.err)}</div>` : '';
}
function refreshMemPanelProgress() { const el = $('#memProg'); if (el) el.innerHTML = memProgHtml(); }
function paintBgInd() {
  let el = $('#bgInd');
  const text = M.busy ? M.step : (typeof Bg !== 'undefined' && Bg.now) ? Bg.now + '…' : '';
  if (!text) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('button'); el.id = 'bgInd'; el.className = 'bgind';
    el.onclick = () => { if (!P.p) return toast(el.title); if (M.busy) openMemory(); else if (typeof openWiki === 'function') openWiki(); };
    document.body.appendChild(el);
  }
  el.title = text; el.setAttribute('aria-label', text);
  el.innerHTML = `<span class="spin"></span><span class="bt">${esc(text)}</span>`;
}

/* ---------- Memory panel ---------- */
let memPanel = null;
function refreshMemPanel() { if (memPanel && document.body.contains(memPanel.w)) memPanel.draw(); }
function openMemory() {
  const p = P.p, st = p.settings;
  let tab = 'chapters';
  const w = sheetModal('Memory', '', null);
  const body = $('.mbody', w);
  const draw = () => {
    if (!P.p) return;
    const m = memOf(P.p);
    try { assemble(); } catch (_) {}
    const u = Math.round(100 * (P.usage || 0));
    const el = eligible(P.p);
    const inArc = new Set(m.arcs.flatMap((a) => a.chapters));
    const chCard = (c) => `<div class="item mcard${c.enabled === false ? ' off' : ''}">
      <div class="row"><b class="grow">Chapter ${c.n + 1}${c.title ? ' · ' + esc(c.title) : ''}</b>
        ${c.stale ? '<span class="pill b">Out of date</span>' : ''}${c.manual ? '<span class="pill s">Yours</span>' : `<span class="pill v">${esc(DETAIL[c.detail]?.label || 'Balanced')}</span>`}</div>
      <div class="faint small">Messages ${c.from + 1}–${c.to + 1}${inArc.has(c.id) ? ' · in an arc' : ''}</div>
      <p class="small pre clamp4">${esc(c.text || '')}</p>
      <div class="row end">${toggleBtn('ch', c)}<button class="btn ghost sm" data-me="edit-ch" data-id="${c.id}">Edit</button><button class="btn ghost sm" data-me="regen-ch" data-id="${c.id}">Regenerate</button></div></div>`;
    const arcCard = (a) => `<div class="item mcard${a.enabled === false ? ' off' : ''}">
      <div class="row"><b class="grow">Arc ${a.n + 1}${a.title ? ' · ' + esc(a.title) : ''}</b>${a.stale ? '<span class="pill b">Out of date</span>' : ''}${(m.saga?.arcs || []).includes(a.id) ? '<span class="pill s">In story so far</span>' : ''}</div>
      <div class="faint small">Chapters ${a.chapters.map((id) => (m.chapters.find((c) => c.id === id)?.n ?? -1) + 1).filter(Boolean).join(', ')} · messages ${a.from + 1}–${a.to + 1}</div>
      <p class="small pre clamp4">${esc(a.text || '')}</p>
      <div class="row end">${toggleBtn('arc', a)}<button class="btn ghost sm" data-me="edit-arc" data-id="${a.id}">Edit</button><button class="btn ghost sm" data-me="regen-arc" data-id="${a.id}">Regenerate</button></div></div>`;
    const lists = {
      chapters: `${el.length ? `<div class="item"><div class="row"><span class="grow small">${el.length} chapter${el.length > 1 ? 's' : ''} ready to summarize (${el.map((n) => n + 1).join(', ')}).</span><button class="btn ghost sm" data-me="write-ch" data-n="${el[0]}">Write ch. ${el[0] + 1} yourself</button></div></div>` : ''}
        ${m.chapters.length ? m.chapters.slice().sort((a, b) => b.n - a.n).map(chCard).join('') : '<p class="muted small">No chapters yet. A chapter is every 20 messages; the newest 20 always stay word for word.</p>'}`,
      arcs: m.arcs.length ? m.arcs.slice().sort((a, b) => b.n - a.n).map(arcCard).join('') : `<p class="muted small">No arcs yet. An arc is made every ${st.arcSize || 10} summarized chapters.</p>`,
      saga: m.saga?.text ? `<div class="item mcard${m.saga.enabled === false ? ' off' : ''}"><div class="row"><b class="grow">Story so far</b>${m.saga.stale ? '<span class="pill b">Out of date</span>' : ''}</div>
        <div class="faint small">Covers arcs ${(m.saga.arcs || []).map((id) => (m.arcs.find((a) => a.id === id)?.n ?? -1) + 1).filter(Boolean).join(', ')}</div><p class="small pre">${esc(m.saga.text)}</p>
        <div class="row end">${toggleBtn('saga', m.saga)}<button class="btn ghost sm" data-me="edit-saga">Edit</button><button class="btn ghost sm" data-me="regen-saga">Rebuild</button></div></div>`
        : `<p class="muted small">Once there are more than ${ARCS_SENT} arcs, the oldest ones are folded into one rolling "story so far" so the narrator keeps the whole history in a small space.</p>`
    };
    body.innerHTML = `
      <div class="stat-trio"><div><b>${p.msgCount}</b><span>Messages</span></div><div><b>${m.chapters.filter((c) => c.text).length}</b><span>Chapters</span></div><div><b>${m.arcs.length}</b><span>Arcs</span></div></div>
      <div class="ctxmeter"><div class="row"><b class="grow">Narrator context</b><span class="${u >= 90 ? 'neg' : u >= 75 ? 'warmtxt' : 'faint'}">${u}% of ${limitOf(p).toLocaleString()} tokens</span></div>
        <div class="meter"><i style="width:${clamp(u, 1, 100)}%"></i><s style="left:75%"></s><s style="left:90%"></s></div>
        <div class="faint small">Summarizes automatically at 75%. At 90% the oldest raw messages start being left out.${el.length ? ` ${el.length} chapter${el.length > 1 ? 's are' : ' is'} ready to summarize now.` : ''}</div></div>
      <div id="memProg">${memProgHtml()}</div>
      <div class="form">
        ${field(st, 'Summarize automatically', 'autoSummarize', { kind: 'toggle', hint: 'At 75% of the context limit, finished chapters are summarized, arcs are made and the story so far is updated.' })}
        <label class="f">Detail level<span class="hint">How much of each chapter the summary keeps.</span>
          <div class="seg">${Object.entries(DETAIL).map(([k, d]) => `<button class="${(st.detail || 'balanced') === k ? 'on' : ''}" data-me="detail" data-v="${k}"><b>${d.label}</b><span>${d.saved}</span></button>`).join('')}</div></label>
        <label class="f">Raw messages kept<span class="hint">The newest messages always sent word for word. Fewer means a smaller context; the narrator leans more on summaries.</span>
          <div class="seg">${[10, 20].map((n) => `<button class="${rawKeepOf(p) === n ? 'on' : ''}" data-me="raw" data-v="${n}"><b>${n}</b><span>${n === 10 ? 'Leaner' : 'Default'}</span></button>`).join('')}</div></label>
        <label class="f">Arc size<span class="hint">Chapters per arc.</span>
          <div class="seg">${[5, 6, 7, 8, 9, 10].map((n) => `<button class="${(st.arcSize || 10) === n ? 'on' : ''}" data-me="arc" data-v="${n}"><b>${n}</b></button>`).join('')}</div></label>
        ${field(st, 'Context limit (tokens)', 'contextLimit', { kind: 'number', hint: `${LIMIT_MIN.toLocaleString()}–${LIMIT_MAX.toLocaleString()}. Lower is faster and cheaper; higher keeps more raw messages but costs more every turn.` })}
        <button class="btn primary block" data-me="now" ${M.busy ? 'disabled' : ''}>${ICON.spark} Summarize now${el.length ? ` (${el.length} ready)` : ''}</button>
      </div>
      <div class="tabs" style="margin-top:16px">${[['chapters', 'Chapters'], ['arcs', 'Arcs'], ['saga', 'Story so far']].map(([k, t]) => `<button class="tab" data-me="tab" data-v="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
      <div class="list" style="margin-top:12px">${lists[tab]}</div>`;
  };
  const toggleBtn = (kind, o) => `<button class="btn ghost sm" data-me="toggle-${kind}" data-id="${o.id || ''}">${o.enabled === false ? 'Turn on' : 'Turn off'}</button>`;
  memPanel = { w, draw };
  draw();
  let dirty = false;
  bindForm(body, st, (path, v) => {
    dirty = true;
    if (path === 'contextLimit') { st.contextLimit = clamp(Number(v) || LIMIT_DEFAULT, LIMIT_MIN, LIMIT_MAX); }
  });
  body.addEventListener('change', (e) => { if (e.target.closest('[data-bind]')) { PlayStore.saveMeta(); draw(); } });
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-me]'); if (!b) return;
    const a = b.dataset.me, m = memOf(P.p), id = b.dataset.id;
    const ch = m.chapters.find((c) => c.id === id), arc = m.arcs.find((x) => x.id === id);
    try {
      if (a === 'tab') { tab = b.dataset.v; return draw(); }
      if (a === 'detail') { st.detail = b.dataset.v; dirty = true; await PlayStore.saveMeta(); return draw(); }
      if (a === 'arc') { st.arcSize = +b.dataset.v; dirty = true; await PlayStore.saveMeta(); return draw(); }
      if (a === 'raw') { st.rawKeep = +b.dataset.v; dirty = true; await PlayStore.saveMeta(); return draw(); }
      if (a === 'now') return runMemory(P.p, { force: false });
      if (a === 'toggle-ch') ch.enabled = ch.enabled === false;
      if (a === 'toggle-arc') arc.enabled = arc.enabled === false;
      if (a === 'toggle-saga') m.saga.enabled = m.saga.enabled === false;
      if (a === 'edit-ch' || a === 'edit-arc' || a === 'edit-saga') {
        const o = a === 'edit-ch' ? ch : a === 'edit-arc' ? arc : m.saga;
        const v = await promptDlg('Edit summary', o.text, true, 'Your version replaces the written one.');
        if (v == null || !v.trim()) return;
        o.text = v.trim(); o.manual = true; o.stale = false;
      }
      if (a === 'write-ch') {
        const n = +b.dataset.n;
        const v = await promptDlg(`Write chapter ${n + 1}`, '', true, `Messages ${n * BLOCK + 1}–${n * BLOCK + BLOCK}. Say what happened in your own words.`);
        if (v == null || !v.trim()) return;
        m.chapters.push({ id: uid('ch'), n, from: n * BLOCK, to: n * BLOCK + BLOCK - 1, title: '', text: v.trim(), detail: st.detail, enabled: true, stale: false, manual: true, at: Date.now() });
        m.chapters.sort((x, y) => x.n - y.n);
      }
      if (a === 'regen-ch' || a === 'regen-arc' || a === 'regen-saga') {
        if (M.busy) return toast('Already summarizing.');
        M.busy = true; M.step = 'Rewriting…'; draw();
        try {
          if (a === 'regen-ch') { Object.assign(ch, await summarizeChapter(P.p, ch.n, st.detail), { stale: false, manual: false, at: Date.now() }); }
          if (a === 'regen-arc') { const chs = arc.chapters.map((i) => m.chapters.find((c) => c.id === i)).filter(Boolean); Object.assign(arc, await summarizeArc(P.p, chs, arc.n), { stale: false, manual: false, at: Date.now() }); }
          if (a === 'regen-saga') { M.busy = false; await foldSaga(P.p, true); }
        } finally { M.busy = false; M.step = ''; }
      }
      await PlayStore.saveMeta(); draw(); paintMemPill();
    } catch (err) { M.busy = false; Diag.error('memory.panel', err); toast(err?.code ? sampleMsg(err) : (err.message || 'That did not work.')); draw(); }
  });
  w.onclose = () => { memPanel = null; if (dirty) PlayStore.saveMeta(); paintMemPill(); };
}
