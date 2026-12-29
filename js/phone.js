'use strict';
/* =========================================================
   Messages: a phone (or a magical one) inside the story
   - off until p.phone.on is set (Playthrough settings, or a {op:'phone'} card)
   - each text to someone is one small request that answers as that character; nobody else sees it
   - agreed meetups are kept by the app (plans), so the narrator can't forget them
   - the narrator reads new texts and open meetups with the next message, and can have people text first (📱 Name: …)
   p.phone = {on, name, about, open, who: {castId: {n, src}}, chats: {castId: {msgs, unread, pending}}, plans: [...]}
     msgs: {f: 'me'|'them'|'note', t, n, day, time, at, src}   n = how many story messages existed at that moment
     plans: {id, who, day, date, time, place, what, state: 'open'|'done'|'missed'|'off', n, endN}
   ========================================================= */
const Phone = { w: null, cid: '', view: 'list', wait: new Set() };
const PHONE_KEEP = 400, PHONE_NAME = 'Messages';

function phoneOf(p) {
  const h = p.phone = p.phone && typeof p.phone === 'object' ? p.phone : {};
  h.who = h.who || {}; h.chats = h.chats || {}; h.plans = Array.isArray(h.plans) ? h.plans : [];
  return h;
}
const phoneOn = (p) => !!(p && p.phone && p.phone.on);
const phoneName = (p) => (p.phone?.name || '').trim() || PHONE_NAME;
function chatOf(p, cid) { const h = phoneOf(p), c = h.chats[cid] = h.chats[cid] || {}; c.msgs = Array.isArray(c.msgs) ? c.msgs : []; c.unread = c.unread || 0; return c; }
const castById = (id) => P.story?.cast.find((c) => c.id === id) || null;
const firstName = (c) => (c.short || c.name.split(' ')[0]);
function phoneContacts(p) { const h = phoneOf(p); return P.story.cast.filter((c) => h.who[c.id] || (h.open && hasMet(p, c))); }
const phoneUnread = (p) => Object.values(p.phone?.chats || {}).reduce((a, c) => a + (c.unread || 0), 0);

/* ---------- the story's clock ---------- */
function timeMin(t) {
  const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*([ap]\.?m)?/i) || String(t || '').match(/\b(\d{1,2})()\s*([ap]\.?m)/i); if (!m) return null;
  let h = Number(m[1]); const ap = (m[3] || '').toLowerCase()[0];
  if (ap) h = h % 12 + (ap === 'p' ? 12 : 0);
  return h > 24 ? null : h * 60 + Number(m[2] || 0);
}
function dayNum(date) {
  const m = String(date || '').match(/D\s*\+\s*(\d+)/i); if (m) return Number(m[1]);
  const d = new Date(String(date || '')); return isNaN(d) ? null : Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}
function clockOf(st) { const day = dayNum(st?.date), min = timeMin(st?.time); return { day, min, abs: day != null && min != null ? day * 1440 + min : null }; }
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`);
function planWhen(p, x) { const now = clockOf(p.status); return [x.day != null && now.day != null ? inDays(x.day - now.day) : x.date || '', x.time].filter(Boolean).join(', '); }
const planLine = (p, x) => [planWhen(p, x), x.place].filter(Boolean).join(' · ');
function presentIds(st, text) {
  const out = new Set();
  for (const x of Array.isArray(st?.present) ? st.present : []) { const nm = typeof x === 'string' ? x : x.name, c = findChar(nm) || findChar(String(nm || '').split(' ')[0]); if (c) out.add(c.id); }
  if (text) for (const n of speakersIn(text)) { const c = findChar(n); if (c) out.add(c.id); }
  return out;
}

/* texts and plans that came from replies which were deleted or rewritten go with them. What he texted himself has some slack,
   so retrying a reply doesn't wipe a chat */
function phoneTrim(p, count = total(), strict = false) {
  if (!p.phone) return;
  const h = phoneOf(p), max = count + (strict ? 0 : 2);
  for (const [id, x] of Object.entries(h.who)) if (x?.src === 'story' && x.n > count) delete h.who[id];
  for (const c of Object.values(h.chats)) {
    const theirs = (l) => l.filter((m) => m.f === 'them').length, was = theirs(c.msgs || []);
    c.msgs = (c.msgs || []).filter((m) => !(m.n > (m.src === 'story' ? count : max)));
    c.unread = Math.max(0, (c.unread || 0) - (was - theirs(c.msgs)));
    if (c.pending && c.pending.n > max) delete c.pending;
  }
  h.plans = h.plans.filter((x) => !(x.n > max));
  for (const x of h.plans) if (x.endN > count && x.state !== 'off') { x.state = 'open'; delete x.endN; }
}
function phonePush(p, cid, m) {
  const c = chatOf(p, cid);
  c.msgs.push({ n: total(), day: p.status?.date || '', time: p.status?.time || '', at: Date.now(), ...m });
  if (c.msgs.length > PHONE_KEEP) c.msgs = c.msgs.slice(-PHONE_KEEP);
  if (m.f === 'them' && !(Phone.w && Phone.view === 'chat' && Phone.cid === cid)) c.unread++;
}

/* ---------- a text from the player: the character answers ---------- */
/* the recent scenes this character was in, word for word: all they know from the story besides their memories */
function witnessed(cid, cap = 5000) {
  const out = []; let len = 0;
  for (let i = P.msgs.length - 1; i >= 0 && len < cap && P.msgs.length - i <= 24; i--) {
    const m = P.msgs[i]; if (m.role !== 'narrator' || m.partial || !presentIds(m.st, m.text).has(cid)) continue;
    const pl = P.msgs[i - 1]?.role === 'player' ? `${persona()?.name || 'Player'}: ${P.msgs[i - 1].text}\n` : '';
    const paras = toOOC(narrProse(m.text, false)).replace(/\[\[[^\]]*\]\]\n?/g, '').split(/\n+/).filter((x) => x.trim()), keep = []; let k = 0;
    while (paras.length && k + paras[paras.length - 1].length < 2400) { k += paras[paras.length - 1].length; keep.unshift(paras.pop()); }   // whole paragraphs, the end of the scene first
    const t = `[${m.st?.date || ''} ${m.st?.time || ''}, ${m.st?.location || ''}]\n${pl}${paras.length ? '…\n' : ''}${keep.join('\n')}`;
    if (out.length && len + t.length > cap) break;
    out.unshift(t); len += t.length;
  }
  return out.join('\n\n');
}
function chatLines(p, c, k) {
  const me = persona()?.name?.split(' ')[0] || 'Player'; let day = '';
  return chatOf(p, c.id).msgs.slice(-k).map((m) => { const d = m.day !== day ? `(${day = m.day})\n` : ''; return d + (m.f === 'note' ? `- ${m.t} -` : `${m.time ? '[' + m.time + '] ' : ''}${m.f === 'me' ? me : firstName(c)}: ${m.t}`); }).join('\n');
}
function textPrompt(p, c) {
  const h = phoneOf(p), me = persona(), my = me?.name || 'the player', mine = my.split(' ')[0], st = p.status || {}, th = chatOf(p, c.id);
  const here = presentIds(st).has(c.id), plans = h.plans.filter((x) => x.state === 'open' && x.who === c.id);
  const system = `You write text messages as ${c.name}, a character in an interactive story called "${P.story.title}". ${my} is played by a real person; you only ever write ${firstName(c)}'s side.
- Sound like ${firstName(c)}: use her or his speech, humor, mood and habits from the sheet below, the way that person would type. Match how close they are to ${mine} right now. No narration, no actions in asterisks, no quotation marks.
- Real texts: usually 1 to 3 short messages, each one sentence or two. Longer only when something truly needs explaining. Don't end every reply with a question, don't repeat a joke or phrase from the chat, and don't sum up what ${mine} just said.
- ${firstName(c)} is a person with a day of their own: they can be busy, tired, annoyed, distracted, say no, change the subject or bring up something of their own. They don't agree to everything.
- They know only what is in their memories, the scenes they were in and this chat. The sheet's secrets and narrator notes are for you, the writer: never reveal them, and never hint that ${firstName(c)} knows something they couldn't. If ${mine} mentions something they weren't there for, they ask or react to it as news.
- Never decide, assume or describe what ${mine} does, feels or answers.
- Keep anything with someone under 18 free of romance and sexual content. Never encourage self-harm or suicide or give methods; if ${mine} talks about wanting to die, ${firstName(c)} reacts as someone who cares, wants to be with him and gets help. If it seems to be about the player's real life, step out of the story, answer warmly and point to someone they trust or a crisis line (US: call or text 988).
Reply with one JSON object only.`;
  const body = [
    `THE STORY\n${clipAt(P.story.plot, 1500)}`,
    `HOW THEY TEXT\n${phoneName(p)}. ${h.about || 'Ordinary phones and text messages.'}`,
    `${c.name.toUpperCase()}\n${castBlock(c, chatOf(p, c.id).msgs.slice(-6).map((m) => m.t).join(' ')).replace(/\n\s*Portrait moods:.*$/m, '').replace(/\n\s*No portraits\.\s*$/, '')}`,
    `ABOUT ${my.toUpperCase()}, as others see him\n${clipAt(me?.desc, 700)}`,
    `RECENT SCENES ${firstName(c).toUpperCase()} WAS IN\n${witnessed(c.id) || 'None lately.'}`,
    `NOW\n${st.date || '?'}, ${st.time || '?'}. ${here ? `${firstName(c)} is in the same place as ${mine} right now (${st.location || '?'}), so texting is a private aside while others are around.` : `${firstName(c)} is somewhere else, doing whatever fits their life at this hour. They don't know where ${mine} is unless he told them.`}`,
    plans.length && `ALREADY AGREED\n${plans.map((x) => `[${x.id}] ${planLine(p, x)}${x.what ? ': ' + x.what : ''}`).join('\n')}`,
    `THE CHAT SO FAR (newest last)\n${chatLines(p, c, 40)}`,
    th.lateWhy && `${firstName(c)} had not answered yet because: ${th.lateWhy}`,
    `Answer ${mine}'s newest unanswered message(s). Return:
{"replies":["message","message"],"later":null,"plan":null,"memory":null,"learned":null}
- replies: the messages ${firstName(c)} sends. An empty list only when they would truly read it and not answer.
- later: null when they can answer now, which is the usual case. When they plausibly can't (asleep, in class, fighting, on duty, or deliberately keeping him waiting), {"minutes":story minutes until they answer,"why":"in class"}; then write the replies as sent at that later time.
- plan: only when BOTH have now clearly agreed to meet, or changed or cancelled something already agreed: {"op":"set","id":"id of the agreed plan it changes, or empty","days":0,"time":"6:00 PM","place":"where","what":"what for, a few words"} or {"op":"cancel","id":"…"}. days = how many days from today (0 = today). Write the time the way the story writes it (now: ${st.time || '?'}), or "" if none was named. A suggestion the other hasn't accepted yet is not a plan.
- memory: only if something in this exchange matters later (a promise, a confession, news, a fight): one sentence in first person, as ${firstName(c)} would remember it. Otherwise null.
- learned: only if ${mine} learned a lasting new fact about ${firstName(c)}: one short line. Otherwise null.`
  ].filter(Boolean).join('\n\n');
  return { system, body };
}
async function sendText(cid, text) {
  const p = P.p, c = castById(cid), t = String(text || '').trim(); if (!p || !c || !t) return;
  const th = chatOf(p, cid);
  if (th.pending) { th.lateWhy = th.pending.why || ''; delete th.pending; }   // still unanswered: the answer covers both messages
  phonePush(p, cid, { f: 'me', t });
  paintPhone(); await putPlay(p).catch((e) => Diag.error('phone.save', e));
  return answerText(cid);
}
async function answerText(cid) {
  const p0 = P.p, c = castById(cid); if (!p0 || !c || Phone.wait.has(p0.id + cid)) return;
  const key = p0.id + cid; Phone.wait.add(key); paintPhone();
  const lastMe = () => [...chatOf(pOf(p0), cid).msgs].reverse().find((m) => m.f === 'me');
  try {
    for (let k = 0; k < 4; k++) {
      const p = pOf(p0); if (!P.p || P.p.id !== p0.id) break;
      const asked = lastMe(); delete asked.err;
      const sample = await getSample(); if (!sample || !sample.json) throw { code: 'no_key' };
      await bankOf(p, cid).catch(() => null);
      const q = textPrompt(p, c);
      const out = await sample.json([{ role: 'user', content: q.body }], { ...modelOpts(p.settings.model), system: q.system, job: 'text' });
      if (!out || typeof out !== 'object' || Array.isArray(out)) throw { code: 'bad_json' };
      await takeAnswer(pOf(p0), c, out);
      if (lastMe()?.at === asked.at) break;   // he wrote more in the meantime: answer that too
    }
  } catch (e) {
    Diag.error('phone', e, { what: `Text answer from ${c.name}`, next: 'Tap Try again under your message.' }); const m = lastMe(); if (m) m.err = sampleMsg(e).replace(/,? ?(then )?Tap Retry\.?/i, '');
  }
  Phone.wait.delete(key);
  await putPlay(pOf(p0)).catch((e) => Diag.error('phone.save', e));
  paintPhone();
}
async function takeAnswer(p, c, out) {
  const th = chatOf(p, c.id); delete th.lateWhy;
  const a = { replies: (Array.isArray(out.replies) ? out.replies : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6), plan: out.plan && typeof out.plan === 'object' ? out.plan : null, memory: out.memory, learned: out.learned };
  const min = Math.round(Number(out.later?.minutes) || 0);
  if (min >= 10 && a.replies.length) {
    const now = clockOf(p.status);
    th.pending = { ...a, why: String(out.later.why || '').slice(0, 80), due: now.abs != null ? now.abs + min : null, day0: now.day, n: total() };
    return;
  }
  await deliver(p, c, a);
}
async function deliver(p, c, a, time) {
  for (const t of a.replies) phonePush(p, c.id, { f: 'them', t, ...(time ? { time } : {}) });
  if (!a.replies.length) phonePush(p, c.id, { f: 'note', t: 'Seen' });
  if (a.plan) takePlan(p, c, a.plan);
  if (P.p?.id !== p.id) return;
  if (a.memory && typeof a.memory === 'string') await addMemories(p, [{ who: c.id, text: a.memory, keys: [persona()?.name?.split(' ')[0]].filter(Boolean), importance: 2 }], 'text', total() - 1).catch((e) => Diag.error('phone.memory', e));
  if (a.learned && typeof a.learned === 'string') { const w = wikiOf(p), e = w.chars[c.id] = w.chars[c.id] || { known: [], hidden: [] }; addUnique(e.known = arrU(e.known), [a.learned.slice(0, 240)]); }
}
function takePlan(p, c, x) {
  const h = phoneOf(p), now = clockOf(p.status), old = h.plans.find((y) => y.id === x.id && y.who === c.id && y.state === 'open');
  if (x.op === 'cancel') { if (old) { old.state = 'off'; old.endN = total(); phonePush(p, c.id, { f: 'note', t: 'Meetup cancelled' }); } return; }
  const days = Math.max(0, Math.round(Number(x.days) || 0)), str = (v, k) => String(v || '').trim().slice(0, k);
  const pl = old || { id: uid('m'), who: c.id, state: 'open' };
  Object.assign(pl, { day: now.day != null ? now.day + days : null, date: days ? inDays(days) + ' from ' + (p.status?.date || '') : p.status?.date || '', time: str(x.time, 30), place: str(x.place, 80), what: str(x.what, 100), n: total() });
  if (!old) h.plans.push(pl);
  h.plans = [...h.plans.filter((y) => y.state !== 'open').slice(-20), ...h.plans.filter((y) => y.state === 'open')];
  phonePush(p, c.id, { f: 'note', t: `${old ? 'Changed' : 'Agreed'}: ${planLine(p, pl) || 'to meet'}` });
}

/* ---------- after each story reply ---------- */
/* catches texts the narrator wrote, new owners, answers that are due, and meetups that happened or were missed */
async function phoneTick(nm, idx, status) {
  const p = P.p; if (!phoneOn(p) || !nm?.text) return;
  phoneTrim(p);
  const h = phoneOf(p), n = idx + 1, here = presentIds(nm.st || p.status, nm.text), now = clockOf(p.status);
  for (const id of arrU(status?.phone?.add)) { const c = findChar(id); if (c && !h.who[c.id]) { h.who[c.id] = { n, src: 'story' }; toast(`${firstName(c)} can now be reached on ${phoneName(p)}.`, 5000); } }
  const got = new Set();
  for (const line of nm.text.split('\n')) {
    const m = line.trim().match(RX_TXT), c = m && (findChar(m[1]) || findChar(m[1].trim().split(' ')[0])); if (!c || !m[2].trim()) continue;
    if (!h.who[c.id] && !h.open) h.who[c.id] = { n, src: 'story' };
    const th = chatOf(p, c.id); if (th.msgs.some((x) => x.src === 'story' && x.n === n && x.t === m[2].trim())) continue;
    phonePush(p, c.id, { f: 'them', t: m[2].trim(), n, src: 'story' }); got.add(c.id); delete th.pending;
  }
  for (const [cid, th] of Object.entries(h.chats)) {
    const d = th.pending, c = castById(cid); if (!d || !c) continue;
    if (here.has(cid)) { delete th.pending; continue; }   // they are face to face now
    if (d.due != null && now.abs != null ? now.abs >= d.due : total() - d.n >= 2) { delete th.pending; await deliver(p, c, d); got.add(cid); }
  }
  for (const x of h.plans) {
    if (x.state !== 'open') continue;
    const at = timeMin(x.time), due = x.day != null && now.day != null, late = due && (now.day > x.day || (now.day === x.day && at != null && now.min != null && now.min > at + 90));
    const nowish = !due || (now.day === x.day && (at == null || now.min == null || now.min >= at - 45)) || late;
    if (!here.has(x.who)) x.apart = true;   // still together from before the plan was made doesn't count as meeting up
    const met = here.has(x.who) && idx >= x.n && nowish && (x.apart || (at != null && now.min != null && (now.min >= at || late)));
    if (met) { x.state = 'done'; x.endN = n; }
    else if (late) { x.state = 'missed'; x.endN = n; phonePush(p, x.who, { f: 'note', t: 'The meetup time passed', n, src: 'story' }); }
  }
  if (got.size) toast('📱 ' + [...got].map((id) => firstName(castById(id))).join(', ') + ' texted you.', 4000);
  paintPhone();
}

/* ---------- what the narrator gets ---------- */
function phoneText(p, spot) {
  if (!phoneOn(p)) return '';
  phoneTrim(p);
  const h = phoneOf(p), my = persona()?.name?.split(' ')[0] || 'the player', cs = phoneContacts(p);
  const lastN = lastNarIndex() + 1, out = [];
  out.push(`${phoneName(p)}: ${h.about || 'ordinary phones; people text each other.'} ${h.open ? '' : `People ${my} can reach: ${cs.map((c) => c.name).join(', ') || 'nobody yet'}. Nobody else has one or can text him. When someone else gets one in the scene, add "phone":{"add":["character_id"]} to STATUS.`}`);
  out.push(`${my} texts through the app, outside your replies, and those people answer there. Everything below was really sent. Each chat is private to the two in it. Build on the texts as facts, never contradict or retell them, and let a few minutes have passed for them.`);
  for (const c of cs) {
    const th = chatOf(p, c.id), fresh = th.msgs.filter((m) => m.n >= lastN && m.src !== 'story' && m.f !== 'note').length;
    const k = fresh ? Math.min(16, fresh + 2) : spot.includes(c) ? 6 : 0;
    if (k && th.msgs.length) out.push(`${fresh ? 'NEW TEXTS' : 'Last texts'} with ${c.name}:\n${chatLines(p, c, k)}${th.pending ? `\n(${firstName(c)} has not answered the last one yet: ${th.pending.why || 'busy'}.)` : ''}`);
  }
  const now = clockOf(p.status), plans = h.plans.filter((x) => x.state === 'open' || (x.state === 'missed' && lastN - x.endN < 4));
  if (plans.length) out.push(`MEETUPS AGREED BY TEXT\n${plans.map((x) => { const c = castById(x.who); if (!c) return ''; const at = timeMin(x.time), left = x.day != null && now.abs != null && at != null ? x.day * 1440 + at - now.abs : null;
    return `- ${c.name}: ${planLine(p, x)}${x.what ? ', ' + x.what : ''}. ${x.state === 'missed' ? `The time passed and ${my} wasn't there. ${firstName(c)} noticed, and it colors how they next speak or text to him.` : left != null && Math.abs(left) <= 45 ? 'THIS IS NOW.' : left != null && left > 0 && left < 1440 ? `In ${left >= 60 ? Math.floor(left / 60) + ' h ' : ''}${left % 60} min.` : ''}`; }).filter(Boolean).join('\n')}
The people named keep their word: when the scene reaches that time and place, they are there or arrive without being called, knowing what was agreed. They may be early, late or bring news if it fits them, but they don't forget. Don't skip ahead to it on your own.`);
  if (cs.length) out.push(`One of these people may text him first inside a scene when they have a real reason (news, a worry, a plan, missing him if they are close): one or two lines as 📱 Name: message, at most once every five or six replies, and never from someone standing next to him.`);
  return out.join('\n\n');
}

/* ---------- the screen ---------- */
function phoneFace(c, cls = 'pface') { const id = portraitOf(c, 'neutral'); return id ? `<img class="${cls}" src="${esc(imgUrl(id))}" alt="" loading="lazy">` : `<span class="${cls}">${esc(firstName(c).slice(0, 1))}</span>`; }
/* where in the story he was texting: a small line under that reply */
function phoneMark(n) {
  const h = P.p?.phone; if (!h?.on) return '';
  const by = Object.entries(h.chats || {}).map(([id, c]) => [castById(id), (c.msgs || []).filter((m) => m.n === n && m.src !== 'story' && m.f !== 'note').length]).filter(([c, k]) => c && k);
  return by.map(([c, k]) => `<button class="pmark" data-text="${esc(c.id)}">📱 ${esc(firstName(c))} · ${k} text${k === 1 ? '' : 's'}</button>`).join('');
}
function openPhone(cid) {
  if (!phoneOn(P.p)) return;
  phoneTrim(P.p);
  if (Phone.w) Phone.w.remove();
  Phone.view = cid ? 'chat' : 'list'; Phone.cid = cid || '';
  const w = Phone.w = document.createElement('div'); w.className = 'modal sheet phone';
  w.innerHTML = '<div class="modal-card wide phcard" role="dialog" aria-modal="true"></div>';
  document.body.appendChild(w);
  const close = () => { w.remove(); Phone.w = null; Phone.view = 'list'; renderFeed(false); phoneBadge(); };
  w.addEventListener('click', async (e) => {
    if (e.target === w || e.target.closest('[data-close]')) return close();
    const g = (k) => e.target.closest(`[data-${k}]`)?.dataset[k], p = P.p;
    if (e.target.closest('[data-back]')) { Phone.view = 'list'; Phone.cid = ''; return paintPhone(true); }
    if (g('chat')) { Phone.view = 'chat'; Phone.cid = g('chat'); return paintPhone(true); }
    if (e.target.closest('[data-people]')) { Phone.view = 'people'; return paintPhone(true); }
    if (e.target.closest('[data-setup]')) { Phone.view = 'setup'; return paintPhone(true); }
    if (g('own')) { const h = phoneOf(p), id = g('own'); if (h.who[id]) delete h.who[id]; else h.who[id] = { n: total(), src: 'you' }; await putPlay(p); return paintPhone(true); }
    if (e.target.closest('[data-again]')) return answerText(Phone.cid);
    if (g('noplan')) { if (!(await confirmDlg('Drop this meetup?', 'It disappears from the plan, and the narrator stops expecting it. To cancel in the story, text them instead.', 'Drop it'))) return; const x = phoneOf(p).plans.find((y) => y.id === g('noplan')); if (x) { x.state = 'off'; x.endN = total(); } await putPlay(p); return paintPhone(true); }
  });
  w.addEventListener('submit', (e) => {
    e.preventDefault(); const i = $('#phSay', w); if (!i || !i.value.trim()) return;
    if (P.busy) return toast('Wait for the reply to finish, then send it.');
    const t = i.value; i.value = ''; sendText(Phone.cid, t); i.focus();
  });
  w.addEventListener('change', async (e) => {
    const h = phoneOf(P.p), f = e.target.dataset.ph; if (!f) return;
    h[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim(); await putPlay(P.p);
  });
  paintPhone(true);
}
function phoneBadge() { const b = $('#phoneBtn'); if (!b) return; const p = P.p, n = p ? phoneUnread(p) : 0; b.hidden = !phoneOn(p); b.innerHTML = `📱${n ? `<span class="pbadge">${n > 9 ? '9+' : n}</span>` : ''}`; b.setAttribute('aria-label', n ? `Messages, ${n} new` : 'Messages'); }
/* redraws the open screen; keeps what is being typed unless the screen itself changed */
function paintPhone(fresh) {
  phoneBadge();
  const w = Phone.w, p = P.p; if (!w || !p || !document.body.contains(w)) { Phone.w = null; return; }
  const card = $('.phcard', w), h = phoneOf(p), now = p.status || {};
  const head = (title, back, right = '') => `<div class="phead">${back ? `<button class="icon-btn" data-back aria-label="Back">${ICON.back}</button>` : ''}${title}${right}<button class="icon-btn" data-close aria-label="Close">✕</button></div>`;
  if (Phone.view === 'chat') {
    const c = castById(Phone.cid); if (!c) { Phone.view = 'list'; return paintPhone(true); }
    const th = chatOf(p, c.id), busy = Phone.wait.has(p.id + c.id); if (th.unread) { th.unread = 0; putPlay(p).catch(() => null); phoneBadge(); }
    const plans = h.plans.filter((x) => x.state === 'open' && x.who === c.id); let last = '';
    const rows = th.msgs.map((m) => { const s = `${m.day} ${m.time}`.trim(), sep = s !== last && s ? `<div class="phtime">${esc(s)}</div>` : ''; last = s;
      return sep + (m.f === 'note' ? `<div class="phnote">${esc(m.t)}</div>` : `<div class="bub ${m.f}">${inlineFmt(m.t)}</div>${m.err ? `<div class="phnote err">Not answered: ${esc(m.err)} <button class="btn sm" data-again>Try again</button></div>` : ''}`); }).join('');
    const tail = busy ? `<div class="bub them dots" aria-label="${esc(firstName(c))} is typing"><i></i><i></i><i></i></div>` : th.pending ? `<div class="phnote">Sent. ${esc(firstName(c))} hasn't answered yet.</div>` : '';
    const feed = (rows || `<div class="phempty">${phoneFace(c, 'pface big')}<p>Say something to ${esc(firstName(c))}.</p></div>`) + tail;
    const strip = plans.map((x) => `<div class="phplan"><span class="grow">📍 <b>${esc(planLine(p, x) || 'Meetup')}</b>${x.what ? `<br><span class="faint small">${esc(x.what)}</span>` : ''}</span><button class="icon-btn" data-noplan="${esc(x.id)}" aria-label="Drop this meetup">✕</button></div>`).join('');
    const reach = phoneContacts(p).includes(c);
    if (fresh || !$('.phfeed', card)) card.innerHTML = `${head(`<span class="phwho">${phoneFace(c)}<span><b>${esc(c.name)}</b></span></span>`, true)}<div class="phstrip"></div><div class="phfeed" aria-live="polite"></div>${reach ? `<form class="phbar"><input id="phSay" autocomplete="off" enterkeyhint="send" placeholder="Text ${esc(firstName(c))}" aria-label="Text ${esc(firstName(c))}"><button class="icon-btn send" aria-label="Send">${ICON.send}</button></form>` : `<p class="phnote">${esc(firstName(c))} doesn't have one any more.</p>`}`;
    $('.phstrip', card).innerHTML = strip; const f = $('.phfeed', card); f.innerHTML = feed; f.scrollTop = f.scrollHeight;
    return;
  }
  const cs = phoneContacts(p);
  if (Phone.view === 'people') {
    const met = P.story.cast.filter((c) => hasMet(p, c) || h.who[c.id]);
    card.innerHTML = head('<h3 class="grow">Who has one?</h3>', true) + `<div class="phlist"><p class="muted small">${h.open ? 'Everyone he has met can be texted.' : 'Turn on the people who have one in the story. When someone is given one in a scene, they are added by themselves.'}</p>${met.map((c) => `<button class="phrow" data-own="${esc(c.id)}" aria-pressed="${!!h.who[c.id]}" ${h.open ? 'disabled' : ''}>${phoneFace(c)}<span class="grow"><b>${esc(c.name)}</b></span><span class="phtick">${h.who[c.id] || h.open ? '✓' : ''}</span></button>`).join('') || '<p class="muted">He hasn\'t met anyone yet.</p>'}</div>`;
    return;
  }
  if (Phone.view === 'setup') {
    card.innerHTML = head('<h3 class="grow">Setup</h3>', true) + `<div class="phlist form"><label class="field"><span>Name</span><input type="text" data-ph="name" value="${esc(h.name || '')}" placeholder="${PHONE_NAME}"></label><label class="field"><span>How it works in the story</span><textarea rows="5" data-ph="about" placeholder="What it is, who made it, how far it reaches, what it can't do">${esc(h.about || '')}</textarea><span class="hint">The narrator and everyone you text go by this.</span></label><label class="toggle"><input type="checkbox" data-ph="open" ${h.open ? 'checked' : ''}><span class="sw" aria-hidden="true"></span><span><b>Everyone he has met has one</b><br><span class="faint small">For worlds with ordinary phones.</span></span></label></div>`;
    return;
  }
  const plans = h.plans.filter((x) => x.state === 'open' && castById(x.who));
  const rows = cs.map((c) => ({ c, th: chatOf(p, c.id) })).sort((a, b) => (b.th.msgs.at(-1)?.at || 0) - (a.th.msgs.at(-1)?.at || 0));
  card.innerHTML = head(`<span class="grow"><h3>${esc(phoneName(p))}</h3><span class="faint small">${esc([now.date, now.time].filter(Boolean).join(' · '))}</span></span>`, false, `<button class="icon-btn" data-setup aria-label="Setup">${ICON.gear}</button>`)
    + `<div class="phlist">${plans.length ? `<h4 class="wkh4">Meetups</h4>${plans.map((x) => `<button class="phplan" data-chat="${esc(x.who)}"><span class="grow">📍 <b>${esc(firstName(castById(x.who)))}</b> · ${esc(planLine(p, x))}</span></button>`).join('')}` : ''}
      ${rows.map(({ c, th }) => { const m = [...th.msgs].reverse().find((x) => x.f !== 'note'); return `<button class="phrow" data-chat="${esc(c.id)}">${phoneFace(c)}<span class="grow"><b>${esc(c.name)}</b><span class="phlast${th.unread ? ' new' : ''}">${Phone.wait.has(p.id + c.id) ? 'typing…' : m ? esc((m.f === 'me' ? 'You: ' : '') + m.t) : 'No texts yet'}</span></span>${th.unread ? `<span class="pbadge">${th.unread}</span>` : ''}</button>`; }).join('') || '<p class="muted">Nobody else has one yet.</p>'}
      <button class="btn block" data-people>${ICON.plus} Who has one</button></div>`;
}
