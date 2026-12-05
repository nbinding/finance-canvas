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

for (const t of ['emergency', 'full', 'panorama']) {
  test(`${t} template places every frame with no overlaps`, () => {
    const plan = createPlan();
    const { frames, layout } = arrange(plan, t, 'ultrawide');
    assert.equal(Object.keys(layout).length, frames.length);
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
