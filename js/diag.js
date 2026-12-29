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
  function error(where, e) {
    const rec = { at: new Date().toISOString(), where, msg: String((e && (e.message || e.reason)) || e).slice(0, 400) + (e && e.detail ? ' ' + String(e.detail).slice(0, 200) : ''), stack: e && e.stack ? String(e.stack).slice(0, 800) : '' };
    errors.unshift(rec); if (errors.length > 30) errors.pop();
    log('error', { where, msg: rec.msg });
    persist();
  }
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
  return { log, error, boot, finish, steps, errors, get uptime() { return Date.now() - t0; } };
})();
