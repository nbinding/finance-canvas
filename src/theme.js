// Appearance: build the design system's colour tokens from one accent colour, for light and dark.
// Neutrals (background, panels, lines, text) take a gentle tint of the accent's hue. Every pairing is checked for contrast and
// nudged until it passes: text 4.5:1, shapes 3:1. Pure functions, so they're tested in Node.

export const ACCENTS = [
  { id: 'yellow', label: 'Sunshine', hex: '#f5c518' },
  { id: 'amber', label: 'Amber', hex: '#e8922b' },
  { id: 'coral', label: 'Coral', hex: '#e8735c' },
  { id: 'rose', label: 'Rose', hex: '#d9668f' },
  { id: 'violet', label: 'Violet', hex: '#7c5cc4' },
  { id: 'blue', label: 'Blue', hex: '#3a72c9' },
  { id: 'teal', label: 'Teal', hex: '#1f8a83' },
  { id: 'forest', label: 'Forest', hex: '#29464a' },
  { id: 'graphite', label: 'Graphite', hex: '#4a4d52' },
];
export const MODES = { system: 'Match this device', light: 'Light', dark: 'Dark' };

// ---------- colour maths ----------
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16));
}
const rgbToHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}
export function hsl(h, s, l) {
  s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}
function luminance(hex) {
  return hexToRgb(hex).map(v => v / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

/** Move a colour's lightness towards dark (or light) until it reaches `ratio` against `against`. */
function until(hex, against, ratio, direction) {
  const [h, s, l0] = rgbToHsl(hexToRgb(hex));
  for (let l = l0; l >= 0 && l <= 100; l += direction === 'darker' ? -1 : 1) {
    const c = hsl(h, s, l);
    if (contrast(c, against) >= ratio) return c;
  }
  return direction === 'darker' ? '#000000' : '#ffffff';
}
export const isHex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

// ---------- palettes ----------
/** Tokens for both modes from one accent. `--fc-strong` is the accent made strong enough to stand alone on the background. */
export function palette(accentHex) {
  const chosen = isHex(accentHex) ? accentHex.toLowerCase() : ACCENTS[0].hex;
  const [h, s0] = rgbToHsl(hexToRgb(chosen));
  const s = Math.min(100, s0);

  const lightSurface = hsl(h, s * 0.9, 97);
  const lightInk = hsl(h, s * 0.6, 11);
  // Mid-tones (teal, grey) can't carry 4.5:1 text in either dark or white, so darken the fill until white text passes.
  const accent = Math.max(contrast(lightInk, chosen), contrast('#ffffff', chosen)) >= 4.5 ? chosen : until(chosen, '#ffffff', 4.5, 'darker');
  const light = {
    surface: lightSurface, ink: lightInk,
    muted: until(hsl(h, s * 0.45, 30), lightSurface, 7, 'darker'),
    faint: until(hsl(h, s * 0.3, 42), lightSurface, 4.5, 'darker'),
    line: hsl(h, s * 0.45, 86), panel: hsl(h, s * 0.65, 92), field: '#ffffff',
    accent,
    'accent-ink': contrast(lightInk, accent) >= contrast('#ffffff', accent) ? lightInk : '#ffffff',
    'accent-hover': hsl(h, s, Math.max(0, rgbToHsl(hexToRgb(accent))[2] - 6)),
    error: '#a33d32', scrim: 'rgb(0 0 0 / .5)',
    'input-bg': '#ffffff', paper: hsl(h, s * 0.9, 99), 'paper-ink': lightInk,
  };
  light.strong = until(accent, lightSurface, 4.5, 'darker');
  light.ring = light.strong; light.em = light.strong;
  light['input-line'] = light.faint;
  light.edge = contrast(accent, lightSurface) < 3 ? 'inset 0 0 0 1.5px var(--nb-ink)' : 'none';

  const darkSurface = hsl(h, s * 0.4, 6);
  const darkAccent = until(chosen, darkSurface, 4.5, 'lighter');
  const darkInk = hsl(h, s * 0.6, 91);
  const dark = {
    surface: darkSurface, ink: darkInk,
    muted: until(hsl(h, s * 0.35, 70), darkSurface, 7, 'lighter'),
    faint: until(hsl(h, s * 0.25, 52), darkSurface, 4.5, 'lighter'),
    line: hsl(h, s * 0.35, 18), panel: hsl(h, s * 0.4, 11), field: hsl(h, s * 0.4, 8),
    accent: darkAccent,
    'accent-ink': contrast(darkSurface, darkAccent) >= contrast('#ffffff', darkAccent) ? darkSurface : '#ffffff',
    'accent-hover': hsl(...rgbToHsl(hexToRgb(darkAccent)).slice(0, 2), Math.min(100, rgbToHsl(hexToRgb(darkAccent))[2] + 6)),
    error: '#ffb3a7', scrim: 'rgb(0 0 0 / .62)',
    'input-bg': hsl(h, s * 0.4, 8), paper: hsl(h, s * 0.5, 94), 'paper-ink': lightInk,
    strong: darkAccent, ring: darkAccent, em: darkAccent, edge: 'none',
  };
  dark['input-line'] = dark.faint;
  return { light, dark };
}

const block = p => Object.entries(p).map(([k, v]) => (k === 'strong' ? `--fc-strong: ${v};` : k === 'edge' ? `--fc-accent-edge: ${v};` : `--nb-${k}: ${v};`)).join(' ');

/** CSS for the chosen accent and mode. `mode` 'system' follows the device; 'light'/'dark' pin it (via data-theme on <html>). */
export function themeCss(accentHex) {
  const { light, dark } = palette(accentHex);
  return `:root[data-fc-look] { ${block(light)} color-scheme: light; }
@media (prefers-color-scheme: dark) { :root[data-fc-look][data-nb-app]:not([data-theme="light"]) { ${block(dark)} color-scheme: dark; } }
:root[data-fc-look][data-theme="dark"] { ${block(dark)} color-scheme: dark; }`;
}
