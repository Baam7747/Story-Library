'use strict';
/* ==========================================================================
   Story notes: collect what a new story needs, send it to Claude, pick up the finished story.
   - each project is one record ('sb-<id>'), listed in 'sb-index'; both travel with the cloud save
   - "Send to Claude" writes notes/<id>/notes.json (and pictures) into the private save repository
   - Claude puts the finished story in built/<name>.json there; the app offers it on the next open
   How Claude works with these files: CLAUDE.md
   ========================================================================== */
const ASK = '(Out of character: please pause the story and answer as the narrator. Only tell me what a player can know. If something has not been established, say "not established" instead of making it up.)\n\n';
/* how: where to get it · need: what a complete answer covers · ask: the question to paste into OOC · more: deeper follow-ups · must: Claude can't build well without it */
const NOTE_PARTS = [
  { id: 'guide', group: '1. Copy from the web', title: 'Guide site text', must: true, how: 'Open the story\'s guide site. Select all the text on each page, copy it and paste it here, one page after another. No guide site? Skip this and ask every question below.', need: ['World and rules pages', 'Every character page', 'Stats, items and events pages'] },
  { id: 'page', group: '1. Copy from the web', title: 'OOC story page', must: true, how: 'Open the story\'s page on OOC, before you start playing, and copy what it shows.', need: ['Description and tags', 'Character list', 'Stats and what they start at'] },
  { id: 'opening', group: '1. Copy from the web', title: 'Opening scene', must: true, how: 'Copy the story\'s first message on OOC, so the new version can start the same way.', need: ['The whole first message', 'The choices under it, if any'] },
  { id: 'world', group: '2. The world', title: 'World and history', must: true, need: ['Era and technology', 'Countries and who rules them', 'Key history', 'Everyday life'],
    ask: 'Describe this world for someone new to it: the era and technology, the main countries or regions, who rules them, the important history, and what everyday life is like. Use short headed sections.',
    more: ['Which facts about this world does everyone living in it know, but a newcomer would get wrong?', 'What are the customs, festivals, food, clothing, titles and forms of address here?'] },
  { id: 'rules', group: '2. The world', title: 'Powers and rules', must: true, need: ['Types of power', 'Ranks in order', 'How people get stronger', 'Costs and limits', 'Laws'],
    ask: 'Explain how magic, abilities or powers work here: the types, the ranks or levels in order, how someone gets stronger, the costs and limits, and what is impossible. Add any laws my character has to follow.',
    more: ['Walk me through how a fight works here: what decides who wins, how injuries and exhaustion work, and how strong each rank is compared with the next.', 'List the named skills, spells, weapons and creatures that have appeared, with what each one does.'] },
  { id: 'factions', group: '2. The world', title: 'Groups and conflicts', need: ['Each group\'s leader, goal and strength', 'Allies and enemies', 'Conflicts building up'],
    ask: 'List the important groups, houses, armies, schools or organizations. For each: its leader, its goal, its strength, and who it is allied with or against. Then list the conflicts that are building up right now.',
    more: ['If the biggest conflict broke out tomorrow, who would be on each side, where would the fighting start, and what would each side want?'] },
  { id: 'places', group: '2. The world', title: 'Places', need: ['Name and location', 'What it looks and feels like', 'Who is there'],
    ask: 'List the places that matter in this story. For each: its name, where it is, what it looks and feels like, who is usually there, and what tends to happen there.',
    more: ['Which places are close to each other, and how long does it take to travel between the main ones?'] },
  { id: 'cast', group: '3. The characters', title: 'Full cast list', must: true, need: ['Every named character', 'Full name, age and role', 'Link to your character'],
    ask: 'List every named character so far, main and minor. One line each: full name, age, role, and how they are connected to my character.',
    more: ['Did you leave anyone out? Add any teachers, family members, rivals, servants, soldiers or shopkeepers who have a name.'], after: 'Next, add each main character with the button below. Every one gets their own questions.' },
  { id: 'bonds', group: '3. The characters', title: 'How they feel about each other', need: ['Friendships and rivalries', 'Family ties', 'Debts and grudges'],
    ask: 'Leaving my character aside, how do the main characters feel about each other? Cover friendships, rivalries, family ties, debts and grudges that people around them would know about.' },
  { id: 'stats', group: '4. Stats and money', title: 'Stats, levels and money', must: true, need: ['Every stat with its range', 'Your value now', 'What raises or lowers it', 'What each stage means', 'Currency and prices'],
    ask: 'List every stat, level, relationship score and currency this story tracks. For each: its name, its lowest and highest value, my current value, what raises or lowers it, and what each stage means.',
    more: ['How much do everyday things cost here, such as a meal, a room, a weapon and a month\'s wages?', 'List everything on my character\'s sheet right now: stats, skills with what they do, items with how many, and money.'] },
  { id: 'timeline', group: '5. Your playthrough', title: 'What has happened so far', run: true, need: ['Dates in order', 'Who was there', 'What changed', 'Events coming up'],
    ask: 'Give me a timeline of this story so far, in order: the date or day, where it happened, who was there and what changed. Then list upcoming events that my character already knows about, with their dates.',
    more: ['What did you leave out of that timeline? Add smaller moments that a character would still remember, such as promises, gifts, meals and inside jokes.'] },
  { id: 'now', group: '5. Your playthrough', title: 'The current moment', run: true, need: ['Date, time and place', 'Who is present', 'What you carry', 'Open promises and plans'],
    ask: 'Describe exactly where things stand now: the date, time and place, who is present, what everyone is wearing and doing, what my character is carrying, and which promises or plans are still open.' },
  { id: 'style', group: '6. The writing', title: 'Replies you love', must: true, how: 'Scroll through your OOC chat and copy two or three whole replies whose writing you like best. They show the voice to aim for, so pick different kinds: one talky, one action, one quiet.', need: ['2-3 complete replies', 'Different moods'] },
  { id: 'me', group: '7. Your choices', title: 'Your character', must: true, how: 'Describe who you play.', need: ['Name, age and looks', 'Background', 'Abilities', 'Anything the narrator must respect'] },
  { id: 'wishes', group: '7. Your choices', title: 'What you want changed', how: 'Say how your version should differ from OOC\'s. For example: more action and war, fewer mysteries, faster time skips.', need: ['More of', 'Less of', 'Start fresh, or continue your playthrough'] }
];
const CHAR_NEED = ['Looks and usual clothes', 'Personality and goals', 'Example lines', 'How they treat you'];
const askChar = (name) => `${ASK}Tell me about ${name}: age, height, build, hair, eyes and usual clothes; personality, habits, likes and dislikes; background; goals and fears they have shown; and abilities.`;
const charMore = (name) => [
  `How does ${name} talk? Describe their tone, favorite words, and what they call my character and others. Then write six short example lines: calm, teasing, angry, embarrassed, worried and in a fight.`,
  `How does ${name} see my character right now? Cover how close they are, what they remember us doing together, what has changed between them, and what they would do if my character were in danger.`];
/* for when an answer isn't good enough; work for every question */
const FIXES = [
  ['It got cut off', 'Continue your last answer from exactly where it stopped. Do not repeat anything.'],
  ['It was too vague', 'That was too general. Answer again with names, numbers, dates and specific examples for every point.'],
  ['It might be made up', 'Go through your last answer and mark each point as either shown in the story so far, part of the setting, or your own guess.'],
  ['It kept playing the story', 'Stop the scene. Do not write narration or dialogue, and do not move time forward. Answer my last question as a plain list.']
];

const Builder = (() => {
  let cur = null, timer = null, openPart = '';
  const list = async () => (await Store.get('sb-index').catch(() => null)) || [];
  const answered = (n) => NOTE_PARTS.filter((p) => (n.ans[p.id] || '').trim()).length + n.chars.filter((c) => (c.text || '').trim()).length;
  const total = (n) => NOTE_PARTS.length + n.chars.length;
  async function write(n) {
    n.updated = Date.now(); await Store.put('sb-' + n.id, n);
    const ix = await list(), card = { id: n.id, title: n.title, done: answered(n), of: total(n), sent: n.sent || 0, updated: n.updated }, i = ix.findIndex((x) => x.id === n.id);
    if (i < 0) ix.unshift(card); else ix[i] = card;
    await Store.put('sb-index', ix);
    if (typeof Cloud !== 'undefined') Cloud.soon(15000);
  }
  function later() { clearTimeout(timer); timer = setTimeout(flush, 700); }
  async function flush() { if (!timer) return; clearTimeout(timer); timer = null; if (cur) { try { await write(cur); const t = $('#sbState'); if (t) t.textContent = 'Saved'; } catch (e) { Diag.error('notes', e); toast('Could not save your notes: ' + e.message); } } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  /* ---------- the list ---------- */
  async function render() {
    topbar('Story notes', () => go('library'));
    const ix = await list(); if (route !== 'notes') return;
    view().innerHTML = `<p class="muted" style="margin-top:0">Collect everything about a story here, then send it to Claude to be built. Copy each question into OOC, and paste the answer back.</p>
      <div id="builtBox"></div>
      <button class="btn primary block" id="sbNew">${ICON.plus} Start a new story</button>
      ${ix.length ? `<div class="list" style="margin-top:16px">${ix.map((x) => `<button class="prow" data-sb="${esc(x.id)}"><div class="grow"><b>${esc(x.title)}</b><div class="muted">${x.done} of ${x.of} filled in${x.sent ? ' · sent ' + esc(fmtDate(x.sent)) : ' · not sent yet'}</div></div>${ICON.edit}</button>`).join('')}</div>
      ${ix.some((x) => x.sent) ? '<button class="btn ghost block" id="sbCheck" style="margin-top:14px">Check for finished stories</button>' : ''}` : ''}`;
    $('#sbNew').onclick = async () => {
      const t = await dialog({ title: 'New story', body: 'What is it called?', input: '', ok: 'Start' }); if (!t || !t.trim()) return;
      cur = { id: slug(t).slice(0, 40) + '-' + Math.random().toString(36).slice(2, 6), title: t.trim(), created: Date.now(), ans: {}, chars: [], extra: '', pics: [] };
      await write(cur); openPart = 'howto'; goTo('note');
    };
    $$('[data-sb]').forEach((b) => { b.onclick = async () => { cur = await Store.get('sb-' + b.dataset.sb); if (!cur) return toast('Those notes could not be opened.'); openPart = ''; goTo('note'); }; });
    if ($('#sbCheck')) $('#sbCheck').onclick = async (e) => { e.target.disabled = true; try { const n = await check(true); if (!n) toast('Nothing new from Claude yet.'); } catch (x) { toast(x.message, 6000); } e.target.disabled = false; };
    paintBuilt();
  }

  /* ---------- one story's notes ---------- */
  /* p: {how, need, ask, more, must, after}; every question has its own Copy button */
  const askBox = (key, i, text) => `<div class="sbask">${esc(text)}</div><button class="btn sm ${i < 0 ? 'primary' : 'ghost'}" data-copy="${esc(key)}" data-n="${i}">${ICON.copy} Copy ${i < 0 ? 'question' : 'follow-up'}</button>`;
  function part(key, title, val, p, extra = '') {
    const on = !!(val || '').trim();
    return `<details class="card sbp" data-part="${esc(key)}"${openPart === key ? ' open' : ''}><summary class="row"><span class="sbdot${on ? ' on' : ''}" aria-hidden="true"></span><b class="grow">${esc(title)}</b><span class="faint small sbn">${on ? 'Filled in' : p.must ? 'Needed' : 'Optional'}</span></summary>
      ${p.how ? `<p class="small" style="margin-top:0">${esc(p.how)}</p>` : ''}
      ${p.need ? `<p class="muted small" style="margin-top:0"><b>What Claude needs:</b> ${esc(p.need.join(' · '))}</p>` : ''}
      ${p.run ? '<p class="muted small">Ask this in your own playthrough, not a new one.</p>' : ''}
      ${p.ask ? askBox(key, -1, p.ask) : ''}
      <textarea rows="6" data-ans="${esc(key)}" data-must="${p.must ? 1 : ''}" aria-label="${esc(title)}" placeholder="${p.ask ? 'Paste OOC\'s answer here. Add follow-up answers underneath.' : 'Paste or type here'}">${esc(val || '')}</textarea>
      ${(p.more || []).length ? `<p class="small" style="margin:12px 0 8px"><b>Then ask:</b></p>${p.more.map((m, i) => `<div style="margin-bottom:14px">${askBox(key, i, m)}</div>`).join('')}` : ''}
      ${p.after ? `<p class="small">${esc(p.after)}</p>` : ''}${extra}</details>`;
  }
  const partOf = (n, key) => { const c = n.chars.find((x) => 'c:' + x.id === key); if (c) return { must: false, need: CHAR_NEED, ask: askChar(c.name).slice(ASK.length), more: charMore(c.name) }; return NOTE_PARTS.find((x) => x.id === key); };
  const howTo = () => `<details class="card sbp" data-part="howto"${openPart === 'howto' ? ' open' : ''}><summary class="row"><b class="grow">How to do this</b><span class="faint small">Read first</span></summary>
    <ol class="small" style="padding-left:20px;display:grid;gap:8px;margin-top:0">
      <li><b>Copy from the web first</b> (part 1). It's the most reliable source, and it shows you what's left to ask.</li>
      <li><b>Open the story on OOC.</b> For the world and characters, a separate new playthrough keeps these questions out of your real one. For part 5, use your real playthrough.</li>
      <li><b>Tap Copy question here, then paste it into OOC</b> as a normal message. Ask one question at a time. Two at once gets shorter answers.</li>
      <li><b>Copy OOC's whole answer</b> and paste it into the same box here. Don't tidy it up.</li>
      <li><b>Check it against "What Claude needs".</b> If something is missing, use the follow-ups in that part, or a fix below.</li>
      <li><b>Add each main character</b> in part 3. Each gets three questions.</li>
      <li><b>Finish the parts marked Needed</b>, then tap Send to Claude at the bottom.</li>
    </ol>
    <p class="small"><b>If an answer isn't good enough,</b> send OOC one of these:</p>
    ${FIXES.map(([w, t], i) => `<div class="row" style="margin-bottom:8px"><span class="grow small"><b>${esc(w)}</b><br><span class="muted">${esc(t)}</span></span><button class="btn sm ghost" data-fix="${i}" aria-label="Copy: ${esc(w)}">${ICON.copy}</button></div>`).join('')}
    <p class="faint small">Each question is a normal OOC message, so it uses OOC credits the same way. OOC can guess, so where it disagrees with the guide site, Claude goes with the guide.</p></details>`;
  const left = (n) => NOTE_PARTS.filter((p) => p.must && !(n.ans[p.id] || '').trim());
  const leftTxt = (n) => { const l = left(n).length; return l ? `${l} needed part${l === 1 ? '' : 's'} left` : 'Everything needed is filled in'; };
  function renderNote() {
    const n = cur; if (!n) return go('notes');
    topbar(n.title, async () => { await flush(); goTo('notes'); });
    let group = '';
    const parts = NOTE_PARTS.map((p) => {
      const h = p.group !== group ? `<div class="sec-h" style="margin-top:22px">${esc(p.group)}</div>` : ''; group = p.group;
      const own = p.id !== 'cast' ? '' : n.chars.map((c) => part('c:' + c.id, c.name, c.text, partOf(n, 'c:' + c.id), `<div class="row end"><button class="btn ghost sm" data-rmchar="${esc(c.id)}">Remove</button></div>`)).join('')
        + `<button class="btn ghost block" data-addchar style="margin:10px 0">${ICON.plus} Add a character</button>`;
      return h + part(p.id, p.title, n.ans[p.id], p) + own;
    }).join('');
    view().innerHTML = `<div class="row"><p class="muted grow" style="margin:0"><b id="sbLeft">${leftTxt(n)}</b></p><span class="faint small" id="sbState">Saved</span></div>${howTo()}${parts}
      <div class="sec-h" style="margin-top:22px">Pictures</div>
      <div class="list">${n.pics.map((p, i) => `<div class="item"><div class="row"><img src="${esc(imgUrl(p.id))}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:12px"><input class="grow" data-pic="${i}" value="${esc(p.label)}" placeholder="Who or where, and the mood" aria-label="What this picture shows"><button class="xbtn" data-rmpic="${i}" aria-label="Remove picture">✕</button></div></div>`).join('')}</div>
      <button class="btn ghost block" data-addpic style="margin-top:10px">${ICON.image} Add a picture</button>
      <div class="sec-h" style="margin-top:22px">Anything else</div>
      <textarea rows="5" data-extra aria-label="Anything else" placeholder="Extra questions you asked, notes for Claude…">${esc(n.extra || '')}</textarea>
      <div style="margin:22px 0 8px"><button class="btn primary block" id="sbSend">${ICON.send} Send to Claude</button>
      <p class="faint small" id="sbOut">${n.sent ? 'Last sent ' + esc(new Date(n.sent).toLocaleString()) + '.' : 'Saves these notes in your private save repository.'} Then open a chat with Claude and say: build my new story.</p>
      <button class="btn ghost block" id="sbDel">${ICON.trash} Delete these notes</button></div>`;
    const v = view();
    v.oninput = (e) => {
      const t = e.target, k = t.dataset.ans;
      if (k) { if (k.startsWith('c:')) { const c = n.chars.find((x) => 'c:' + x.id === k); if (c) c.text = t.value; } else n.ans[k] = t.value; const d = t.closest('.sbp'), on = !!t.value.trim(); $('.sbdot', d).classList.toggle('on', on); $('.sbn', d).textContent = on ? 'Filled in' : t.dataset.must ? 'Needed' : 'Optional'; $('#sbLeft').textContent = leftTxt(n); }
      else if (t.dataset.pic !== undefined) n.pics[+t.dataset.pic].label = t.value; else if (t.dataset.extra !== undefined) n.extra = t.value; else return;
      $('#sbState').textContent = 'Saving…'; later();
    };
    v.onclick = async (e) => {
      const q = (a) => e.target.closest(`[${a}]`); let b;
      if ((b = q('data-copy'))) { const p = partOf(n, b.dataset.copy), i = +b.dataset.n; return copyText(ASK + (i < 0 ? p.ask : p.more[i])); }
      if ((b = q('data-fix'))) return copyText('(Out of character: ' + FIXES[+b.dataset.fix][1] + ')');
      if (q('data-addchar')) {
        const t = await dialog({ title: 'Add characters', body: 'One name, or several separated by commas.', input: '', ok: 'Add' }); if (!t) return;
        const add = t.split(/[,\n]/).map((x) => x.trim()).filter((x) => x && !n.chars.some((c) => c.name.toLowerCase() === x.toLowerCase())).map((name) => ({ id: uid('c'), name, text: '' }));
        if (!add.length) return; n.chars.push(...add); openPart = 'c:' + add[0].id;
      } else if ((b = q('data-rmchar'))) { const c = n.chars.find((x) => x.id === b.dataset.rmchar); if (!(await confirmDlg(`Remove ${c.name}?`, 'What you pasted for this character is deleted too.', 'Remove', true))) return; n.chars = n.chars.filter((x) => x !== c); }
      else if (q('data-addpic')) { const f = await pickFile(); if (!f) return; try { toast('Adding…', 6000); n.pics.push({ id: await uploadImage(f, 1200), label: '' }); } catch (x) { Diag.error('notes.pic', x); return toast(x.message); } }
      else if ((b = q('data-rmpic'))) n.pics.splice(+b.dataset.rmpic, 1);
      else return;
      const y = window.scrollY; await write(n); if (route === 'note') { renderNote(); window.scrollTo(0, y); }
    };
    $$('.sbp', v).forEach((d) => { d.ontoggle = () => { if (d.open) openPart = d.dataset.part; }; });
    $('#sbSend').onclick = send;
    $('#sbDel').onclick = async () => {
      if (!(await confirmDlg('Delete these notes?', 'This removes them from the app' + (n.sent ? ' and from your save repository' : '') + '. A story already built from them stays.', 'Delete', true))) return;
      clearTimeout(timer); timer = null;
      try { if (n.sent) await Cloud.putFiles(async (h) => Object.keys(h.files).filter((p) => p.startsWith(`notes/${n.id}/`)).map((path) => ({ path, sha: null })), `Notes: delete ${n.title}`); }
      catch (x) { return toast('Could not delete the sent copy, so nothing was deleted: ' + x.message, 7000); }
      await Store.del('sb-' + n.id); await Store.put('sb-index', (await list()).filter((x) => x.id !== n.id)); cur = null; goTo('notes');
    };
  }
  /* what Claude reads: every question next to its answer */
  function pack(n) {
    return { kind: 'story-notes', v: 1, id: n.id, title: n.title, sentAt: Date.now(), appVersion: APP_VERSION,
      parts: NOTE_PARTS.map((p) => ({ id: p.id, title: p.title, asked: [p.ask, ...(p.more || [])].filter(Boolean), needs: p.need || [], answer: (n.ans[p.id] || '').trim() })),
      characters: n.chars.map((c) => ({ name: c.name, answer: (c.text || '').trim() })), extra: n.extra || '',
      pictures: n.pics.map((p) => ({ assetId: p.id, label: p.label, file: `notes/${n.id}/pics/${p.id}` })) };
  }
  async function send() {
    const n = cur, b = $('#sbSend'), out = $('#sbOut'); await flush();
    if (!answered(n) && !(n.extra || '').trim()) return toast('Fill in at least one part first.');
    const gaps = left(n);
    if (gaps.length && !(await confirmDlg('Send it with gaps?', 'Still empty: ' + gaps.map((p) => p.title).join(', ') + '. Claude will have to ask you or work around them.', 'Send anyway'))) return;
    b.disabled = true;
    try {
      await Cloud.putFiles(async (h, up) => {
        const dir = `notes/${n.id}/`, want = new Set([dir + 'notes.json']), files = [{ path: dir + 'notes.json', content: JSON.stringify(pack(n), null, 1) }];
        for (const p of n.pics) {
          const path = dir + 'pics/' + p.id; want.add(path); if (h.files[path]) continue;
          const bl = await PLATFORM.blobGet(p.id); if (bl) { out.textContent = 'Uploading pictures…'; files.push({ path, sha: await up(bl) }); }
        }
        for (const p of Object.keys(h.files)) if (p.startsWith(dir) && !want.has(p)) files.push({ path: p, sha: null });
        out.textContent = 'Sending…'; return files;
      }, `Notes: ${n.title}`);
      n.sent = Date.now(); await write(n);
      if ($('#sbOut')) $('#sbOut').textContent = 'Sent. Now open a chat with Claude and say: build my new story.';
      toast('Sent to Claude\'s folder');
    } catch (x) { Diag.error('notes.send', x); if ($('#sbOut')) $('#sbOut').textContent = 'Not sent: ' + x.message; }
    b.disabled = false;
  }

  /* ---------- finished stories ---------- */
  let ready = [];   // [{path, sha, obj}]
  async function check(force) {
    if (!force && !(await list()).some((x) => x.sent)) return 0;   // nothing was ever sent: no need to look
    const seen = (await Store.get('sb-seen').catch(() => null)) || [];
    const got = await Cloud.readFiles((p, sha) => /^built\/[^/]+\.json$/.test(p) && !seen.includes(sha));
    ready = got.map((g) => ({ ...g, obj: safeJson(g.text) })).filter((g) => g.obj && g.obj.kind === 'story' && g.obj.story);
    paintBuilt(); return ready.length;
  }
  function paintBuilt() {
    const box = $('#builtBox'); if (!box) return;
    box.innerHTML = ready.map((g, i) => `<div class="cut qitem"><span><b>Claude finished a story</b> · ${esc(g.obj.story.title)}<br>${esc(g.obj.summary || '')}</span><button class="btn sm ghost" data-bno="${i}">Dismiss</button><button class="btn sm primary" data-byes="${i}">Add it</button></div>`).join('');
    box.onclick = async (e) => {
      const y = e.target.closest('[data-byes]'), x = e.target.closest('[data-bno]'); if (!y && !x) return; e.stopPropagation();
      const g = ready[+(y ? y.dataset.byes : x.dataset.bno)]; if (!g) return;
      if (x && !(await confirmDlg('Dismiss this story?', 'It won\'t be offered again unless Claude sends a new version.', 'Dismiss'))) return;
      if (y && !(await importStoryFile(new File([JSON.stringify(g.obj)], 'story.json')))) return;
      const seen = (await Store.get('sb-seen').catch(() => null)) || []; await Store.put('sb-seen', [...seen, g.sha].slice(-200));
      ready = ready.filter((r) => r !== g); if (y) go('library'); else paintBuilt();
    };
  }
  return { render, renderNote, check, paintBuilt, flush, pack };
})();
