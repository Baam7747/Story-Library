'use strict';
/* ---------- startup check and error log ---------- */
const Diag = (() => {
  const steps = [];
  const errors = [];
  const t0 = Date.now();
  let saveTimer = null, ready = false;
  function log(step, info) {
    steps.push({ t: Date.now() - t0, step, info: info === undefined ? undefined : info });
    if (steps.length > 200) steps.shift();
  }
  /* keys and tokens never go into the log */
  const clean = (s) => String(s || '').replace(/AIza[\w-]{10,}|gh[pousr]_\w{10,}|github_pat_\w{10,}|sk-[\w-]{10,}|(?:key|token)=[^&\s]+|Bearer\s+\S+/gi, '[hidden]');
  /* more = {what: what the app was doing, next: what happens now} */
  function error(where, e, more = {}) {
    const x = e && typeof e === 'object' ? e : {}, ai = x.ai || null, raw = x.raw || null;
    const rec = { at: new Date().toISOString(), where, msg: clean((x.message || x.reason) || (x.code ? 'Code ' + x.code : e)).slice(0, 400), stack: x.stack ? clean(x.stack).slice(0, 800) : '' };
    try {
      rec.v = typeof APP_VERSION !== 'undefined' ? APP_VERSION : '';
      if (more.what) rec.what = clean(more.what).slice(0, 160);
      if (more.next) rec.next = clean(more.next).slice(0, 220);
      if (x.code || x.http) rec.code = [x.code, x.http && 'HTTP ' + x.http].filter(Boolean).join(', ');
      if (ai) rec.ai = [typeof modelName === 'function' ? modelName(ai.model) || ai.model : ai.model, 'job: ' + ai.job, ai.tries && ai.tries + ' tries', ai.secs + ' s', raw && raw.finish && 'ended with ' + raw.finish, raw && raw.length + ' characters'].filter(Boolean).join(' · ');
      if (raw && raw.broke) rec.broke = clean(raw.broke).slice(0, 320);
      if (typeof P !== 'undefined' && P.p && P.story) rec.story = `${P.story.title}, ${P.p.msgCount || 0} messages`;
      if (!navigator.onLine) rec.offline = true;
    } catch (_) {}
    const same = errors[0] && errors[0].where === rec.where && errors[0].msg === rec.msg && errors[0].what === rec.what && errors[0].broke === rec.broke ? errors[0] : null;
    if (same) { rec.n = (same.n || 1) + 1; rec.first = same.first || same.at; errors[0] = rec; } else errors.unshift(rec);
    if (errors.length > 30) errors.pop();
    log('error', { where, msg: rec.msg });
    persist();
  }
  /* one entry as text, in the phone's own time */
  function entry(r) {
    const d = new Date(r.at), p2 = (n) => String(n).padStart(2, '0');
    const when = isNaN(d) ? r.at : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
    const own = r.where === 'window' || r.where === 'promise' ? (r.stack || '').split('\n').filter((l) => /\.js/.test(l)).slice(0, 3).map((l) => l.trim().replace(/https?:\/\/[^/]+\/[^/]*\//, '')).join(' < ') : '';
    return [`${when}  [${r.where}]${r.what ? ' ' + r.what : ''}${r.n > 1 ? `  (${r.n} times in a row)` : ''}`, `  Problem: ${r.msg}${r.code ? ` (${r.code})` : ''}`, r.ai && `  Request: ${r.ai}`, r.broke && `  Detail: ${r.broke}`, own && `  Code: ${own}`,
      (r.story || r.v || r.offline) && `  Where: ${[r.story, r.v && 'app ' + r.v, r.offline && 'the phone was offline'].filter(Boolean).join(' · ')}`, r.next && `  Next: ${r.next}`].filter(Boolean).join('\n');
  }
  const text = () => errors.map(entry).join('\n\n');
  function clear() { errors.length = 0; return Store.put('diag-err', []).catch(() => {}); }
  function persist() {
    if (!ready) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { Store.put('diag-err', errors).catch(() => {}); }, 800);
  }
  async function boot(version) {
    log('boot', { version, ua: navigator.userAgent.slice(0, 120) });
    try { const prev = await Store.get('diag-err'); if (Array.isArray(prev)) errors.push(...prev.filter((p) => !errors.some((e) => e.at === p.at)).slice(0, 30 - errors.length)); } catch (_) {}
    ready = true;
  }
  async function finish(ok) {
    log(ok ? 'ready' : 'failed');
    try { await Store.put('diag-boot', { at: new Date().toISOString(), ok, ms: Date.now() - t0, steps: steps.slice(-80) }); } catch (_) {}
    persist();
  }
  /* tell the person, in plain words, at most once every 12 s */
  let lastTold = 0;
  function tell(e) {
    if (Date.now() - lastTold < 12000 || typeof toast !== 'function') return;
    lastTold = Date.now();
    const msg = String((e && (e.message || e.code)) || e || '');
    toast(/network|fetch|failed to|timeout|offline|unavailable/i.test(msg) || !navigator.onLine
      ? "Couldn't save to this device's storage, so the last change may not be saved. Free some space on the phone and try again."
      : 'Something went wrong. Your story is safe; details are in Settings → Advanced.', 6000);
  }
  window.addEventListener('error', (e) => { error('window', e.error || e.message); tell(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => { error('promise', e.reason); tell(e.reason); });
  /* offline banner */
  const net = () => {
    let b = document.getElementById('netBanner');
    if (navigator.onLine) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'netBanner'; b.className = 'netbanner'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
    b.textContent = "You're offline. Saving and the narrator will work again when you reconnect.";
  };
  window.addEventListener('offline', net); window.addEventListener('online', () => { net(); if (typeof toast === 'function') toast('Back online'); });
  if (document.readyState !== 'loading') setTimeout(net, 0); else document.addEventListener('DOMContentLoaded', net);
  return { log, error, text, clear, boot, finish, steps, errors, get uptime() { return Date.now() - t0; } };
})();
