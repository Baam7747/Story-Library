'use strict';
/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = (o) => JSON.parse(JSON.stringify(o));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const tok = (s) => Math.ceil(String(s || '').length / 4);
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'x';
const fmtDate = (t) => { try { const d = new Date(t); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } };
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

function safeJson(text) {
  if (text && typeof text === 'object') return text;
  let t = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch (_) {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
  const c = t.indexOf('['), d = t.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(t.slice(c, d + 1)); } catch (_) {} }
  return null;
}

function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); }
function hash2(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = (Math.imul(h, 33) ^ str.charCodeAt(i)) >>> 0; return h.toString(36) + fnv(str); }

/* toast */
let toastTimer = null;
function toast(msg, ms = 2600) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* in-page dialogs (alert/confirm/prompt are blocked in artifacts) */
function dialog({ title = '', body = '', input = null, multiline = false, ok = 'OK', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
      ${title ? `<h3>${esc(title)}</h3>` : ''}
      ${body ? `<p class="muted pre">${esc(body)}</p>` : ''}
      ${input !== null ? (multiline ? `<textarea class="dlg-in" rows="6">${esc(input)}</textarea>` : `<input class="dlg-in" value="${esc(input)}">`) : ''}
      <div class="row end">${cancel ? `<button class="btn ghost" data-x="0">${esc(cancel)}</button>` : ''}<button class="btn ${danger ? 'danger' : 'primary'}" data-x="1">${esc(ok)}</button></div></div>`;
    document.body.appendChild(wrap);
    const inp = $('.dlg-in', wrap);
    if (inp) setTimeout(() => inp.focus(), 30);
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]');
      if (b) done(b.dataset.x === '1' ? (inp ? inp.value : true) : (inp ? null : false));
      else if (e.target === wrap && cancel) done(inp ? null : false);
    });
  });
}
const confirmDlg = (title, body, ok = 'OK', danger = false) => dialog({ title, body, ok, danger });
const promptDlg = (title, value = '', multiline = false, body = '') => dialog({ title, body, input: value, multiline, ok: 'Save' });

/* simple markdown-ish inline: escape first, then *italic* and **bold** */
function inlineFmt(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
}

/* foreground wait: a small modal with a spinner (appears after 250 ms so quick actions don't flash) */
function loadingModal(text) {
  const w = document.createElement('div'); w.className = 'modal loading'; w.setAttribute('role', 'alertdialog'); w.setAttribute('aria-busy', 'true');
  w.innerHTML = `<div class="modal-card lcard"><span class="spin big" aria-hidden="true"></span><div class="ltext"></div><div class="lsub faint"></div></div>`;
  w.querySelector('.ltext').textContent = text || 'Working…';
  let shown = false; const t = setTimeout(() => { document.body.appendChild(w); shown = true; }, 250);
  return {
    update(main, sub) { if (main) w.querySelector('.ltext').textContent = main; w.querySelector('.lsub').textContent = sub || ''; },
    close() { clearTimeout(t); if (shown) w.remove(); }
  };
}
async function withLoading(text, fn) { const lm = loadingModal(text); try { return await fn(lm); } finally { lm.close(); } }
