'use strict';
/* =========================================================
   1.1: "/" commands and Goals
   Commands: built-in ones plus the player's own (stored once, used in every story).
     kind 'story' -> a narrator reply with a hidden direction (P.dir), no player message
     kind 'ooc'   -> an out-of-character answer, kept out of the story
   Goals: what the player character is working toward; open ones go to the narrator,
   the archivist suggests new ones and ticks off finished ones.
   ========================================================= */
const BUILTIN_CMDS = [
  { name: 'continue', kind: 'story', hint: 'optional: where it should go', desc: 'Let the scene play on without you acting. Add a note to nudge it.', needs: false, cont: true,
    prompt: 'Continue the scene in this direction, without my character acting or speaking beyond small, obvious reactions: {input}' },
  { name: 'steer', kind: 'story', hint: 'what should happen next', desc: 'Direct the next reply. Your note stays hidden from the story.', needs: true,
    prompt: 'Write the next scene so that this happens, naturally and in character, without my character acting or speaking unless it is a small, obvious reaction: {input}' },
  { name: 'skip', kind: 'story', hint: 'how much time passes', desc: 'Jump ahead in time, e.g. /skip to the placement sparring.', needs: true,
    prompt: 'Time skip: {input}. Open with two or three short sentences on what happened in between (routine only; no big events, no decisions for my character), then open the new scene and stop at the first decision point. Update the date and time in STATUS.' },
  { name: 'cut', kind: 'story', hint: 'place, moment or point of view', desc: 'Cut to a new scene, e.g. /cut Cedric\'s quarters that night.', needs: true,
    prompt: 'Scene cut: {input}. Open the new scene there with a short establishing line. If my character is not there, write it as a brief cutaway that reveals something, then return to my character. Never invent my character\'s words or decisions.' },
  { name: 'improvise', kind: 'story', hint: 'what your character does or says', desc: 'You give the idea; the narrator writes your turn and carries on.', needs: true,
    prompt: 'Write my character\'s turn from this idea, in my character\'s own voice and in second person, keeping to what the idea says (no extra decisions): {input}. Then continue the scene to the next decision point.' },
  { name: 'recap', kind: 'ooc', hint: '', desc: 'A short summary of the story so far.', needs: false,
    prompt: 'Give me a short recap of the story so far: 5 to 8 bullet points, oldest first, then one line on what is pending right now. Plain language, no new events.{input}' }
];
const CMDS = { mine: null };
async function myCommands() { if (!CMDS.mine) CMDS.mine = (await Store.get('cmds').catch(() => null)) || []; return CMDS.mine; }
async function allCommands() { return [...BUILTIN_CMDS.map((c) => ({ ...c, builtin: true })), ...(await myCommands())]; }
const cmdName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);

/* "/name rest" -> {c, arg}; unknown names are sent as normal text */
async function parseCommand(t) {
  const m = /^\s*\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i.exec(t || '');
  if (!m) return null;
  const c = (await allCommands()).find((x) => x.name === m[1].toLowerCase());
  return c ? { c, arg: (m[2] || '').trim() } : null;
}
function fillCmd(c, arg) {
  const p = String(c.prompt || '');
  if (p.includes('{input}')) return p.replace(/\{input\}/g, c.kind === 'ooc' && arg ? '\n' + arg : arg);
  return arg ? p + '\n' + arg : p;
}
async function runCommand(c, arg) {
  if (P.busy) return toast('Wait for the reply to finish.');
  if (c.needs && !arg) { $('#say').value = '/' + c.name + ' '; $('#say').focus(); paintCmdList(); return toast(`Add ${c.hint || 'some detail'} after /${c.name}`); }
  const label = ('/' + c.name + (arg ? ' ' + arg : '')).slice(0, 120);
  if (c.kind === 'ooc') return askOOC(fillCmd(c, arg), label);
  const l = P.msgs[P.msgs.length - 1];
  if (l && l.role === 'narrator' && l.partial) return toast('Keep or retry the cut-off reply first.');
  snapshot(label);
  if (c.cont && !arg) return narrate(true);   // plain continue, same as sending an empty box
  P.dir = fillCmd(c, arg); P.dirLabel = label;
  return narrate(true);
}

/* suggestions above the box while typing "/…" */
async function paintCmdList() {
  const box = $('#cmdList'), say = $('#say'); if (!box || !say) return;
  const m = /^\/([a-z0-9_-]*)$/i.exec(say.value.trim());
  const chips = $('#chips');
  if (!m || say.value.includes(' ')) { box.hidden = true; box.innerHTML = ''; if (chips) chips.hidden = false; return; }
  const list = (await allCommands()).filter((c) => c.name.startsWith(m[1].toLowerCase()));
  box.hidden = !list.length; if (chips) chips.hidden = !!list.length;
  box.innerHTML = list.map((c) => `<button class="cmdi" data-cmd="${esc(c.name)}"><b>/${esc(c.name)}</b>${c.hint ? ` <span class="faint">‹${esc(c.hint)}›</span>` : ''}<span class="cdesc">${esc(c.desc || '')}</span></button>`).join('');
}
async function pickCommand(name) {
  const c = (await allCommands()).find((x) => x.name === name); if (!c) return;
  const say = $('#say');
  if (!c.needs) { say.value = ''; P.p.draft = ''; paintCmdList(); return runCommand(c, ''); }
  say.value = '/' + c.name + ' '; P.p.draft = say.value; say.focus(); paintCmdList(); sendLook();
}
async function openCommandSheet() {
  const body = async () => {
    const all = await allCommands();
    const row = (c) => `<button class="cmdi" data-cmd="${esc(c.name)}"><b>/${esc(c.name)}</b>${c.hint ? ` <span class="faint">‹${esc(c.hint)}›</span>` : ''}${c.kind === 'ooc' ? ' <span class="pill s">OOC</span>' : ''}<span class="cdesc">${esc(c.desc || '')}</span></button>`;
    const mine = all.filter((c) => !c.builtin);
    return `<div class="cmdlist open">${all.filter((c) => c.builtin).map(row).join('')}</div>
      <h4 class="sect">Your commands</h4>
      ${mine.length ? `<div class="cmdlist open">${mine.map(row).join('')}</div>` : '<p class="muted small">None yet. Make one once and use it in every story, like /relations or /admirer.</p>'}
      <button class="btn ghost sm" data-mc="manage" style="margin-top:10px">${ICON.edit} Manage your commands</button>`;
  };
  const w = sheetModal('Commands', await body(), null);
  $('.mbody', w).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cmd]'); if (b) { w.remove(); return pickCommand(b.dataset.cmd); }
    if (e.target.closest('[data-mc="manage"]')) { w.remove(); openMyCommands(); }
  });
}
/* the player's own commands: name, one-line description, kind, instruction ({input} = text after the name) */
async function openMyCommands() {
  const list = await myCommands();
  const body = () => `${list.length ? `<div class="list">${list.map((c, i) => `<div class="item"><b>/${esc(c.name)}</b> <span class="pill s">${c.kind === 'ooc' ? 'OOC answer' : 'Story reply'}</span>
      <div class="faint small">${esc(c.desc || '')}</div><div class="pre small" style="margin-top:6px">${esc(c.prompt)}</div>
      <div class="row end" style="margin-top:8px"><button class="btn ghost sm" data-k="edit" data-i="${i}">Edit</button><button class="btn ghost sm" data-k="rm" data-i="${i}">Delete</button></div></div>`).join('')}</div>`
    : '<p class="muted">No commands yet.</p>'}
    <button class="btn primary sm" data-k="add" style="margin-top:12px">${ICON.plus} New command</button>
    <p class="faint small" style="margin-top:10px">Write the instruction the narrator gets. Put {input} where the text you type after the command should go.</p>`;
  const w = sheetModal('Your commands', body(), null);
  const mb = $('.mbody', w);
  mb.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const i = +b.dataset.i;
    if (b.dataset.k === 'rm') { if (!(await confirmDlg(`Delete /${list[i].name}?`, '', 'Delete', true))) return; list.splice(i, 1); }
    if (b.dataset.k === 'add' || b.dataset.k === 'edit') { const c = await editCommandDlg(b.dataset.k === 'edit' ? list[i] : null, list); if (!c) return; if (b.dataset.k === 'edit') list[i] = c; else list.push(c); }
    await Store.put('cmds', list); mb.innerHTML = body();
  });
}
function editCommandDlg(c, list) {
  return new Promise((resolve) => {
    const v = c || { name: '', desc: '', kind: 'story', prompt: '' };
    const w = document.createElement('div'); w.className = 'modal';
    w.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true"><h3>${c ? 'Edit command' : 'New command'}</h3>
      <label class="fl">Name<input id="cn" value="${esc(v.name)}" placeholder="relations" autocapitalize="off"></label>
      <label class="fl">What it does (one line)<input id="cd" value="${esc(v.desc || '')}" placeholder="Who feels what about me right now"></label>
      <label class="fl">Type<select id="ck"><option value="story"${v.kind !== 'ooc' ? ' selected' : ''}>Story reply (continues the story)</option><option value="ooc"${v.kind === 'ooc' ? ' selected' : ''}>OOC answer (outside the story)</option></select></label>
      <label class="fl">Instruction for the narrator<textarea id="cp" rows="5" placeholder="List every character who has feelings about me, with one line each on how they feel and why. {input}">${esc(v.prompt)}</textarea></label>
      <p class="err small" id="ce" hidden></p>
      <div class="row end"><button class="btn ghost" data-x="0">Cancel</button><button class="btn primary" data-x="1">Save</button></div></div>`;
    document.body.appendChild(w);
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]'); if (!b && e.target !== w) return;
      if (!b || b.dataset.x === '0') { w.remove(); return resolve(null); }
      const name = cmdName($('#cn', w).value), prompt = $('#cp', w).value.trim();
      const bad = !name ? 'Give it a name (letters and numbers).' : BUILTIN_CMDS.some((x) => x.name === name) || /^ooc$/.test(name) ? `/${name} is built in. Pick another name.` : list.some((x) => x.name === name && x !== c) ? `You already have /${name}.` : !prompt ? 'Write the instruction.' : '';
      if (bad) { const er = $('#ce', w); er.textContent = bad; er.hidden = false; return; }
      w.remove();
      resolve({ id: c?.id || uid('k'), name, desc: $('#cd', w).value.trim(), kind: $('#ck', w).value, prompt, needs: false, hint: prompt.includes('{input}') ? 'optional details' : '' });
    });
  });
}

/* ---------- Goals ---------- */
const openGoals = (p) => (p?.goals || []).filter((g) => !g.done);
function goalsText(p) { return openGoals(p).map((g) => '- ' + g.text).join('\n'); }
function goalKey(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim(); }
/* used by the archivist: add new goals, tick finished ones; returns how many changed */
function applyGoalChanges(p, add, done) {
  p.goals = p.goals || [];
  let n = 0;
  for (const t of arrU(done)) {
    const k = goalKey(t); if (!k) continue;
    const g = openGoals(p).find((x) => goalKey(x.text) === k || goalKey(x.text).includes(k) || k.includes(goalKey(x.text)));
    if (g) { g.done = true; g.doneAt = Date.now(); g.doneDay = p.status?.date || ''; n++; (wikiOf(p).log = wikiOf(p).log || []).push({ day: p.status?.date || '', text: 'Goal reached: ' + g.text }); }
  }
  for (const t of arrU(add)) {
    const text = String(t || '').trim().slice(0, 160); if (!text) continue;
    if (p.goals.some((x) => goalKey(x.text) === goalKey(text))) continue;
    if (openGoals(p).length >= 12) break;
    p.goals.push({ id: uid('g'), text, done: false, src: 'story', at: Date.now(), day: p.status?.date || '' }); n++;
  }
  return n;
}
function openGoals_() {
  const p = P.p; p.goals = p.goals || [];
  const who = persona()?.name || 'You';
  const body = () => {
    const open = p.goals.filter((g) => !g.done), done = p.goals.filter((g) => g.done);
    const row = (g) => `<div class="goal${g.done ? ' done' : ''}"><button class="gchk" data-g="tick" data-id="${esc(g.id)}" aria-label="${g.done ? 'Mark not done' : 'Mark done'}">${g.done ? '✓' : ''}</button>
      <div class="grow"><div class="gtext">${esc(g.text)}</div><div class="faint small">${g.src === 'story' ? 'Suggested by the story' : 'Added by you'}${g.day ? ' · ' + esc(g.day) : ''}${g.done && g.doneDay ? ' · done ' + esc(g.doneDay) : ''}</div></div>
      <button class="icon-btn sm" data-g="edit" data-id="${esc(g.id)}" aria-label="Edit">${ICON.edit}</button><button class="icon-btn sm" data-g="rm" data-id="${esc(g.id)}" aria-label="Remove">✕</button></div>`;
    return `<p class="muted small">What ${esc(who)} is working toward. The narrator sees the open ones and moves them forward when a scene allows; the archivist adds goals the story sets up and ticks off finished ones.</p>
      ${open.length ? open.map(row).join('') : '<p class="muted">No open goals.</p>'}
      <button class="btn ghost sm" data-g="add" style="margin-top:10px">${ICON.plus} Add a goal</button>
      ${done.length ? `<details style="margin-top:14px"><summary class="faint">Done (${done.length})</summary>${done.map(row).join('')}</details>` : ''}`;
  };
  const w = sheetModal('Goals', body(), null);
  const mb = $('.mbody', w);
  mb.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const g = p.goals.find((x) => x.id === b.dataset.id);
    if (b.dataset.g === 'add') { const v = await promptDlg('Add a goal', '', false, 'For example: Win the Freshman Placement Sparring'); if (!v || !v.trim()) return; snapshot('goal'); p.goals.push({ id: uid('g'), text: v.trim().slice(0, 160), done: false, src: 'you', at: Date.now(), day: p.status?.date || '' }); }
    if (b.dataset.g === 'tick' && g) { snapshot('goal'); g.done = !g.done; g.doneAt = g.done ? Date.now() : null; g.doneDay = g.done ? (p.status?.date || '') : ''; }
    if (b.dataset.g === 'edit' && g) { const v = await promptDlg('Edit goal', g.text); if (v == null || !v.trim()) return; snapshot('goal'); g.text = v.trim().slice(0, 160); }
    if (b.dataset.g === 'rm' && g) { snapshot('goal'); p.goals = p.goals.filter((x) => x !== g); }
    await PlayStore.saveMeta(); mb.innerHTML = body();
  });
}
