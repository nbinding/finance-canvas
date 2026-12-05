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
    case 'sticky': return { w: 240, h: 240 };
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
  for (const f of plan.frames) if (f.hidden) delete layout[f.id];
  const missing = plan.frames.filter(f => !f.hidden && !layout[f.id]).sort((a, b) => a.order - b.order);
  if (!missing.length) return layout;
  const placed = Object.entries(layout).map(([id, p]) => p.y + effH(plan.frames.find(f => f.id === id) || {}, p));
  const startY = placed.length ? snap(Math.max(...placed) + GAP * 2) : 0;
  Object.assign(layout, shelf(missing, SHELF_W[cls] || 1680, startY, cls));
  return layout;
}

// ---------- templates ----------
export const TEMPLATES = {
  weeks: { label: 'Weeks first', hint: 'The 13 weeks on top, everything else below' },
  emergency: { label: 'Emergency', hint: 'Just the weeks and your money' },
  full: { label: 'Full picture', hint: 'Every list shown, tidied into rows' },
  panorama: { label: 'Panorama', hint: 'Made for wide and ultrawide screens' },
};

/**
 * Apply a template: sets reading order, hidden and collapsed state, and positions for the given class.
 * The Weeks board always comes first. Returns a new frames/layout pair.
 */
export function arrange(plan, template, cls) {
  const frames = plan.frames.map(f => ({ ...f }));
  const weeks = frames.filter(f => f.kind === 'board').sort((a, b) => (a.horizon === 'now' ? -1 : 0) - (b.horizon === 'now' ? -1 : 0) || a.order - b.order);
  const tiers = ['must', 'important', 'nice', 'cancel', 'buffer', 'income'].map(t => frames.find(f => f.kind === 'tier' && f.tier === t)).filter(Boolean);
  const runway = frames.filter(f => f.kind === 'runway');
  const events = frames.filter(f => f.kind === 'events');
  const others = frames.filter(f => f.kind === 'list' || f.kind === 'note' || f.kind === 'sticky').sort((a, b) => a.order - b.order);

  for (const f of frames) f.collapsed = false;
  if (template === 'full') for (const f of tiers) f.hidden = false;
  if (template === 'emergency') { for (const f of [...events, ...others]) f.collapsed = true; for (const f of weeks.slice(1)) f.collapsed = true; }

  const ordered = [...weeks, ...runway, ...events, ...others, ...tiers];
  ordered.forEach((f, i) => { f.order = i; });
  const visible = ordered.filter(f => !f.hidden);
  return { frames, layout: template === 'panorama' ? panorama(visible) : shelf(visible, SHELF_W[cls] || 1680, 0, cls) };
}

/**
 * Panorama: the Weeks across the centre at full width, lists and notes (and any tier lists) in a left rail,
 * money, accounts and what's coming up in a right rail.
 */
function panorama(frames) {
  const out = {};
  const boards = frames.filter(f => f.kind === 'board');
  const left = frames.filter(f => f.kind === 'tier' || f.kind === 'list' || f.kind === 'note' || f.kind === 'sticky');
  const right = frames.filter(f => f.kind === 'runway' || f.kind === 'events');
  const railH = 1240;
  let x = 0, y = 0, colW = 0;
  for (const f of left) {
    const s = f.kind === 'sticky' ? { w: 240, h: 240 } : { w: 304, h: f.kind === 'note' ? 240 : 600 };
    if (y > 0 && y + s.h > railH) { y = 0; x += colW + GAP; colW = 0; }
    out[f.id] = { x, y, ...s }; y += s.h + GAP; colW = Math.max(colW, s.w);
  }
  const centreX = left.length ? x + colW + GAP : 0;
  let cy = 0, centreW = 0;
  for (const f of boards) { const s = defaultSize(f, 'ultrawide'); out[f.id] = { x: centreX, y: cy, w: s.w, h: s.h }; cy += s.h + GAP; centreW = Math.max(centreW, s.w); }
  x = centreX + centreW + GAP; y = 0;
  for (const f of right) { const s = f.kind === 'runway' ? { w: 384, h: 640 } : { w: 384, h: 520 }; out[f.id] = { x, y, ...s }; y += s.h + GAP; }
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
 * Skyline packing: place each frame, in order, at the highest free spot that fits inside `maxW` (leftmost on ties).
 * Short frames slot into the space under tall neighbours, and every gap is exactly GAP, across and down.
 */
function skyline(items, maxW) {
  let sky = [{ x: 0, w: maxW, y: 0 }];
  const out = {};
  for (const it of items) {
    const w = Math.min(it.w, maxW);
    let best = null;
    for (const seg of sky) {
      const x = seg.x;
      if (x + w > maxW + 0.5) continue;
      const y = Math.max(...sky.filter(s => s.x < x + w && s.x + s.w > x).map(s => s.y));
      if (!best || y < best.y || (y === best.y && x < best.x)) best = { x, y };
    }
    if (!best) best = { x: 0, y: Math.max(...sky.map(s => s.y)) };
    out[it.id] = { x: best.x, y: best.y };
    // Raise the skyline under the new frame (and the gap to its right).
    const top = best.y + it.h + GAP, from = best.x, to = Math.min(maxW, best.x + w + GAP);
    const next = [];
    for (const s of sky) {
      if (s.x + s.w <= from || s.x >= to) { next.push(s); continue; }
      if (s.x < from) next.push({ x: s.x, w: from - s.x, y: s.y });
      if (s.x + s.w > to) next.push({ x: to, w: s.x + s.w - to, y: s.y });
    }
    next.push({ x: from, w: to - from, y: top });
    sky = next.sort((a, b) => a.x - b.x);
  }
  return out;
}

/**
 * A final check over the whole layout: going top to bottom, anything overlapping a frame above it (or closer than the
 * usual gap) is moved down. Used after anything that can change sizes behind the scenes, like leaving Columns.
 */
export function resolveAll(layout, frames) {
  const hidden = new Set(frames.filter(f => f.hidden).map(f => f.id));
  let out = layout;
  const ids = Object.keys(layout).filter(k => !hidden.has(k)).sort((a, b) => layout[a].y - layout[b].y || layout[a].x - layout[b].x);
  for (const id of ids) out = pushDown(out, frames.filter(f => !f.hidden), id);
  return out;
}

/**
 * Tidy up: pack every frame tightly, in reading order, with even gaps, into a shape that matches the screen.
 * Reading order comes from where frames sit now (top to bottom, then left to right), so the person's arrangement
 * still decides what comes first. The packing width is chosen from a range of candidates to get the bounding box
 * closest to `aspect` (screen width ÷ height) while wasting the least space. Returns the layout and reading order.
 */
export function tidy(layout, frames, { aspect = 16 / 9 } = {}) {
  const byId = new Map(frames.map(f => [f.id, f]));
  const ids = Object.keys(layout).filter(k => byId.has(k) && !byId.get(k).hidden)
    .sort((a, b) => layout[a].y - layout[b].y || layout[a].x - layout[b].x);
  const items = ids.map(k => ({ id: k, w: layout[k].w, h: byId.get(k).collapsed ? HEADER_H : layout[k].h }));
  if (!items.length) return { layout: {}, order: [] };
  const widest = Math.max(...items.map(i => i.w)), total = items.reduce((s, i) => s + i.w + GAP, 0);
  const area = items.reduce((s, i) => s + (i.w + GAP) * (i.h + GAP), 0);
  let best = null;
  for (let k = 0; k <= 24; k++) {
    const W = Math.round(widest + (Math.max(widest, total) - widest) * (k / 24));
    const pos = skyline(items, W);
    const w = Math.max(...items.map(i => pos[i.id].x + Math.min(i.w, W))), h = Math.max(...items.map(i => pos[i.id].y + i.h));
    // Score: how far the shape is from the screen's, plus how much of the box is empty.
    const shape = Math.abs(Math.log((w / h) / aspect)), waste = 1 - area / ((w + GAP) * (h + GAP));
    const score = shape + waste * 1.5;
    if (!best || score < best.score - 1e-9) best = { score, pos };
  }
  const out = {};
  for (const it of items) out[it.id] = { ...layout[it.id], x: best.pos[it.id].x, y: best.pos[it.id].y };
  const order = [...ids].sort((a, b) => out[a].y - out[b].y || out[a].x - out[b].x);
  return { layout: out, order };
}
