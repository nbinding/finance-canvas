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

import { pushDown, tidy } from '../src/layout.js';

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

test('tidy keeps rows, closes gaps and gives reading order', () => {
  const frames = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  const layout = { a: { x: 37, y: 13, w: 300, h: 400 }, b: { x: 900, y: 60, w: 300, h: 400 }, c: { x: 410, y: 0, w: 200, h: 300 }, d: { x: 5, y: 700, w: 500, h: 200 } };
  const { layout: out, order } = tidy(layout, frames);
  assert.deepEqual(order, ['a', 'c', 'b', 'd']);
  assert.deepEqual([out.a.x, out.c.x, out.b.x], [0, 324, 548]);
  assert.ok([out.a, out.b, out.c].every(r => r.y === 0));
  assert.equal(out.d.y, 424);
  assert.equal(out.d.x, 0);
});
