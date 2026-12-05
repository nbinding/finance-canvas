// The stage: pan and zoom (from App Profiler, moved to pointer events so touch and pen work), frame move and resize,
// and dragging cards between lists. Only active in the spatial layouts; tablet and mobile scroll natively.

export function createStage({ stage, world, onView, getRect, onFrameMove, onFrameResize, onFrameResizing, onCardDrop, spatial, editable }) {
  const view = { scale: 0.8, x: 40, y: 96 };
  let spaceDown = false;

  function apply() {
    if (!spatial()) { world.style.transform = ''; stage.style.backgroundImage = 'none'; world.dataset.lod = 'near'; onView?.(view); return; }
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    world.dataset.lod = view.scale < 0.26 ? 'far' : view.scale < 0.5 ? 'mid' : 'near';
    // Lets resize handles keep the same size on screen at any zoom.
    world.style.setProperty('--fc-zoom', view.scale);
    stage.style.backgroundImage = 'radial-gradient(circle, var(--nb-line) 1.1px, transparent 1.3px)';
    stage.style.backgroundSize = `${26 * view.scale}px ${26 * view.scale}px`;
    stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
    onView?.(view);
  }

  function zoomAt(cx, cy, factor) {
    const ns = Math.min(2, Math.max(0.08, view.scale * factor)), k = ns / view.scale;
    view.x = cx - (cx - view.x) * k; view.y = cy - (cy - view.y) * k; view.scale = ns; apply();
  }
  const zoomBy = f => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, f);

  /** Fit a world-space rectangle into the visible stage (below the toolbar, above the dock). */
  function fit(rect, { max = 1, min = 0.08, pad = 48, widthOnly = false } = {}) {
    if (!rect || !rect.w) return;
    const top = 80, bottom = 120, w = stage.clientWidth - pad * 2, h = stage.clientHeight - top - bottom;
    view.scale = Math.max(min, Math.min(max, w / rect.w, widthOnly ? Infinity : h / rect.h));
    view.x = (stage.clientWidth - rect.w * view.scale) / 2 - rect.x * view.scale;
    view.y = top + Math.max(0, (h - rect.h * view.scale) / 2) - rect.y * view.scale;
    apply();
  }

  // ---------- wheel: scroll pans, ctrl/⌘ + scroll (and trackpad pinch) zooms ----------
  stage.addEventListener('wheel', e => {
    if (!spatial()) return;
    if (e.target.closest('.fc-frame__body') && !e.ctrlKey && !e.metaKey && scrollable(e.target, e)) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const r = stage.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0022)); }
    else { view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
  }, { passive: false });

  // Let a frame's own list scroll when it can, and pan the canvas when it can't.
  function scrollable(target, e) {
    for (let el = target; el && el !== stage; el = el.parentElement) {
      const s = getComputedStyle(el);
      if (e.deltaY && /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        if ((e.deltaY < 0 && el.scrollTop > 0) || (e.deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return true;
      }
      if (e.deltaX && /(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1) {
        if ((e.deltaX < 0 && el.scrollLeft > 0) || (e.deltaX > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return true;
      }
    }
    return false;
  }

  // ---------- pointers ----------
  const touches = new Map();
  let pinch = null;

  stage.addEventListener('pointerdown', e => {
    if (e.button === 2) return;
    const t = e.target;
    if (spatial() && e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { startPinch(); return; }
    }
    if (spatial() && editable()) {
      const resize = t.closest('[data-resize]');
      if (resize) return dragFrame(e, resize.closest('.fc-frame'), 'resize', resize.dataset.resize);
      const head = t.closest('.fc-frame__head');
      if (head && !t.closest('button:not(.fc-grip), input, select, textarea, a, [role="menu"]')) return dragFrame(e, head.closest('.fc-frame'), 'move');
    }
    const card = t.closest('.fc-card[data-item]');
    if (card && editable() && e.pointerType !== 'touch' && !t.closest('button, a, input, textarea, select')) return dragCard(e, card);
    const chip = t.closest('.fc-chip[data-item]');
    if (chip && editable() && e.pointerType !== 'touch') return dragCard(e, chip);
    if (!spatial()) return;
    const empty = t === stage || t === world || t.classList.contains('fc-stage');
    if (e.button === 1 || spaceDown || empty) panDrag(e);
  });
  const forget = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
  window.addEventListener('pointerup', forget); window.addEventListener('pointercancel', forget);

  function startPinch() {
    const [a, b] = [...touches.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
  }
  stage.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()], r = stage.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, (pinch.scale * d / pinch.d) / view.scale);
    }
  });

  /**
   * Follow one pointer until it's released. The pointer is captured, any text selection is cleared and selection is
   * switched off for the drag, so the browser can't start its own select-or-drag gesture and swallow the first moves.
   */
  function track(e, move, up) {
    const id = e.pointerId, target = e.target;
    try { target.setPointerCapture?.(id); } catch { /* the element may be gone; window listeners still work */ }
    window.getSelection?.()?.removeAllRanges();
    document.body.classList.add('is-tracking');
    const mv = ev => { if (ev.pointerId === id && !pinch) { ev.preventDefault(); move(ev); } };
    const end = ev => {
      if (ev.pointerId !== id) return;
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      document.body.classList.remove('is-tracking');
      try { target.releasePointerCapture?.(id); } catch { /* already released */ }
      up?.(ev);
    };
    window.addEventListener('pointermove', mv, { passive: false }); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }
  // Never let the browser start a native drag (of text, an image or an SVG) on the canvas.
  stage.addEventListener('dragstart', e => e.preventDefault());

  function panDrag(e) {
    const sx = e.clientX, sy = e.clientY, px = view.x, py = view.y;
    stage.classList.add('is-panning');
    track(e, ev => { view.x = px + ev.clientX - sx; view.y = py + ev.clientY - sy; apply(); }, () => stage.classList.remove('is-panning'));
  }

  function dragFrame(e, el, mode, axis = 'xy') {
    e.preventDefault();
    const id = el.dataset.frame, start = getRect(id), sx = e.clientX, sy = e.clientY;
    let rect = { ...start }, moved = false;
    el.classList.add(mode === 'move' ? 'is-moving' : 'is-resizing');
    track(e, ev => {
      const dx = (ev.clientX - sx) / view.scale, dy = (ev.clientY - sy) / view.scale;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      if (mode === 'move') rect = { ...start, x: start.x + dx, y: start.y + dy };
      else rect = { ...start, w: axis === 'y' ? start.w : Math.max(240, start.w + dx), h: axis === 'x' ? start.h : Math.max(160, start.h + dy) };
      Object.assign(el.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
      // Boards size to their content; dragging them taller sets a minimum height instead.
      if (mode === 'resize' && el.dataset.kind === 'board') el.style.minHeight = rect.h + 'px';
      if (mode === 'resize') onFrameResizing?.(id, rect);
    }, () => {
      el.classList.remove('is-moving', 'is-resizing');
      if (moved) (mode === 'move' ? onFrameMove : onFrameResize)(id, rect);
    });
  }

  // Drag a card or a payment chip onto a board cell (another week and/or row) or onto a tier or custom list.
  const TARGETS = '[data-drop-cell], .fc-frame[data-drop]';
  function dragCard(e, card) {
    const sx = e.clientX, sy = e.clientY;
    let ghost = null, over = null;
    const from = card.closest('[data-drop-cell]') || card.closest('.fc-frame');
    track(e, ev => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        ghost = card.cloneNode(true);
        ghost.classList.add('fc-ghost');
        ghost.style.width = card.getBoundingClientRect().width + 'px';
        document.body.append(ghost);
        card.classList.add('is-dragging');
        document.body.classList.add('is-dragging-card');
      }
      ghost.style.transform = `translate(${ev.clientX + 8}px, ${ev.clientY + 8}px)`;
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(TARGETS);
      if (target !== over) { over?.classList.remove('is-drop'); over = target; over?.classList.add('is-drop'); }
    }, () => {
      if (!ghost) return;
      ghost.remove(); card.classList.remove('is-dragging'); document.body.classList.remove('is-dragging-card');
      // A drag shouldn't also open the card.
      card.classList.add('just-dragged'); setTimeout(() => card.classList.remove('just-dragged'), 60);
      over?.classList.remove('is-drop');
      if (over && over !== from) onCardDrop(card, over);
    });
  }

  // ---------- keyboard ----------
  window.addEventListener('keydown', e => {
    if (e.key === ' ' && !e.target.closest('input, textarea, select, button, [contenteditable], .fc-card') && spatial()) { spaceDown = true; stage.classList.add('is-grab'); e.preventDefault(); }
  });
  window.addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; stage.classList.remove('is-grab'); } });

  return { view, apply, zoomBy, zoomAt, fit };
}
