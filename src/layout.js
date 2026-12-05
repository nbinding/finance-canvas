// Layouts: one plan, a separate arrangement per device class.
// Ultrawide and desktop place frames freely on the canvas; tablet and mobile flow them in reading order, so they need no positions.

export const GRID = 8;
export const GAP = 24;
export const HEADER_H = 64;

export function deviceClass(w = innerWidth, h = innerHeight) {
  if (w >= 2560 || (w >= 1600 && w / h >= 2.1)) return 'ultrawide';
  if (w >= 1280) return 'desktop';
  if (w >= 768) return 'tablet';
  return 'mobile';
}
export const isSpatial = cls => cls === 'ultrawide' || cls === 'desktop';

const BOARD_COLS = { now: 13, year: 12, five: 5, lifetime: 8 };
export const BOARD_COL_W = 168, BOARD_GUTTER_W = 136;

/** A frame's starting size. Boards scroll inside themselves, so on desktop they're capped to stay readable at a comfortable zoom. */
export function defaultSize(frame, cls = 'desktop') {
  switch (frame.kind) {
    case 'runway': return { w: 368, h: 560 };
    case 'board': { const full = BOARD_GUTTER_W + BOARD_COL_W * BOARD_COLS[frame.horizon || 'now'] + 4; return { w: cls === 'ultrawide' ? full : Math.min(full, 1608), h: 600 }; }
    case 'note': return { w: 320, h: 240 };
    case 'events': return frame.orientation === 'vertical' ? { w: 304, h: 520 } : { w: 960, h: 232 };
    default: return frame.orientation === 'horizontal' ? { w: 960, h: 232 } : { w: 288, h: 560 };
  }
}

const snap = v => Math.round(v / GRID) * GRID;
const effH = (f, p) => (f.collapsed ? HEADER_H : p.h);

/** Shelf packing in reading order: fill a row left to right, then start a new row under the tallest frame. */
function shelf(frames, maxW, startY = 0, cls = 'desktop') {
  const out = {};
  let x = 0, y = startY, rowH = 0;
  for (const f of frames) {
    const s = defaultSize(f, cls);
    if (x > 0 && x + s.w > maxW) { x = 0; y += rowH + GAP; rowH = 0; }
    out[f.id] = { x, y, w: s.w, h: s.h };
    x += s.w + GAP; rowH = Math.max(rowH, effH(f, s));
  }
  return out;
}

// Desktop rows are sized so a 1440–1920px screen shows a whole row at a readable zoom.
const SHELF_W = { ultrawide: 5200, desktop: 1680 };

/** Give a position to every frame that doesn't have one yet, below everything already placed. */
export function fillMissing(plan, cls) {
  const layout = (plan.layouts[cls] ||= {});
  const missing = plan.frames.filter(f => !layout[f.id]).sort((a, b) => a.order - b.order);
  if (!missing.length) return layout;
  const placed = Object.entries(layout).map(([id, p]) => p.y + effH(plan.frames.find(f => f.id === id) || {}, p));
  const startY = placed.length ? snap(Math.max(...placed) + GAP * 2) : 0;
  Object.assign(layout, shelf(missing, SHELF_W[cls] || 1680, startY, cls));
  return layout;
}

// ---------- templates ----------
export const TEMPLATES = {
  emergency: { label: 'Emergency', hint: 'Just what matters this month' },
  full: { label: 'Full picture', hint: 'Everything, tidied into rows' },
  panorama: { label: 'Panorama', hint: 'Made for wide and ultrawide screens' },
};

/** Apply a template: sets reading order, collapsed state and positions for the given class. Returns a new frames/layout pair. */
export function arrange(plan, template, cls) {
  const frames = plan.frames.map(f => ({ ...f }));
  const byTier = t => frames.find(f => f.kind === 'tier' && f.tier === t);
  const pick = list => list.filter(Boolean);
  const rest = used => frames.filter(f => !used.includes(f)).sort((a, b) => a.order - b.order);

  let ordered;
  if (template === 'emergency') {
    const runway = frames.find(f => f.kind === 'runway');
    const now = frames.find(f => f.kind === 'board' && f.horizon === 'now');
    const first = pick([runway, byTier('must'), byTier('cancel'), byTier('income'), now]);
    ordered = [...first, ...rest(first)];
    for (const f of frames) f.collapsed = !first.includes(f) && f.kind !== 'list' && f.kind !== 'note';
  } else {
    for (const f of frames) f.collapsed = false;
    const first = pick([frames.find(f => f.kind === 'runway'), ...['must', 'important', 'nice', 'cancel', 'buffer', 'income'].map(byTier)]);
    ordered = [...first, ...rest(first)];
  }
  ordered.forEach((f, i) => { f.order = i; });

  let positions;
  if (template === 'panorama') positions = panorama(ordered);
  else positions = shelf(ordered, SHELF_W[cls] || 1680, 0, cls);
  return { frames, layout: positions };
}

/**
 * Panorama: tier lists as tall columns on the left, horizon boards across the centre,
 * runway and money in on the right, then custom lists and notes.
 */
function panorama(frames) {
  const out = {};
  const tiers = frames.filter(f => f.kind === 'tier' && f.tier !== 'income');
  const boards = frames.filter(f => f.kind === 'board');
  const events = frames.filter(f => f.kind === 'events');
  const right = frames.filter(f => f.kind === 'runway' || (f.kind === 'tier' && f.tier === 'income'));
  const others = frames.filter(f => f.kind === 'list' || f.kind === 'note');
  const colH = 1240;
  let x = 0;
  for (const f of tiers) { out[f.id] = { x, y: 0, w: 304, h: colH }; x += 304 + GAP; }
  const centreX = x;
  let y = 0, centreW = 0;
  for (const f of boards) { const s = defaultSize(f, 'ultrawide'); out[f.id] = { x: centreX, y, w: s.w, h: 600 }; y += 600 + GAP; centreW = Math.max(centreW, s.w); }
  for (const f of events) { const w = Math.max(960, centreW); out[f.id] = { x: centreX, y, w, h: 232 }; y += 232 + GAP; centreW = Math.max(centreW, w); }
  x = centreX + centreW + GAP;
  y = 0;
  for (const f of right) { const h = f.kind === 'runway' ? 600 : colH - 600 - GAP; out[f.id] = { x, y, w: 384, h }; y += h + GAP; }
  x += 384 + GAP; y = 0;
  for (const f of others) {
    const s = defaultSize(f, 'ultrawide');
    if (y > 0 && y + s.h > colH) { y = 0; x += 320 + GAP; }
    out[f.id] = { x, y, w: Math.min(s.w, 320), h: s.h }; y += s.h + GAP;
  }
  return out;
}

// ---------- snapping ----------
/** Snap a moving rectangle to the 8px grid, then to nearby edges of other frames (within 10px). */
export function snapRect(rect, others) {
  let { x, y } = rect;
  x = snap(x); y = snap(y);
  const T = 10;
  for (const o of others) {
    for (const [mine, theirs] of [[x, o.x], [x, o.x + o.w + GAP], [x + rect.w, o.x + o.w], [x + rect.w + GAP, o.x]]) {
      if (Math.abs(mine - theirs) < T) { x += theirs - mine; break; }
    }
    for (const [mine, theirs] of [[y, o.y], [y, o.y + o.h + GAP], [y + rect.h, o.y + o.h], [y + rect.h + GAP, o.y]]) {
      if (Math.abs(mine - theirs) < T) { y += theirs - mine; break; }
    }
  }
  return { ...rect, x, y };
}

export function bounds(rects) {
  if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
}

// ---------- keeping frames apart ----------
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * After a frame grows or lands somewhere, push anything it now overlaps straight down, and keep pushing
 * whatever those land on, so frames never sit on top of each other. Only moves frames down; Tidy closes gaps.
 * Returns a new layout object; the frame `id` itself never moves.
 */
export function pushDown(layout, frames, id) {
  const out = Object.fromEntries(Object.entries(layout).map(([k, r]) => [k, { ...r }]));
  const collapsed = new Set(frames.filter(f => f.collapsed).map(f => f.id));
  const eff = k => (collapsed.has(k) ? { ...out[k], h: HEADER_H } : out[k]);
  const queue = [id];
  for (let guard = 0; queue.length && guard < 5000; guard++) {
    // Reach one gap further down, so pushed frames keep the usual spacing rather than just not touching.
    const a = queue.shift(), ra = eff(a), reach = { ...ra, h: ra.h + GAP };
    for (const b of Object.keys(out)) {
      if (b === a || b === id || !overlaps(reach, eff(b))) continue;
      out[b].y = Math.ceil((ra.y + ra.h + GAP) / GRID) * GRID;
      queue.push(b);
    }
  }
  return out;
}

/**
 * Tidy up: keep the rows the person made, but line them up. Frames are grouped into rows by where they sit now,
 * each row is packed left to right from the left edge with even gaps, and rows stack with even gaps.
 * Returns the new layout and the reading order (row by row, left to right), which tablet and phone then follow.
 */
export function tidy(layout, frames) {
  const collapsed = new Set(frames.filter(f => f.collapsed).map(f => f.id));
  const h = k => (collapsed.has(k) ? HEADER_H : layout[k].h);
  const ids = frames.map(f => f.id).filter(k => layout[k]).sort((a, b) => layout[a].y - layout[b].y || layout[a].x - layout[b].x);
  const rows = [];
  for (const k of ids) {
    const row = rows.at(-1);
    // A frame belongs to the current row if its top is within half the height of the shorter of it and the row's first frame.
    if (row && layout[k].y < layout[row[0]].y + Math.min(h(row[0]), h(k)) / 2) row.push(k);
    else rows.push([k]);
  }
  const out = {}, order = [];
  let y = 0;
  for (const row of rows) {
    row.sort((a, b) => layout[a].x - layout[b].x);
    let x = 0, rowH = 0;
    for (const k of row) {
      out[k] = { ...layout[k], x, y };
      x += layout[k].w + GAP; rowH = Math.max(rowH, h(k)); order.push(k);
    }
    y += rowH + GAP;
  }
  return { layout: out, order };
}
