# Changes to the nbinding design system (to upstream)

Finance Canvas vendors the design system in `ds/`. These additions are written as generic `nb-` components so they can be copied back into the system.

## `nb-meter` (figures)
How much of an amount is used, for example a budget.
- **Used:** solid.
- **Left:** the system's hatch (`--nb-hatch-a`), so the two parts read apart in greyscale. This follows the system's principle of shape before colour.
- **Over:** the bar fills and gets a ring. The words carry the amount over, never colour alone.
- **Setting the value:** the fraction is set with `--nb-meter` (0–1). Use `role="meter"` with `aria-valuenow`, plus a full `aria-label`.

```html
<div class="nb-meter" style="--nb-meter:.62" role="meter" aria-valuenow="62" aria-valuemin="0" aria-valuemax="100" aria-label="Food: £210 of £340 used"><span class="nb-meter__fill"></span></div>
```

## `nb-key` (figures)
A keyboard shortcut shown beside a choice. It's hidden on touch-only devices (`hover: none`).

```html
<button class="nb-button"><kbd class="nb-key">1</kbd> Part of a bill</button>
```
