import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCENTS, palette, contrast, themeCss } from '../src/theme.js';

const awkward = ['#fff59d', '#ffffff', '#000000', '#00ff00', '#777777', '#ff0000'];

for (const hex of [...ACCENTS.map(a => a.hex), ...awkward]) {
  test(`palette for ${hex} passes contrast in light and dark`, () => {
    const p = palette(hex);
    for (const mode of ['light', 'dark']) {
      const t = p[mode];
      assert.ok(contrast(t.ink, t.surface) >= 7, `${mode} ink`);
      assert.ok(contrast(t.ink, t.panel) >= 7, `${mode} ink on panel`);
      assert.ok(contrast(t.muted, t.surface) >= 4.5, `${mode} muted`);
      assert.ok(contrast(t.faint, t.surface) >= 4.5, `${mode} faint`);
      assert.ok(contrast(t['accent-ink'], t.accent) >= 4.5, `${mode} text on accent ${contrast(t['accent-ink'], t.accent).toFixed(2)}`);
      assert.ok(contrast(t.strong, t.surface) >= 4.5, `${mode} strong`);
      assert.ok(contrast(t.ring, t.surface) >= 3, `${mode} focus ring`);
      if (contrast(t.accent, t.surface) < 3) assert.notEqual(t.edge, 'none', `${mode} faint accent gets an edge`);
    }
  });
}

test('bad input falls back to the default accent', () => {
  assert.deepEqual(palette('nonsense'), palette(ACCENTS[0].hex));
  assert.ok(!themeCss('#123456').includes('undefined'));
});
