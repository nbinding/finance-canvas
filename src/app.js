// Finance Canvas: the app. State, saving on this device, rendering, menus, dialogs, import and export.

import { overlay, toast, copy, onHold, esc, money, amountWords } from '../ds/js/nb.js';
import { FREQUENCIES, HORIZONS, describeRunway, stability, today, project, monthly, counts, payCycle, payments, addDays, daysBetween, liquid, owed, checks, balanceToday, secondIncludes, goneEarlier, netWorth, weekLabel } from './engine.js';
import { isDebt, TIERS, tierById, PRESETS, ACCOUNT_TYPES, SOURCES, createPlan, normalisePlan, mergeProposal, detect, cleanItem, cleanAccount, cleanEvent, cleanFrame, uid, partsTotal } from './model.js';
import { deviceClass, isSpatial as isSpatialLayout, fillMissing, arrange, snapRect, bounds, TEMPLATES, defaultSize, GRID, pushDown, tidy, resolveAll } from './layout.js';

/**
 * Focus mode: the app is just the main table (the board, opening on Months), as a normal scrolling page.
 * Everything else in the plan (lists, notes, stickies, other frames) is kept but not shown, and the canvas tools
 * (pan, zoom, Tidy up, Columns, moving frames) are off. Set to false to bring the canvas back exactly as it was.
 */
const FOCUS = true;
const isSpatial = cls => !FOCUS && isSpatialLayout(cls);
/** The main table: the first visible board in reading order. */
const mainBoard = plan => plan.frames.filter(f => f.kind === 'board' && !f.hidden).sort((a, b) => a.order - b.order)[0];
import { ACCENTS, MODES, themeCss, isHex } from './theme.js';
import { frame as renderFrame, frameTitle, ICONS, per, card, boardCycle } from './render.js';
import { createStage } from './stage.js';
import { ASSISTANT_PROMPT } from './assistant.js';
import { readStatement, readPasted, findRegular } from './statement.js';
import { autoSort, sortOne, insights, KINDS, sortByCategory } from './spending.js';

const KEY = 'finance-canvas:plan';
// Shortcut hints match the keyboard: ⌘ on Apple devices, Ctrl elsewhere.
const MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
const KBD = k => (MAC ? '⌘' : 'Ctrl+') + k;
const UNDO = `${KBD('Z')} to undo`;
const PREF_KEY = 'finance-canvas:prefs';
const SAMPLES = [
  { file: 'samples/sam-separating.json', name: 'Sam', hint: 'Separating, renting, paying a solicitor' },
  { file: 'samples/alex-bereaved.json', name: 'Alex', hint: 'Recently bereaved, mortgage, probate pending' },
  { file: 'samples/jo-single-parent.json', name: 'Jo', hint: 'New single parent, Universal Credit, nursery' },
];

const $ = (s, el = document) => el.querySelector(s);
const stageEl = $('#stage'), worldEl = $('#world'), dialogEl = $('#dialog');

const state = {
  plan: null,
  mode: 'plan',
  override: 'auto',
  theme: 'system',
  arrange: 'free',   // 'free' (place frames anywhere) or 'columns' (one row, in reading order); per device
  accent: ACCENTS[0].hex,
  cls: 'desktop',
  periods: {},
  expanded: {},   // board id → Set of opened columns, by start date (view state, not saved)
  drill: {},      // board id → Set of months opened into weeks (view state, not saved)
  displaced: {},  // board id → { frame id: px pushed down } so frames can come back up when the board shrinks
  whatIf: new Set(), // items switched off for a what-if preview (not saved until made real)
  withProposed: false, // preview: count suggestions as if confirmed
  history: [],
  saved: true,
};

// ---------- device preferences (not part of the plan) ----------
function readPrefs() { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } }
function writePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ mode: state.mode, override: state.override, theme: state.theme, accent: state.accent, arrange: state.arrange, focusSeen: state.focusSeen ? 1 : 0 })); } catch { /* private mode */ } }

// ---------- appearance (a device preference, not part of the plan) ----------
function applyAppearance() {
  const root = document.documentElement;
  if (state.theme === 'light' || state.theme === 'dark') root.dataset.theme = state.theme; else delete root.dataset.theme;
  let style = document.getElementById('fc-theme');
  if (!style) { style = document.createElement('style'); style.id = 'fc-theme'; document.head.append(style); }
  style.textContent = themeCss(state.accent);
  const meta = document.querySelector('meta[name="theme-color"][media*="light"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--nb-accent').trim() || state.accent;
}

// ---------- saving ----------
let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      state.plan.meta.updatedAt = new Date().toISOString();
      localStorage.setItem(KEY, JSON.stringify(state.plan));
      state.saved = true;
    } catch { state.saved = false; }
    renderSaved();
  }, 250);
}
function loadStored() {
  try { const raw = localStorage.getItem(KEY); return raw ? normalisePlan(JSON.parse(raw)) : null; } catch { return null; }
}

/** Change the plan: keeps an undo snapshot, saves and re-renders. */
function commit(mutate, message) {
  state.history.push(JSON.stringify(state.plan));
  if (state.history.length > 50) state.history.shift();
  mutate(state.plan);
  persist(); render();
  if (message) toast(message);
}
function undo() {
  const prev = state.history.pop();
  if (!prev) { toast('Nothing to undo'); return; }
  state.plan = JSON.parse(prev); persist(); render(); toast('Undone');
}

// ---------- layout ----------
function currentClass() { return state.override === 'auto' ? deviceClass() : state.override; }
function ensureLayout(cls) {
  if (!isSpatial(cls)) return null;
  const plan = state.plan;
  const before = JSON.stringify(plan.layouts[cls] || null);
  if (!plan.layouts[cls] || !Object.keys(plan.layouts[cls]).length) plan.layouts[cls] = arrange(plan, cls === 'ultrawide' ? 'panorama' : 'weeks', cls).layout;
  const layout = fillMissing(plan, cls);
  if (JSON.stringify(layout) !== before) persist();
  return layout;
}
const rectOf = id => state.plan.layouts[state.cls]?.[id];
/** Columns: every frame side by side in one row, in reading order (the phone's stack, turned sideways). */
const isColumns = () => state.arrange === 'columns' && isSpatial(state.cls);
function setArrange(a) {
  state.arrange = a; writePrefs(); render();
  requestAnimationFrame(() => fitAll());
  toast(a === 'columns' ? 'Lined up in columns. Drag a frame’s header to move it along the row.' : 'Frames can go anywhere again');
}
/** Every column is as tall as the Weeks (or a comfortable default), and scrolls inside if it needs more. */
function rowHeight() {
  const boards = [...worldEl.querySelectorAll('.fc-frame--board')].map(el => el.offsetHeight);
  worldEl.style.setProperty('--fc-row-h', Math.max(640, ...boards) + 'px');
}
/** Columns: dropping a frame moves it to wherever its centre landed along the row. */
function reorderByDrop(id, dx) {
  const els = [...worldEl.querySelectorAll(':scope > .fc-frame')];
  const me = els.find(el => el.dataset.frame === id);
  const centre = me.offsetLeft + dx + me.offsetWidth / 2;
  const others = els.filter(el => el !== me);
  let index = others.findIndex(el => centre < el.offsetLeft + el.offsetWidth / 2);
  if (index < 0) index = others.length;
  const ids = others.map(el => el.dataset.frame); ids.splice(index, 0, id);
  commit(p => {
    const visibleOrder = ids.map(k => p.frames.find(f => f.id === k));
    const rest = p.frames.filter(f => !ids.includes(f.id)).sort((a, b) => a.order - b.order);
    [...visibleOrder, ...rest].forEach((f, i) => { f.order = i; });
  });
}

/** Push anything frame `id` now overlaps down the canvas, so frames never sit on top of each other. */
function settle(p, id) { if (isSpatial(state.cls) && p.layouts[state.cls]?.[id]) p.layouts[state.cls] = pushDown(p.layouts[state.cls], p.frames, id); }
function tidyUp() {
  if (!isSpatial(state.cls) || isColumns()) { toast('Frames are already lined up in order'); return; }
  commit(p => {
    // Pack for the visible stage (below the toolbar, above the dock), then fit it to the screen.
    const aspect = stageEl.clientWidth / Math.max(200, stageEl.clientHeight - 200);
    const { layout, order } = tidy(p.layouts[state.cls], p.frames, { aspect });
    p.layouts[state.cls] = layout;
    order.forEach((id, i) => { p.frames.find(f => f.id === id).order = i; });
  }, 'Tidied up');
  requestAnimationFrame(() => fitAll());
}

// ---------- render ----------
function render() {
  const focus = rememberFocus();
  const plan = state.plan;
  state.cls = currentClass();
  const spatial = isSpatial(state.cls);
  document.body.dataset.cls = state.cls;
  document.body.dataset.mode = state.mode;
  document.body.dataset.preview = state.override !== 'auto' && !spatial && deviceClass() !== state.cls ? state.cls : '';
  const layout = ensureLayout(state.cls);
  const cols = isColumns();
  document.body.dataset.arrange = cols ? 'columns' : '';
  document.querySelector('[data-act="arrangeColumns"]')?.setAttribute('aria-pressed', String(cols));
  const ins = insights(plan);
  const ctx = { ins, cls: state.cls, mode: state.mode, periods: state.periods, expanded: state.expanded, drill: state.drill, whatIf: state.whatIf, withProposed: state.withProposed, from: today(), spent: ins?.thisMonth };
  const frames = FOCUS ? [mainBoard(plan)].filter(Boolean) : plan.frames.filter(f => !f.hidden).sort((a, b) => a.order - b.order);
  document.body.dataset.focus = FOCUS ? 'true' : '';
  // Keep each table's sideways scroll across re-renders; open Weeks with this week in view (one past week to its left).
  const scrolls = {};
  worldEl.querySelectorAll('.fc-frame--board').forEach(el => { const s = el.querySelector('.fc-board__scroll'); if (s) scrolls[el.dataset.frame] = { left: s.scrollLeft, horizon: el.querySelector('[data-act="horizon"][aria-checked="true"]')?.dataset.horizon }; });
  worldEl.innerHTML = frames.map(f => renderFrame(f, plan, spatial ? (cols ? { w: layout[f.id].w, minH: layout[f.id].minH } : layout[f.id]) : null, ctx)).join('');
  if (cols) { worldEl.style.width = ''; worldEl.style.height = ''; }
  else if (spatial) {
    const b = bounds(Object.values(layout));
    worldEl.style.width = b.x + b.w + 'px'; worldEl.style.height = b.y + b.h + 'px';
  } else { worldEl.style.width = ''; worldEl.style.height = ''; }
  worldEl.querySelectorAll('.fc-frame--board').forEach(el => {
    const s = el.querySelector('.fc-board__scroll'), f = plan.frames.find(x => x.id === el.dataset.frame), was = scrolls[el.dataset.frame];
    if (!s || !f) return;
    if (was && was.horizon === f.horizon) { s.scrollLeft = was.left; return; }
    const cur = s.querySelector('.fc-board__head.is-current'), prev = cur?.previousElementSibling;
    if (cur && prev?.classList.contains('is-past')) s.scrollLeft = Math.max(0, prev.getBoundingClientRect().left - s.querySelector('.fc-board__corner').getBoundingClientRect().right + s.scrollLeft);
  });
  stage.apply();
  if (cols) rowHeight(); else { syncBoards(); settleAll(); }
  renderDock(); renderToolbar(); renderSaved();
  restoreFocus(focus);
}

/** After every render of the free layout: if anything overlaps (whatever caused it), move it down and save. */
function settleAll() {
  if (!isSpatial(state.cls) || isColumns()) return;
  const before = state.plan.layouts[state.cls];
  const after = resolveAll(before, state.plan.frames);
  const moved = Object.keys(after).filter(k => after[k].y !== before[k].y);
  if (!moved.length) return;
  state.plan.layouts[state.cls] = after;
  for (const k of moved) { const el = document.getElementById('f-' + k); if (el) { el.classList.add('is-pushed'); el.style.top = after[k].y + 'px'; setTimeout(() => el.classList.remove('is-pushed'), 200); } }
  const b = bounds(Object.values(after));
  worldEl.style.width = b.x + b.w + 'px'; worldEl.style.height = b.y + b.h + 'px';
  persist();
}

/**
 * Boards grow and shrink with their content (e.g. when a week is opened up). Keep the saved height in step,
 * push frames below out of the way, and give the space back when the board shrinks again.
 */
function syncBoards() {
  if (!isSpatial(state.cls)) return;
  let layout = state.plan.layouts[state.cls];
  let changed = false;
  for (const f of state.plan.frames.filter(x => x.kind === 'board' && !x.collapsed)) {
    const el = document.getElementById('f-' + f.id);
    if (!el || !layout[f.id]) continue;
    const h = Math.ceil(el.offsetHeight / GRID) * GRID, old = layout[f.id].h;
    if (Math.abs(h - old) < GRID) continue;
    changed = true;
    const moved = state.displaced[f.id] || {};
    if (h < old) { for (const [k, dy] of Object.entries(moved)) if (layout[k]) layout[k].y -= dy; state.displaced[f.id] = {}; }
    layout[f.id].h = h;
    const before = Object.fromEntries(Object.entries(layout).map(([k, r]) => [k, r.y]));
    layout = pushDown(layout, state.plan.frames, f.id);
    const record = (state.displaced[f.id] ||= {});
    for (const [k, r] of Object.entries(layout)) { const dy = r.y - before[k]; if (dy) record[k] = (record[k] || 0) + dy; }
  }
  if (!changed) return;
  state.plan.layouts[state.cls] = layout;
  for (const [k, r] of Object.entries(layout)) {
    const el = document.getElementById('f-' + k);
    if (el && el.style.top !== r.y + 'px') { el.classList.add('is-pushed'); el.style.top = r.y + 'px'; setTimeout(() => el.classList.remove('is-pushed'), 200); }
  }
  const b = bounds(Object.values(layout));
  worldEl.style.width = b.x + b.w + 'px'; worldEl.style.height = b.y + b.h + 'px';
  persist();
}

function rememberFocus() {
  const a = document.activeElement;
  if (!a || !worldEl.contains(a)) return null;
  const card = a.closest('[data-item]'), fr = a.closest('[data-frame]');
  return { item: a.matches('.fc-card') ? card?.dataset.item : null, frame: fr?.dataset.frame, act: a.dataset.act, horizon: a.dataset.horizon };
}
function restoreFocus(f) {
  if (!f) return;
  let el = null;
  if (f.item) el = worldEl.querySelector(`.fc-card[data-item="${CSS.escape(f.item)}"]`);
  if (!el && f.frame && f.act) el = worldEl.querySelector(`[data-frame="${CSS.escape(f.frame)}"] [data-act="${f.act}"]${f.horizon ? `[data-horizon="${f.horizon}"]` : ''}`);
  el?.focus({ preventScroll: true });
}

function nextAction() {
  const p = state.plan, st = stability(p);
  if (!p.items.length && !p.accounts.length) return { label: 'Add your first cost', act: 'addItem', tier: 'must' };
  if (st.proposed) return { label: `Review ${st.proposed} ${st.proposed === 1 ? 'suggestion' : 'suggestions'}`, act: 'review' };
  const unsorted = (p.transactions || []).filter(x => !x.sort).length;
  if (unsorted) return { label: `Sort ${unsorted} ${unsorted === 1 ? 'payment' : 'payments'}`, act: 'sort' };
  if (!p.accounts.length) return { label: 'Add what’s in your accounts', act: 'addAccount' };
  if (!p.items.some(i => i.tier === 'income')) return { label: 'Add your money in', act: 'addItem', tier: 'income' };
  if (!st.stable && p.items.some(i => i.tier === 'cancel' && i.status === 'confirmed')) return { label: 'See what you could cancel', act: 'whatIf' };
  // Nothing urgent: point at what makes the plan truer.
  if (!(p.transactions || []).length) return { label: 'Import a bank statement', act: 'importStatement' };
  return { label: 'See what your spending says', act: 'spendingInsights' };
}
function renderDock() {
  const st = stability(state.plan), a = nextAction();
  $('#dock').innerHTML = `
    <span class="fc-dock__status">${st.stable ? `<span class="nb-status nb-status--done nb-status--sm" aria-hidden="true">${ICONS.check}</span>` : '<span class="nb-status nb-status--now nb-status--sm" aria-hidden="true"></span>'}
      <span class="fc-dock__text">${esc(describeRunway(st.runway))}</span></span>
    <button class="nb-button fc-dock__btn" data-act="${a.act}" ${a.tier ? `data-tier="${a.tier}"` : ''}>${esc(a.label)}</button>`;
  // Let the bottom fade reach just above the dock, however tall it is on this screen.
  const dock = $('#dock'), top = dock.getBoundingClientRect().top;
  document.documentElement.style.setProperty('--fc-dock-h', Math.max(60, Math.round(innerHeight - top)) + 'px');
}
function renderToolbar() {
  $('#planname').textContent = state.plan.meta.name;
  document.querySelectorAll('[data-act="mode"]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === state.mode)));
  $('#undo').disabled = !state.history.length;
}
function renderSaved() { $('#saved').textContent = state.saved ? 'Saved on this device' : 'Not saved. This browser is blocking storage, so save a copy.'; }

// ---------- stage ----------
const stage = createStage({
  stage: stageEl, world: worldEl,
  spatial: () => isSpatial(state.cls),
  editable: () => state.mode === 'plan',
  onView: v => { $('#zoompct').textContent = Math.round(v.scale * 100) + '%'; },
  getRect: id => {
    if (!isColumns()) return { ...rectOf(id) };
    const el = document.getElementById('f-' + id);
    return { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight }; // dragged relative to its place in the row
  },
  onFrameMove: (id, rect) => isColumns() ? reorderByDrop(id, rect.x) : commit(p => {
    const others = Object.entries(p.layouts[state.cls]).filter(([k]) => k !== id).map(([, r]) => r);
    p.layouts[state.cls][id] = snapRect(rect, others);
    settle(p, id);
  }),
  onFrameResize: (id, rect) => isColumns() ? commit(p => { p.layouts[state.cls][id].w = Math.max(240, Math.round(rect.w / GRID) * GRID); }) : commit(p => {
    const next = { ...rect, w: Math.round(rect.w / GRID) * GRID, h: Math.round(rect.h / GRID) * GRID };
    // A board's height follows its content; what the person drags to becomes its minimum height.
    if (p.frames.find(f => f.id === id)?.kind === 'board') next.minH = next.h; else delete next.minH;
    p.layouts[state.cls][id] = next;
    settle(p, id);
  }),
  // While resizing, show the frames below moving out of the way.
  onFrameResizing: (id, rect) => {
    if (isColumns()) return;
    const pushed = pushDown({ ...state.plan.layouts[state.cls], [id]: rect }, state.plan.frames, id);
    for (const [k, r] of Object.entries(pushed)) {
      if (k === id) continue;
      const el = document.getElementById('f-' + k);
      if (el) { el.style.top = r.y + 'px'; el.classList.toggle('is-pushed', r.y !== state.plan.layouts[state.cls][k].y); }
    }
  },
  onCardDrop: (source, target) => dropOn(source, target),
});
/** Zoom to show everything. On open, fit the width and start at the top instead, so text stays readable on desktop. */
function fitAll({ start = false } = {}) {
  if (!isSpatial(state.cls)) return;
  if (isColumns()) return stage.fit({ x: 0, y: 0, w: worldEl.scrollWidth, h: worldEl.scrollHeight }, { max: 1 });
  const layout = state.plan.layouts[state.cls] || {};
  const visible = state.plan.frames.filter(f => layout[f.id]).map(f => ({ ...layout[f.id], h: f.collapsed ? 64 : layout[f.id].h }));
  if (start && state.cls === 'desktop') stage.fit(bounds(visible), { max: 1, min: 0.6, widthOnly: true });
  else stage.fit(bounds(visible), { max: 1 });
}
const fitStart = () => fitAll({ start: true });
function gotoFrame(id, { flash } = {}) {
  const el = document.getElementById('f-' + id);
  if (!el) return;
  if (isSpatial(state.cls)) stage.fit(rectOf(id), { max: 1, pad: 120 });
  else el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (flash) { el.classList.add('is-flash'); setTimeout(() => el.classList.remove('is-flash'), 1400); }
}

/** The projected periods of a board, as it's currently shown. */
function boardRows(frameId) {
  const f = state.plan.frames.find(x => x.id === frameId);
  const cycle = boardCycle(f, state.plan);
  return project(state.plan, f.horizon, today(), { cycle, exclude: state.whatIf, includeProposed: state.withProposed, drill: f.horizon === 'year' ? state.drill[frameId] : null, pastWeeks: f.horizon === 'now' ? (state.cls === 'mobile' ? 2 : 4) : 0 });
}
const changePayment = (pl, itemId, orig, patch) => {
  const byDate = (pl.overrides ||= {})[itemId] ||= {};
  const next = { ...byDate[orig], ...patch };
  for (const k of Object.keys(next)) if (next[k] == null || (k === 'date' && next[k] === orig)) delete next[k];
  if (Object.keys(next).length) byDate[orig] = next; else delete byDate[orig];
  if (!Object.keys(byDate).length) delete pl.overrides[itemId];
};

/**
 * Something was dropped. Cards and chips can land on a tier list (re-tier), a custom list (add to it), or a board cell:
 * another row re-tiers the item; another week moves that one payment to the same weekday in the new week.
 */
function dropOn(source, target) {
  const itemId = source.dataset.item, item = itemById(itemId);
  if (!item) return;
  const fromList = source.closest('.fc-frame[data-kind="list"]')?.dataset.frame;
  if (target.matches('.fc-frame[data-drop]')) {
    const to = state.plan.frames.find(f => f.id === target.dataset.frame);
    if (to.kind === 'tier' && item.tier !== to.tier) return commit(pl => { pl.items.find(i => i.id === itemId).tier = to.tier; if (fromList) { const f = pl.frames.find(x => x.id === fromList); f.members = f.members.filter(m => m !== itemId); } }, `Moved ${item.name} to ${tierById(to.tier).label}`);
    if (to.kind === 'list' && !to.members.includes(itemId)) return commit(pl => { pl.frames.find(x => x.id === to.id).members.push(itemId); if (fromList) { const f = pl.frames.find(x => x.id === fromList); f.members = f.members.filter(m => m !== itemId); } }, `Added ${item.name} to ${frameTitle(to)}`);
    return;
  }
  // A board cell (table or phone agenda)
  const toTier = target.dataset.tier, toCol = Number(target.dataset.col);
  const fromCol = source.dataset.col != null ? Number(source.dataset.col) : null;
  const origs = (source.dataset.orig || '').split(',').filter(Boolean);
  const frameId = target.closest('.fc-frame').dataset.frame;
  const msgs = [];
  let dateChange = null;
  if (fromCol != null && toCol !== fromCol && source.closest('.fc-frame') === target.closest('.fc-frame')) {
    if (origs.length !== 1) { toast('That week has more than one payment of this. Open it to move them one at a time.', 3500); return; }
    const rows = boardRows(frameId), from = rows[fromCol], to = rows[toCol];
    const pm = payments(state.plan, item, from.start, from.end)?.find(x => x.orig === origs[0]);
    if (!pm) return;
    const offset = Math.max(0, daysBetween(from.start, pm.date));
    const date = [addDays(to.start, offset), addDays(to.end, -1)].sort()[0];
    dateChange = { orig: origs[0], date };
    msgs.push(`Moved ${item.name} to ${new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}. Remember to ask them to change the date.`);
  }
  const tierChange = toTier && toTier !== item.tier;
  if (tierChange) msgs.push(`Moved ${item.name} to ${tierById(toTier).label}`);
  if (!dateChange && !tierChange) return;
  commit(pl => {
    if (tierChange) pl.items.find(i => i.id === itemId).tier = toTier;
    if (dateChange) changePayment(pl, itemId, dateChange.orig, { date: dateChange.date });
  }, msgs.join(' '));
}

// ---------- menus ----------
let menuEl = null;
function closeMenu() { if (!menuEl) return; const opener = menuEl._opener; menuEl.remove(); menuEl = null; opener?.setAttribute('aria-expanded', 'false'); opener?.focus(); }
function openMenu(anchor, items) {
  closeMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'fc-menu'; menuEl.setAttribute('role', 'menu'); menuEl._opener = anchor;
  menuEl.innerHTML = items.map((it, i) => it === '-' ? '<div class="fc-menu__sep" role="separator"></div>'
    : it.heading ? `<div class="fc-menu__heading">${esc(it.heading)}</div>`
    : `<button role="${it.checked != null ? 'menuitemradio' : 'menuitem'}" ${it.checked != null ? `aria-checked="${it.checked}"` : ''} class="fc-menu__item${it.danger ? ' fc-menu__item--danger' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''}>
        <span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : ''}</button>`).join('');
  document.body.append(menuEl);
  const r = anchor.getBoundingClientRect(), w = menuEl.offsetWidth, h = menuEl.offsetHeight;
  menuEl.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  menuEl.style.top = (r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  const buttons = [...menuEl.querySelectorAll('button:not(:disabled)')];
  buttons[0]?.focus();
  menuEl.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; const it = items[+b.dataset.i]; closeMenu(); it.run(); });
  menuEl.addEventListener('keydown', e => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length].focus(); }
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeMenu(); }
  });
}
document.addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target) && !menuEl._opener.contains(e.target)) closeMenu(); });

function fileMenu(anchor) {
  openMenu(anchor, [
    { label: 'Save a copy…', hint: 'Download your plan as a file', kbd: KBD('S'), run: exportPlan },
    { label: 'Open a plan file…', kbd: KBD('O'), run: () => $('#fileinput').click() },
    { label: 'Import transactions…', hint: 'A CSV of your own, or a bank statement (CSV or OFX)', run: pickStatement },
    { label: 'Paste transactions…', hint: 'Type or paste rows: date, merchant, amount, category', run: () => pasteDialog() },
    { label: 'Download a CSV template', hint: 'Date, Merchant, Description, Amount, Category', run: downloadTemplate },
    { label: 'Bring in from your AI assistant…', run: assistantDialog },
    '-',
    { heading: 'Explore an example' },
    ...SAMPLES.map(s => ({ label: s.name, hint: s.hint, run: () => loadSample(s) })),
    '-',
    { label: 'Rename plan…', run: renamePlanDialog },
    { label: 'Start a new plan…', run: newPlanDialog },
    { label: 'Delete everything on this device…', danger: true, run: deleteAllDialog },
  ]);
}
function viewMenu(anchor) {
  const spatial = isSpatial(state.cls);
  const hasTx = !!(state.plan.transactions || []).length;
  if (FOCUS) return openMenu(anchor, [
    { label: 'All payments…', hint: 'Every regular payment in one list, to tidy up', run: paymentsDialog },
    { label: 'Sort your spending…', hint: hasTx ? 'Bills, budgets or unplanned' : 'Import a bank statement first', run: () => (hasTx ? sortDialog() : pickStatement()) },
    { label: 'What your spending says…', disabled: !hasTx, run: insightsDialog },
    { label: 'Appearance…', hint: 'Colour, light or dark', run: appearanceDialog },
    '-',
    { heading: 'Mode' },
    { label: 'Plan', hint: 'Add and change things', checked: state.mode === 'plan', run: () => setMode('plan') },
    { label: 'Review', hint: 'Read-only', checked: state.mode === 'review', run: () => setMode('review') },
    '-',
    { heading: 'Layout for' },
    ...[['auto', 'This screen (automatic)'], ['desktop', 'Desktop'], ['tablet', 'Tablet'], ['mobile', 'Phone']].map(([k, l]) => ({ label: l, checked: state.override === k, run: () => setOverride(k) })),
  ]);
  openMenu(anchor, [
    { label: 'Tidy up', hint: 'Pack frames neatly to fit the screen', disabled: !spatial || isColumns(), run: tidyUp },
    { label: 'Line up as columns', hint: 'Every frame side by side in one row, made for ultrawide', checked: isColumns(), disabled: !spatial, run: () => setArrange(isColumns() ? 'free' : 'columns') },
    { label: 'All payments…', hint: 'Every regular payment in one list, to tidy up', run: paymentsDialog },
    { label: 'Appearance…', hint: 'Colour, light or dark', run: appearanceDialog },
    ...(state.plan.frames.some(f => f.hidden) ? ['-', { heading: 'Show on the canvas' }, ...state.plan.frames.filter(f => f.hidden).sort((a, b) => a.order - b.order).map(f => ({
      label: frameTitle(f), hint: f.kind === 'tier' ? 'A list of this row' : '', run: () => { commit(p => { p.frames.find(x => x.id === f.id).hidden = false; }); requestAnimationFrame(() => gotoFrame(f.id, { flash: true })); } }))] : []),
    '-',
    { heading: 'Start again from a layout' },
    ...Object.entries(TEMPLATES).map(([k, t]) => ({ label: t.label, hint: t.hint, run: () => applyTemplate(k) })),
    '-',
    { heading: 'Mode' },
    { label: 'Plan', hint: 'Move, add and change things', checked: state.mode === 'plan', run: () => setMode('plan') },
    { label: 'Review', hint: 'Read-only and calm', checked: state.mode === 'review', run: () => setMode('review') },
    '-',
    { heading: 'Layout for' },
    ...[['auto', 'This screen (automatic)'], ['ultrawide', 'Ultrawide'], ['desktop', 'Desktop'], ['tablet', 'Tablet'], ['mobile', 'Phone']].map(([k, l]) => ({ label: l, checked: state.override === k, run: () => setOverride(k) })),
    '-',
    { label: 'Zoom to fit', disabled: !spatial, run: fitAll },
  ]);
}
function addMenu(anchor) {
  // The table's Add is the same dialog as a cell's + Add; accounts, imports and AI are links at its foot.
  if (FOCUS) return addHereDialog();
  openMenu(anchor, [
    { label: 'A cost or money in…', run: () => itemDialog(null) },
    { label: 'An account…', run: () => accountDialog(null) },
    { label: 'Something coming up…', run: () => eventDialog(null) },
    '-',
    { label: 'A list', hint: 'Group cards your own way', run: () => frameNameDialog(null, 'list') },
    { label: 'A note', run: () => addFrame({ kind: 'note', title: 'Note' }) },
    { label: 'A sticky note', hint: 'A yellow Post-it for quick reminders', run: () => { const f = addFrame({ kind: 'sticky' }); setTimeout(() => document.getElementById('n-' + f.id)?.focus({ preventScroll: true }), 350); } },
    { label: 'Another board', hint: 'Weeks, months or years across', run: () => addFrame({ kind: 'board', horizon: 'year' }) },
    '-',
    { label: 'Suggestions from your AI assistant…', run: assistantDialog },
  ]);
}
function frameMenu(anchor, id) {
  const f = state.plan.frames.find(x => x.id === id), spatial = isSpatial(state.cls);
  const sorted = [...state.plan.frames].sort((a, b) => a.order - b.order), idx = sorted.indexOf(f);
  const orientable = ['tier', 'list', 'events'].includes(f.kind);
  const strip = list => list.filter((it, i, all) => it !== '-' || (i > 0 && i < all.length - 1 && all[i - 1] !== '-'));
  const FOCUS_DROP = ['Expand', 'Collapse', 'Zoom to this', 'Earlier in reading order', 'Later in reading order', 'Rename…', 'Remove', 'Hide'];
  const show = items => openMenu(anchor, FOCUS ? strip(items.filter(it => it === '-' || !FOCUS_DROP.includes(it.label))) : items);
  show([
    ...(orientable ? [
      { label: 'Run across', hint: 'Left to right', checked: f.orientation === 'horizontal', run: () => setOrientation(f, 'horizontal') },
      { label: 'Run down', hint: 'Top to bottom', checked: f.orientation !== 'horizontal', run: () => setOrientation(f, 'vertical') },
      '-'] : []),
    ...(f.kind === 'board' ? [{ label: 'Show every item', hint: 'Open all columns', checked: !!f.showAll, run: () => commit(p => { const fr = p.frames.find(x => x.id === id); fr.showAll = !fr.showAll; delete state.expanded[id]; }) }, '-'] : []),
    ...(f.kind === 'board' ? [
      { heading: 'Lighter balance includes' },
      { label: 'Budgets only', hint: 'Planned spending like food and fuel', checked: secondIncludes(state.plan) === 'budgets', run: () => commit(p => { p.settings.second = 'budgets'; }, 'The lighter balance now includes budgets only') },
      { label: 'Budgets and buffers', hint: 'Everything, including cushions for the unexpected', checked: secondIncludes(state.plan) === 'all', run: () => commit(p => { p.settings.second = 'all'; }, 'The lighter balance now includes budgets and buffers') },
      '-'] : []),
    ...(f.kind === 'board' && f.horizon === 'year' ? [
      { heading: 'Columns' },
      { label: 'Calendar months', hint: '1st to the end of the month', checked: !f.monthCycle, run: () => commit(p => { delete p.frames.find(x => x.id === id).monthCycle; delete state.expanded[id]; }) },
      ...state.plan.items.filter(i => i.tier === 'income' && i.status === 'confirmed' && i.nextDate && ['monthly', 'four-weekly'].includes(i.frequency)).map(i => ({
        label: `Pay months: ${i.name}`, hint: 'Payday to the day before the next, so each month closes just before pay arrives', checked: f.monthCycle === i.id,
        run: () => commit(p => { p.frames.find(x => x.id === id).monthCycle = i.id; delete state.expanded[id]; }, 'Months now run payday to payday') })),
      '-'] : []),
    { label: f.collapsed ? 'Expand' : 'Collapse', run: () => commit(p => { p.frames.find(x => x.id === id).collapsed = !f.collapsed; settle(p, id); }) },
    { label: 'Zoom to this', disabled: !spatial, run: () => gotoFrame(id) },
    { label: 'Earlier in reading order', disabled: idx === 0, run: () => reorder(id, -1) },
    { label: 'Later in reading order', disabled: idx === sorted.length - 1, run: () => reorder(id, 1) },
    ...(['list', 'note', 'sticky', 'board', 'events'].includes(f.kind) ? [{ label: 'Rename…', run: () => frameNameDialog(f) }] : []),
    ...(['tier', 'runway', 'events'].includes(f.kind) ? ['-', { label: 'Hide', hint: 'Show it again from View', run: () => commit(p => { p.frames.find(x => x.id === id).hidden = true; for (const l of Object.values(p.layouts)) delete l[id]; }, `Hid ${frameTitle(f)}. Find it under View.`) }] : []),
    ...(['list', 'note', 'sticky', 'board'].includes(f.kind) ? ['-', { label: 'Remove', danger: true, run: () => commit(p => { p.frames = p.frames.filter(x => x.id !== id); for (const l of Object.values(p.layouts)) delete l[id]; }, `Removed ${frameTitle(f)}. ${UNDO}.`) }] : []),
  ]);
}

function setOrientation(f, o) {
  commit(p => {
    const fr = p.frames.find(x => x.id === f.id); fr.orientation = o;
    const r = p.layouts[state.cls]?.[f.id];
    if (r) { const s = defaultSize(fr, state.cls); Object.assign(r, { w: s.w, h: s.h }); }
    settle(p, f.id);
  });
}
function reorder(id, step) {
  commit(p => {
    const sorted = [...p.frames].sort((a, b) => a.order - b.order), i = sorted.findIndex(f => f.id === id), j = i + step;
    if (j < 0 || j >= sorted.length) return;
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
    sorted.forEach((f, k) => { f.order = k; });
  });
}
function addFrame(raw) {
  const f = cleanFrame({ ...raw, id: uid() }, state.plan.frames.length);
  commit(p => { p.frames.push(f); });
  requestAnimationFrame(() => gotoFrame(f.id, { flash: true }));
  return f;
}
function applyTemplate(key) {
  commit(p => {
    const cls = isSpatial(state.cls) ? state.cls : 'desktop';
    const { frames, layout } = arrange(p, key, cls);
    p.frames = frames;
    if (isSpatial(state.cls)) p.layouts[state.cls] = layout;
  }, `Arranged: ${TEMPLATES[key].label}`);
  requestAnimationFrame(fitStart);
}
function setMode(m) { state.mode = m; writePrefs(); render(); }
function setOverride(k) { state.override = k; writePrefs(); render(); requestAnimationFrame(fitStart); }

// ---------- dialogs ----------
let closeDialog = null;
function dialog(title, body, { wide = false } = {}) {
  // Start at the title unless the body asks for a field (forms focus their first input).
  const autofocusTitle = !body.includes('data-nb-autofocus');
  closeDialog?.();
  const sheet = state.cls === 'mobile';
  dialogEl.className = (sheet ? 'nb-sheet' : 'nb-dialog') + (wide ? ' fc-dialog--wide' : ''); // 'fc-dialog--full' is added by the caller when needed
  dialogEl.innerHTML = `${sheet ? '<div class="nb-sheet__grip"></div>' : ''}
    <div class="nb-dialog__head"><h2 class="nb-dialog__title" id="dialog-title" tabindex="-1" ${autofocusTitle ? 'data-nb-autofocus' : ''}>${esc(title)}</h2>
    <button class="nb-icon-button" data-nb-close aria-label="Close">${ICONS.x}</button></div><div class="fc-dialog-body">${body}</div>`;
  const close = overlay(dialogEl, { onClose: () => { if (closeDialog === close) closeDialog = null; dialogEl.innerHTML = ''; } });
  closeDialog = close;
  // Listeners go on this dialog's own body, so they disappear with it and never fire in a later dialog.
  close.body = dialogEl.querySelector('.fc-dialog-body');
  return close;
}
const field = (label, input, hint = '') => `<label class="nb-field"><span class="nb-field__label">${label}</span>${input}${hint ? `<span class="nb-field__hint">${hint}</span>` : ''}</label>`;
const moneyField = (name, value, label) => `<div class="nb-field"><label class="nb-field__label" for="f-${name}">${label}</label>
  <div class="nb-money"><span class="nb-money__unit">£</span><input class="nb-money__input" id="f-${name}" name="${name}" inputmode="decimal" autocomplete="off" value="${value ? esc(value) : ''}" placeholder="0"></div>
  <span class="nb-field__words" data-words-for="${name}" aria-live="polite"></span></div>`;
function wireWords(form) {
  form.querySelectorAll('.nb-money__input').forEach(inp => {
    const out = form.querySelector(`[data-words-for="${inp.name}"]`);
    if (!out) return; // part amounts don't read back in words
    const upd = () => { const n = Number(inp.value.replace(/[£,\s]/g, '')); out.textContent = inp.value && Number.isFinite(n) ? amountWords(n) : ''; inp.setAttribute('aria-invalid', String(!!inp.value && !Number.isFinite(n))); };
    inp.addEventListener('input', upd); upd();
  });
}
const lists = () => state.plan.frames.filter(f => f.kind === 'list');
const sentence = s => (s ? (/[.!?]$/.test(s.trim()) ? s.trim() : s.trim() + '.') : '');

function itemDialog(item, defaults = {}, { openCancel = false } = {}) {
  const isNew = !item;
  const it = item || cleanItem({ tier: defaults.tier || 'must', frequency: defaults.frequency || 'monthly', name: defaults.name || '' });
  const memberOf = new Set(lists().filter(l => l.members.includes(it.id) || (!item && defaults.list === l.id)).map(l => l.id));
  const close = dialog(isNew ? 'Add a cost or money in' : it.name, `
    <form class="nb-stack fc-form" id="itemform" novalidate>
      ${isNew ? `<div class="fc-presets" role="group" aria-label="Common things">${PRESETS.map((p, i) => `<button type="button" class="nb-chip nb-chip--sm" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div>` : ''}
      ${it.status === 'proposed' ? `<div class="nb-note"><span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span><p><strong>Suggested${it.source !== 'manual' ? ' · ' + esc(SOURCES[it.source]) : ''}.</strong> ${esc(sentence(it.reason) || 'Check the details, then confirm.')} It won’t count until you confirm it.</p></div>` : ''}
      ${field('Name', `<input class="nb-input" name="name" value="${esc(isNew ? defaults.name || '' : it.name)}" required autocomplete="off" ${defaults.name ? '' : 'data-nb-autofocus'}>`)}
      ${moneyField('amount', it.amount || '', 'Amount').replace(defaults.name ? 'autocomplete="off"' : '\u0000', 'autocomplete="off" data-nb-autofocus')}
      ${field('How often', `<select class="nb-select" name="frequency">${Object.entries(FREQUENCIES).map(([k, f]) => `<option value="${k}" ${k === it.frequency ? 'selected' : ''}>${k === 'once' ? 'Just once' : f.label[0].toUpperCase() + f.label.slice(1)}</option>`).join('')}</select>`)}
      ${field('Next payment', `<input class="nb-input" type="date" name="nextDate" value="${esc(it.nextDate || '')}">`, 'Optional. Lets the weekly view show the right week.')}
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Where it goes</legend>
        <ul class="nb-choices">${TIERS.map(t => `<li><label class="nb-choice"><input type="radio" name="tier" value="${t.id}" ${t.id === it.tier ? 'checked' : ''}><span class="nb-choice__text"><strong>${esc(t.label)}</strong><small>${esc(t.hint)}</small></span></label></li>`).join('')}</ul>
      </fieldset>
      <fieldset class="fc-fieldset" data-when-tier="buffer"><legend class="nb-field__label">Is this a budget or a buffer?</legend>
        <ul class="nb-choices">
          <li><label class="nb-choice"><input type="radio" name="cushion" value="no" ${!it.cushion ? 'checked' : ''}><span class="nb-choice__text"><strong>A budget</strong><small>Planned spending you’ll really need, like food, fuel or kids’ costs.</small></span></label></li>
          <li><label class="nb-choice"><input type="radio" name="cushion" value="yes" ${it.cushion ? 'checked' : ''}><span class="nb-choice__text"><strong>A buffer</strong><small>A cushion for the unexpected. You may not spend it.</small></span></label></li>
        </ul></fieldset>
      ${lists().length ? `<fieldset class="fc-fieldset"><legend class="nb-field__label">Also in your lists</legend>
        <ul class="nb-choices">${lists().map(l => `<li><label class="nb-choice"><input type="checkbox" name="list" value="${esc(l.id)}" ${memberOf.has(l.id) ? 'checked' : ''}><span class="nb-choice__text"><strong>${esc(frameTitle(l))}</strong></span></label></li>`).join('')}</ul></fieldset>` : ''}
      <details class="nb-disclosure fc-parts" ${it.parts?.length ? 'open' : ''}><summary>What’s in this payment?${it.parts?.length ? ` <small>${it.parts.length} parts</small>` : ''}</summary>
        <div class="nb-stack">
          <p class="nb-small">For one payment that covers several things, like an Apple, Google or Amazon bill, list what’s in it.</p>
          <div class="fc-parts__rows">${(it.parts || []).map(partRow).join('')}</div>
          <button type="button" class="fc-add__btn" data-do="addPart">${ICONS.plus}<span>Add a part</span></button>
          <p class="nb-small" id="partsum" aria-live="polite"></p>
        </div></details>
      <details class="nb-disclosure"><summary>Start and end dates, notes</summary>
        <div class="nb-stack">
          ${field('Starts', `<input class="nb-input" type="date" name="startDate" value="${esc(it.startDate || '')}">`, 'If it hasn’t started yet, like a new tenancy.')}
          ${field('Ends', `<input class="nb-input" type="date" name="endDate" value="${esc(it.endDate || '')}">`, 'For example, when maintenance or a loan stops.')}
          ${field('Notes', `<textarea class="nb-textarea" name="notes" rows="3">${esc(it.notes || '')}</textarea>`)}
        </div></details>
      ${!isNew && it.tier !== 'income' && it.status === 'confirmed' ? `<details class="nb-disclosure" ${openCancel ? 'open' : ''}><summary>Cancelling this</summary>
        <div class="nb-stack fc-small">
          <p>Check for a notice period or a minimum term first. Cancel with the company directly, in writing or email if you can, and keep the confirmation.</p>
          <p>For card subscriptions you can also ask your bank to stop future payments. Direct debits can be cancelled in your banking app.</p>
          <p>${it.nextDate ? `Then watch for the next payment, due around ${esc(it.nextDate)}.` : 'Then check your next statement to make sure it has stopped.'}</p>
          <button type="button" class="nb-button nb-button--secondary" data-do="cancelled">I’ve cancelled this</button>
        </div></details>` : ''}
      <p class="nb-field__error" id="itemerror" role="alert" hidden></p>
      <div class="nb-dialog__actions">
        ${it.status === 'proposed' ? '<button type="submit" class="nb-button" data-do="confirm">Confirm</button>' : `<button type="submit" class="nb-button">${isNew ? 'Add' : 'Save'}</button>`}
        ${!isNew ? `<button type="button" class="nb-text-button nb-text-button--danger" data-do="delete">${it.status === 'proposed' ? 'Remove suggestion' : 'Delete'}</button>` : ''}
        ${it.status === 'cancelled' ? '<button type="button" class="nb-text-button" data-do="restore">It’s still going out</button>' : ''}
      </div>
    </form>`);
  const form = $('#itemform');
  wireWords(form);
  const showTier = () => { const t = form.querySelector('input[name="tier"]:checked')?.value; form.querySelectorAll('[data-when-tier]').forEach(el => { el.hidden = el.dataset.whenTier !== t; }); };
  form.addEventListener('change', e => { if (e.target.name === 'tier') showTier(); });
  showTier();
  const partsSum = () => {
    const amts = [...form.querySelectorAll('[name="partAmount"]')].map(x => Number(x.value.replace(/[£,\s]/g, '')) || 0);
    const out = $('#partsum'); if (!amts.length) { out.textContent = ''; return; }
    const sum = Math.round(amts.reduce((s, a) => s + a, 0) * 100) / 100, total = Number(form.amount.value.replace(/[£,\s]/g, '')) || 0;
    const diff = Math.round((total - sum) * 100) / 100;
    out.innerHTML = `Parts add up to <strong>${esc(money(sum))}</strong>${diff > 0 ? `, ${esc(money(diff))} less than the payment` : diff < 0 ? `, ${esc(money(-diff))} more than the payment` : ', the same as the payment'}.
      ${diff ? `<button type="button" class="nb-text-button" data-do="useParts">Set the payment to ${esc(money(sum))}</button>` : ''}`;
  };
  form.addEventListener('input', e => { if (e.target.closest('.fc-parts') || e.target.name === 'amount') partsSum(); });
  partsSum();
  form.addEventListener('click', e => {
    const pd = e.target.closest('[data-do]')?.dataset.do;
    if (pd === 'addPart') { form.querySelector('.fc-parts__rows').insertAdjacentHTML('beforeend', partRow()); form.querySelector('.fc-parts__rows .fc-part:last-child input').focus(); partsSum(); return; }
    if (pd === 'removePart') { e.target.closest('.fc-part').remove(); partsSum(); return; }
    if (pd === 'splitPart') {
      const part = it.parts.find(x => x.id === e.target.closest('.fc-part').dataset.part);
      if (!part) return;
      const created = cleanItem({ name: part.name, amount: part.amount, frequency: it.frequency, nextDate: it.nextDate, tier: it.tier === 'nice' ? 'cancel' : it.tier, notes: `Split out of ${it.name}. It’s still paid through that bill until you change it.` });
      close();
      commit(pl => {
        const parent = pl.items.find(x => x.id === it.id);
        parent.parts = parent.parts.filter(x => x.id !== part.id);
        if (!parent.parts.length) delete parent.parts;
        parent.amount = Math.round((parent.amount - part.amount) * 100) / 100;
        pl.items.push(created);
      }, `${part.name} is now its own item. Choose its row.`);
      setTimeout(() => itemDialog(itemById(created.id)), 250);
      return;
    }
    if (pd === 'useParts') { const sum = [...form.querySelectorAll('[name="partAmount"]')].reduce((s, x) => s + (Number(x.value.replace(/[£,\s]/g, '')) || 0), 0); form.amount.value = Math.round(sum * 100) / 100; form.amount.dispatchEvent(new Event('input')); partsSum(); return; }
    const pre = e.target.closest('[data-preset]');
    if (pre) {
      const p = PRESETS[+pre.dataset.preset];
      form.name.value = p.name; form.frequency.value = p.frequency;
      form.querySelector(`input[name="tier"][value="${p.tier}"]`).checked = true; showTier();
      form.querySelector(`input[name="cushion"][value="${/unexpected/i.test(p.name) ? 'yes' : 'no'}"]`).checked = true;
      form.amount.focus();
      return;
    }
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'delete') { close(); commit(pl => { pl.items = pl.items.filter(i => i.id !== it.id); delete pl.overrides?.[it.id]; pl.frames.forEach(f => { if (f.members) f.members = f.members.filter(m => m !== it.id); if (f.monthCycle === it.id) delete f.monthCycle; }); }, `Removed ${it.name}. ${UNDO}.`); }
    if (act === 'cancelled') { close(); commit(pl => { pl.items.find(i => i.id === it.id).status = 'cancelled'; }, `Marked ${it.name} as cancelled`); }
    if (act === 'restore') { close(); commit(pl => { pl.items.find(i => i.id === it.id).status = 'confirmed'; }); }
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim(), amount = Number(String(fd.get('amount')).replace(/[£,\s]/g, ''));
    const err = $('#itemerror');
    if (!name) { err.textContent = 'Give it a name, like “Rent”.'; err.hidden = false; form.name.focus(); return; }
    if (!Number.isFinite(amount) || amount <= 0) { err.textContent = 'Add the amount in pounds, like 950 or 12.99.'; err.hidden = false; form.amount.focus(); return; }
    const names = fd.getAll('partName'), amts = fd.getAll('partAmount');
    const parts = names.map((n, k) => ({ id: it.parts?.[k]?.id, name: String(n).trim(), amount: amts[k] })).filter(pt => pt.name || Number(String(pt.amount).replace(/[£,\s]/g, '')));
    const next = cleanItem({ ...it, parts, cushion: fd.get('cushion') === 'yes', name, amount, frequency: fd.get('frequency'), tier: fd.get('tier'), nextDate: fd.get('nextDate'), startDate: fd.get('startDate'), endDate: fd.get('endDate'), notes: fd.get('notes'),
      status: e.submitter?.dataset.do === 'confirm' ? 'confirmed' : it.status });
    const chosen = new Set(fd.getAll('list'));
    close();
    commit(pl => {
      const i = pl.items.findIndex(x => x.id === it.id);
      if (i >= 0) pl.items[i] = next; else pl.items.push(next);
      for (const l of pl.frames.filter(f => f.kind === 'list')) {
        const has = l.members.includes(next.id);
        if (chosen.has(l.id) && !has) l.members.push(next.id);
        if (!chosen.has(l.id) && has) l.members = l.members.filter(m => m !== next.id);
      }
    }, isNew ? `Added ${next.name} to ${tierById(next.tier).label}` : 'Saved');
  });
}

function accountDialog(acc) {
  const isNew = !acc;
  const a = acc || cleanAccount({ name: '', type: 'current' });
  const close = dialog(isNew ? 'Add an account' : a.name, `
    <form class="nb-stack fc-form" id="accform" novalidate>
      ${a.status === 'proposed' ? `<div class="nb-note"><span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span><p><strong>Suggested.</strong> Check the balance, then confirm.</p></div>` : ''}
      ${field('Name', `<input class="nb-input" name="name" value="${esc(a.name)}" placeholder="e.g. Everyday account" autocomplete="off" data-nb-autofocus>`)}
      ${field('Type', `<select class="nb-select" name="type">${Object.entries(ACCOUNT_TYPES).map(([k, l]) => `<option value="${k}" ${k === a.type ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`)}
      ${moneyField('balance', a.balance ? Math.abs(a.balance) : '', 'Balance <small>(for cards and loans, what you owe)</small>')}
      ${field('Balance on', `<input class="nb-input" type="date" name="asOf" value="${today()}" max="${today()}">`, a.asOf ? `Last updated ${esc(updatedWords(a.asOf))}. If this balance is from an earlier day, change the date: anything due since is taken off.` : 'Not updated before. If this balance is from an earlier day, change the date.')}
      <label class="nb-choice" data-for="cash"><input type="checkbox" name="overdrawn" ${a.balance < 0 ? 'checked' : ''}><span class="nb-choice__text"><strong>This account is overdrawn</strong><small>The balance is below zero.</small></span></label>
      <label class="nb-choice" data-for="cash"><input type="checkbox" name="liquid" ${a.liquid ? 'checked' : ''}><span class="nb-choice__text"><strong>Count this as money available</strong><small>Untick for savings you can’t reach, like a fixed-term bond.</small></span></label>
      <label class="nb-field" data-for="credit"><span class="nb-field__label">Credit limit <small>(optional)</small></span><input class="nb-input" name="limit" inputmode="decimal" value="${a.limit || ''}" placeholder="0" autocomplete="off"></label>
      <label class="nb-choice" data-for="debt"><input type="checkbox" name="countOwed" ${a.countOwed ? 'checked' : ''}><span class="nb-choice__text"><strong>Take this off my money now</strong><small>Leave unticked if its repayment is already in Must pay, so it isn’t counted twice.</small></span></label>
      <div class="nb-privacy">${ICONS.lock}<p>Only stored in this browser. Finance Canvas never connects to your bank and can’t move money.</p></div>
      <div class="nb-dialog__actions">
        <button type="submit" class="nb-button">${a.status === 'proposed' ? 'Confirm' : isNew ? 'Add' : 'Save'}</button>
        ${!isNew ? '<button type="button" class="nb-text-button nb-text-button--danger" data-do="delete">Remove</button>' : ''}
      </div>
    </form>`);
  const form = $('#accform');
  wireWords(form);
  const showFor = () => {
    const ty = form.type.value, kind = isDebt(ty) ? 'debt' : ['current', 'savings', 'cash'].includes(ty) ? 'cash' : 'asset';
    form.querySelectorAll('[data-for]').forEach(el => { el.hidden = !(el.dataset.for === kind || (el.dataset.for === 'credit' && ty === 'credit')); });
  };
  form.type.addEventListener('change', showFor); showFor();
  form.addEventListener('click', e => { if (e.target.closest('[data-do="delete"]')) { close(); commit(p => { p.accounts = p.accounts.filter(x => x.id !== a.id); }, `Removed. ${UNDO}.`); } });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const amount = Math.abs(Number(String(fd.get('balance') || '0').replace(/[£,\s−-]/g, '')) || 0);
    const debt = isDebt(fd.get('type'));
    const next = cleanAccount({ ...a, name: fd.get('name'), type: fd.get('type'), balance: !debt && fd.get('overdrawn') ? -amount : amount, liquid: !!fd.get('liquid'), countOwed: debt && !!fd.get('countOwed'), limit: fd.get('limit'), status: 'confirmed', asOf: (fd.get('asOf') && fd.get('asOf') <= today() ? fd.get('asOf') : today()) });
    close();
    commit(p => { const i = p.accounts.findIndex(x => x.id === a.id); if (i >= 0) p.accounts[i] = next; else p.accounts.push(next); }, isNew ? 'Account added' : 'Saved');
  });
}

function eventDialog(ev) {
  const isNew = !ev;
  const e0 = ev || cleanEvent({ name: '', direction: 'out' });
  const close = dialog(isNew ? 'Something coming up' : e0.name, `
    <form class="nb-stack fc-form" id="evform" novalidate>
      <p class="nb-small">A one-off change on a date: a settlement, a deposit, a final bill, a bonus.</p>
      ${field('What is it?', `<input class="nb-input" name="name" value="${esc(e0.name)}" autocomplete="off" data-nb-autofocus>`)}
      ${field('When', `<input class="nb-input" type="date" name="date" value="${esc(e0.date)}">`)}
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Money</legend>
        <div class="nb-segmented" role="radiogroup">${[['in', 'Coming in'], ['out', 'Going out']].map(([k, l]) => `<label class="fc-seg-radio"><input type="radio" name="direction" value="${k}" ${e0.direction === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      </fieldset>
      ${moneyField('amount', e0.amount || '', 'Amount')}
      <div class="nb-dialog__actions">
        <button type="submit" class="nb-button">${e0.status === 'proposed' ? 'Confirm' : isNew ? 'Add' : 'Save'}</button>
        ${!isNew ? '<button type="button" class="nb-text-button nb-text-button--danger" data-do="delete">Remove</button>' : ''}
      </div>
    </form>`);
  const form = $('#evform');
  wireWords(form);
  form.addEventListener('click', e => { if (e.target.closest('[data-do="delete"]')) { close(); commit(p => { p.events = p.events.filter(x => x.id !== e0.id); }, `Removed. ${UNDO}.`); } });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = cleanEvent({ ...e0, name: fd.get('name'), date: fd.get('date'), direction: fd.get('direction'), amount: fd.get('amount'), status: 'confirmed' });
    close();
    commit(p => { const i = p.events.findIndex(x => x.id === e0.id); if (i >= 0) p.events[i] = next; else p.events.push(next); }, isNew ? 'Added' : 'Saved');
  });
}

function frameNameDialog(f, kind) {
  const close = dialog(f ? 'Rename' : 'New list', `
    <form class="nb-stack" id="nameform">${field('Name', `<input class="nb-input" name="title" value="${esc(f ? frameTitle(f) : '')}" placeholder="${kind === 'list' ? 'e.g. Ask the solicitor' : ''}" data-nb-autofocus>`)}
    <div class="nb-dialog__actions"><button class="nb-button">${f ? 'Save' : 'Create list'}</button></div></form>`);
  $('#nameform').addEventListener('submit', e => {
    e.preventDefault();
    const title = new FormData(e.target).get('title').trim();
    close();
    if (f) commit(p => { p.frames.find(x => x.id === f.id).title = title.slice(0, 80); });
    else addFrame({ kind: 'list', title: title || 'My list', orientation: 'vertical' });
  });
}

function renamePlanDialog() {
  const close = dialog('Rename plan', `<form class="nb-stack" id="pform">${field('Name', `<input class="nb-input" name="name" value="${esc(state.plan.meta.name)}" data-nb-autofocus>`)}
    <div class="nb-dialog__actions"><button class="nb-button">Save</button></div></form>`);
  $('#pform').addEventListener('submit', e => { e.preventDefault(); const n = new FormData(e.target).get('name').trim(); close(); commit(p => { p.meta.name = n.slice(0, 120) || 'My plan'; }); });
}

function reviewDialog() {
  const p = state.plan;
  const rows = [
    ...p.accounts.filter(a => a.status === 'proposed').map(a => ({ kind: 'accounts', id: a.id, title: a.name, sub: `${ACCOUNT_TYPES[a.type]} · ${money(a.balance)}` })),
    ...p.items.filter(i => i.status === 'proposed').map(i => ({ kind: 'items', id: i.id, title: i.name, sub: `${money(i.amount)} ${per(i.frequency)} · ${tierById(i.tier).label}${i.reason ? ' · ' + i.reason : ''}` })),
    ...p.events.filter(e => e.status === 'proposed').map(e => ({ kind: 'events', id: e.id, title: e.name, sub: `${e.date} · ${e.direction === 'in' ? '+' : '−'}${money(e.amount)}` })),
  ];
  if (!rows.length) { toast('Nothing waiting for review'); return; }
  const close = dialog('Review suggestions', `
    <form class="nb-stack" id="revform">
      <p class="nb-small">These came from ${rows.length === 1 ? 'a suggestion' : 'suggestions'}, not from you. Clear anything that looks wrong. You can change tiers on the canvas afterwards.</p>
      <ul class="nb-choices fc-review">${rows.map(r => `<li><label class="nb-choice"><input type="checkbox" name="pick" value="${r.kind}:${esc(r.id)}" checked><span class="nb-choice__text"><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></span></label></li>`).join('')}</ul>
      <div class="nb-dialog__actions">
        <button class="nb-button" data-do="confirm">Confirm selected</button>
        <button type="button" class="nb-button nb-button--secondary" data-do="later">Decide later</button>
        <button type="button" class="nb-text-button nb-text-button--danger" data-do="remove">Remove selected</button>
      </div>
    </form>`, { wide: true });
  const form = $('#revform');
  const picked = () => new FormData(form).getAll('pick').map(v => v.split(':'));
  const apply = fn => commit(pl => { for (const [k, id] of picked()) fn(pl, k, id); });
  form.addEventListener('submit', e => { e.preventDefault(); const n = picked().length; close(); apply((pl, k, id) => { pl[k].find(x => x.id === id).status = 'confirmed'; }); toast(`Confirmed ${n}`); });
  form.addEventListener('click', e => {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'later') close();
    if (act === 'remove') { const n = picked().length; close(); apply((pl, k, id) => { pl[k] = pl[k].filter(x => x.id !== id); }); toast(`Removed ${n}. ${UNDO}.`); }
  });
}

function assistantDialog() {
  const close = dialog('Bring in from your AI assistant', `
    <div class="nb-stack">
      <ol class="fc-steps">
        <li><strong>Open your AI assistant</strong> with a finance connector switched on, for example Claude with Era Context.</li>
        <li><strong>Copy this message and send it.</strong> It asks your assistant to read your accounts and reply with suggestions in a format this page understands.
          <textarea class="nb-textarea nb-textarea--mono fc-prompt" readonly rows="6" aria-label="Message for your assistant">${esc(ASSISTANT_PROMPT)}</textarea>
          <button class="nb-button nb-button--secondary" data-do="copy">Copy message</button></li>
        <li><strong>Paste its reply here.</strong> The whole reply is fine; we’ll find the JSON in it.
          <textarea class="nb-textarea nb-textarea--mono" id="pastebox" rows="6" placeholder='{"format": "finance-canvas-proposal", …}' aria-label="Your assistant’s reply"></textarea></li>
      </ol>
      <p class="nb-field__error" id="pasteerror" role="alert" hidden></p>
      <div class="nb-privacy">${ICONS.lock}<p>Your assistant reads your bank data with its own connector, under its own terms. Only what you paste here reaches this page, and it stays in this browser. Suggestions don’t count until you confirm them.</p></div>
      <div class="nb-dialog__actions"><button class="nb-button" data-do="paste">Add suggestions</button></div>
    </div>`, { wide: true });
  close.body.addEventListener('click', async function onClick(e) {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (!act) return;
    if (act === 'copy') { toast((await copy(ASSISTANT_PROMPT)) ? 'Message copied' : 'Couldn’t copy. Select the text and copy it instead.'); }
    if (act === 'paste') {
      const text = $('#pastebox').value;
      try { const raw = parseLoose(text); close.body.removeEventListener('click', onClick); close(); incoming(raw, 'assistant'); }
      catch (err) { const el = $('#pasteerror'); el.textContent = err.message; el.hidden = false; }
    }
  });
}

/** Pull a JSON object out of pasted text: a bare object, or the first ```json block in an assistant's reply. */
function parseLoose(text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Paste your assistant’s reply first.');
  const block = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = block ? block[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  try { return JSON.parse(candidate); } catch { throw new Error('We couldn’t read that. Ask your assistant to reply with just the JSON block, then paste it again.'); }
}

function incoming(raw, via) {
  let kind;
  try { kind = detect(raw); } catch (e) { toast(e.message, 4000); return; }
  if (kind === 'proposal') {
    const res = mergeProposal(state.plan, raw);
    commit(p => { Object.assign(p, res.plan); });
    const parts = [res.added && `${res.added} new`, res.updated && `${res.updated} updated`, res.skipped && `${res.skipped} already in your plan`].filter(Boolean).join(', ');
    toast(`Suggestions: ${parts || 'nothing new'}`, 3500);
    if (res.added || res.updated) setTimeout(reviewDialog, 400);
    return;
  }
  let plan;
  try { plan = normalisePlan(raw); } catch (e) { toast(e.message, 4000); return; }
  const empty = !state.plan.items.length && !state.plan.accounts.length && !state.plan.events.length;
  if (empty || via === 'sample-confirmed') { replacePlan(plan); return; }
  const close = dialog('Open this plan?', `
    <div class="nb-stack"><p>“${esc(plan.meta.name)}” will replace the plan on this device. Save a copy of your current plan first if you want to keep it.</p>
    <div class="nb-dialog__actions"><button class="nb-button" data-do="open">Open it</button><button class="nb-button nb-button--secondary" data-do="save">Save a copy first</button></div></div>`);
  close.body.addEventListener('click', function onClick(e) {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'save') exportPlan();
    if (act === 'open') { close.body.removeEventListener('click', onClick); close(); replacePlan(plan); }
  });
}
function replacePlan(plan) {
  state.history.push(JSON.stringify(state.plan));
  state.plan = plan; state.periods = {};
  persist(); render(); requestAnimationFrame(fitStart);
  toast(`Opened ${plan.meta.name}`);
}

async function loadSample(s) {
  try {
    const res = await fetch(s.file);
    if (!res.ok) throw new Error();
    incoming(await res.json(), 'sample');
  } catch { toast('Couldn’t load the example. If you opened this file directly, run it from a local server.', 4000); }
}

function newPlanDialog() {
  const close = dialog('Start a new plan?', `<div class="nb-stack"><p>This clears the plan on this device. Save a copy first if you want to keep it.</p>
    <div class="nb-dialog__actions"><button class="nb-button" data-do="new">Start fresh</button><button class="nb-button nb-button--secondary" data-do="save">Save a copy first</button></div></div>`);
  close.body.addEventListener('click', function onClick(e) {
    const act = e.target.closest('[data-do]')?.dataset.do;
    if (act === 'save') exportPlan();
    if (act === 'new') { close.body.removeEventListener('click', onClick); close(); startBlank(); }
  });
}
function startBlank() {
  const plan = createPlan();
  const { frames, layout } = arrange(plan, 'weeks', isSpatial(state.cls) ? state.cls : 'desktop');
  plan.frames = frames;
  if (FOCUS) plan.frames.filter(f => f.kind === 'board').forEach(f => { f.horizon = 'year'; });
  if (isSpatial(state.cls)) plan.layouts[state.cls] = layout;
  replacePlan(plan);
}

function deleteAllDialog() {
  dialog('Delete everything on this device', `<div class="nb-stack">
    <p>This removes your plan from this browser. It can’t be undone. Any copies you’ve saved as files are not affected.</p>
    <button class="nb-button fc-hold" data-hold="delete"><span>Press and hold to delete</span></button>
    <p class="nb-small">Holding stops this happening by accident.</p></div>`);
}
onHold(dialogEl, '[data-hold="delete"]', () => {
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
  state.history = [];
  closeDialog?.();
  state.plan = createPlan(); persist(); render();
  toast('Deleted from this device');
  setTimeout(welcomeDialog, 600);
}, 1200);

function searchDialog() {
  const close = dialog('Find', `<div class="nb-stack">
    <input class="nb-input" id="q" placeholder="A payee, a list, a tier…" autocomplete="off" aria-label="Search" data-nb-autofocus>
    <ul class="fc-results" id="results" role="listbox" aria-label="Results"></ul></div>`);
  const q = $('#q'), out = $('#results');
  const all = () => [
    ...state.plan.frames.map(f => ({ type: 'frame', id: f.id, label: frameTitle(f), sub: 'Frame' })),
    ...state.plan.items.map(i => ({ type: 'item', id: i.id, label: i.name, sub: `${money(i.amount)} ${per(i.frequency)} · ${tierById(i.tier).label}` })),
    ...state.plan.events.map(e => ({ type: 'event', id: e.id, label: e.name, sub: `Coming up · ${e.date}` })),
  ];
  let results = [];
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    results = all().filter(r => !s || r.label.toLowerCase().includes(s)).slice(0, 30);
    out.innerHTML = results.map((r, i) => `<li><button class="fc-result" data-r="${i}"><span>${esc(r.label)}</span><small>${esc(r.sub)}</small></button></li>`).join('') || '<li class="nb-small">Nothing found.</li>';
  };
  const go = r => {
    close();
    if (r.type === 'frame') return gotoFrame(r.id, { flash: true });
    if (r.type === 'item') return itemDialog(itemById(r.id));
    const fid = r.type === 'event' ? state.plan.frames.find(f => f.kind === 'events')?.id
      : (() => { const it = state.plan.items.find(i => i.id === r.id); return state.plan.frames.find(f => f.kind === 'tier' && f.tier === it.tier)?.id; })();
    if (fid) {
      if (state.plan.frames.find(f => f.id === fid).collapsed) commit(p => { p.frames.find(f => f.id === fid).collapsed = false; });
      gotoFrame(fid);
      requestAnimationFrame(() => { const el = worldEl.querySelector(`[data-${r.type}="${CSS.escape(r.id)}"]`); el?.classList.add('is-flash'); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest' }); setTimeout(() => el?.classList.remove('is-flash'), 1400); });
    }
  };
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && results[0]) go(results[0]); });
  out.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) go(results[+b.dataset.r]); });
  draw();
}

// ---------- breakdowns: every total can be opened to see what it's made of ----------
function partsList(item, factor = 1) {
  if (!item?.parts?.length) return '';
  const gap = Math.round((item.amount - partsTotal(item)) * factor * 100) / 100;
  return `<ul class="fc-bd__parts" aria-label="Made up of">${item.parts.map(pt => `<li><span>${esc(pt.name)}</span><b>${esc(money(pt.amount * factor))}</b></li>`).join('')}
    ${Math.abs(gap) >= 0.01 ? `<li class="fc-bd__gap"><span>${gap > 0 ? 'Not accounted for' : 'Parts come to more than the payment'}</span><b>${esc(money(Math.abs(gap)))}</b></li>` : ''}</ul>`;
}
function bdRow(item, amount, meta) {
  const factor = item.amount ? amount / item.amount : 1;
  return `<li class="fc-bd__item"><button class="fc-bd__row" data-open-item="${esc(item.id)}">
      <span class="fc-bd__name">${esc(item.name)}<small>${esc(meta)}</small></span><b>${esc(money(amount))}</b></button>${partsList(item, factor)}</li>`;
}
const fmtDay = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const itemById = id => state.plan.items.find(i => i.id === id);

function breakdownDialog(frameId, data) {
  const f = state.plan.frames.find(x => x.id === frameId);
  const tier = data.tier ? tierById(data.tier) : null;
  let title, body;
  if (data.monthly) {
    const items = (data.list ? f.members.map(itemById).filter(Boolean) : state.plan.items.filter(i => i.tier === data.tier)).filter(i => counts(i));
    const total = items.reduce((s, i) => s + monthly(i), 0);
    title = `${data.list ? frameTitle(f) : tier.label}, each month`;
    body = `<ul class="fc-bd" role="list">${items.sort((a, b) => monthly(b) - monthly(a)).map(i => bdRow(i, Math.round(monthly(i) * 100) / 100,
        `${money(i.amount)} ${per(i.frequency)}${i.frequency !== 'monthly' && i.frequency !== 'once' ? ' · averaged per month' : ''}`)).join('')}</ul>
      <div class="nb-sum"><span class="nb-sum__label">Each month</span><span class="nb-sum__total">${esc(money(Math.round(total)))}</span></div>`;
  } else {
    const rows = project(state.plan, f.horizon, today());
    const metaFor = (i, item) => [i.dates.length ? (i.dates.length === 1 ? 'Due ' : `${i.dates.length} payments: `) + i.dates.map(fmtDay).join(', ') : `${money(item.amount)} ${per(item.frequency)}, spread over the period`, item.source !== 'manual' ? SOURCES[item.source] : ''].filter(Boolean).join(' · ');
    const tierBlock = (p, tid, heading) => {
      const tt = p.tiers[tid];
      if (!tt) return '';
      return `${heading ? `<h3 class="fc-subhead">${esc(tierById(tid).label)} <span>${esc(money(Math.round(tt.total)))}</span></h3>` : ''}
        <ul class="fc-bd" role="list">${tt.items.map(i => bdRow(itemById(i.id), i.spread ? Math.round(i.amount) : i.amount, metaFor(i, itemById(i.id)))).join('')}</ul>`;
    };
    if (data.col != null && data.tier) {
      const p = rows[+data.col], tt = p.tiers[data.tier];
      title = `${tier.label} · ${p.label}`;
      body = `${tierBlock(p, data.tier, false)}<div class="nb-sum"><span class="nb-sum__label">${esc(p.label)}</span><span class="nb-sum__total">${esc(money(Math.round(tt?.total || 0)))}</span></div>`;
    } else if (data.col != null) {
      const p = rows[+data.col];
      const hasAccounts = state.plan.accounts.some(a => a.status === 'confirmed');
      title = p.label + (p.sub ? ` (${p.sub})` : '');
      // The first column starts today: show what already went out earlier this week or month, and what's only an estimate.
      const payMonth = f.horizon === 'year' && boardCycle(f, state.plan);
      const first = +data.col === 0 && (f.horizon === 'now' || f.horizon === 'year');
      const gone = first ? goneEarlier(state.plan, today(), f.horizon, rows[0].natural) : [];
      const spread = Object.values(p.tiers).flatMap(t => t.items).filter(i => i.spread && !i.paidMonths && i.amount > 0 && state.plan.items.find(x => x.id === i.id)?.tier !== 'buffer');
      const period = payMonth ? 'since payday' : f.horizon === 'year' ? 'this month' : 'this week';
      const firstNote = !first ? '' : `
        ${gone.length ? `<section class="fc-check"><h3>Already gone ${payMonth ? period : 'earlier ' + period}</h3><p class="nb-small">These are already in your balance, so they aren’t counted again.</p>
          <ul class="fc-bd__parts">${gone.map(g => `<li><span>${esc(g.name)} · ${esc(fmtLong(g.date))}</span><b>${g.income ? '+' : '−'}${esc(money(g.amount))}</b></li>`).join('')}</ul></section>` : ''}
        ${spread.length ? `<section class="fc-check"><h3>${spread.length} ${spread.length === 1 ? 'bill has' : 'bills have'} no date</h3>
          <p class="nb-small">So the rest of ${period} is estimated: ${esc(money(Math.round(spread.reduce((s, i) => s + i.amount, 0))))} spread evenly. If ${spread.length === 1 ? 'it’s' : 'they’ve'} already gone out ${period}, mark ${spread.length === 1 ? 'it' : 'them'} as paid.</p>
          <ul class="fc-bd__parts">${spread.map(i => `<li><span>${esc(i.name)}</span><b>about −${esc(money(Math.round(i.amount)))}</b></li>`).join('')}</ul>
          <div class="nb-row"><button class="nb-button nb-button--secondary" data-do="paidMonth" data-month="${p.start.slice(0, 7)}" data-items="${esc(spread.map(i => i.id).join(','))}">Already paid in ${esc(monthName(p.start.slice(0, 7)))}</button></div></section>` : ''}`;
      body = `${firstNote}${['income', 'must', 'important', 'nice', 'cancel', 'buffer'].map(tid => tierBlock(p, tid, true)).join('') || '<p class="nb-small">Nothing in or out in this period.</p>'}
        ${p.events.length ? `<h3 class="fc-subhead">Coming up</h3><ul class="fc-bd" role="list">${p.events.map(e => `<li class="fc-bd__item"><div class="fc-bd__row fc-bd__row--static"><span class="fc-bd__name">${esc(e.name)}<small>${esc(fmtDay(e.date))}</small></span><b>${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount))}</b></div></li>`).join('')}</ul>` : ''}
        ${(() => {
          const sec = secondIncludes(state.plan), extra = p.outBudgets + (sec === 'all' ? p.outBuffers : 0), all = sec === 'budgets' ? p.balanceBudgets : p.balance;
          const row = (label, working, v, cls = '') => `<div class="nb-sum ${cls}"><span><span class="nb-sum__label">${label}</span>${working ? `<span class="nb-sum__working">${working}</span>` : ''}</span><span class="nb-sum__total">${v}</span></div>`;
          return `${hasAccounts ? row('Start of the period', 'Your true balance carried over', esc(money(Math.round(p.openingBills)))) : ''}
            ${row('Coming in', '', '+' + esc(money(Math.round(p.in))))}
            ${row('Bills going out', 'Everything except Budgets & buffers', '−' + esc(money(Math.round(p.outBills))))}
            ${hasAccounts ? row(p.balanceBills < 0 ? 'Short at the end' : 'Left at the end', 'Your true balance: start + in − bills', esc(money(Math.abs(Math.round(p.balanceBills))))) : ''}
            ${extra && hasAccounts ? row('All in, at the start', 'After budgets spent before this period', esc(money(Math.round(sec === 'budgets' ? p.openingBudgets : p.opening))), 'fc-sum--all') : ''}
            ${extra ? row(sec === 'budgets' ? 'Budgets this period' : 'Budgets and buffers this period', sec === 'budgets' ? 'Planned spending (buffers not included)' : `Budgets ${esc(money(Math.round(p.outBudgets)))} · buffers ${esc(money(Math.round(p.outBuffers)))}`, '−' + esc(money(Math.round(extra))), 'fc-sum--all') : ''}
            ${hasAccounts && extra ? row(all < 0 ? 'All in, short at the end' : 'All in, left at the end', 'All-in start + in − bills − budgets', esc(money(Math.abs(Math.round(all)))), 'fc-sum--all') : ''}`;
        })()}`;
    } else {
      // A whole row across the board's horizon: each item once, with how many payments fall in it.
      const agg = new Map();
      for (const p of rows) for (const i of p.tiers[data.tier]?.items || []) {
        const a = agg.get(i.id) || { amount: 0, dates: [] };
        a.amount += i.amount; a.dates.push(...i.dates); agg.set(i.id, a);
      }
      const total = [...agg.values()].reduce((s, a) => s + a.amount, 0);
      title = `${tier.label} · ${HORIZONS[f.horizon].detail.toLowerCase()}`;
      body = `<ul class="fc-bd" role="list">${[...agg.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([id, a]) => {
          const item = itemById(id);
          return bdRow(item, Math.round(a.amount * 100) / 100, a.dates.length ? `${a.dates.length} ${a.dates.length === 1 ? 'payment' : 'payments'} of ${money(item.amount)}` : `${money(item.amount)} ${per(item.frequency)}`);
        }).join('') || '<li class="nb-small">Nothing here in this period.</li>'}</ul>
        <div class="nb-sum"><span class="nb-sum__label">${esc(HORIZONS[f.horizon].detail)}</span><span class="nb-sum__total">${esc(money(Math.round(total)))}</span></div>`;
    }
  }
  const close = dialog(title, `<div class="nb-stack fc-breakdown">${body}<p class="nb-small">Select an item to see or change it.</p></div>`, { wide: true });
  close.body.addEventListener('click', e => {
    const id = e.target.closest('[data-open-item]')?.dataset.openItem;
    if (id) return itemDialog(itemById(id));
    const btn = e.target.closest('[data-do="paidMonth"]');
    if (btn) { const ids = btn.dataset.items.split(','), m = btn.dataset.month; close(); commit(pl => { for (const k of ids) changePayment(pl, k, m, { status: 'paid' }); }, `Marked ${ids.length} as already paid in ${monthName(m)}`); }
  });
}

const partRow = (pt = {}) => `<div class="fc-part" ${pt.id ? `data-part="${esc(pt.id)}"` : ''}>
    <input class="nb-input" name="partName" value="${esc(pt.name || '')}" placeholder="e.g. iCloud+" aria-label="Part name" autocomplete="off">
    <div class="nb-money fc-part__amt"><span class="nb-money__unit">£</span><input class="nb-money__input" name="partAmount" inputmode="decimal" value="${pt.amount ?? ''}" placeholder="0" aria-label="Part amount"></div>
    ${pt.id ? `<button type="button" class="fc-mini" data-do="splitPart" title="Make this its own item, so it can go in a different row">Split out</button>` : ''}
    <button type="button" class="nb-icon-button" data-do="removePart" aria-label="Remove this part">${ICONS.x}</button></div>`;

/** Choose what's in a custom list: tick payments from any row, or add a new one straight into the list. */
function listPicker(frameId) {
  const f = state.plan.frames.find(x => x.id === frameId);
  const items = state.plan.items.filter(i => i.status !== 'cancelled');
  const close = dialog(`What’s in “${frameTitle(f)}”`, `<form class="nb-stack" id="lpform">
      <p class="nb-small">A list is your own grouping. Adding a payment here doesn’t move it out of its row or change any totals.</p>
      <input class="nb-input" id="lpq" placeholder="Find a payment" autocomplete="off" aria-label="Find a payment">
      <div class="fc-picker">${TIERS.map(t => {
        const list = items.filter(i => i.tier === t.id);
        return list.length ? `<h3 class="fc-subhead">${esc(t.label)}</h3><ul class="nb-choices">${list.map(i => `<li data-name="${esc(i.name.toLowerCase())}"><label class="nb-choice"><input type="checkbox" name="m" value="${esc(i.id)}" ${f.members.includes(i.id) ? 'checked' : ''}>
          <span class="nb-choice__text"><strong>${esc(i.name)}</strong><small>${esc(money(i.amount))} ${esc(per(i.frequency))}</small></span></label></li>`).join('')}</ul>` : '';
      }).join('')}</div>
      <div class="nb-dialog__actions"><button class="nb-button">Save list</button><button type="button" class="nb-button nb-button--secondary" data-do="new">Add a new payment to this list</button></div>
    </form>`, { wide: true });
  const form = $('#lpform');
  $('#lpq').addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); form.querySelectorAll('[data-name]').forEach(li => { li.hidden = q && !li.dataset.name.includes(q); }); });
  form.addEventListener('click', e => { if (e.target.closest('[data-do="new"]')) itemDialog(null, { tier: 'must', list: frameId }); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const chosen = new FormData(form).getAll('m');
    close();
    commit(p => { const fr = p.frames.find(x => x.id === frameId); fr.members = [...fr.members.filter(m => chosen.includes(m)), ...chosen.filter(m => !fr.members.includes(m))]; }, `Saved ${frameTitle(f)}`);
  });
}

/** Possible duplicates: the same name once punctuation and case are ignored, or the same amount, frequency and row with a similar name. */
function duplicates(items) {
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ids = new Set();
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j], na = norm(a.name), nb = norm(b.name);
    const sameName = na && na === nb;
    const similar = na.length > 3 && nb.length > 3 && (na.includes(nb) || nb.includes(na) || na.slice(0, 5) === nb.slice(0, 5));
    const sameMoney = Math.abs(a.amount - b.amount) <= Math.max(1, a.amount * 0.02) && a.frequency === b.frequency;
    if (sameName || (similar && sameMoney)) { ids.add(a.id); ids.add(b.id); }
  }
  return ids;
}

/**
 * All payments: every regular payment and income in one table, to tidy up. Search and filter; change a row inline;
 * tick several to move, confirm, mark cancelled or delete together. Possible duplicates are flagged.
 */
function paymentsDialog() {
  const view = { q: '', filter: 'all', sort: 'row', picked: new Set() };
  const close = dialog('All payments', '<div id="paybox"></div>', { wide: true });
  dialogEl.classList.add('fc-dialog--full');
  const box = $('#paybox');
  const order = TIERS.map(t => t.id);
  // Every field is editable in place. Edits save when you leave the field (or press Enter), without redrawing,
  // so Tab moves on naturally; only the per-month figure (or amount) in the same row is updated to match.
  const num = v => Number(String(v).replace(/[£,\s]/g, ''));
  const perMonthOf = i => (i.frequency === 'once' ? '' : (Math.round(monthly(i) * 100) / 100).toFixed(2).replace(/\.00$/, ''));
  const payRow = (i, dups) => `<div class="fc-pay__row" role="row" data-row="${esc(i.id)}" data-status="${esc(i.status)}">
      <span role="cell"><input type="checkbox" data-pick="${esc(i.id)}" ${view.picked.has(i.id) ? 'checked' : ''} aria-label="Select ${esc(i.name)}"></span>
      <span role="cell" class="fc-pay__name">
        <input class="fc-cell" data-f="name" value="${esc(i.name)}" aria-label="Name" autocomplete="off">
        <small>${[i.status === 'proposed' ? 'Suggestion' : i.status === 'cancelled' ? 'Cancelled' : '', i.source !== 'manual' ? SOURCES[i.source] : '', i.parts?.length ? `${i.parts.length} parts` : ''].filter(Boolean).map(esc).join(' · ')}
          ${dups.has(i.id) ? '<span class="fc-pay__dup">Possible duplicate</span>' : ''}<button type="button" class="fc-pay__more" data-open="${esc(i.id)}">More…</button></small></span>
      <span role="cell"><select class="fc-cell" data-f="tier" aria-label="Row for ${esc(i.name)}">${TIERS.map(t => `<option value="${t.id}" ${t.id === i.tier ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></span>
      <span role="cell" class="fc-cell-money"><span aria-hidden="true">£</span><input class="fc-cell fc-cell--num" data-f="amount" inputmode="decimal" value="${i.amount}" aria-label="Amount for ${esc(i.name)}"></span>
      <span role="cell"><select class="fc-cell" data-f="frequency" aria-label="How often">${Object.entries(FREQUENCIES).map(([k, f]) => `<option value="${k}" ${k === i.frequency ? 'selected' : ''}>${k === 'once' ? 'Once' : f.label[0].toUpperCase() + f.label.slice(1)}</option>`).join('')}</select></span>
      <span role="cell" class="fc-cell-money"><span aria-hidden="true">£</span><input class="fc-cell fc-cell--num" data-f="perMonth" inputmode="decimal" value="${perMonthOf(i)}" ${i.frequency === 'once' ? 'disabled placeholder="—"' : ''} aria-label="Per month for ${esc(i.name)}"></span>
      <span role="cell"><input class="fc-cell" type="date" data-f="nextDate" value="${esc(i.nextDate || '')}" aria-label="Next payment for ${esc(i.name)}"></span>
      <span role="cell"><button type="button" class="nb-icon-button fc-pay__del" data-del="${esc(i.id)}" aria-label="Delete ${esc(i.name)}" title="Delete">${ICONS.x}</button></span>
    </div>`;
  const saveCell = el => {
    const row = el.closest('[data-row]'), id = row.dataset.row, f = el.dataset.f, it = itemById(id);
    if (!it) return;
    const patch = {};
    if (f === 'name') { const v = el.value.trim(); if (!v || v === it.name) { el.value = it.name; return; } patch.name = v.slice(0, 120); }
    if (f === 'tier' || f === 'frequency') { if (el.value === it[f]) return; patch[f] = el.value; }
    if (f === 'amount') { const v = num(el.value); if (!Number.isFinite(v) || v < 0) { el.value = it.amount; return; } if (v === it.amount) return; patch.amount = Math.round(v * 100) / 100; }
    if (f === 'perMonth') { const v = num(el.value), k = FREQUENCIES[it.frequency].perMonth; if (!Number.isFinite(v) || v < 0 || !k) { el.value = perMonthOf(it); return; } patch.amount = Math.round(v / k * 100) / 100; }
    if (f === 'nextDate') { const v = el.value || undefined; if (v === it.nextDate) return; patch.nextDate = v; }
    commit(p => { Object.assign(p.items.find(x => x.id === id), patch); });
    const now = itemById(id);
    const set = (k, v) => { const inp = row.querySelector(`[data-f="${k}"]`); if (inp && inp !== el) inp.value = v; };
    set('amount', now.amount); set('perMonth', perMonthOf(now));
    const pm = row.querySelector('[data-f="perMonth"]'); pm.disabled = now.frequency === 'once';
    updateFoot();
  };
  const updateFoot = () => {
    const all = state.plan.items;
    const sumIn = all.filter(i => i.tier === 'income' && counts(i)).reduce((s, i) => s + monthly(i), 0), sumOut = all.filter(i => i.tier !== 'income' && counts(i)).reduce((s, i) => s + monthly(i), 0);
    const foot = box.querySelector('.fc-pay__foot');
    if (foot) { foot.querySelector('[data-sum="in"]').textContent = money(Math.round(sumIn)); foot.querySelector('[data-sum="out"]').textContent = money(Math.round(sumOut)); }
  };
  const draw = () => {
    const all = state.plan.items, dups = duplicates(all.filter(i => i.status !== 'cancelled'));
    let rows = all.filter(i =>
      (!view.q || i.name.toLowerCase().includes(view.q)) &&
      (view.filter === 'all' || (view.filter === 'in' && i.tier === 'income') || (view.filter === 'out' && i.tier !== 'income') ||
       (view.filter === 'suggested' && i.status === 'proposed') || (view.filter === 'nodate' && !i.nextDate && i.frequency !== 'weekly') || (view.filter === 'dups' && dups.has(i.id))));
    const by = { row: (a, b) => order.indexOf(a.tier) - order.indexOf(b.tier) || monthly(b) - monthly(a), name: (a, b) => a.name.localeCompare(b.name), month: (a, b) => monthly(b) - monthly(a), next: (a, b) => (a.nextDate || '9999').localeCompare(b.nextDate || '9999') };
    rows = rows.sort((a, b) => (b.id === view.fresh) - (a.id === view.fresh) || by[view.sort](a, b));
    const sumIn = all.filter(i => i.tier === 'income' && counts(i)).reduce((s, i) => s + monthly(i), 0), sumOut = all.filter(i => i.tier !== 'income' && counts(i)).reduce((s, i) => s + monthly(i), 0);
    const count = k => k === 'all' ? all.length : k === 'in' ? all.filter(i => i.tier === 'income').length : k === 'out' ? all.filter(i => i.tier !== 'income').length : k === 'suggested' ? all.filter(i => i.status === 'proposed').length : k === 'nodate' ? all.filter(i => !i.nextDate && i.frequency !== 'weekly').length : dups.size;
    const filters = [['all', 'All'], ['in', 'Money in'], ['out', 'Going out'], ['suggested', 'Suggestions'], ['nodate', 'No date'], ['dups', 'Possible duplicates']].filter(([k]) => k === 'all' || count(k));
    const picked = [...view.picked].filter(id => all.some(i => i.id === id));
    box.innerHTML = `
      <div class="fc-pay__tools">
        <button type="button" class="nb-button fc-pay__add edit-only" data-do="new">${ICONS.plus}Add a payment</button>
        <input class="nb-input" id="payq" placeholder="Find a payment" value="${esc(view.q)}" autocomplete="off" aria-label="Find a payment">
        <div class="nb-segmented fc-pay__filters" role="radiogroup" aria-label="Show">${filters.map(([k, l]) => `<button type="button" role="radio" aria-checked="${view.filter === k}" data-filter="${k}">${esc(l)} <small>${count(k)}</small></button>`).join('')}</div>
      </div>
      ${picked.length ? `<div class="fc-pay__bulk" role="group" aria-label="With selected"><strong>${picked.length} selected</strong>
        <label class="fc-pay__move">Move to <select class="nb-select" data-bulk="tier"><option value="">Choose a row</option>${TIERS.map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('')}</select></label>
        <button type="button" class="fc-mini" data-bulk="confirm">Confirm</button><button type="button" class="fc-mini" data-bulk="cancelled">Mark cancelled</button>
        <button type="button" class="fc-mini fc-mini--danger" data-bulk="delete">Delete</button><button type="button" class="nb-text-button" data-bulk="clear">Clear selection</button></div>` : ''}
      <div class="fc-pay__table" role="table" aria-label="All payments">
        <div class="fc-pay__row fc-pay__row--head" role="row">
          <span role="columnheader"><input type="checkbox" data-all aria-label="Select all shown" ${rows.length && rows.every(r => view.picked.has(r.id)) ? 'checked' : ''}></span>
          ${[['name', 'Payment'], ['row', 'Row'], [null, 'Amount'], [null, 'How often'], ['month', 'Per month'], ['next', 'Next payment'], [null, '']].map(([k, l]) => `<span role="columnheader">${k ? `<button type="button" class="fc-pay__sort" data-sort="${k}" aria-pressed="${view.sort === k}">${l}</button>` : l}</span>`).join('')}
        </div>
        ${rows.map(i => payRow(i, dups)).join('') || '<p class="fc-empty">Nothing matches.</p>'}
      </div>
      <div class="fc-pay__foot"><span>Money in <strong data-sum="in">${esc(money(Math.round(sumIn)))}</strong> a month</span><span>Going out <strong data-sum="out">${esc(money(Math.round(sumOut)))}</strong> a month</span><span class="nb-small">Confirmed payments only</span>
        <button type="button" class="nb-text-button edit-only" data-do="statement">Import a bank statement</button></div>`;
  };
  const mutate = (fn, msg) => { commit(fn, msg); draw(); };
  box.addEventListener('keydown', e => {
    const el = e.target;
    if (!el.dataset?.f || el.tagName === 'SELECT') return;
    if (e.key === 'Enter') { e.preventDefault(); el.blur(); const next = el.closest('[data-row]')?.nextElementSibling?.querySelector(`[data-f="${el.dataset.f}"]`); next?.focus(); next?.select?.(); }
    if (e.key === 'Escape') { const it = itemById(el.closest('[data-row]').dataset.row); if (it && el.dataset.f in it) { el.value = it[el.dataset.f] ?? ''; } e.stopPropagation(); el.blur(); }
  });
  box.addEventListener('input', e => { if (e.target.id === 'payq') { view.q = e.target.value.trim().toLowerCase(); const pos = e.target.selectionStart; draw(); const q = $('#payq'); q.focus(); q.setSelectionRange(pos, pos); } });
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.pick) { t.checked ? view.picked.add(t.dataset.pick) : view.picked.delete(t.dataset.pick); return draw(); }
    if (t.matches('[data-all]')) { box.querySelectorAll('[data-pick]').forEach(c => { t.checked ? view.picked.add(c.dataset.pick) : view.picked.delete(c.dataset.pick); }); return draw(); }
    if (t.dataset.f) return saveCell(t);
    if (t.dataset.bulk === 'tier' && t.value) { const ids = [...view.picked]; return mutate(p => { for (const i of p.items) if (ids.includes(i.id)) i.tier = t.value; }, `Moved ${ids.length} to ${tierById(t.value).label}`); }
  });
  box.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.filter) { view.filter = t.dataset.filter; return draw(); }
    if (t.dataset.sort) { view.sort = t.dataset.sort; return draw(); }
    if (t.dataset.open) return itemDialog(itemById(t.dataset.open));
    if (t.dataset.do === 'statement') return pickStatement();
    if (t.dataset.do === 'new') {
      // A new line at the top, ready to type into.
      const it = cleanItem({ name: 'New payment', amount: 0, frequency: 'monthly', tier: 'must' });
      view.q = ''; view.filter = 'all'; view.fresh = it.id;
      commit(p => { p.items.unshift(it); });
      draw();
      const name = box.querySelector(`[data-row="${CSS.escape(it.id)}"] [data-f="name"]`); name?.focus(); name?.select();
      return;
    }
    if (t.dataset.del) { const it = itemById(t.dataset.del); view.picked.delete(it.id); return mutate(p => { p.items = p.items.filter(i => i.id !== it.id); delete p.overrides?.[it.id]; p.frames.forEach(f => { if (f.members) f.members = f.members.filter(m => m !== it.id); }); }, `Deleted ${it.name}. ${UNDO}`); }
    const ids = [...view.picked];
    if (t.dataset.bulk === 'clear') { view.picked.clear(); return draw(); }
    if (t.dataset.bulk === 'confirm') return mutate(p => { for (const i of p.items) if (ids.includes(i.id)) i.status = 'confirmed'; }, `Confirmed ${ids.length}`);
    if (t.dataset.bulk === 'cancelled') return mutate(p => { for (const i of p.items) if (ids.includes(i.id) && i.tier !== 'income') i.status = 'cancelled'; }, `Marked ${ids.length} as cancelled`);
    if (t.dataset.bulk === 'delete') { view.picked.clear(); return mutate(p => { p.items = p.items.filter(i => !ids.includes(i.id)); for (const k of ids) delete p.overrides?.[k]; p.frames.forEach(f => { if (f.members) f.members = f.members.filter(m => !ids.includes(m)); }); }, `Deleted ${ids.length}. ${UNDO}`); }
  });
  draw();
  return close;
}

/** How the balances are worked out, and what could make them wrong, each with a way to fix it. */
function checksDialog() {
  const p = state.plan, list = checks(p, today()), bt = balanceToday(p);
  const fmt = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const itemsList = items => `<div class="fc-presets">${items.map(i => `<button class="nb-chip nb-chip--sm" data-open-item="${esc(i.id)}">${esc(i.name)}</button>`).join('')}</div>`;
  const blocks = list.map(c => {
    if (c.id === 'stale') return `<section class="fc-check"><h3>Your balances are from ${esc(fmt(c.asOf))}, ${c.days} days ago</h3>
      <p>So we’ve estimated today’s money by taking off what was due since${c.moves.length ? '' : ' (nothing dated, so only spread costs)'}: ${esc(money(Math.round(bt.base)))} then, about <strong>${esc(money(Math.round(bt.amount)))}</strong> now.</p>
      ${c.moves.length ? `<ul class="fc-bd__parts">${c.moves.slice(0, 8).map(m => `<li><span>${esc(m.name)} · ${esc(fmt(m.date))}</span><b>${m.amount < 0 ? '−' : '+'}${esc(money(Math.abs(m.amount)))}</b></li>`).join('')}</ul>` : ''}
      <p class="nb-small">For exact weeks, update your balances. If something above didn’t go out, mark it as skipped on the board.</p>
      <div class="nb-row"><button class="nb-button nb-button--secondary" data-do="accounts">Update my balances</button></div></section>`;
    if (c.id === 'proposed') return `<section class="fc-check"><h3>${c.count ? `${c.count} suggested ${c.count === 1 ? 'payment isn’t' : 'payments aren’t'} counted yet` : `${c.accounts} suggested ${c.accounts === 1 ? 'account isn’t' : 'accounts aren’t'} counted yet`}</h3>
      <p>Suggestions from your assistant don’t count until you confirm them${c.count ? `: about ${esc(money(Math.round(c.monthlyOut)))} a month going out${c.monthlyIn ? ` and ${esc(money(Math.round(c.monthlyIn)))} coming in` : ''}` : ''}${c.accounts ? `${c.count ? ', plus ' : ''}${c.count ? `${c.accounts} ${c.accounts === 1 ? 'account' : 'accounts'}` : ''}` : ''}. Until then, your weeks may look ${c.monthlyOut > c.monthlyIn ? 'better' : 'different'} than they will be.</p>
      <div class="nb-row"><button class="nb-button" data-do="review">Review suggestions</button><button class="nb-button nb-button--secondary" data-do="withProposed">${state.withProposed ? 'Stop including them' : 'Include them for now'}</button></div></section>`;
    if (c.id === 'undated') return `<section class="fc-check"><h3>${c.items.length} ${c.items.length === 1 ? 'payment has' : 'payments have'} no date</h3>
      <p>Without a date we can’t tell which week ${c.items.length === 1 ? 'it lands' : 'they land'} in, so ${c.items.length === 1 ? 'it’s' : 'they’re'} spread evenly: a quarter of a monthly bill each week. Monthly totals are right, but a single week can look better or worse than it will be. Add the next payment date:</p>
      ${itemsList(c.items)}
      <p class="nb-small">Or, if ${c.items.length === 1 ? 'it’s' : 'they’ve all'} already gone out this month:</p>
      <div class="nb-row"><button class="nb-button nb-button--secondary" data-do="paidMonth" data-items="${esc(c.items.map(i => i.id).join(','))}">Already paid in ${esc(monthName(today().slice(0, 7)))}</button></div></section>`;
    if (c.id === 'once') return `<section class="fc-check"><h3>${c.items.length} one-off ${c.items.length === 1 ? 'payment has' : 'payments have'} no date</h3>
      <p>A one-off without a date can’t be placed, so it isn’t counted anywhere. Add when it’s due:</p>${itemsList(c.items)}</section>`;
    if (c.id === 'everyday') return `<section class="fc-check"><h3>No everyday spending is planned</h3>
      <p>Food, fuel, kids’ costs, cash: if none of these are in Budgets & buffers, every week will look better than it really is. A rough weekly figure is fine.</p>
      <div class="nb-row"><button class="nb-button nb-button--secondary" data-do="everyday">Add a weekly budget</button></div></section>`;
    return '';
  }).join('');
  const close = dialog(list.length ? 'Check the numbers' : 'How the balances are worked out', `<div class="nb-stack fc-checks">
      ${blocks || '<p class="nb-small">Nothing looks off.</p>'}
      <details class="nb-disclosure" ${list.length ? '' : 'open'}><summary>How each week’s balance is worked out</summary>
        <ol class="fc-steps fc-small">
          <li><strong>Start:</strong> what’s in your current accounts, savings and cash${bt.asOf && bt.days >= 2 ? ', rolled forward to today as above' : ''}. Cards and loans aren’t taken off, because their repayments are planned as payments.</li>
          <li><strong>Each payment lands on its date</strong>, using any one-off change you’ve made (paid, skipped, moved, different amount). Paid and skipped ones don’t count again.</li>
          <li><strong>Payments without a date</strong> are spread evenly. Suggestions only count once confirmed.</li>
          <li><strong>End of the week, your true balance</strong> = start + money in − bills (everything except Budgets & buffers). That becomes the next week’s start.</li>
          <li><strong>The lighter balance</strong> also takes off ${secondIncludes(state.plan) === 'budgets' ? 'your budgets (buffers aren’t included)' : 'your budgets and buffers'}: what’s left if you spend them all. Change what it includes from the board’s menu.</li>
        </ol></details>
    </div>`, { wide: true });
  close.body.addEventListener('click', e => {
    const id = e.target.closest('[data-open-item]')?.dataset.openItem, act = e.target.closest('[data-do]')?.dataset.do;
    if (id) return itemDialog(itemById(id));
    if (act === 'accounts') return accountsDialog();
    if (act === 'review') return reviewDialog();
    if (act === 'withProposed') { state.withProposed = !state.withProposed; close(); render(); return; }
    if (act === 'everyday') return itemDialog(null, { tier: 'buffer', frequency: 'weekly', name: 'Everyday spending' });
    if (act === 'paidMonth') { const ids = e.target.closest('[data-items]').dataset.items.split(','), m = today().slice(0, 7); close(); commit(pl => { for (const k of ids) changePayment(pl, k, m, { status: 'paid' }); }, `Marked ${ids.length} as already paid in ${monthName(m)}`); }
  });
}

/** Accounts: what every column's balance starts from. */
function accountsDialog() {
  const p = state.plan;
  const row = a => `<li><button class="fc-account" data-account="${esc(a.id)}" data-status="${esc(a.status)}">
      ${a.status === 'proposed' ? '<span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span>' : ''}
      <span class="fc-account__name">${esc(a.name)}<small>${esc(ACCOUNT_TYPES[a.type])}${a.source !== 'manual' ? ' · ' + esc(SOURCES[a.source]) : ''}${a.status === 'proposed' ? ' · Suggested, not counted yet' : ''}${a.liquid === false && !isDebt(a) ? ' · Not counted as available' : ''}${a.countOwed ? ' · Taken off your money' : ''} · ${a.asOf ? `Updated ${esc(updatedWords(a.asOf))}` : 'Never updated'}</small></span>
      <span class="fc-account__bal">${isDebt(a) ? 'owe ' : ''}${esc(money(a.balance))}${a.limit ? `<small>${esc(money(Math.max(0, a.limit - a.balance)))} available</small>` : ''}</span></button></li>`;
  const w = netWorth(p);
  const groups = [
    ['Everyday money', ['current', 'cash'], 'everyday'], ['Savings and investments', ['savings', 'investment'], 'saving'],
    ['Pensions', ['pension'], 'pension'], ['Property', ['property'], 'property'], ['What you owe', ['credit', 'loan', 'mortgage'], 'debt'],
  ];
  const close = dialog('Your accounts', `<div class="nb-stack fc-accts">
      <div class="fc-networth">
        <div><span class="fc-year__eyebrow">Net worth</span><strong ${w.total < 0 ? 'data-short="true"' : ''}>${w.total < 0 ? '−' : ''}${esc(money(Math.abs(Math.round(w.total))).replace('−', ''))}</strong><small>Everything you have, minus everything you owe</small></div>
        <div><span class="fc-year__eyebrow">To spend now</span><strong>${esc(money(Math.round(liquid(p))))}</strong><small>Current accounts, savings and cash. Every week starts from this.</small></div>
        ${w.creditAvailable ? `<div><span class="fc-year__eyebrow">Credit available</span><strong>${esc(money(Math.round(w.creditAvailable)))}</strong><small>On cards and credit lines, if you need it</small></div>` : ''}
      </div>
      ${groups.map(([title, types, key]) => { const list = p.accounts.filter(a => types.includes(a.type)); return list.length ? `<section class="fc-acctgroup"><h3 class="fc-subhead">${esc(title)} <span>${esc(money(Math.round(w.groups[key])))}</span></h3><ul class="fc-accounts" role="list">${list.map(row).join('')}</ul></section>` : ''; }).join('')}
      ${!p.accounts.length ? '<p class="fc-empty">No accounts yet. Add your current account first: every week starts from it.</p>' : ''}
      <p class="nb-small">Pensions, investments and property count towards net worth, not money to spend. Card, loan and mortgage repayments are planned as payments, so what you owe isn’t taken off your weeks.</p>
      <div class="nb-dialog__actions"><button class="nb-button edit-only" data-do="add">Add an account</button>${p.accounts.some(a => a.status === 'proposed') ? '<button class="nb-button nb-button--secondary" data-do="review">Review suggestions</button>' : ''}</div>
    </div>`, { wide: true });
  close.body.addEventListener('click', e => {
    const id = e.target.closest('[data-account]')?.dataset.account, act = e.target.closest('[data-do]')?.dataset.do;
    if (id) accountDialog(p.accounts.find(a => a.id === id));
    if (act === 'add') accountDialog(null);
    if (act === 'review') reviewDialog();
  });
}

// ---------- correcting the past, adding to a week ----------
/** '8 Dec (4 days ago)', 'today', 'yesterday'. */
function updatedWords(d) {
  const n = daysBetween(d, today());
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  const date = new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${date} (${n} days ago)`;
}
const fmtDayLong = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Correct a week's closing balance with what the bank really said. It becomes the anchor for everything after it. */
function checkpointDialog({ date, amount, label }) {
  const existing = (state.plan.checkpoints || []).find(c => c.date === date);
  const close = dialog(`Your balance, ${label}`, `<form class="nb-stack fc-form" id="cpform" novalidate>
      <p class="nb-small">What did your bank say at the end of ${esc(fmtDayLong(date))}? Everything after it is worked out again from this, so the weeks and months ahead start from real money.</p>
      ${moneyField('amount', Math.abs(Number(amount)) || '', 'Balance')}
      <label class="nb-choice"><input type="checkbox" name="overdrawn" ${Number(amount) < 0 ? 'checked' : ''}><span class="nb-choice__text"><strong>It was overdrawn</strong><small>Below zero.</small></span></label>
      <p class="nb-small">Add up your current accounts, savings and cash, the same money the plan counts.</p>
      <div class="nb-dialog__actions"><button class="nb-button">Use this balance</button>${existing ? '<button type="button" class="nb-text-button nb-text-button--danger" data-do="remove">Go back to the estimate</button>' : ''}</div>
    </form>`);
  const form = $('#cpform'); wireWords(form);
  form.addEventListener('click', e => { if (e.target.closest('[data-do="remove"]')) { close(); commit(p => { p.checkpoints = (p.checkpoints || []).filter(c => c.date !== date); }, 'Back to the estimate'); } });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const v = Number(String(form.amount.value).replace(/[£,\s]/g, ''));
    if (!Number.isFinite(v)) return;
    const value = form.overdrawn.checked ? -Math.abs(v) : Math.abs(v);
    close();
    commit(p => { p.checkpoints = [...(p.checkpoints || []).filter(c => c.date !== date), { date, amount: value }]; }, `Your balance for ${label} is set. Everything after it is updated.`);
  });
}

/**
 * The + in a week: in the past, something that really happened (a transaction, sorted into this row);
 * in the future, a one-off payment or money in on a date in that week.
 */
/**
 * The one Add dialog, from the toolbar or from a cell's + Add. Money out or in, a name, an amount, a date and how often.
 * From a cell, the date stays inside that week or month and the row starts as the cell's row. A date before today
 * that happens just once is something that already happened, so it's recorded as a transaction (and can say which
 * bill, budget or income it was part of); anything else is added to the plan as a payment.
 */
const EVERY = { weekly: 'every week', fortnightly: 'every 2 weeks', 'four-weekly': 'every 4 weeks', monthly: 'every month', quarterly: 'every 3 months', annual: 'every year' };
function addHereDialog({ tier, start, end, past } = {}) {
  const inCell = !!start, last = inCell ? addDays(end, -1) : '';
  const cellPast = past === 'true';
  const def = !inCell ? today() : cellPast ? last : (start > today() ? start : today());
  const outTiers = TIERS.filter(x => x.id !== 'income');
  const startIn = tier === 'income';
  const items = state.plan.items.filter(i => i.status !== 'cancelled');
  const partOf = tid => {
    const list = items.filter(i => i.tier !== 'income' && (!tid || i.tier === tid));
    const firstDefault = tid === 'buffer' ? list.find(i => !i.cushion) : null;
    return `<option value="">Unplanned (ad hoc)</option>${list.map(i => `<option value="${esc(i.id)}" ${firstDefault?.id === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}`;
  };
  const row0 = tier && tier !== 'income' ? tier : inCell ? 'buffer' : 'must';
  const freqs = Object.entries(FREQUENCIES).map(([k, f]) => `<option value="${k}" ${k === 'once' ? 'selected' : ''}>${k === 'once' ? 'Just once' : f.label[0].toUpperCase() + f.label.slice(1)}</option>`).join('');
  const intro = !inCell ? 'Something going out or coming in: once, or regularly.'
    : cellPast ? `Something that went in or out between ${esc(fmtLong(start))} and ${esc(fmtLong(last))}.`
    : `Something going out or coming in between ${esc(fmtLong(start))} and ${esc(fmtLong(last))}.`;
  const close = dialog(cellPast ? 'Add a transaction' : 'Add', `<form class="nb-stack fc-form" id="ahform" novalidate>
      <p class="nb-small">${intro}</p>
      <fieldset class="fc-fieldset"><legend class="nb-sr-only">Money out or in</legend><div class="nb-segmented" role="radiogroup">
        <label class="fc-seg-radio"><input type="radio" name="dir" value="out" ${startIn ? '' : 'checked'}><span>Money out</span></label>
        <label class="fc-seg-radio"><input type="radio" name="dir" value="in" ${startIn ? 'checked' : ''}><span>Money in</span></label></div></fieldset>
      ${field('What is it?', '<input class="nb-input" name="name" autocomplete="off" data-nb-autofocus>')}
      ${moneyField('amount', '', 'Amount')}
      <div class="fc-row2">
        ${field('Date', `<input class="nb-input" type="date" name="date" value="${def}" ${inCell ? `min="${start}" max="${last}"` : ''}>`)}
        ${cellPast ? '' : field('How often', `<select class="nb-select" name="frequency">${freqs}</select>`)}
      </div>
      <div data-dir="out" class="nb-stack">
        ${field('Row', `<select class="nb-select" name="tier">${outTiers.map(x => `<option value="${x.id}" ${x.id === row0 ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>`)}
        <div data-when="past">${field('Part of', `<select class="nb-select" name="item">${partOf(row0)}</select>`, 'A bill or budget it belongs to, or ad hoc spending.')}</div>
      </div>
      <div data-dir="in" class="nb-stack">
        <div data-when="past">${field('Part of', `<select class="nb-select" name="income"><option value="">Ad hoc money in (a refund, a sale, a gift)</option>${items.filter(i => i.tier === 'income').map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</select>`)}</div>
        <p class="nb-small" data-when="plan">It goes in Money in.</p>
      </div>
      <p class="nb-small" id="ahnote" aria-live="polite"></p>
      <p class="nb-field__error" id="aherr" role="alert" hidden></p>
      <div class="nb-dialog__actions"><button class="nb-button">Add</button></div>
      ${inCell ? '' : `<p class="fc-also"><span>Or add</span><button type="button" class="nb-text-button" data-also="account">An account</button><button type="button" class="nb-text-button" data-also="import">A statement</button><button type="button" class="nb-text-button" data-also="paste">Pasted rows</button><button type="button" class="nb-text-button" data-also="ai">AI suggestions</button></p>`}
    </form>`);
  const form = $('#ahform'); wireWords(form);
  const dir = () => form.querySelector('[name="dir"]:checked').value;
  const freq = () => form.frequency?.value || 'once';
  // Already happened: a past week's cell, or a one-off dated before today.
  const isPast = () => cellPast || (freq() === 'once' && form.date.value && form.date.value < today());
  const sync = () => {
    form.querySelectorAll('[data-dir]').forEach(el => { el.hidden = el.dataset.dir !== dir(); });
    form.querySelectorAll('[data-when]').forEach(el => { el.hidden = (el.dataset.when === 'past') !== isPast(); });
    const f = freq();
    $('#ahnote').textContent = isPast() ? 'Before today, so it’s recorded as something that happened.' : f === 'once' ? '' : `First on ${form.date.value ? fmtLong(form.date.value) : 'this date'}, then ${EVERY[f] || FREQUENCIES[f].label}. You can add more detail in Payments.`;
  };
  form.addEventListener('change', e => {
    if (e.target.name === 'tier') form.item.innerHTML = partOf(e.target.value);
    sync();
  });
  form.date.addEventListener('input', sync);
  form.addEventListener('click', e => {
    const k = e.target.closest('[data-also]')?.dataset.also; if (!k) return;
    close();
    ({ account: () => accountDialog(null), import: pickStatement, paste: () => pasteDialog(), ai: assistantDialog })[k]();
  });
  sync();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form), name = String(fd.get('name') || '').trim(), v = Math.abs(Number(String(fd.get('amount')).replace(/[£,\s]/g, ''))), d = fd.get('date');
    const isIn = dir() === 'in', tr = isIn ? 'income' : fd.get('tier'), f = freq();
    const err = $('#aherr');
    const badDate = !d || (inCell && !(d >= start && d < end));
    if (!name || !v || badDate || (f !== 'once' && d < today())) {
      err.textContent = !name ? 'Give it a name.' : !v ? 'Add the amount.' : badDate ? (inCell ? 'Pick a date in this week.' : 'Pick a date.') : 'For something regular, pick the next date it’s due: today or later.';
      err.hidden = false; return;
    }
    close();
    const done = `Added ${name}${isIn ? ' (money in)' : ''}${f === 'once' ? ` on ${fmtLong(d)}` : `, ${EVERY[f] || FREQUENCIES[f].label}`}`;
    if (isPast()) {
      const link = isIn ? fd.get('income') : fd.get('item');
      const it = link ? items.find(i => i.id === link) : null;
      const sort = isIn ? { kind: 'income', ...(it ? { itemId: it.id } : {}) } : it ? { kind: it.tier === 'buffer' ? 'budget' : 'bill', itemId: it.id } : { kind: 'unplanned' };
      commit(p => { (p.transactions ||= []).push({ id: uid(), date: d, description: name, amount: isIn ? v : -v, sort }); }, done);
    } else commit(p => { p.items.push(cleanItem({ name, amount: v, frequency: f, tier: tr, nextDate: d })); }, done);
  });
}

/** The statement transactions behind a chip in a past week: what they were, and a way to re-sort each one. */
function txDialog(ids) {
  const list = (state.plan.transactions || []).filter(x => ids.includes(x.id)).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return;
  const opts = x => Object.entries(KINDS).filter(([k]) => (x.amount > 0 ? ['income', 'skip'] : ['bill', 'budget', 'unplanned', 'skip']).includes(k)).map(([k, v]) => `<option value="${k}" ${x.sort?.kind === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('');
  const close = dialog(list.length === 1 ? payeeName(list[0].description) : `${list.length} transactions`, `<div class="nb-stack">
      <ul class="fc-txlist">${list.map(x => `<li data-tx="${esc(x.id)}"><span><strong>${esc(payeeName(x.description))}</strong><small>${esc(fmtLong(x.date))} · ${esc(x.description)}</small></span>
        <b>${x.amount > 0 ? '+' : '−'}${esc(money(Math.abs(x.amount)))}</b><select class="nb-select" aria-label="What it was">${opts(x)}</select>
        <button class="nb-icon-button" data-del aria-label="Delete this transaction">${ICONS.x}</button></li>`).join('')}</ul>
      <p class="nb-small">From your statement. Changing what one was also teaches the payee.</p>
    </div>`, { wide: true });
  close.body.addEventListener('change', e => {
    const id = e.target.closest('[data-tx]')?.dataset.tx; if (!id) return;
    const r = sortOne(state.plan, id, { kind: e.target.value });
    commit(p => { p.transactions = r.transactions; p.sortRules = r.sortRules; }, 'Updated');
  });
  close.body.addEventListener('click', e => {
    if (!e.target.closest('[data-del]')) return;
    const li = e.target.closest('[data-tx]'), id = li.dataset.tx;
    commit(p => { p.transactions = p.transactions.filter(x => x.id !== id); }, `Deleted. ${UNDO}`); li.remove();
  });
}

/** A different amount for a while: every payment between two dates (salary to sick pay, a winter energy bill). */
function rangeDialog(item, from) {
  const close = dialog(`${item.name} for a while`, `<form class="nb-stack fc-form" id="rgform" novalidate>
      <p class="nb-small">Usually ${esc(money(item.amount))} ${esc(per(item.frequency))}. Set a different amount for every payment between two dates. After that, it goes back to normal.</p>
      ${moneyField('amount', '', 'Amount for each payment')}
      <div class="fc-row2">${field('From', `<input class="nb-input" type="date" name="from" value="${esc(from || today())}">`)}${field('Until', '<input class="nb-input" type="date" name="until">', 'Leave empty if you don’t know yet: the next 12 months.')}</div>
      <p class="nb-field__error" id="rgerr" role="alert" hidden></p>
      <div class="nb-dialog__actions"><button class="nb-button">Change these payments</button></div>
    </form>`);
  const form = $('#rgform'); wireWords(form);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form), v = Number(String(fd.get('amount')).replace(/[£,\s]/g, '')), f = fd.get('from'), u = fd.get('until') || addDays(f, 365);
    const err = $('#rgerr');
    if (!Number.isFinite(v) || v < 0 || !f || u < f) { err.textContent = !Number.isFinite(v) || v < 0 ? 'Add the amount.' : 'The dates need to be in order.'; err.hidden = false; return; }
    const list = payments(state.plan, item, f, addDays(u, 1)) || [];
    if (!list.length) { err.textContent = item.nextDate ? 'There are no payments between those dates.' : 'Give this payment a date first (in Payments), so we know when it lands.'; err.hidden = false; return; }
    close();
    commit(p => { for (const pm of list) changePayment(p, item.id, pm.orig, { amount: v === item.amount ? null : v }); }, `${list.length} ${list.length === 1 ? 'payment' : 'payments'} of ${item.name} changed to ${money(v)}`);
  });
}

// ---------- payments: act where you look ----------
const monthName = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const fmtLong = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The menu on a payment chip: mark paid, skip, change this one, move it, or change it from now on. */
function paymentMenu(chip, frameId) {
  const item = itemById(chip.dataset.item);
  if (!item) return;
  const rows = boardRows(frameId), p = rows[Number(chip.dataset.col)];
  if (state.mode === 'review') return itemDialog(item);
  // A bill with no date: it can be marked as already paid for a whole month, or given a date.
  if (chip.dataset.months) {
    const months = chip.dataset.months.split(',');
    const isPaid = m => ['paid', 'skipped'].includes(state.plan.overrides?.[item.id]?.[m]?.status);
    return openMenu(chip, [
      { heading: `${item.name} · no date, spread evenly` },
      ...months.map(m => ({ label: `${isPaid(m) ? 'Not paid yet in' : 'Already paid in'} ${monthName(m)}`, hint: isPaid(m) ? '' : 'It’s in your balance, so it won’t be counted again', run: () => commit(pl => changePayment(pl, item.id, m, { status: isPaid(m) ? null : 'paid' })) })),
      '-',
      { label: 'Add the date it’s due…', hint: 'So it lands on the right day', run: () => itemDialog(item) },
    ]);
  }
  const pays = (payments(state.plan, item, p.start, p.end) || []);
  const one = pays.length === 1 ? pays[0] : null;
  const allPaid = pays.length && pays.every(x => x.status === 'paid'), allSkipped = pays.length && pays.every(x => x.status === 'skipped');
  const setAll = patch => commit(pl => { for (const x of pays) changePayment(pl, item.id, x.orig, patch); });
  const heading = one ? `${item.name} · ${fmtLong(one.date)}${one.date !== one.orig ? ` (was ${fmtLong(one.orig)})` : ''}` : `${item.name} · ${pays.length} payments in ${p.label}`;
  openMenu(chip, [
    { heading },
    ...(item.tier === 'income' ? [] : [{ label: allPaid ? 'Not paid yet' : 'Mark as paid', hint: allPaid ? '' : 'It’s left your account, so it’s in your balance', run: () => setAll({ status: allPaid ? null : 'paid' }) }]),
    ...(item.tier === 'income' ? [{ label: allPaid ? 'Not received yet' : 'Mark as received', hint: allPaid ? '' : 'It’s in your account already', run: () => setAll({ status: allPaid ? null : 'paid' }) }] : []),
    { label: allSkipped ? 'Don’t skip' : 'Skip this time', hint: allSkipped ? '' : 'Just this once, the rest carry on', run: () => setAll({ status: allSkipped ? null : 'skipped' }) },
    { label: 'Set this one’s actual amount…', hint: 'Just this payment, like a bigger energy bill', disabled: !one, run: () => paymentAmountDialog(item, one) },
    { label: 'Change for a while…', hint: 'A different amount between two dates, like sick pay', disabled: !pays.length && !item.nextDate, run: () => rangeDialog(item, one?.orig || pays[0]?.orig || item.nextDate) },
    { label: 'Move to another date…', disabled: !one, run: () => paymentDateDialog(item, one) },
    ...(pays.some(x => x.changed) ? [{ label: 'Undo changes to this payment', run: () => setAll({ status: null, amount: null, date: null }) }] : []),
    '-',
    { label: 'Change it from now on…', run: () => itemDialog(item) },
    ...(item.tier !== 'income' ? [{ label: 'See how to cancel it…', run: () => itemDialog(item, {}, { openCancel: true }) }] : []),
  ]);
}
function paymentAmountDialog(item, pm) {
  const close = dialog(`${item.name} on ${fmtLong(pm.date)}`, `<form class="nb-stack fc-form" id="pmform">
      ${moneyField('amount', pm.amount, 'This payment only')}
      <p class="nb-small">Usually ${esc(money(item.amount))}. Other payments don’t change.</p>
      <div class="nb-dialog__actions"><button class="nb-button">Save</button></div></form>`);
  const form = $('#pmform'); wireWords(form);
  form.addEventListener('submit', e => { e.preventDefault(); const v = Number(form.amount.value.replace(/[£,\s]/g, '')); if (!Number.isFinite(v) || v < 0) return; close(); commit(pl => changePayment(pl, item.id, pm.orig, { amount: v === item.amount ? null : v }), 'Changed this payment'); });
}
function paymentDateDialog(item, pm) {
  const close = dialog(`Move ${item.name}`, `<form class="nb-stack fc-form" id="pdform">
      ${field('New date', `<input class="nb-input" type="date" name="date" value="${esc(pm.date)}" data-nb-autofocus>`, `Due ${esc(fmtLong(pm.orig))}. Remember to ask them to change the date, so it really moves.`)}
      <div class="nb-dialog__actions"><button class="nb-button">Move it</button></div></form>`);
  $('#pdform').addEventListener('submit', e => { e.preventDefault(); const d = new FormData(e.target).get('date'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return; close(); commit(pl => changePayment(pl, item.id, pm.orig, { date: d }), `Moved to ${fmtLong(d)}`); });
}

/** A row's drawer: everything in that tier, with the next dates on the board, and a way to add to it. */
function drawerDialog(tierId, frameId) {
  const tier = tierById(tierId);
  const items = state.plan.items.filter(i => i.tier === tierId).sort((a, b) => (b.status === 'proposed') - (a.status === 'proposed') || monthly(b) - monthly(a));
  const board = frameId ? state.plan.frames.find(f => f.id === frameId) : state.plan.frames.find(f => f.kind === 'board' && f.horizon === 'now' && !f.hidden);
  const rows = board ? boardRows(board.id) : [];
  const next = id => rows.flatMap(r => (r.tiers[tierId]?.items.find(x => x.id === id)?.payments || []).filter(pm => pm.status === 'due').map(pm => pm.date));
  const total = items.filter(i => counts(i)).reduce((s, i) => s + monthly(i), 0);
  const close = dialog(tier.label, `<div class="nb-stack fc-drawer">
      <p class="nb-small">${esc(tier.hint)}</p>
      <div class="nb-sum"><span class="nb-sum__label">Each month</span><span class="nb-sum__total">${esc(money(Math.round(total)))}</span></div>
      <ul class="fc-list fc-list--v" role="list">${items.map(i => {
        const dates = next(i.id).slice(0, 4);
        return card(i).replace('</li>', `${dates.length ? `<p class="fc-card__next">Next: ${dates.map(fmtLong).map(esc).join(' · ')}</p>` : ''}</li>`);
      }).join('') || '<li class="fc-empty">Nothing here yet.</li>'}</ul>
      <div class="nb-dialog__actions"><button class="nb-button edit-only" data-do="add">${tierId === 'income' ? 'Add money in' : `Add to ${esc(tier.label)}`}</button></div>
    </div>`, { wide: true });
  close.body.addEventListener('click', e => {
    if (e.target.closest('[data-do="add"]')) return itemDialog(null, { tier: tierId });
    const act = e.target.closest('[data-act="confirm"], [data-act="dismiss"]');
    const c = e.target.closest('.fc-card[data-item]');
    if (act && c) { e.stopPropagation(); const id = c.dataset.item; const it = itemById(id); close(); commit(p => { if (act.dataset.act === 'confirm') p.items.find(x => x.id === id).status = 'confirmed'; else p.items = p.items.filter(x => x.id !== id); }, act.dataset.act === 'confirm' ? `Confirmed ${it.name}` : `Removed ${it.name}. ${UNDO}.`); drawerDialog(tierId, frameId); return; }
    if (c) itemDialog(itemById(c.dataset.item));
  });
}

/** What if: switch things off and watch the weeks change, before anything is cancelled for real. */
function whatIfDialog() {
  const items = state.plan.items.filter(i => (i.tier === 'cancel' || i.tier === 'nice' || i.tier === 'important') && counts(i))
    .sort((a, b) => ['cancel', 'nice', 'important'].indexOf(a.tier) - ['cancel', 'nice', 'important'].indexOf(b.tier) || monthly(b) - monthly(a));
  const close = dialog('What if you cancelled…', `<form class="nb-stack" id="wiform">
      <p class="nb-small">Switch things off to preview the difference on your weeks. Nothing is cancelled until you say so.</p>
      ${items.length ? ['cancel', 'nice', 'important'].map(tid => {
        const list = items.filter(i => i.tier === tid);
        return list.length ? `<h3 class="fc-subhead">${esc(tierById(tid).label)}</h3><ul class="nb-choices">${list.map(i => `<li><label class="nb-choice fc-switch"><input type="checkbox" name="off" value="${esc(i.id)}" ${state.whatIf.has(i.id) ? 'checked' : ''}>
          <span class="nb-choice__text"><strong>${esc(i.name)}</strong><small>${esc(money(i.amount))} ${esc(per(i.frequency))}</small></span><span class="fc-switch__state" aria-hidden="true"></span></label></li>`).join('')}</ul>` : '';
      }).join('') : '<p class="fc-empty">Nothing in Important, Nice to have or Could cancel yet.</p>'}
      <p class="nb-sum" id="wisum" aria-live="polite"></p>
      <div class="nb-dialog__actions"><button type="button" class="nb-button" data-nb-close>Done</button></div></form>`, { wide: true });
  const form = $('#wiform');
  const update = () => {
    state.whatIf = new Set(new FormData(form).getAll('off'));
    const saved = [...state.whatIf].reduce((s, id) => s + monthly(itemById(id) || {}), 0);
    $('#wisum').innerHTML = state.whatIf.size ? `<span class="nb-sum__label">Saved each month</span><span class="nb-sum__total">${esc(money(Math.round(saved)))}<small> a month</small></span>` : '';
    render();
  };
  form.addEventListener('change', update);
  update();
}

/** First run: just enough to light up the weeks. Balance today, next payday, and rent or mortgage. */
function quickSetupDialog() {
  const close = dialog('Set up your weeks', `<form class="nb-stack fc-form" id="qsform" novalidate>
      <p class="nb-small">Three things, and you’ll see the next 13 weeks. Skip anything you’re not sure of. You can change it all later.</p>
      ${moneyField('balance', '', 'What’s in your main account today?')}
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Your next pay or benefit payment</legend>
        <div class="fc-row2">${field('When', '<input class="nb-input" type="date" name="payDate">')}${moneyField('payAmount', '', 'How much')}</div>
        ${field('How often', `<select class="nb-select" name="payFreq">${['weekly', 'fortnightly', 'four-weekly', 'monthly'].map(k => `<option value="${k}" ${k === 'monthly' ? 'selected' : ''}>${FREQUENCIES[k].label[0].toUpperCase() + FREQUENCIES[k].label.slice(1)}</option>`).join('')}</select>`)}
      </fieldset>
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Rent or mortgage</legend>
        <div class="fc-row2">${field('Next due', '<input class="nb-input" type="date" name="rentDate">')}${moneyField('rentAmount', '', 'How much')}</div>
      </fieldset>
      <div class="nb-dialog__actions"><button class="nb-button">Show my weeks</button><button type="button" class="nb-text-button" data-do="skip">Skip for now</button></div>
    </form>`, { wide: true });
  const form = $('#qsform'); wireWords(form);
  const n = v => { const x = Number(String(v || '').replace(/[£,\s]/g, '')); return Number.isFinite(x) && x > 0 ? x : 0; };
  form.addEventListener('click', e => { if (e.target.closest('[data-do="skip"]')) { close(); startBlank(); } });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form), plan = createPlan();
    const bal = n(fd.get('balance')), pay = n(fd.get('payAmount')), rent = n(fd.get('rentAmount'));
    if (fd.get('balance') !== '') plan.accounts.push(cleanAccount({ name: 'Main account', type: 'current', balance: bal, asOf: today() }));
    let payItem = null;
    if (pay) { payItem = cleanItem({ name: 'Pay', amount: pay, frequency: fd.get('payFreq'), tier: 'income', nextDate: fd.get('payDate') || undefined }); plan.items.push(payItem); }
    if (rent) plan.items.push(cleanItem({ name: 'Rent or mortgage', amount: rent, frequency: 'monthly', tier: 'must', nextDate: fd.get('rentDate') || undefined }));
    close();
    const { frames, layout } = arrange(plan, 'weeks', isSpatial(state.cls) ? state.cls : 'desktop');
    plan.frames = frames;
    if (FOCUS) plan.frames.filter(f => f.kind === 'board').forEach(f => { f.horizon = 'year'; });
    if (payItem?.nextDate && ['monthly', 'four-weekly'].includes(payItem.frequency)) plan.frames.filter(f => f.kind === 'board').forEach(f => { f.monthCycle = payItem.id; });
    if (isSpatial(state.cls)) plan.layouts[state.cls] = layout;
    replacePlan(plan);
    toast('Here are your weeks. Add other bills with + Add.', 3500);
  });
}

function appearanceDialog() {
  const custom = !ACCENTS.some(a => a.hex === state.accent);
  dialog('Appearance', `
    <form class="nb-stack" id="lookform">
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Light or dark</legend>
        <div class="nb-segmented" role="radiogroup">${Object.entries(MODES).map(([k, l]) => `<label class="fc-seg-radio"><input type="radio" name="theme" value="${k}" ${state.theme === k ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>
      </fieldset>
      <fieldset class="fc-fieldset"><legend class="nb-field__label">Colour</legend>
        <div class="fc-swatches">
          ${ACCENTS.map(a => `<label class="fc-swatch"><input type="radio" name="accent" value="${a.hex}" ${state.accent === a.hex ? 'checked' : ''}><span class="fc-swatch__dot" style="background:${a.hex}"></span><span>${esc(a.label)}</span></label>`).join('')}
          <label class="fc-swatch"><input type="radio" name="accent" value="custom" ${custom ? 'checked' : ''}><span class="fc-swatch__dot fc-swatch__dot--custom" style="background:${esc(custom ? state.accent : '#ffffff')}"></span><span>Custom</span></label>
        </div>
        <label class="nb-field fc-custom" ${custom ? '' : 'hidden'}><span class="nb-field__label">Pick a colour</span><input type="color" class="fc-color" name="custom" value="${esc(state.accent)}"></label>
        <p class="nb-field__hint">Text and buttons adjust automatically so they stay easy to read.</p>
      </fieldset>
      <div class="nb-dialog__actions"><button class="nb-button" data-nb-close type="button">Done</button></div>
    </form>`);
  const form = $('#lookform');
  const update = () => {
    const fd = new FormData(form);
    state.theme = fd.get('theme') in MODES ? fd.get('theme') : 'system';
    const pick = fd.get('accent'), customField = form.querySelector('.fc-custom');
    customField.hidden = pick !== 'custom';
    const hex = pick === 'custom' ? fd.get('custom') : pick;
    if (isHex(hex)) { state.accent = hex.toLowerCase(); form.querySelector('.fc-swatch__dot--custom').style.background = pick === 'custom' ? hex : '#ffffff'; }
    applyAppearance(); writePrefs();
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
}

function welcomeDialog() {
  const close = dialog('Welcome to Finance Canvas', `
    <div class="nb-stack">
      <p class="nb-lead">Finance Canvas helps you see what has to be paid, how long your money lasts, and what can stop, then plan further ahead when you’re ready.</p>
      <ul class="nb-choices fc-welcome">
        <li><button class="nb-choice fc-choice-btn" data-do="blank"><span class="nb-choice__text"><strong>Set up my weeks</strong><small>Three quick questions, then you’ll see the next 13 weeks.</small></span></button></li>
        <li><button class="nb-choice fc-choice-btn" data-do="assistant"><span class="nb-choice__text"><strong>Bring it in from your AI assistant</strong><small>If you use Claude with a finance connector like Era.</small></span></button></li>
        <li><button class="nb-choice fc-choice-btn" data-do="statement"><span class="nb-choice__text"><strong>Import a bank statement</strong><small>A CSV or OFX download from your bank. It stays on this device.</small></span></button></li>
        <li><button class="nb-choice fc-choice-btn" data-do="open"><span class="nb-choice__text"><strong>Open a plan file</strong><small>One you saved before.</small></span></button></li>
      </ul>
      <h3 class="fc-subhead">Or explore an example</h3>
      <div class="fc-presets">${SAMPLES.map((s, i) => `<button class="nb-chip nb-chip--sm" data-sample="${i}" title="${esc(s.hint)}">${esc(s.name)}: ${esc(s.hint.split(',')[0].toLowerCase())}</button>`).join('')}</div>
      <div class="nb-privacy">${ICONS.lock}<p>Everything stays in this browser, on this device. Nothing is sent anywhere. Use <strong>Save a copy</strong> to keep a file of your plan or move it to another device. <strong>Exit this page</strong>, at the top, takes you away from this site quickly.</p></div>
    </div>`, { wide: true });
  close.body.addEventListener('click', function onClick(e) {
    const act = e.target.closest('[data-do]')?.dataset.do, sample = e.target.closest('[data-sample]')?.dataset.sample;
    if (!act && sample == null) return;
    close.body.removeEventListener('click', onClick);
    close();
    if (act === 'blank') setTimeout(quickSetupDialog, 200);
    if (act === 'assistant') { startBlank(); setTimeout(assistantDialog, 300); }
    if (act === 'open') $('#fileinput').click();
    if (act === 'statement') { startBlank(); setTimeout(pickStatement, 300); }
    if (sample != null) loadSample(SAMPLES[+sample]);
  });
}

// ---------- import / export ----------
async function exportPlan() {
  const name = `${state.plan.meta.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'plan'}-${today()}.json`;
  const blob = new Blob([JSON.stringify(state.plan, null, 2)], { type: 'application/json' });
  if (window.showSaveFilePicker) {
    try {
      const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'Finance Canvas plan', accept: { 'application/json': ['.json'] } }] });
      const w = await h.createWritable(); await w.write(blob); await w.close();
      toast('Saved a copy'); return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Saved a copy to your downloads');
}
async function readFile(file) {
  if (!file) return;
  if (file.size > 5e6) { toast('That file is too big.'); return; }
  const text = await file.text();
  // Bank statements (CSV, OFX, QFX) go to the statement import; anything else is a plan or suggestions.
  if (/\.(csv|ofx|qfx|txt)$/i.test(file.name) || /<OFX>|<STMTTRN>/i.test(text) || !/^\s*[{\[]|```/.test(text)) return statementDialog(text, file.name);
  try { incoming(parseLoose(text), 'file'); } catch (e) { toast(e.message, 4000); }
}
$('#statementinput').addEventListener('change', e => { readFile(e.target.files[0]); e.target.value = ''; });
const pickStatement = () => $('#statementinput').click();

/**
 * A CSV template for keeping your own list of transactions: Date, Merchant, Description, Amount, Category.
 * The example rows use the plan's own bill and budget names, so the Category column matches straight away.
 */
function downloadTemplate() {
  const items = state.plan.items.filter(i => i.status !== 'cancelled');
  const bill = items.find(i => !['income', 'buffer'].includes(i.tier)), budget = items.find(i => i.tier === 'buffer' && !i.cushion), pay = items.find(i => i.tier === 'income');
  const d = n => { const x = new Date(today() + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toLocaleDateString('en-GB', { timeZone: 'UTC' }); };
  const q = s => /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const rows = [
    ['Date', 'Merchant', 'Description', 'Amount', 'Category'],
    [d(9), bill?.name || 'Octopus Energy', 'Direct debit', (bill?.amount || 96).toFixed(2), bill?.name || 'Octopus Energy'],
    [d(6), 'Tesco', 'Card payment', '64.20', budget?.name || 'Food shop'],
    [d(5), 'Costa Coffee', 'Card payment', '4.20', 'Ad hoc'],
    [d(3), pay?.name || 'Employer', 'Salary', (pay?.amount || 1890).toFixed(2), 'Income'],
    [d(2), 'My savings', 'Transfer to savings', '100.00', 'Transfer'],
  ];
  const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\n') + '\n'], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'finance-canvas-transactions.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Template saved. Amounts can be positive; Category is a bill or budget name, Ad hoc, Income or Transfer.', 5000);
}

/**
 * Paste or type transactions, one per line, comma separated (tabs from a spreadsheet work too). A header row is
 * optional. The rows are read as you type, then go through the same import as a file. The draft survives closing.
 */
let pasteDraft = '';
function pasteDialog() {
  const items = state.plan.items.filter(i => i.status !== 'cancelled');
  const bill = items.find(i => !['income', 'buffer'].includes(i.tier)), budget = items.find(i => i.tier === 'buffer' && !i.cushion);
  const d = new Date(today() + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC' });
  const example = [`${d}, Tesco, 42.10, ${budget?.name || 'Food shop'}`, `${d}, ${bill?.name || 'Octopus Energy'}, ${(bill?.amount || 96).toFixed(2)}, ${bill?.name || 'Octopus Energy'}`, `${d}, Sold the old bike, 120, Income`].join('\n');
  const close = dialog('Paste transactions', `<form class="nb-stack" id="pasteform">
      <p class="nb-small">One per line, separated by commas. Paste from a spreadsheet or type them in, and press Enter for the next row.</p>
      <div class="fc-paste">
        <p class="fc-paste__cols" aria-hidden="true"><span>Date</span><span>Merchant</span><span>Amount</span><span>Category</span></p>
        <textarea class="nb-textarea nb-textarea--mono fc-paste__box" id="pastecsv" rows="7" spellcheck="false" autocomplete="off" autocapitalize="off" data-nb-autofocus
          aria-label="Transactions: date, merchant, amount, category. One per line." aria-describedby="pastehint" placeholder="${esc(example)}">${esc(pasteDraft)}</textarea>
      </div>
      <p class="nb-small" id="pastehint">Category is a bill or budget in your plan, Ad hoc, Income or Transfer. Positive amounts count as money out unless the category is Income. A description can go between the merchant and the amount.</p>
      <div class="fc-paste__preview" id="pastepreview" role="status" aria-live="polite"></div>
      <div class="nb-dialog__actions"><button class="nb-button" id="pastego" disabled>Continue</button></div>
    </form>`, { wide: true });
  const box = $('#pastecsv'), preview = $('#pastepreview'), go = $('#pastego');
  let read = null;
  const update = () => {
    pasteDraft = box.value;
    read = readPasted(box.value);
    const tx = read.transactions, n = tx.length;
    go.disabled = !n;
    go.textContent = n ? `Continue with ${n} ${n === 1 ? 'transaction' : 'transactions'}` : 'Continue';
    const skipped = read.skipped.length ? `<p class="fc-paste__skip">${read.skipped.length === 1 ? 'Line' : 'Lines'} ${esc(read.skipped.slice(0, 6).join(', '))}${read.skipped.length > 6 ? '…' : ''} ${read.skipped.length === 1 ? 'needs' : 'need'} a date and an amount.</p>` : '';
    const shown = tx.slice(-5);
    preview.innerHTML = n ? `<ul class="fc-paste__rows">${tx.length > shown.length ? `<li class="fc-paste__more">${tx.length - shown.length} more above</li>` : ''}${shown.map(t => `<li>
        <span class="fc-paste__date">${esc(fmtDay(t.date))}</span><span class="fc-paste__name">${esc(t.description)}</span>
        <span class="fc-paste__cat">${esc(t.category || 'To sort')}</span><span class="fc-paste__amt" data-in="${t.amount > 0}">${t.amount > 0 ? '+' : '−'}${esc(money(Math.abs(t.amount)))}</span></li>`).join('')}</ul>${skipped}`
      : skipped;
  };
  box.addEventListener('input', update);
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!go.disabled) $('#pasteform').requestSubmit(); } });
  $('#pasteform').addEventListener('submit', e => {
    e.preventDefault();
    if (!read?.transactions.length) return;
    const csv = read.csv;
    pasteDraft = '';
    close();
    statementDialog(csv, 'pasted.csv');
  });
  update();
}

/**
 * Import a bank statement: read it here in the browser, find the regular payments and income, and offer them as
 * suggestions to tick (and the latest balance, if the statement has one). Nothing is uploaded anywhere.
 */
function statementDialog(text, name) {
  let parsed;
  try { parsed = readStatement(text, name); } catch (e) { toast(e.message, 5000); return; }
  const withCat = parsed.transactions.filter(x => x.category).length;
  const catPreview = withCat ? sortByCategory(state.plan, parsed.transactions) : null;
  const found = findRegular(parsed.transactions.filter(x => !x.category || !/ad ?-?hoc|unplanned|one-?off|transfer/i.test(x.category)));
  const dates = parsed.transactions.map(t => t.date).sort();
  const known = new Set(state.plan.items.map(i => i.ref).filter(Boolean));
  const already = f => known.has(f.ref) || state.plan.items.some(i => i.name.toLowerCase() === f.name.toLowerCase() && Math.abs(i.amount - f.amount) < 0.01);
  const accounts = state.plan.accounts.filter(a => !isDebt(a));
  const close = dialog('Import transactions', `<form class="nb-stack" id="stform">
      <p class="nb-small">${parsed.transactions.length} transactions from ${esc(fmtLong(dates[0]))} to ${esc(fmtLong(dates.at(-1)))}.${catPreview ? ` Your Category column sorts ${catPreview.matched} of them${catPreview.unmatched.length ? `; ${esc(catPreview.unmatched.slice(0, 4).join(', '))}${catPreview.unmatched.length > 4 ? ' and others' : ''} ${catPreview.unmatched.length === 1 ? 'isn’t' : 'aren’t'} in your plan, so you’ll sort those` : ''}.` : ''} ${found.length ? ` We found ${found.length} regular ${found.length === 1 ? 'payment' : 'payments'}. Untick anything you don’t want. They’ll arrive as suggestions for you to check.` : ''}</p>
      ${found.length ? `<ul class="nb-choices fc-review">${found.map((f, i) => `<li><label class="nb-choice"><input type="checkbox" name="f" value="${i}" ${already(f) ? '' : 'checked'}>
        <span class="nb-choice__text"><strong>${esc(f.name)} · ${esc(money(f.amount))} ${esc(per(f.frequency))}</strong><small>${esc(tierById(f.tier).label)} · ${esc(f.reason)}${already(f) ? ' · Already in your plan' : ''}</small></span></label></li>`).join('')}</ul>`
        : catPreview ? '' : '<p class="fc-empty">No regular payments found. Statements covering at least 2 to 3 months work best.</p>'}
      ${parsed.balance ? `<fieldset class="fc-fieldset"><legend class="nb-field__label">Balance on ${esc(fmtLong(parsed.balance.date))}: ${esc(money(parsed.balance.amount))}</legend>
        <select class="nb-select" name="bal">
          <option value="">Don’t use it</option>
          ${accounts.map(a => `<option value="${esc(a.id)}">Update “${esc(a.name)}”</option>`).join('')}
          <option value="new" ${accounts.length ? '' : 'selected'}>Add as a new account</option>
        </select></fieldset>` : ''}
      <label class="nb-choice"><input type="checkbox" name="keep" checked><span class="nb-choice__text"><strong>Keep the transactions so I can sort my spending</strong><small>Into bills, budgets and unplanned spending, to see what your plan is missing. They stay on this device.</small></span></label>
      <div class="nb-privacy">${ICONS.lock}<p>The file is read in this browser and isn’t uploaded anywhere.</p></div>
      <div class="nb-dialog__actions"><button class="nb-button">Add to my plan</button></div>
      ${catPreview ? '' : '<p class="nb-small">Keeping your own list in a spreadsheet? <button type="button" class="nb-text-button" data-do="template">Download a CSV template</button> with a Category column to sort as you import.</p>'}
    </form>`, { wide: true });
  $('#stform').addEventListener('click', e => { if (e.target.closest('[data-do="template"]')) downloadTemplate(); });
  $('#stform').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const items = fd.getAll('f').map(i => found[+i]);
    const bal = fd.get('bal'), keep = !!fd.get('keep');
    close();
    const res = mergeProposal(state.plan, { items }, { source: 'import' });
    commit(p => {
      Object.assign(p, res.plan);
      if (keep) {
        const seen = new Set((p.transactions || []).map(x => `${x.date}|${x.description}|${x.amount}`));
        const fresh = parsed.transactions.filter(x => !seen.has(`${x.date}|${x.description}|${x.amount}`)).map(x => ({ ...x, id: uid(), sort: null }));
        // Your Category column wins over our guesses; the rest are sorted automatically where clear.
        p.transactions = autoSort(p, [...(p.transactions || []), ...sortByCategory(p, fresh).transactions]);
      }
      if (bal && parsed.balance) {
        if (bal === 'new') p.accounts.push(cleanAccount({ name: 'Current account', type: 'current', balance: parsed.balance.amount, asOf: parsed.balance.date, source: 'import' }));
        else { const a = p.accounts.find(x => x.id === bal); if (a) Object.assign(a, { balance: parsed.balance.amount, asOf: parsed.balance.date, status: 'confirmed' }); }
      }
    }, `Added ${res.added} ${res.added === 1 ? 'suggestion' : 'suggestions'}${res.updated ? `, updated ${res.updated}` : ''}${bal && parsed.balance ? ' and the balance' : ''}`);
    const left = (state.plan.transactions || []).filter(x => !x.sort).length;
    if (keep) setTimeout(() => sortDialog({ intro: true }), 400);
    else if (res.added || res.updated) setTimeout(reviewDialog, 400);
  });
}

// ---------- sorting spending ----------
const payeeName = s => s.replace(/\.(co\.uk|com|net|org)\b/gi, ' ').replace(/\b(card payment to|card payment|contactless|direct debit|dd|so|bgc|fpo|fpi|pos|deb)\b/gi, ' ').replace(/\bon \d{2}[-/]\d{2}\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

/**
 * Sort your spending: one transaction at a time, biggest first. Three plain choices (part of a bill, a budget,
 * unplanned), plus money in and not spending, with number keys. Choosing teaches the payee, so its twins sort too.
 */
function sortDialog({ intro = false } = {}) {
  const queue = () => (state.plan.transactions || []).filter(x => !x.sort).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  let step = 'kind', done = 0, note = '';
  const total = queue().length;
  if (!total) return insightsDialog();
  const close = dialog('Sort your spending', '<div id="sortbox"></div>', { wide: true });
  dialogEl.classList.add('fc-dialog--sort');
  const box = $('#sortbox');
  const items = state.plan.items;
  const choices = tx => tx.amount > 0 ? ['income', 'skip'] : ['bill', 'budget', 'unplanned', 'skip'];
  const draw = () => {
    const q = queue(), tx = q[0];
    if (!tx) { close(); toast(`All sorted${done ? `: ${done} by you` : ''}`); return setTimeout(insightsDialog, 250); }
    const twins = q.filter(x => x !== tx && payeeName(x.description) === payeeName(tx.description)).length;
    const auto = (state.plan.transactions || []).filter(x => x.sort?.auto).length;
    const pct = Math.round(((total - q.length) / Math.max(1, total)) * 100);
    const list = kind => {
      const pool = items.filter(i => i.status !== 'cancelled' && (kind === 'bill' ? !['income', 'buffer'].includes(i.tier) : kind === 'budget' ? i.tier === 'buffer' : i.tier === 'income'));
      const amt = Math.abs(tx.amount), key = payeeName(tx.description).toLowerCase();
      const score = i => (key.split(' ').some(w => w.length > 2 && i.name.toLowerCase().includes(w)) ? 2 : 0) + (Math.abs(i.amount - amt) <= Math.max(1, i.amount * 0.15) ? 1 : 0);
      return pool.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
    };
    box.innerHTML = `
      ${intro && !done ? `<p class="fc-sort__intro">${auto ? `We sorted ${auto} automatically. ` : ''}${q.length} left for you, biggest first. Each choice also sorts others from the same place.</p>` : ''}
      <div class="fc-sort__progress"><div class="nb-meter" style="--nb-meter:${(pct / 100).toFixed(3)}" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${total - q.length} of ${total} sorted"><span class="nb-meter__fill"></span></div><span>${q.length} to go</span></div>
      <article class="fc-tx" aria-live="polite">
        <p class="fc-tx__date">${esc(fmtLong(tx.date))}</p>
        <h3 class="fc-tx__name">${esc(payeeName(tx.description) || tx.description)}</h3>
        <p class="fc-tx__raw">${esc(tx.description)}</p>
        <p class="fc-tx__amount" data-in="${tx.amount > 0}">${tx.amount > 0 ? '+' : '−'}${esc(money(Math.abs(tx.amount)).replace('−', ''))}</p>
        ${twins ? `<p class="fc-tx__twins">${twins} more from here will be sorted the same way</p>` : ''}
        ${note ? `<p class="fc-tx__note" role="status">${esc(note)}</p>` : ''}
      </article>
      ${step === 'kind' ? `<div class="fc-sort__choices fc-sort__choices--${choices(tx).length}">${choices(tx).map((k, n) => `<button class="fc-sort__choice" data-kind="${k}" ${k === 'skip' ? 'data-quiet="true"' : ''}>
          <kbd class="nb-key">${n + 1}</kbd><strong>${esc(KINDS[k].label)}</strong><small>${esc(KINDS[k].hint)}</small></button>`).join('')}</div>`
      : `<div class="fc-sort__pick"><p class="fc-sort__q">${step === 'bill' ? 'Which bill is it part of?' : step === 'budget' ? 'Which budget?' : 'Which money in?'}</p>
          <div class="fc-sort__items">${list(step).slice(0, 8).map((i, n) => `<button class="fc-sort__item" data-item="${esc(i.id)}"><kbd class="nb-key">${n + 1}</kbd><span>${esc(i.name)}</span><small>${esc(money(i.amount))} ${esc(per(i.frequency))}</small></button>`).join('')}</div>
          <button class="nb-text-button" data-new="${step}">${step === 'bill' ? 'It’s a bill that isn’t in my plan yet' : step === 'budget' ? 'Start a new budget for this' : 'Add it as new money in'}</button></div>`}
      <div class="fc-sort__foot">
        ${step === 'kind' ? `<button class="nb-text-button" data-do="later">Decide later</button>` : `<button class="nb-text-button" data-do="back"><kbd class="nb-key">Esc</kbd> Back</button>`}
        <span class="nb-small fc-sort__undo">${done ? `${done} sorted · ` : ''}<span class="fc-sort__undokey">${UNDO.replace(' to undo', '')} undoes</span></span>
      </div>`;
    box.querySelector('.fc-sort__choice, .fc-sort__item')?.focus({ preventScroll: true });
  };
  const choose = (kind, itemId) => {
    const tx = queue()[0];
    const r = sortOne(state.plan, tx.id, { kind, itemId });
    done++; step = 'kind';
    note = r.alsoSorted ? `Sorted ${r.alsoSorted} more from ${payeeName(tx.description)} the same way.` : '';
    commit(p => { p.transactions = r.transactions; p.sortRules = r.sortRules; });
    draw();
  };
  const newItem = kind => {
    const tx = queue()[0], name = payeeName(tx.description) || 'New payment';
    const it = cleanItem(kind === 'budget'
      ? { name: 'Everyday spending', amount: Math.round(Math.abs(tx.amount) * 4), frequency: 'monthly', tier: 'buffer' }
      : { name, amount: Math.abs(tx.amount), frequency: 'monthly', tier: kind === 'income' ? 'income' : 'important', nextDate: addMonths1(tx.date) });
    commit(p => { p.items.push(it); });
    choose(kind, it.id);
    toast(`Added ${it.name} to your plan. You can change it in Payments.`, 3500);
  };
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.kind) { const k = b.dataset.kind; if (k === 'unplanned' || k === 'skip') return choose(k); step = k; note = ''; return draw(); }
    if (b.dataset.item) return choose(step, b.dataset.item);
    if (b.dataset.new) return newItem(b.dataset.new);
    if (b.dataset.do === 'back') { step = 'kind'; return draw(); }
    if (b.dataset.do === 'later') { close(); toast('Sort the rest any time from View'); }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && step !== 'kind') { e.preventDefault(); e.stopPropagation(); step = 'kind'; return draw(); }
    const n = Number(e.key);
    if (!n) return;
    const btns = [...box.querySelectorAll(step === 'kind' ? '.fc-sort__choice' : '.fc-sort__item')];
    if (btns[n - 1]) { e.preventDefault(); btns[n - 1].click(); }
  });
  draw();
}
const addMonths1 = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); return x.toISOString().slice(0, 10); };

/** What your spending says: real budget costs, unplanned spending, bills that changed. Each with a one-tap fix. */
function insightsDialog() {
  const ins = insights(state.plan);
  if (!ins) { toast('Import a bank statement first'); return pickStatement(); }
  const r10 = v => Math.ceil(v / 10) * 10;
  const unplannedItem = state.plan.items.find(i => i.tier === 'buffer' && i.cushion && /unplanned/i.test(i.name));
  const close = dialog('What your spending says', `<div class="nb-stack fc-insights">
      <p class="nb-small">From your statement, ${esc(fmtLong(ins.from))} to ${esc(fmtLong(ins.to))}: ${ins.count} transactions. Averages are per month.</p>
      ${ins.unsorted ? `<div class="nb-note"><span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span><p><strong>${ins.unsorted} not sorted yet.</strong> The figures below leave them out.</p><button class="nb-button nb-button--secondary" data-do="sort">Sort them</button></div>` : ''}
      <section class="fc-ins">
        <p class="fc-ins__eyebrow">Unplanned spending</p>
        <p class="fc-ins__big">${esc(money(Math.round(ins.unplanned.monthly)))}<small> a month</small></p>
        ${ins.unplanned.top.length ? `<p class="nb-small">Mostly ${ins.unplanned.top.map(x => esc(payeeName(x.name))).join(', ')}.</p>` : '<p class="nb-small">Nothing sorted as unplanned.</p>'}
        ${ins.unplanned.monthly >= 1 ? `<button class="nb-button" data-do="unplanned" data-amount="${r10(ins.unplanned.monthly)}">${unplannedItem ? `Update “${esc(unplannedItem.name)}” to` : 'Plan for'} ${esc(money(r10(ins.unplanned.monthly)))} a month</button>` : ''}
      </section>
      ${ins.budgets.length ? `<section class="fc-ins"><p class="fc-ins__eyebrow">Budgets</p>
        <ul class="fc-ins__list">${ins.budgets.map(b => { const f = b.planned ? b.actual / b.planned : 1; return `<li>
          <div class="fc-ins__row"><strong>${esc(b.name)}</strong><span>${esc(money(Math.round(b.actual)))} <small>spent · plan ${esc(money(Math.round(b.planned)))}</small></span></div>
          <div class="nb-meter" style="--nb-meter:${Math.min(1, f).toFixed(3)}" ${f > 1.05 ? 'data-over="true"' : ''} role="meter" aria-valuenow="${Math.round(f * 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(b.name)}: ${esc(money(Math.round(b.actual)))} a month against a plan of ${esc(money(Math.round(b.planned)))}"><span class="nb-meter__fill"></span></div>
          ${Math.abs(b.actual - b.planned) > Math.max(5, b.planned * 0.05) ? `<button class="nb-text-button" data-do="budget" data-id="${esc(b.id)}" data-amount="${Math.round(b.actual)}">Plan ${esc(money(Math.round(b.actual)))} a month instead</button>` : '<small class="nb-small">On plan</small>'}</li>`; }).join('')}</ul></section>` : ''}
      ${ins.bills.length ? `<section class="fc-ins"><p class="fc-ins__eyebrow">Bills that changed</p>
        <ul class="fc-ins__list">${ins.bills.map(b => `<li><div class="fc-ins__row"><strong>${esc(b.name)}</strong><span>${esc(money(b.latest))} <small>last time · plan ${esc(money(b.planned))}</small></span></div>
          <button class="nb-text-button" data-do="bill" data-id="${esc(b.id)}" data-amount="${b.latest}">Use ${esc(money(b.latest))}</button></li>`).join('')}</ul></section>` : ''}
      <div class="nb-dialog__actions"><button class="nb-button nb-button--secondary" data-nb-close>Done</button></div>
    </div>`, { wide: true });
  close.body.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    const amount = Number(b.dataset.amount);
    if (b.dataset.do === 'sort') { close(); return sortDialog(); }
    if (b.dataset.do === 'unplanned') {
      commit(p => { const u = p.items.find(i => i.tier === 'buffer' && i.cushion && /unplanned/i.test(i.name)); if (u) Object.assign(u, { amount, frequency: 'monthly', status: 'confirmed' }); else p.items.push(cleanItem({ name: 'Unplanned spending', amount, frequency: 'monthly', tier: 'buffer', cushion: true })); }, `Planned ${money(amount)} a month for unplanned spending`);
      b.disabled = true; b.textContent = 'Added to your plan';
    }
    if (b.dataset.do === 'budget') { commit(p => { const it = p.items.find(i => i.id === b.dataset.id); it.amount = Math.round(amount / FREQUENCIES[it.frequency].perMonth * 100) / 100; }, 'Budget updated'); b.replaceWith(Object.assign(document.createElement('small'), { className: 'nb-small', textContent: 'Updated' })); }
    if (b.dataset.do === 'bill') { commit(p => { p.items.find(i => i.id === b.dataset.id).amount = amount; }, 'Bill updated'); b.replaceWith(Object.assign(document.createElement('small'), { className: 'nb-small', textContent: 'Updated' })); }
  });
}
$('#fileinput').addEventListener('change', e => { readFile(e.target.files[0]); e.target.value = ''; });
window.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('is-file-over'); } });
window.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('is-file-over'); });
window.addEventListener('drop', e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); document.body.classList.remove('is-file-over'); readFile(e.dataTransfer.files[0]); });

// ---------- events ----------
function leave() {
  try { document.body.innerHTML = ''; } catch { /* leaving anyway */ }
  location.replace('https://www.bbc.co.uk/weather');
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  const cardEl = e.target.closest('.fc-card');
  if (!t && cardEl && worldEl.contains(cardEl) && !cardEl.classList.contains('just-dragged')) return openCard(cardEl);
  if (!t) return;
  if (t.classList.contains('just-dragged')) return;
  const act = t.dataset.act, frameId = t.closest('[data-frame]')?.dataset.frame;
  switch (act) {
    case 'file': return fileMenu(t);
    case 'view': return viewMenu(t);
    case 'add': return addMenu(t);
    case 'search': return searchDialog();
    case 'undo': return undo();
    case 'leave': return leave();
    case 'mode': return setMode(t.dataset.value);
    case 'zoomIn': return stage.zoomBy(1.25);
    case 'zoomOut': return stage.zoomBy(0.8);
    case 'zoomFit': return fitAll();
    case 'tidy': return tidyUp();
    case 'arrangeColumns': return setArrange(isColumns() ? 'free' : 'columns');
    case 'appearance': return appearanceDialog();
    case 'frameMenu': return frameMenu(t, frameId);
    case 'addItem': {
      const fr = state.plan.frames.find(f => f.id === frameId);
      return itemDialog(null, { tier: t.dataset.tier || fr?.tier || 'must' });
    }
    case 'addAccount': return accountDialog(null);
    case 'accounts': return accountsDialog();
    case 'editList': return listPicker(frameId);
    case 'payments': return paymentsDialog();
    case 'checks': return checksDialog();
    case 'withProposedOff': state.withProposed = false; render(); return;
    case 'editAccount': return accountDialog(state.plan.accounts.find(a => a.id === t.dataset.account));
    case 'addEvent': return eventDialog(null);
    case 'review': return reviewDialog();
    case 'export': return exportPlan();
    case 'gotoTier': return drawerDialog(t.dataset.tier);
    case 'drawer': return drawerDialog(t.dataset.tier, frameId);
    case 'payment': return paymentMenu(t, frameId);
    case 'whatIf': return whatIfDialog();
    case 'whatIfClear': state.whatIf.clear(); render(); toast('Stopped previewing'); return;
    case 'whatIfApply': {
      const ids = [...state.whatIf], n = ids.length;
      state.whatIf.clear();
      return commit(p => { for (const id of ids) { const i = p.items.find(x => x.id === id); if (i) i.status = 'cancelled'; } }, `Marked ${n} as cancelled. Each card has steps for cancelling. ${UNDO}.`);
    }
    case 'horizon': return commit(p => { p.frames.find(f => f.id === frameId).horizon = t.dataset.horizon; const r = p.layouts[state.cls]?.[frameId]; if (r) r.w = Math.max(r.w, defaultSize({ kind: 'board', horizon: t.dataset.horizon }, state.cls).w); settle(p, frameId); });
    case 'period': state.periods[frameId] = (state.periods[frameId] || 0) + Number(t.dataset.step); return render();
    case 'expandCol': case 'collapseCol': {
      const set = (state.expanded[frameId] ||= new Set()), key = t.dataset.key;
      if (act === 'expandCol') set.add(key); else set.delete(key);
      render();
      worldEl.querySelector(`[data-frame="${CSS.escape(frameId)}"] [data-act="${act === 'expandCol' ? 'collapseCol' : 'expandCol'}"][data-key="${key}"]`)?.focus({ preventScroll: true });
      return;
    }
    case 'drill': {
      // Open a month into its weeks in place (or close it). Keep the month in view.
      const set = (state.drill[frameId] ||= new Set()), m = Number(t.dataset.month), opening = !set.has(m);
      if (opening) set.add(m); else set.delete(m);
      render();
      const target = worldEl.querySelector(`[data-frame="${CSS.escape(frameId)}"] ${opening ? `.fc-board__month[data-month="${m}"]` : `.fc-board__label--drill[data-month="${m}"]`}`);
      target?.closest('.fc-board__head, .fc-week')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
      return;
    }
    case 'sort': return sortDialog();
    case 'importStatement': return pickStatement();
    case 'checkpoint': return checkpointDialog(t.dataset);
    case 'addHere': return addHereDialog(t.dataset);
    case 'txlist': return txDialog(t.dataset.tx.split(',').filter(Boolean));
    case 'spendingInsights': return insightsDialog();
    case 'breakdown': return breakdownDialog(frameId, t.dataset);
    case 'confirm': case 'dismiss': {
      const c = t.closest('[data-item], [data-event]');
      const coll = c.dataset.item ? 'items' : 'events', id = c.dataset.item || c.dataset.event;
      const thing = state.plan[coll].find(x => x.id === id);
      return act === 'confirm'
        ? commit(p => { p[coll].find(x => x.id === id).status = 'confirmed'; }, `Confirmed ${thing.name}`)
        : commit(p => { p[coll] = p[coll].filter(x => x.id !== id); }, `Removed ${thing.name}. ${UNDO}.`);
    }
  }
});
function openCard(el) {
  if (el.dataset.item) itemDialog(state.plan.items.find(i => i.id === el.dataset.item));
  else if (el.dataset.event) eventDialog(state.plan.events.find(x => x.id === el.dataset.event));
}

worldEl.addEventListener('keydown', e => {
  // The Weeks as a grid: arrows move between cells, Enter opens the cell's total, Space opens the week.
  const cellEl = e.target.matches?.('.fc-board__cell') ? e.target : null;
  if (cellEl && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const board = cellEl.closest('.fc-board'), r = +cellEl.dataset.r, c = +cellEl.dataset.c;
    if (e.key === 'Enter') return cellEl.querySelector('.fc-board__total')?.click();
    if (e.key === ' ') return (cellEl.querySelector('[data-act="expandCol"]') || board.querySelector(`[data-act="collapseCol"][data-col="${c}"]`))?.click();
    const cols = board.querySelectorAll('.fc-board__head').length, rows = board.querySelectorAll('.fc-board__cell[data-c="0"]').length;
    const nr = e.key === 'ArrowUp' ? r - 1 : e.key === 'ArrowDown' ? r + 1 : r;
    const nc = e.key === 'ArrowLeft' ? c - 1 : e.key === 'ArrowRight' ? c + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? cols - 1 : c;
    const next = board.querySelector(`.fc-board__cell[data-r="${Math.max(0, Math.min(rows - 1, nr))}"][data-c="${Math.max(0, Math.min(cols - 1, nc))}"]`);
    if (next) { cellEl.tabIndex = -1; next.tabIndex = 0; next.focus(); next.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    return;
  }
  const cardEl = e.target.closest('.fc-card');
  if (cardEl && e.target === cardEl && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openCard(cardEl); return; }
  const grip = e.target.closest('.fc-grip');
  if (!grip || !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  const id = grip.closest('[data-frame]').dataset.frame;
  if (!isSpatial(state.cls)) { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') reorder(id, e.key === 'ArrowUp' ? -1 : 1); return; }
  if (isColumns()) { reorder(id, e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1); requestAnimationFrame(() => document.querySelector(`#f-${CSS.escape(id)} .fc-grip`)?.focus()); return; }
  const step = e.shiftKey ? 64 : GRID, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  commit(p => { const r = p.layouts[state.cls][id]; r.x += d[0]; r.y += d[1]; settle(p, id); });
});

// ---------- balance line read-out: hover (or drag a finger) to see the balance on any day ----------
let tipHide;
function balanceAt(e) {
  const wrap = e.target.closest?.('.fc-balance[data-points]');
  document.querySelectorAll('.fc-balance__hover:not([hidden])').forEach(h => { if (!wrap || !wrap.contains(h)) h.hidden = true; });
  if (!wrap) return;
  const pts = wrap._pts ||= JSON.parse(wrap.dataset.points);
  const r = wrap.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  // The day whose step is under the pointer: the first point at or to the right of it.
  let k = pts.findIndex(p => p.x >= f - 1e-6); if (k < 0) k = pts.length - 1;
  const p = pts[k], hover = wrap.querySelector('.fc-balance__hover');
  hover.hidden = false;
  hover.style.setProperty('--x', (p.x * 100) + '%'); hover.style.setProperty('--y', p.y + 'px');
  hover.dataset.side = p.x > 0.7 ? 'left' : 'right';
  hover.classList.toggle('is-short', p.short);
  const dot2 = hover.querySelector('.fc-balance__dot--all');
  dot2.hidden = p.y2 == null; if (p.y2 != null) dot2.style.top = p.y2 + 'px';
  const [strong, em, line, small] = hover.querySelector('.fc-balance__tip').children;
  strong.textContent = p.b; em.textContent = p.a || ''; line.textContent = p.t; small.textContent = p.m;
  clearTimeout(tipHide);
  if (e.pointerType === 'touch') tipHide = setTimeout(() => { hover.hidden = true; }, 2500);
}
worldEl.addEventListener('pointermove', balanceAt);
worldEl.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.target.closest('.fc-balance')) balanceAt(e); });
worldEl.addEventListener('pointerleave', () => document.querySelectorAll('.fc-balance__hover').forEach(h => { h.hidden = true; }));
// A finger on the line reads it; it doesn't open the breakdown (the column headers do that).
worldEl.addEventListener('click', e => { if (e.target.closest('.fc-balance') && e.pointerType === 'touch') e.stopPropagation(); }, true);

let noteTimer;
worldEl.addEventListener('input', e => {
  const id = e.target.dataset.note;
  if (!id) return;
  state.plan.frames.find(f => f.id === id).body = e.target.value.slice(0, 5000);
  clearTimeout(noteTimer); noteTimer = setTimeout(persist, 400);
});

window.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); searchDialog(); }
  else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); exportPlan(); }
  else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); $('#fileinput').click(); }
  else if (mod && e.key.toLowerCase() === 'z' && !e.target.closest('input, textarea')) { e.preventDefault(); undo(); }
});

let lastCls = null;
window.addEventListener('resize', () => {
  const cls = currentClass();
  if (cls !== lastCls) { lastCls = cls; render(); requestAnimationFrame(fitStart); }
});

// ---------- start ----------
// The app's mark: a rising staircase over the zero line, in the chosen accent (so it follows Appearance).
$('#brandmark').innerHTML = `<svg viewBox="0 0 64 64" width="24" height="24" aria-hidden="true"><rect width="64" height="64" rx="15" style="fill:var(--nb-accent)"/>
  <g style="stroke:var(--nb-accent-ink)" fill="none"><path d="M12 49h40" stroke-width="2.25" stroke-linecap="round" stroke-dasharray=".5 5" opacity=".55"/>
  <path d="M13 41h9v-8.5h9V24h9v-8.5h6" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="miter"/></g><circle cx="52.5" cy="15.5" r="3.25" style="fill:var(--nb-accent-ink)"/></svg>`;
if (!MAC) { document.querySelectorAll('.fc-kbd').forEach(k => { k.textContent = k.textContent.replace('⌘', 'Ctrl+'); }); document.querySelectorAll('[aria-label*="⌘"]').forEach(el => el.setAttribute('aria-label', el.getAttribute('aria-label').replace('⌘', 'Ctrl+'))); }
const prefs = readPrefs();
state.mode = prefs.mode === 'review' ? 'review' : 'plan';
state.override = ['auto', 'ultrawide', 'desktop', 'tablet', 'mobile'].includes(prefs.override) ? prefs.override : 'auto';
state.theme = prefs.theme in MODES ? prefs.theme : 'system';
state.arrange = prefs.arrange === 'columns' ? 'columns' : 'free';
state.focusSeen = prefs.focusSeen === 1;
state.accent = isHex(prefs.accent) ? prefs.accent.toLowerCase() : ACCENTS[0].hex;
applyAppearance();
const stored = loadStored();
state.plan = stored || createPlan();
lastCls = currentClass();
// Focus mode opens on the 12-month table the first time; after that, whichever zoom was last chosen.
if (FOCUS && !state.focusSeen) { const b = mainBoard(state.plan); if (b) { b.horizon = 'year'; persist(); } state.focusSeen = true; writePrefs(); }
render();
requestAnimationFrame(fitStart);
if (!stored) welcomeDialog();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
