import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceClass, arrange, fillMissing, snapRect } from '../src/layout.js';
import { createPlan } from '../src/model.js';

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('device classes', () => {
  assert.equal(deviceClass(5120, 1440), 'ultrawide');
  assert.equal(deviceClass(3440, 1440), 'ultrawide');
  assert.equal(deviceClass(1920, 1080), 'desktop');
  assert.equal(deviceClass(1024, 768), 'tablet');
  assert.equal(deviceClass(390, 844), 'mobile');
});

for (const t of ['weeks', 'emergency', 'full', 'panorama']) {
  test(`${t} template places every frame with no overlaps`, () => {
    const plan = createPlan();
    const { frames, layout } = arrange(plan, t, 'ultrawide');
    assert.equal(Object.keys(layout).length, frames.filter(f => !f.hidden).length);
    assert.equal(frames.find(f => f.kind === 'board').order, 0, 'the Weeks come first');
    const rects = Object.values(layout);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.ok(!overlaps(rects[i], rects[j]), `frames ${i} and ${j} overlap`);
  });
}

test('fillMissing places new frames below existing ones', () => {
  const plan = createPlan();
  plan.layouts.desktop = arrange(plan, 'full', 'desktop').layout;
  plan.frames.push({ id: 'new', kind: 'note', order: 99 });
  const layout = fillMissing(plan, 'desktop');
  const maxY = Math.max(...Object.entries(layout).filter(([id]) => id !== 'new').map(([, p]) => p.y + p.h));
  assert.ok(layout.new.y > maxY);
});

test('snapRect snaps to grid and nearby edges', () => {
  assert.deepEqual(snapRect({ x: 13, y: 21, w: 100, h: 100 }, []), { x: 16, y: 24, w: 100, h: 100 });
  const r = snapRect({ x: 205, y: 300, w: 100, h: 100 }, [{ x: 0, y: 0, w: 180, h: 100 }]);
  assert.equal(r.x, 204);
});

import { pushDown, tidy, resolveAll } from '../src/layout.js';

test('pushDown moves overlapped frames below the grown one, and cascades', () => {
  const layout = { a: { x: 0, y: 0, w: 300, h: 500 }, b: { x: 0, y: 324, w: 300, h: 200 }, c: { x: 0, y: 548, w: 300, h: 200 }, d: { x: 400, y: 0, w: 300, h: 300 } };
  const out = pushDown(layout, [], 'a');
  assert.equal(out.a.y, 0);
  assert.ok(out.b.y >= 524, 'b pushed below a');
  assert.ok(out.c.y >= out.b.y + 200, 'c pushed below b');
  assert.equal(out.d.y, 0, 'd was not in the way');
  const rects = Object.values(out);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.ok(!overlaps(rects[i], rects[j]));
  assert.equal(layout.b.y, 324, 'input untouched');
});

test('tidy packs tightly with even gaps, keeps the first frame first, and follows the screen shape', () => {
  const frames = 'abcdef'.split('').map(id => ({ id }));
  const layout = {
    a: { x: 0, y: 0, w: 1600, h: 900 },   // the Weeks
    b: { x: 3000, y: 2000, w: 368, h: 560 },
    c: { x: 37, y: 1500, w: 960, h: 232 },
    d: { x: 900, y: 1700, w: 304, h: 240 },
    e: { x: 10, y: 2500, w: 304, h: 600 },
    f: { x: 2000, y: 2600, w: 304, h: 240 },
  };
  for (const aspect of [16 / 9, 32 / 9, 9 / 16]) {
    const { layout: out, order } = tidy(layout, frames, { aspect });
    assert.equal(order[0], 'a');
    assert.deepEqual([out.a.x, out.a.y], [0, 0]);
    const r = Object.values(out);
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const A = r[i], B = r[j];
      const apartX = A.x + A.w + 24 <= B.x || B.x + B.w + 24 <= A.x, apartY = A.y + A.h + 24 <= B.y || B.y + B.h + 24 <= A.y;
      assert.ok(apartX || apartY, `frames ${i} and ${j} closer than the gap`);
    }
    const w = Math.max(...r.map(x => x.x + x.w)), h = Math.max(...r.map(x => x.y + x.h));
    const used = r.reduce((s, x) => s + x.w * x.h, 0) / (w * h);
    assert.ok(used > 0.55, `uses at least 55% of the box at aspect ${aspect.toFixed(2)} (got ${used.toFixed(2)})`);
  }
  const wide = tidy(layout, frames, { aspect: 32 / 9 }).layout, tall = tidy(layout, frames, { aspect: 9 / 16 }).layout;
  const ratio = L => { const r = Object.values(L); return Math.max(...r.map(x => x.x + x.w)) / Math.max(...r.map(x => x.y + x.h)); };
  assert.ok(ratio(wide) > ratio(tall), 'a wider screen gives a wider tidy');
});

test('resolveAll clears every overlap, keeping the top frames where they are', () => {
  const layout = { board: { x: 0, y: 0, w: 2000, h: 900 }, a: { x: 0, y: 700, w: 368, h: 560 }, b: { x: 400, y: 650, w: 960, h: 232 }, c: { x: 2100, y: 0, w: 300, h: 300 } };
  const out = resolveAll(layout, []);
  assert.deepEqual([out.board.x, out.board.y], [0, 0]);
  assert.equal(out.c.y, 0, 'not in the way, not moved');
  const r = Object.values(out);
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const A = r[i], B = r[j]; assert.ok(!(A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h)); }
});
