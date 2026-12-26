'use strict';
const ICON = {
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6.5A2.5 2.5 0 0 0 4 21.5"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>',
  db: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
  pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  bars: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 20v-6M10 20V9M15 20v-9M20 20V5"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h6"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4h11l-2 4 2 4H5"/></svg>',
  brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  cont: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5.5v13l9-6.5z"/><rect x="16" y="5" width="3" height="14" rx="1"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
};
/* ---------- form helpers ---------- */
function getPath(o, p) { return String(p).split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) {
  const ks = String(p).split('.'); let a = o;
  for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[ks[i]]; }
  a[ks[ks.length - 1]] = v;
}
/* one labelled input bound to obj[path]; kinds: text | area | number | tags | toggle | select */
function field(obj, label, path, o = {}) {
  const v = getPath(obj, path);
  const bind = o.prefix ? o.prefix + '.' + path : path;
  const id = 'f_' + String(bind).replace(/[^a-z0-9]/gi, '_');
  const hint = o.hint ? `<span class="hint">${esc(o.hint)}</span>` : '';
  const ph = o.ph ? ` placeholder="${esc(o.ph)}"` : '';
  const kind = o.kind || 'text';
  if (kind === 'toggle') return `<label class="toggle"><input type="checkbox" data-bind="${esc(bind)}" data-kind="toggle" ${v ? 'checked' : ''}><span class="sw" aria-hidden="true"></span><span><b>${esc(label)}</b>${hint}</span></label>`;
  let input;
  if (kind === 'area') input = `<textarea id="${id}" data-bind="${esc(bind)}" rows="${o.rows || 5}"${ph}>${esc(v ?? '')}</textarea>`;
  else if (kind === 'select') input = `<select id="${id}" data-bind="${esc(bind)}">${o.options.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  else if (kind === 'number') input = `<input id="${id}" type="number" inputmode="decimal" data-bind="${esc(bind)}" data-kind="number" value="${esc(v ?? '')}"${ph}>`;
  else if (kind === 'tags') input = `<input id="${id}" data-bind="${esc(bind)}" data-kind="tags" value="${esc((v || []).join(', '))}"${ph}>`;
  else input = `<input id="${id}" data-bind="${esc(bind)}" value="${esc(v ?? '')}"${ph}>`;
  return `<label class="f${o.cls ? ' ' + o.cls : ''}" for="${id}">${esc(label)}${hint}${input}</label>`;
}
/* listen for edits inside root and write them into obj */
function bindForm(root, obj, onChange) {
  const handler = (e) => {
    const el = e.target.closest('[data-bind]'); if (!el || !root.contains(el)) return;
    let v = el.value;
    if (el.dataset.kind === 'number') v = el.value === '' ? null : Number(el.value);
    else if (el.dataset.kind === 'tags') v = el.value.split(',').map((x) => x.trim()).filter(Boolean);
    else if (el.dataset.kind === 'toggle') v = el.checked;
    if (/^locations\.\d+\.id$/.test(el.dataset.bind)) v = String(v || '').trim().replace(/\s+/g, '_').replace(/[^\w-]/g, '');
    setPath(obj, el.dataset.bind, v);
    onChange && onChange(el.dataset.bind, v, e.type);
  };
  root.addEventListener('input', handler);
  root.addEventListener('change', handler);
}
function pickFile(accept = 'image/*') {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = () => resolve(i.files && i.files[0] || null);
    i.click();
  });
}
function avatar(id, name, size = 56) {
  const init = esc(String(name || '?').trim().slice(0, 1).toUpperCase());
  return id ? `<span class="ava" style="width:${size}px;height:${size}px;background-image:url('${esc(imgUrl(id))}')"></span>`
    : `<span class="ava none" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px">${init}</span>`;
}

/* ---------- character sheet editor (player personas and cast share it) ----------
   renders inside a container; base = path prefix of the sheet in the story object */
function sheetEditor(story, sheet, base) {
  const defs = story.statDefs || [];
  const stats = defs.length ? `
    <div class="tbl"><div class="tr th"><span>Stat</span><span>Base</span><span>Mod</span><span>Eff.</span></div>
    ${defs.map((d) => { const s = sheet.stats[d.id] || {}; const b = s.base ?? d.start ?? 0, m = s.mod ?? 0;
      if (d.graded || isLadder(d)) return `
      <div class="tr"><span><b>${esc(d.icon ? d.icon + ' ' : '')}${esc(d.name)}</b></span>
      <span style="grid-column:span ${d.graded ? 2 : 3}"><select data-bind="${base}.stats.${d.id}.base" data-kind="number" aria-label="${esc(d.name)}">${(d.levels || []).map((l) => `<option value="${esc(l.at ?? 0)}"${Number(l.at ?? 0) === Number(b) ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></span>
      ${d.graded ? `<span><input type="number" inputmode="numeric" min="0" max="99" data-bind="${base}.stats.${d.id}.pts" data-kind="number" value="${esc(s.pts || 0)}" aria-label="${esc(d.name)} progress to the next grade, out of 100"></span>` : ''}</div>`;
      return `
      <div class="tr"><span><b>${esc(d.icon ? d.icon + ' ' : '')}${esc(d.name)}</b></span>
      <span><input type="number" inputmode="decimal" data-bind="${base}.stats.${d.id}.base" data-kind="number" value="${esc(b)}" aria-label="${esc(d.name)} base"></span>
      <span><input type="number" inputmode="decimal" data-bind="${base}.stats.${d.id}.mod" data-kind="number" value="${esc(m || '')}" placeholder="—" aria-label="${esc(d.name)} modifier"></span>
      <span class="eff">${(Number(b) || 0) + (Number(m) || 0)}</span></div>`; }).join('')}</div>`
    : `<p class="muted small">No stats defined for this story. Add them in the Stats tab when you want them.</p>`;
  const rows = (arr, kind, cols) => arr.map((x, i) => `
    <div class="item sub">${cols.map(([k, label, o]) => field(x, label, k, { ...(o || {}), prefix: `${base}.${kind}.${i}` })).join('')}
    <div class="row end"><button class="btn ghost sm" data-act="rm" data-list="${base}.${kind}" data-i="${i}">Remove</button></div></div>`).join('');
  const money = hasMoney(story) ? `<div class="sh">● ${esc(story.currency.name || 'Money')}</div>
    <div class="row"><input type="number" inputmode="decimal" step="any" data-bind="${base}.money" data-kind="number" value="${esc(sheet.money ?? story.currency.start ?? 0)}" aria-label="Money"><span class="faint">${esc(story.currency.symbol || '')}</span></div>` : '';
  return `
  <div class="sheet">${money}
    <div class="sh">${ICON.bars} Stats</div>${stats}
    <div class="sh">${ICON.bolt} Skills</div>
    <div class="list">${rows(sheet.skills, 'skills', [['name', 'Name'], ['desc', 'What it does', { kind: 'area', rows: 2 }]])}</div>
    <button class="btn ghost sm add" data-act="add" data-list="${base}.skills" data-tpl="skill">${ICON.plus} Add skill</button>
    <div class="sh">${ICON.bag} Inventory</div>
    <div class="list">${rows(sheet.items, 'items', [['name', 'Item'], ['desc', 'Description', { kind: 'area', rows: 2 }], ['qty', 'Qty', { kind: 'number' }]])}</div>
    <button class="btn ghost sm add" data-act="add" data-list="${base}.items" data-tpl="item">${ICON.plus} Add item</button>
    <div class="sh">${ICON.doc} Custom</div>
    <div class="list">${rows(sheet.custom, 'custom', [['title', 'Section', { ph: (story.sheetSections || [])[0] || 'Special Traits' }], ['text', 'Text', { kind: 'area', rows: 3 }]])}</div>
    <button class="btn ghost sm add" data-act="add" data-list="${base}.custom" data-tpl="custom">${ICON.plus} Add section</button>
  </div>`;
}
const TEMPLATES = {
  skill: () => ({ name: '', desc: '' }),
  item: () => ({ name: '', desc: '', qty: 1 }),
  custom: () => ({ title: '', text: '' }),
  sample: () => '',
  keyword: () => ({ id: uid('k'), keys: [], body: '', always: false }),
  location: () => ({ id: 'place_' + Math.random().toString(36).slice(2, 6), name: '', keys: [], image: '', desc: '' }),
  opening: () => ({ id: uid('o'), title: 'New opening', text: '', status: { date: '', weekday: '', time: '', location: '' } }),
  persona: () => ({ id: uid('pp'), name: 'New persona', desc: '', sheet: newSheet() }),
  stat: () => newStatDef('New stat'),
  level: () => ({ at: 0, name: '', prompt: '' }),
  section: () => '',
  memory: () => newMemory('', 2, 'start')
};
