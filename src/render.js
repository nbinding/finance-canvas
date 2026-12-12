// HTML for frames and cards. Every value that came from a person, a file or an assistant goes through esc().

import { esc, money } from '../ds/js/nb.js';
import { FREQUENCIES, HORIZONS, monthly, project, runway, describeRunway, stability, counts, answers, payCycle, liquid, owed, dailyBalances, balanceToday, checks, secondIncludes, addDays, netWorth } from './engine.js';
import { TIERS, tierById, ACCOUNT_TYPES, SOURCES, isDebt } from './model.js';
import { BOARD_COL_W, BOARD_GUTTER_W } from './layout.js';

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICONS = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  more: svg('<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>'),
  grip: svg('<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>'),
  check: svg('<path d="M5 12.5 10 17l9-10"/>'),
  x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
  left: svg('<path d="m15 6-6 6 6 6"/>'),
  right: svg('<path d="m9 6 6 6-6 6"/>'),
  door: svg('<path d="M14 4h5v16h-5M10 8l4 4-4 4M14 12H4"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
};

const STATUS_MARK = {
  proposed: '<span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span>',
  cancelled: `<span class="nb-status nb-status--done nb-status--sm" aria-hidden="true">${ICONS.check}</span>`,
};

export const per = f => (f === 'once' ? '' : FREQUENCIES[f]?.label || '');
const fmtDate = s => (s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: s.slice(0, 4) === new Date().toISOString().slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC' }) : '');

export function frameTitle(frame) {
  if (frame.title) return frame.title;
  if (frame.kind === 'tier') return tierById(frame.tier)?.label || 'List';
  if (frame.kind === 'board') return frame.horizon === 'year' && frame.monthCycle ? 'Your pay months' : HORIZONS[frame.horizon]?.detail || 'Horizon';
  return { runway: 'How long your money lasts', events: 'Coming up', list: 'List', note: 'Note', sticky: 'Sticky note' }[frame.kind];
}

// ---------- cards ----------
export function card(item, { horizontal = false, showTier = false } = {}) {
  const meta = [per(item.frequency), item.nextDate ? (item.frequency === 'once' ? 'on ' : 'next ') + fmtDate(item.nextDate) : '', item.endDate ? 'until ' + fmtDate(item.endDate) : ''].filter(Boolean).join(' · ');
  const status = item.status === 'proposed' ? 'Suggested' : item.status === 'cancelled' ? 'Cancelled' : '';
  return `<li class="fc-card${horizontal ? ' fc-card--h' : ''}" data-item="${esc(item.id)}" data-status="${esc(item.status)}" tabindex="0"
    aria-label="${esc(item.name)}, ${esc(money(item.amount))} ${esc(per(item.frequency))}${status ? ', ' + status : ''}">
    <div class="fc-card__top">${STATUS_MARK[item.status] || ''}<span class="fc-card__name">${esc(item.name)}</span><span class="fc-card__amt">${esc(money(item.amount))}</span></div>
    <div class="fc-card__meta">${showTier ? `<span class="fc-tier-tag">${esc(tierById(item.tier)?.label || '')}</span>` : ''}${esc(meta)}${item.parts?.length ? `<span class="fc-src">${item.parts.length} parts</span>` : ''}${item.source !== 'manual' ? `<span class="fc-src">${esc(SOURCES[item.source])}</span>` : ''}</div>
    ${item.status === 'proposed' ? `${item.reason ? `<p class="fc-card__reason">${esc(item.reason)}</p>` : ''}
      <div class="fc-card__actions edit-only"><button class="fc-mini fc-mini--solid" data-act="confirm">${ICONS.check}Confirm</button><button class="fc-mini" data-act="dismiss">Dismiss</button></div>` : ''}
    ${item.status === 'cancelled' ? '<p class="fc-card__reason">Cancelled. Check the next payment doesn’t go out.</p>' : ''}
  </li>`;
}

// Suggestions first, so they're seen; cancelled last; then biggest monthly cost first.
const sortItems = list => [...list].sort((a, b) => (b.status === 'proposed') - (a.status === 'proposed') || (a.status === 'cancelled') - (b.status === 'cancelled') || monthly(b) - monthly(a) || b.amount - a.amount);

function listBody(items, frame, emptyText, addLabel, addAct, { showTier = false } = {}) {
  const horizontal = frame.orientation === 'horizontal';
  return `<ul class="fc-list fc-list--${horizontal ? 'h' : 'v'}" role="list">
      ${items.length ? sortItems(items).map(i => card(i, { horizontal, showTier })).join('') : `<li class="fc-empty">${esc(emptyText)}</li>`}
      ${addAct ? `<li class="fc-add edit-only"><button class="fc-add__btn" data-act="${addAct}">${ICONS.plus}<span>${esc(addLabel)}</span></button></li>` : ''}
    </ul>`;
}

// ---------- frames ----------
function shell(frame, inner, { total = '', drop = '', pos, extraHead = '', style: extraStyle = '' } = {}) {
  const title = frameTitle(frame);
  // In Columns the row places frames, so only their width (and a board's minimum height) applies.
  const style = [pos ? (pos.x != null ? `left:${pos.x}px;top:${pos.y}px;height:${pos.h}px;` : '') + `width:${pos.w}px${pos.minH ? `;min-height:${pos.minH}px` : ''}` : '', extraStyle].filter(Boolean).join(';');
  return `<section class="fc-frame fc-frame--${frame.kind}" id="f-${esc(frame.id)}" data-frame="${esc(frame.id)}" data-kind="${frame.kind}" data-label="${esc(title)}"
      ${frame.orientation ? `data-orientation="${frame.orientation}"` : ''} ${drop ? `data-drop="${drop}"` : ''} ${frame.collapsed ? 'data-collapsed="true"' : ''}
      role="region" aria-labelledby="ft-${esc(frame.id)}" style="${style}">
    <header class="fc-frame__head">
      <button class="fc-grip edit-only" data-act="grip" aria-label="Move ${esc(title)}. Use the arrow keys.">${ICONS.grip}</button>
      <div class="fc-frame__titles"><h2 class="fc-frame__title" id="ft-${esc(frame.id)}">${esc(title)}</h2>
      ${total ? `<span class="fc-frame__total">${total}</span>` : ''}</div>
      ${extraHead}
      <button class="nb-icon-button fc-frame__menu" data-act="frameMenu" aria-haspopup="menu" aria-label="Options for ${esc(title)}">${ICONS.more}</button>
    </header>
    <div class="fc-frame__body">${frame.collapsed ? '' : inner}</div>
    <span class="fc-frame__edge fc-frame__edge--r edit-only" data-resize="x" aria-hidden="true"></span>
    <span class="fc-frame__edge fc-frame__edge--b edit-only" data-resize="y" aria-hidden="true"></span>
    <span class="fc-frame__resize edit-only" data-resize="xy" aria-hidden="true" title="Drag to resize"></span>
  </section>`;
}

function monthlyTotal(items, attrs = '') {
  const sum = items.filter(i => counts(i)).reduce((s, i) => s + monthly(i), 0);
  return sum ? `<button class="fc-total-btn" data-act="breakdown" ${attrs} aria-label="What makes up ${esc(money(Math.round(sum)))} a month">${esc(money(Math.round(sum)))}<small> a month</small></button>` : '';
}

function tierFrame(frame, plan, pos) {
  const t = tierById(frame.tier);
  const items = plan.items.filter(i => i.tier === frame.tier);
  const inner = `<p class="fc-hint">${esc(t.hint)}</p>${listBody(items, frame, 'Nothing here yet.', frame.tier === 'income' ? 'Add money in' : `Add to ${t.label}`, 'addItem')}`;
  return shell(frame, inner, { total: monthlyTotal(items, `data-tier="${frame.tier}" data-monthly="1"`), drop: 'tier', pos });
}

function listFrame(frame, plan, pos) {
  const items = frame.members.map(id => plan.items.find(i => i.id === id)).filter(Boolean);
  // A list is the person's own grouping. It doesn't decide anything: the row each payment is in (shown on its card) does.
  const inner = `<p class="fc-hint fc-hint--list">Your own list. It groups payments from any row and doesn’t change your totals.</p>${listBody(items, frame, 'Nothing in this list yet.', 'Add or remove', 'editList', { showTier: true })}`;
  return shell(frame, inner, { total: monthlyTotal(items, `data-list="${esc(frame.id)}" data-monthly="1"`), drop: 'list', pos });
}

function noteFrame(frame, plan, pos, { mode }) {
  const sticky = frame.kind === 'sticky';
  const inner = mode === 'plan'
    ? `<label class="nb-sr-only" for="n-${esc(frame.id)}">${sticky ? 'Sticky note' : 'Note'}</label><textarea class="fc-note" id="n-${esc(frame.id)}" data-note="${esc(frame.id)}" placeholder="${sticky ? 'Write a note…' : 'Anything you want to remember…'}">${esc(frame.body || '')}</textarea>`
    : `<p class="fc-note fc-note--read">${esc(frame.body || '')}</p>`;
  // Stickies sit at a slight angle, like a real Post-it; the angle comes from the id, so it's the same every time.
  const tilt = sticky ? ([...frame.id].reduce((s, c) => s + c.charCodeAt(0), 0) % 5 - 2) * 0.6 : 0;
  return shell(frame, inner, { pos, style: tilt ? `--fc-tilt:${tilt}deg` : '' });
}

function eventsFrame(frame, plan, pos) {
  const horizontal = frame.orientation !== 'vertical';
  const events = [...plan.events].sort((a, b) => a.date.localeCompare(b.date));
  const inner = `<ul class="fc-list fc-list--${horizontal ? 'h' : 'v'}" role="list">
    ${events.length ? events.map(e => `<li class="fc-card fc-card--event${horizontal ? ' fc-card--h' : ''}" data-event="${esc(e.id)}" data-status="${esc(e.status)}" tabindex="0">
        <div class="fc-card__top">${STATUS_MARK[e.status] || ''}<span class="fc-card__name">${esc(e.name)}</span><span class="fc-card__amt">${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount).replace('−', ''))}</span></div>
        <div class="fc-card__meta">${esc(fmtDate(e.date))}${e.source !== 'manual' ? `<span class="fc-src">${esc(SOURCES[e.source])}</span>` : ''}</div>
        ${e.status === 'proposed' ? `<div class="fc-card__actions edit-only"><button class="fc-mini fc-mini--solid" data-act="confirm">${ICONS.check}Confirm</button><button class="fc-mini" data-act="dismiss">Dismiss</button></div>` : ''}
      </li>`).join('') : '<li class="fc-empty">A settlement, a final payment, a child starting school: dated changes go here.</li>'}
    <li class="fc-add edit-only"><button class="fc-add__btn" data-act="addEvent">${ICONS.plus}<span>Add something coming up</span></button></li>
  </ul>`;
  return shell(frame, inner, { pos });
}

function runwayFrame(frame, plan, pos) {
  const st = stability(plan), r = st.runway;
  const withProposed = runway(plan, { includeProposed: true });
  const scaleWeeks = 26;
  const pct = w => (w === Infinity ? 100 : Math.max(0, Math.min(100, (w / scaleWeeks) * 100)));
  const solid = pct(r.weeks), maybe = st.proposed ? pct(withProposed.weeks) : solid;
  const accounts = plan.accounts;
  const inner = `
    <p class="fc-runway__sentence">${esc(describeRunway(r))}</p>
    <div class="fc-runway" role="img" aria-label="${esc(describeRunway(r))}">
      <div class="fc-runway__track"><span class="fc-runway__fill" style="inline-size:${solid}%"></span></div>
      ${st.proposed ? `<div class="fc-runway__track fc-runway__track--maybe"><span class="fc-runway__maybe" style="inline-size:${maybe}%"></span></div>` : ''}
      <div class="fc-runway__scale"><span>Today</span><span>3 months</span><span>6 months+</span></div>
    </div>
    ${st.proposed ? `<p class="fc-small"><span class="fc-hatch-key" aria-hidden="true"></span>If you confirm ${st.proposed} ${st.proposed === 1 ? 'suggestion' : 'suggestions'}: ${esc(describeRunway(withProposed).replace('Your money covers ', '').replace(/\.$/, ''))}</p>` : ''}
    <p class="fc-mode">${st.stable
      ? `<span class="nb-status nb-status--done nb-status--sm" aria-hidden="true">${ICONS.check}</span><span><strong>Essentials covered.</strong> You can start planning further ahead.</span>`
      : `<span class="nb-status nb-status--now nb-status--sm" aria-hidden="true"></span><span><strong>Focus on the next few weeks.</strong> Pay what must be paid and look at what can stop.</span>`}</p>
    <div class="nb-sum"><span><span class="nb-sum__label">Money available now</span><span class="nb-sum__working">${accounts.length ? 'From your accounts below' : 'Add your accounts below'}</span></span><span class="nb-sum__total">${esc(money(r.liquid))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">Essentials each month</span><span class="nb-sum__working">Must pay + Important + Budgets</span></span><span class="nb-sum__total">${esc(money(Math.round(r.essentials)))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">Money in each month</span></span><span class="nb-sum__total">${esc(money(Math.round(r.income)))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">${r.shortfall > 0 ? 'Gap each month' : 'Left over each month'}</span><span class="nb-sum__working">Essentials minus money in</span></span><span class="nb-sum__total">${esc(money(Math.abs(Math.round(r.shortfall))))}</span></div>
    ${owed(plan) ? `<div class="nb-sum"><span><span class="nb-sum__label">Owed on cards and loans</span><span class="nb-sum__working">Not taken off: the repayments are planned in Must pay</span></span><span class="nb-sum__total">${esc(money(Math.round(owed(plan))))}</span></div>` : ''}
    <h3 class="fc-subhead">Accounts</h3>
    <ul class="fc-accounts" role="list">
      ${accounts.map(a => `<li><button class="fc-account" data-act="editAccount" data-account="${esc(a.id)}" data-status="${esc(a.status)}">
        ${STATUS_MARK[a.status] || ''}<span class="fc-account__name">${esc(a.name)}<small>${esc(ACCOUNT_TYPES[a.type])}${a.source !== 'manual' ? ' · ' + esc(SOURCES[a.source]) : ''}${a.status === 'proposed' ? ' · Suggested' : ''}</small></span>
        <span class="fc-account__bal">${isDebt(a) ? 'owe ' : ''}${esc(money(a.balance))}</span></button></li>`).join('')}
      <li class="edit-only"><button class="fc-add__btn" data-act="addAccount">${ICONS.plus}<span>Add an account</span></button></li>
    </ul>`;
  return shell(frame, inner, { pos });
}

const CHIP_LIMIT = 3;
const TIER_ROWS = ['income', 'must', 'important', 'nice', 'cancel', 'buffer'];
const abs = n => esc(money(Math.abs(Math.round(n))).replace('−', ''));

/** A chip's state, by shape: paid (tick), skipped (struck), due now (ring), moved or changed (marked), upcoming (plain). */
function chipState(i, isCurrent) {
  if (i.spread) return i.paidMonths ? 'paid' : 'upcoming';
  const ps = i.payments || [];
  if (ps.length && ps.every(p => p.status === 'paid')) return 'paid';
  if (ps.length && ps.every(p => p.status === 'skipped')) return 'skipped';
  if (isCurrent && ps.some(p => p.status === 'due')) return 'due';
  return 'upcoming';
}
const STATE_LABEL = { paid: 'paid', skipped: 'skipped this time', due: 'due now', upcoming: '' };

function chipFor(i, { col, tier, current = false }) {
  // Something that really happened (from the statement): open the transactions behind it.
  if (i.actual) {
    const label = `${i.name}, ${money(Math.round(i.amount))}${i.count > 1 ? `, ${i.count} payments` : ''}, from your statement`;
    return `<button class="fc-chip" data-act="txlist" data-tx="${esc((i.txIds || []).join(','))}" data-actual="true" title="${esc(label)}" aria-label="${esc(label)}">
      <span class="fc-chip__mark" aria-hidden="true">${ICONS.check}</span><span class="fc-chip__name">${esc(i.name)}</span>${i.count > 1 ? `<small class="fc-chip__parts" aria-hidden="true">${i.count}</small>` : ''}<b>${esc(money(Math.round(i.amount)))}</b></button>`;
  }
  const state = chipState(i, current);
  const changed = (i.payments || []).some(p => p.changed && p.status === 'due');
  const when = i.dates?.length ? i.dates.map(d => fmtDate(d)).join(', ') : '';
  const shown = state === 'paid' || state === 'skipped' ? i.full : i.amount;
  const label = [i.name, money(Math.round(shown)), when && 'due ' + when, STATE_LABEL[state], changed && 'changed this time', i.parts && `made up of ${i.parts} parts`].filter(Boolean).join(', ');
  const note = i.spread ? 'no date, so spread evenly across the weeks' : i.proposed ? 'a suggestion, not confirmed yet' : '';
  const full = note ? `${label}, ${note}` : label;
  return `<button class="fc-chip" data-act="payment" data-item="${esc(i.id)}" data-col="${col}" data-tier="${tier}" data-orig="${esc((i.payments || []).map(p => p.orig).join(','))}" ${i.spread ? `data-months="${esc((i.months || []).join(','))}"` : ''} data-state="${state}" ${changed ? 'data-changed="true"' : ''} ${i.spread ? 'data-spread="true"' : ''} ${i.proposed ? 'data-proposed="true"' : ''} title="${esc(full)}" aria-label="${esc(full)}">
    ${state === 'paid' ? `<span class="fc-chip__mark" aria-hidden="true">${ICONS.check}</span>` : state === 'due' ? '<span class="fc-chip__ring" aria-hidden="true"></span>' : ''}
    <span class="fc-chip__name">${esc(i.name)}</span>${changed ? '<span class="fc-chip__moved" aria-hidden="true">↷</span>' : ''}${i.parts ? `<small class="fc-chip__parts" aria-hidden="true">${i.parts}</small>` : ''}<b>${esc(money(Math.round(shown)))}</b></button>`;
}

const fmtShort = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const balWords = v => (v < 0 ? `${money(Math.abs(Math.round(v))).replace('−', '')} short` : `${money(Math.round(v))} left`);
const signed = v => (v < 0 ? '−' : '+') + money(Math.abs(Math.round(v))).replace('−', '');

/**
 * The running balance: today's marker, the lowest point, and anything below zero hatched (not red).
 * With `days` (Weeks and Months) it's drawn day by day, so dips between paydays show; otherwise one point per period.
 * Two layers, so it follows the columns however wide the board is: the line and hatching stretch to the width, while the
 * dots, label, hover marker and tap targets are placed in percentages so they never get squashed.
 * Every point (with its date, balance and what moved it) is in data-points for the hover read-out (app.js).
 */
function balanceLine(rows, { id, height = 76, label = true, days = null, second = 'all' }) {
  const n = rows.length, VW = n * 100;
  // v: the true balance (bills only). w: all in (with budgets, and buffers if chosen) - drawn lighter.
  const dayAll = d => (second === 'budgets' ? d.budgets : d.balance), rowAll = r => (second === 'budgets' ? r.balanceBudgets : r.balance);
  let pts;
  if (days) {
    pts = [{ f: 0, v: rows[0].openingBills, w: rows[0].opening, t: 'Today, before anything goes out', m: '' }];
    for (const d of days) {
      const i = rows.findIndex(r => d.date >= r.start && d.date < r.end), r = rows[i];
      const len = Math.max(1, (Date.parse(r.end) - Date.parse(r.start)) / 864e5), k = (Date.parse(d.date) - Date.parse(r.start)) / 864e5;
      const moves = d.moves.slice(0, 3).map(m => `${m.name} ${signed(m.amount)}`).join(' · ') + (d.moves.length > 3 ? ` · and ${d.moves.length - 3} more` : '');
      pts.push({ f: (i + (k + 1) / len) / n, v: d.bills, w: dayAll(d), t: fmtShort(d.date), m: moves, past: !!d.past });
    }
  } else {
    pts = [{ f: 0, v: rows[0].openingBills, w: rows[0].opening, t: 'Today', m: '' }, ...rows.map((r, i) => ({ f: (i + 0.5) / n, v: r.balanceBills, w: rowAll(r), t: `End of ${r.label}`, m: `In ${signed(r.in)} · Out ${signed(-r.out)}` }))];
  }
  const both = pts.some(p => Math.abs(p.w - p.v) >= 0.5);
  const vals = pts.flatMap(p => [p.v, p.w]), max = Math.max(0, ...vals), min = Math.min(0, ...pts.map(p => p.v), 0), minAll = Math.min(0, ...vals), pad = 12;
  const y = v => pad + (max === minAll ? 0.5 : (max - v) / (max - minAll)) * (height - pad * 2);
  // Day by day, the balance holds flat through the day and steps at its end, so draw steps rather than slopes.
  const path = key => pts.map((p, i) => i === 0 ? `M0,${y(p[key]).toFixed(1)}` : days ? `H${(p.f * VW).toFixed(1)} V${y(p[key]).toFixed(1)}` : `L${(p.f * VW).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const line = path('v'), lineAll = both ? path('w') : '';
  const zero = y(0), endX = (days ? 1 : pts.at(-1).f) * VW;
  const area = `${line} L${endX.toFixed(1)},${zero.toFixed(1)} L0,${zero.toFixed(1)} Z`;
  // The lowest point is about what's ahead, not weeks already gone.
  const ahead = pts.map((p, i) => i).filter(i => i && !pts[i].past);
  let low = ahead[0] ?? 1; for (const i of ahead) if (pts[i].v < pts[low].v) low = i;
  const lp = pts[low];
  const lowLabel = `Lowest: ${balWords(lp.v)}`;
  const anchor = lp.f > 0.85 ? 'end' : lp.f < 0.15 ? 'start' : 'middle';
  const pct = f => (f * 100).toFixed(3) + '%';
  const allWord = second === 'budgets' ? 'after budgets' : 'all in';
  const data = pts.map(p => ({ x: +p.f.toFixed(5), y: +y(p.v).toFixed(1), y2: both ? +y(p.w).toFixed(1) : null, b: balWords(p.v), a: both ? `${balWords(p.w)} ${allWord}` : '', short: p.v < 0, t: p.t, m: p.m }));
  return `<div class="fc-balance" style="height:${height}px" data-points="${esc(JSON.stringify(data))}" role="img"
      aria-label="Balance from ${esc(money(Math.round(pts[0].v)))} today to ${esc(balWords(pts.at(-1).v))}. ${esc(lowLabel)}, ${esc(lp.t)}.">
    <svg class="fc-balance__shape" viewBox="0 0 ${VW} ${height}" preserveAspectRatio="none" width="100%" height="${height}" aria-hidden="true">
      <defs><pattern id="hatch-${esc(id)}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></pattern>
        <clipPath id="below-${esc(id)}"><rect x="0" y="${zero.toFixed(1)}" width="${VW}" height="${height}"/></clipPath></defs>
      ${min < 0 ? `<path d="${area}" fill="url(#hatch-${esc(id)})" clip-path="url(#below-${esc(id)})" class="fc-balance__below"/>` : ''}
      <line x1="0" x2="${VW}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="fc-balance__zero" vector-effect="non-scaling-stroke"/>
      ${lineAll ? `<path d="${lineAll}" class="fc-balance__line fc-balance__line--all" fill="none" vector-effect="non-scaling-stroke"/>` : ''}
      <path d="${line}" class="fc-balance__line" fill="none" vector-effect="non-scaling-stroke"/>
    </svg>
    <svg class="fc-balance__marks" width="100%" height="${height}" aria-hidden="true">
      ${rows.map((r, i) => `<rect class="fc-balance__col" x="${pct(i / n)}" y="0" width="${pct(1 / n)}" height="${height}" data-act="breakdown" data-col="${i}"></rect>`).join('')}
      <g class="fc-balance__today"><circle cx="4" cy="${y(pts[0].v).toFixed(1)}" r="4"/></g>
      <g class="fc-balance__low"><circle cx="${pct(lp.f)}" cy="${y(lp.v).toFixed(1)}" r="5"/>${label ? `<text x="${pct(lp.f)}" y="${Math.min(height - 3, y(lp.v) + 18).toFixed(1)}" text-anchor="${anchor}">${esc(lowLabel)}</text>` : ''}</g>
    </svg>
    <div class="fc-balance__hover" hidden aria-hidden="true"><span class="fc-balance__guide"></span><span class="fc-balance__dot"></span><span class="fc-balance__dot fc-balance__dot--all"></span><span class="fc-balance__tip"><strong></strong><em></em><span></span><small></small></span></div>
  </div>`;
}

/** The three answers, each a button that opens its working; plus the what-if preview bar when something is switched off. */
function answerStrip(plan, frame, ctx) {
  const a = answers(plan, ctx.from, { exclude: ctx.whatIf, includeProposed: !!ctx.withProposed });
  const unit = 'this week';
  const lowest = !a.hasAccounts
    ? `<button class="fc-answer" data-act="addAccount"><span class="fc-answer__q">Lowest point</span><strong>Add your accounts</strong><small>to see your balance week by week</small></button>`
    : `<button class="fc-answer" data-act="breakdown" data-col="${a.lowest.index}" ${a.lowest.balance < 0 ? 'data-tight="true"' : ''}><span class="fc-answer__q">Lowest point${a.lowest.balance < 0 ? '<span class="fc-answer__flag">Below zero</span>' : ''}</span>
        <strong>${a.lowest.balance < 0 ? `${abs(a.lowest.balance)} short` : `${esc(money(Math.round(a.lowest.balance)))} left`}</strong><small>${esc(a.lowest.label)}</small>
        ${a.lowestAll && Math.abs(a.lowestAll.balance - a.lowest.balance) >= 0.5 ? `<small class="fc-answer__all">${secondIncludes(plan) === 'budgets' ? 'After budgets' : 'All in'}: ${a.lowestAll.balance < 0 ? `${abs(a.lowestAll.balance)} short` : `${esc(money(Math.round(a.lowestAll.balance)))} left`}, ${esc(a.lowestAll.label)}</small>` : ''}</button>`;
  const preview = ctx.whatIf?.size ? `<div class="fc-preview" role="status">
      <p><strong>Previewing without ${ctx.whatIf.size} ${ctx.whatIf.size === 1 ? 'thing' : 'things'}:</strong> ${esc(money(Math.round(a.stopped)))} a month back${a.lowest ? `, lowest point ${a.lowest.balance < 0 ? abs(a.lowest.balance) + ' short' : esc(money(Math.round(a.lowest.balance))) + ' left'}` : ''}.</p>
      <button class="fc-mini fc-mini--solid" data-act="whatIfApply">Cancel these</button><button class="fc-mini" data-act="whatIfClear">Stop previewing</button></div>` : '';
  const withP = ctx.withProposed ? `<div class="fc-preview" role="status"><p><strong>Counting suggestions as if they were confirmed.</strong> Dotted payments are suggestions.</p>
      <button class="fc-mini fc-mini--solid" data-act="review">Review them</button><button class="fc-mini" data-act="withProposedOff">Stop</button></div>` : '';
  const issues = checks(plan, ctx.from);
  const checkLine = `<button class="fc-checkline" data-act="checks" ${issues.length ? 'data-issues="true"' : ''}>
      ${issues.length ? `<span class="nb-status nb-status--later nb-status--sm" aria-hidden="true">?</span><span><strong>${issues.length} ${issues.length === 1 ? 'thing' : 'things'} could make these balances wrong.</strong> Check them</span>`
        : `<span class="nb-status nb-status--done nb-status--sm" aria-hidden="true">${ICONS.check}</span><span>Balances start from your accounts today, with every payment on its date. How it’s worked out</span>`}</button>`;
  return `<div class="fc-strip" role="group" aria-label="Your three answers">
      <button class="fc-answer" data-act="breakdown" data-col="0" data-tier="must"><span class="fc-answer__q">Must pay ${unit}</span><strong>${esc(money(Math.round(a.mustNow)))}</strong><small>${a.mustCount ? `${a.mustCount} ${a.mustCount === 1 ? 'payment' : 'payments'} still to go` : a.mustNow >= 0.5 ? 'From bills with no date' : 'Nothing left to pay'}</small></button>
      ${lowest}
      <button class="fc-answer" data-act="whatIf"><span class="fc-answer__q">Could cancel</span><strong>${esc(money(Math.round(a.couldStop)))}<small> a month</small></strong><small>See what you could save</small></button>
    </div>${checkLine}${withP}${preview}`;
}

/**
 * The Year: the next 12 months at a glance. A lead with the two numbers that matter (where you end up, and the
 * tightest day on the way), then twelve month tiles laid over a day-by-day landscape of the balance.
 * Each tile shows that month's closing balance; tapping one opens the month into its weeks in the table below.
 */
function yearRibbon(plan, months, days, { second, drillSet, ins }) {
  if (!days?.length) return '';
  const n = months.length, VW = 1200, H = 120;
  const val = d => d.bills;
  const pts = days.map(d => {
    const i = months.findIndex(m => d.date >= m.start && d.date < m.end), m = months[i];
    const len = Math.max(1, (Date.parse(m.end) - Date.parse(m.start)) / 864e5);
    return { x: ((i + ((Date.parse(d.date) - Date.parse(m.start)) / 864e5 + 1) / len) / n) * VW, v: val(d), d };
  });
  pts.unshift({ x: 0, v: months[0].openingBills });
  const vals = pts.map(p => p.v), max = Math.max(0, ...vals), min = Math.min(0, ...vals), pad = 10;
  const y = v => pad + (max === min ? 0.5 : (max - v) / (max - min)) * (H - pad * 2);
  const line = pts.map((p, i) => (i ? `H${p.x.toFixed(1)}V${y(p.v).toFixed(1)}` : `M0,${y(p.v).toFixed(1)}`)).join('');
  const zero = y(0);
  const area = `${line}V${H}H0Z`;
  let low = pts[1]; for (const p of pts.slice(1)) if (p.v < low.v) low = p;
  const end = months.at(-1).balanceBills, endAll = second === 'budgets' ? months.at(-1).balanceBudgets : months.at(-1).balance;
  const words = v => (v < 0 ? `${money(Math.abs(Math.round(v))).replace('−', '')} short` : `${money(Math.round(v))} left`);
  const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const lowMonth = months.findIndex(m => low.d.date >= m.start && low.d.date < m.end);
  const lastMonth = new Date(months.at(-1).end + 'T00:00:00Z'); lastMonth.setUTCDate(0);
  return `<section class="fc-year" aria-label="Your year at a glance">
    <div class="fc-year__lead">
      <p class="fc-year__eyebrow">By the end of ${esc(lastMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }))}</p>
      <p class="fc-year__big" ${end < 0 ? 'data-short="true"' : ''}>${esc(words(end))}</p>
      <p class="fc-year__all">${esc(words(endAll))} once ${second === 'budgets' ? 'budgets are' : 'budgets and buffers are'} spent</p>
      <button class="fc-year__low" data-act="drill" data-month="${lowMonth}" ${low.v < 0 ? 'data-short="true"' : ''}>
        <span class="fc-year__eyebrow">Tightest day${low.v < 0 ? '<span class="fc-answer__flag">Below zero</span>' : ''}</span><strong>${esc(words(low.v))}</strong><span>${esc(day(low.d.date))}</span></button>
      ${(() => { const w = netWorth(plan); return w.have !== liquid(plan) || w.owe ? `<button class="fc-year__link fc-year__nw" data-act="accounts">Net worth ${w.total < 0 ? '−' : ''}${esc(money(Math.abs(Math.round(w.total))).replace('−', ''))}</button>` : ''; })()}
      ${ins ? `<div class="fc-year__stmt">${ins.unsorted ? `<button class="fc-year__link" data-act="sort">Sort ${ins.unsorted} ${ins.unsorted === 1 ? 'payment' : 'payments'} from your statement</button>`
        : `<button class="fc-year__link" data-act="spendingInsights">Unplanned spending: ${esc(money(Math.round(ins.unplanned.monthly)))} a month</button>`}</div>` : ''}
    </div>
    <div class="fc-year__scroll"><div class="fc-year__ribbon" style="--n:${n}">
      <div class="fc-year__landwrap" aria-hidden="true"><svg class="fc-year__land" viewBox="0 0 ${VW} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <defs><pattern id="yr-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/></pattern>
          <clipPath id="yr-below"><rect x="0" y="${zero.toFixed(1)}" width="${VW}" height="${H}"/></clipPath><clipPath id="yr-above"><rect x="0" y="0" width="${VW}" height="${zero.toFixed(1)}"/></clipPath></defs>
        <path d="${area}" class="fc-year__fill" clip-path="url(#yr-above)"/>
        ${min < 0 ? `<path d="${area}" fill="url(#yr-hatch)" class="fc-year__under" clip-path="url(#yr-below)"/>` : ''}
        ${min < 0 ? `<line x1="0" x2="${VW}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="fc-year__zero" vector-effect="non-scaling-stroke"/>` : ''}
        <path d="${line}" class="fc-year__line" fill="none" vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="fc-year__lowdot" style="left:${(low.x / VW * 100).toFixed(2)}%;top:${(y(low.v) / H * 100).toFixed(2)}%"></span></div>
      <ol class="fc-year__months">${months.map((m, i) => `<li><button class="fc-year__month" data-act="drill" data-month="${i}" aria-expanded="${!!drillSet?.has(i)}" ${m.balanceBills < 0 ? 'data-short="true"' : ''} ${i === lowMonth ? 'data-low="true"' : ''}
          aria-label="${esc(m.label)}: ends ${esc(words(m.balanceBills))}. ${drillSet?.has(i) ? 'Close its weeks' : 'Open its weeks'}">
          <span class="fc-year__m">${esc(m.label.replace(/ \d{4}$/, ''))}${/ \d{4}$/.test(m.label) ? `<small>${esc(m.label.slice(-4))}</small>` : ''}</span>
          <span class="fc-year__v">${m.balanceBills < 0 ? '−' : ''}${esc(money(Math.abs(Math.round(m.balanceBills))).replace('−', ''))}</span>
          ${i === lowMonth ? '<span class="fc-year__tight">Tightest</span>' : ''}
          <span class="fc-year__w">${drillSet?.has(i) ? 'Weeks open' : 'Weeks'}</span></button></li>`).join('')}</ol>
    </div></div>
  </section>`;
}

/** The board's corner: what's in the accounts today, which every column's balance starts from. */
const from0 = () => new Date().toISOString().slice(0, 10);
function accountsCorner(plan) {
  const confirmed = plan.accounts.filter(a => a.status === 'confirmed'), waiting = plan.accounts.filter(a => a.status === 'proposed').length;
  if (!confirmed.length) return `<button class="fc-corner" data-act="accounts"><small>Your accounts</small><strong>Add them</strong><small>${waiting ? `${waiting} waiting to confirm` : 'so the weeks start from real money'}</small></button>`;
  const bt = balanceToday(plan), cash = bt.amount, debt = owed(plan);
  const stale = bt.asOf && bt.days >= 2;
  const fmt = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `<button class="fc-corner" data-act="accounts" aria-label="In your accounts today: about ${esc(money(Math.round(cash)))}. Open your accounts.">
    <small>${stale ? 'Estimated today' : 'In your accounts'}</small><strong>${cash < 0 ? '−' : ''}${abs(cash)}</strong>${bt.asOf ? `<small>${stale ? `Last updated ${esc(fmt(bt.asOf))}: ${esc(abs(bt.base))}` : `Updated ${bt.asOf === from0() ? 'today' : esc(fmt(bt.asOf))}`}</small>` : ''}
    <small>${(() => { const w = netWorth(plan); return [w.have !== cash || w.owe ? `Net worth ${w.total < 0 ? '−' : ''}${abs(w.total)}` : `${confirmed.length} ${confirmed.length === 1 ? 'account' : 'accounts'}`, waiting ? `${waiting} to confirm` : ''].filter(Boolean).join(' · '); })()}</small></button>`;
}

/** The pay cycle a board's columns follow: only Months can run payday to payday. Weeks are always Monday to Sunday. */
export function boardCycle(frame, plan) {
  if (frame.horizon !== 'year' || !frame.monthCycle) return null;
  const c = payCycle(plan.items.find(i => i.id === frame.monthCycle && counts(i)));
  return c && ['monthly', 'four-weekly'].includes(c.frequency) ? c : null;
}

/** A horizon board: tier rows × period columns, with the Answer strip and Balance line on the Weeks. */
function boardFrame(frame, plan, pos, ctx) {
  const { cls, mobilePeriod = 0, from, expanded, whatIf } = ctx;
  const cycle = boardCycle(frame, plan);
  const opts = { cycle, exclude: whatIf, includeProposed: !!ctx.withProposed };
  const drillSet = frame.horizon === 'year' ? ctx.drill : null;
  const rows = project(plan, frame.horizon, from, { ...opts, drill: drillSet, pastWeeks: frame.horizon === 'now' ? (cls === 'mobile' ? 2 : 4) : 0 });
  const cur = Math.max(0, rows.findIndex(r => !r.past));
  const monthsOnly = drillSet?.size ? project(plan, frame.horizon, from, opts) : rows;
  const days = dailyBalances(plan, rows, opts);
  const detailed = frame.horizon === 'now' || frame.horizon === 'year';
  // Without any accounts the running balance starts at zero, so "short" would just be alarming noise.
  const hasAccounts = plan.accounts.some(a => a.status === 'confirmed');
  const keyOf = i => rows[i]?.start;
  const open = i => frame.showAll || expanded?.has(keyOf(i));
  const seg = `<div class="nb-segmented fc-seg" role="radiogroup" aria-label="Zoom">${Object.entries(HORIZONS).map(([k, h]) =>
    `<button role="radio" aria-checked="${k === frame.horizon}" data-act="horizon" data-horizon="${k}">${esc(h.label)}</button>`).join('')}</div>`;
  const strip = frame.horizon === 'now' ? answerStrip(plan, frame, ctx) : '';
  const empty = !rows.some(r => r.in || r.out) ? '<p class="fc-hint">Confirmed payments and events will appear here, on the dates they’re due.</p>' : '';

  const cellChips = (p, i, tier) => {
    const t = p.tiers[tier];
    if (!t) return { html: '<span class="fc-board__none">—</span>', hidden: 0, total: null };
    const shown = !detailed ? [] : open(i) ? t.items : t.items.slice(0, CHIP_LIMIT);
    const meter = it => {
      const spent = ctx.spent?.[it.id], item = tier === 'buffer' && spent != null && (i === cur || (rows[i].week && rows[i].start <= from && from < rows[i].end)) ? plan.items.find(x => x.id === it.id) : null;
      if (!item) return '';
      const budget = monthly(item), f = budget ? spent / budget : 1;
      return `<div class="fc-chip__meter" title="${esc(money(Math.round(spent)))} of ${esc(money(Math.round(budget)))} used this month">
        <div class="nb-meter" style="--nb-meter:${f.toFixed(3)}" ${f > 1 ? 'data-over="true"' : ''} role="meter" aria-valuenow="${Math.round(f * 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(item.name)}: ${esc(money(Math.round(spent)))} of ${esc(money(Math.round(budget)))} used this month"><span class="nb-meter__fill"></span></div>
        <small>${esc(money(Math.round(spent)))} of ${esc(money(Math.round(budget)))}${f > 1 ? `, ${esc(money(Math.round(spent - budget)))} over` : ''}</small></div>`;
    };
    return { html: shown.map(it => chipFor(it, { col: i, tier, current: i === cur }) + meter(it)).join(''), hidden: detailed ? t.items.length - shown.length : 0, total: t.total };
  };
  const moreBtn = (n, i, p) => `<button class="fc-board__more" data-act="expandCol" data-col="${i}" data-key="${esc(keyOf(i))}" aria-expanded="false" aria-label="Show ${n} more in ${esc(p.label)}">+${n} more</button>`;
  const totalBtn = (total, i, tier, p) => `<button class="fc-board__total" data-act="breakdown" data-col="${i}" data-tier="${tier}" aria-label="What makes up ${esc(money(Math.round(total)))} of ${esc(tierById(tier).label)} in ${esc(p.label)}">${esc(money(Math.round(total)))}</button>`;
  const second = secondIncludes(plan), allOf = p => (second === 'budgets' ? p.balanceBudgets : p.balance);
  const extra = p => p.outBudgets + (second === 'all' ? p.outBuffers : 0);
  // The true balance (bills only) in bold; all in (with budgets, and buffers if chosen) lighter beneath.
  const balanceText = p => !hasAccounts ? '' : `<span class="fc-board__bal" ${p.balanceBills < 0 ? 'data-short="true"' : ''}>${p.balanceBills < 0
    ? `<span class="nb-status nb-status--now nb-status--sm" aria-hidden="true"></span>${abs(p.balanceBills)} short` : `${esc(money(Math.round(p.balanceBills)))} left`}</span>
    ${Math.abs(allOf(p) - p.balanceBills) >= 0.5 || extra(p) ? `<span class="fc-board__bal fc-board__bal--all" ${allOf(p) < 0 ? 'data-short="true"' : ''} title="If ${esc(money(Math.round(p.balanceBills - allOf(p))))} of ${second === 'budgets' ? 'budgets' : 'budgets and buffers'} is spent from today to the end of ${esc(p.label)}">
      ${allOf(p) < 0 ? `${abs(allOf(p))} short` : `${esc(money(Math.round(allOf(p))))} left`} <small>${second === 'budgets' ? 'after budgets' : 'all in'}</small></span>` : ''}`;
  const pastBalance = (p, i) => {
    if (!hasAccounts) return '';
    const cp = p.checkpoint, end = p.checkpoint?.date || [addDays(p.end, -1), addDays(from, -1)].sort()[0];
    return `<span class="fc-board__bal" ${(cp ? cp.amount : p.balance) < 0 ? 'data-short="true"' : ''}>${balWords(cp ? cp.amount : p.balance)}</span>
      ${cp ? `<span class="fc-board__yours">Your balance${Math.abs(p.gap) >= 1 ? ` · ${esc(money(Math.abs(Math.round(p.gap))))} not accounted for` : ''}</span>`
        : p.gapSince && Math.abs(p.gap) >= 1 ? `<span class="fc-board__yours" title="The difference between what the payments explain and your later balance">${esc(money(Math.abs(Math.round(p.gap))))} ${p.gap > 0 ? 'more' : 'less'} than expected since your balance on ${esc(fmtDate(p.gapSince))}</span>` : ''}
      <button class="fc-board__fix" data-act="checkpoint" data-date="${end}" data-amount="${cp ? cp.amount : Math.round(p.balance * 100) / 100}" data-label="${esc(p.label)}">${cp ? 'Change' : 'Correct it'}</button>`;
  };
  const netBtn = (p, i) => !p.in && !p.out ? '' : `<button class="fc-board__net" data-act="breakdown" data-col="${i}" aria-label="Everything in ${esc(p.label)}">${p.net >= 0 ? '+' : '−'}${abs(p.net)}</button>`;

  const sum = (p, i) => !hasAccounts ? netBtn(p, i) : `<button class="fc-board__sum" data-act="breakdown" data-col="${i}" aria-label="${esc(p.label)}: start ${esc(money(Math.round(p.openingBills)))}, in ${esc(money(Math.round(p.in)))}, bills out ${esc(money(Math.round(p.outBills)))}${extra(p) ? `, budgets${second === 'all' ? ' and buffers' : ''} ${esc(money(Math.round(extra(p))))}` : ''}">
      <span><small>${i === cur ? 'Now' : 'Start'}</small>${p.openingBills < 0 ? '−' : ''}${abs(p.openingBills)}</span>
      ${p.in ? `<span><small>In</small>+${abs(p.in)}</span>` : ''}${p.outBills ? `<span><small>Out</small>−${abs(p.outBills)}</span>` : ''}</button>`;
  // ---- phone: a week agenda, one card per period ----
  if (cls === 'mobile') {
    const cardList = rows.map((p, i) => {
      const body = TIER_ROWS.map(tier => {
        const c = cellChips(p, i, tier);
        if (c.total == null) return '';
        return `<div class="fc-week__row" data-drop-cell data-col="${i}" data-tier="${tier}"><span class="fc-week__tier">${esc(tierById(tier).label)}</span>
          <div class="fc-week__chips">${c.html}${c.hidden ? moreBtn(c.hidden, i, p) : ''}</div>${totalBtn(c.total, i, tier, p)}</div>`;
      }).join('');
      const evs = p.events.map(e => `<span class="fc-chip fc-chip--event"><span class="fc-chip__name">${esc(e.name)}</span><b>${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount).replace('−', ''))}</b></span>`).join('');
      return `<article class="fc-week${p.week ? ' fc-week--sub' : ''}${p.past ? ' fc-week--past' : ''}" id="w-${esc(frame.id)}-${i}" aria-labelledby="wl-${esc(frame.id)}-${i}" ${i === cur ? 'data-current="true"' : ''}>
        <header class="fc-week__head"><span>${p.week && rows[i - 1]?.parent !== p.parent ? `<button class="fc-board__month" data-act="drill" data-month="${p.parent}" aria-expanded="true">${esc(monthsOnly[p.parent].label)}<span aria-hidden="true">×</span></button>` : ''}<span class="fc-week__label" id="wl-${esc(frame.id)}-${i}">${esc(p.label)}</span>${p.sub ? `<small>${esc(p.sub)}</small>` : ''}${p.past ? `<small class="fc-board__pasttag">${p.actual ? 'From your statement' : 'Estimated'}</small>` : ''}</span>${sum(p, i)}${p.past ? pastBalance(p, i) : balanceText(p)}</header>
        ${body || '<p class="fc-small">Nothing in or out.</p>'}
        ${evs ? `<div class="fc-week__row"><span class="fc-week__tier">Coming up</span><div class="fc-week__chips">${evs}</div></div>` : ''}
        ${expanded?.has(keyOf(i)) && !frame.showAll ? `<button class="fc-board__less" data-act="collapseCol" data-col="${i}" data-key="${esc(keyOf(i))}" aria-expanded="true">Show less</button>` : ''}
        <button class="fc-week__add edit-only" data-act="addHere" data-col="${i}" data-tier="" data-start="${p.start}" data-end="${p.end}" data-past="${!!p.past}">${ICONS.plus}${p.past ? 'Add a transaction' : 'Add a one-off'}</button>
      </article>`;
    });
    const cardBounds = [0]; for (const c of cardList) cardBounds.push(cardBounds.at(-1) + c.length);
    const cards = cardList.join('');
    const mRibbon = frame.horizon === 'year' && hasAccounts && plan.items.some(x => x.status === 'confirmed') ? yearRibbon(plan, monthsOnly, dailyBalances(plan, monthsOnly, opts), { second, drillSet, ins: ctx.ins }) : '';
    // Past weeks sit behind one line, so the phone opens on this week.
    const pastCount = rows.filter(r => r.past).length;
    const agenda = pastCount ? `<details class="fc-agenda__past"><summary>Earlier weeks <small>${pastCount}, to check or correct</small></summary><div class="fc-agenda">${cards.slice(0, cardBounds[pastCount])}</div></details><div class="fc-agenda">${cards.slice(cardBounds[pastCount])}</div>` : `<div class="fc-agenda">${cards}</div>`;
    return shell(frame, `${strip}${mRibbon || (hasAccounts ? balanceLine(rows, { id: frame.id, height: 72, days, second }) : '')}${agenda}${empty}`, { pos, extraHead: seg });
  }

  // ---- table: tier rows × period columns ----
  const colClass = i => (expanded?.has(keyOf(i)) && !frame.showAll ? ' is-expanded' : '') + (rows[i].week ? ' is-week' : '') + (rows[i].week && rows[i - 1]?.parent !== rows[i].parent ? ' is-week-first' : '') + (rows[i].week && rows[i + 1]?.parent !== rows[i].parent ? ' is-week-last' : '');
  const canDrill = frame.horizon === 'year' && !cycle;
  const label = (p, i) => {
    if (p.week) return `${rows[i - 1]?.parent !== p.parent ? `<button class="fc-board__month" data-act="drill" data-month="${p.parent}" aria-expanded="true" title="Close the weeks">${esc(monthsOnly[p.parent].label)}<span aria-hidden="true">×</span></button>` : '<span class="fc-board__month fc-board__month--ghost" aria-hidden="true"></span>'}<span class="fc-board__label">${esc(p.label)}</span>`;
    return canDrill ? `<button class="fc-board__label fc-board__label--drill" data-act="drill" data-month="${p.index ?? i}" aria-expanded="false" title="Open into weeks">${esc(p.label)}<span class="fc-board__chev" aria-hidden="true">›</span></button>`
      : `<span class="fc-board__label">${esc(p.label)}</span>`;
  };
  const head = (p, i) => `<div class="fc-board__head${colClass(i)}${i === cur ? ' is-current' : ''}${rows[i].past ? ' is-past' : ''}" role="columnheader">
      ${label(p, i)}${p.sub ? `<span class="fc-board__sub">${esc(p.sub)}</span>` : ''}
      ${p.past ? `<span class="fc-board__pasttag">${p.actual && p.estimated ? 'Statement and estimate' : p.actual ? 'From your statement' : 'Estimated'}</span>` : ''}
      ${sum(p, i)}${p.past ? pastBalance(p, i) : balanceText(p)}
      ${expanded?.has(keyOf(i)) && !frame.showAll ? `<button class="fc-board__less" data-act="collapseCol" data-col="${i}" data-key="${esc(keyOf(i))}" aria-expanded="true">Show less</button>` : ''}
    </div>`;
  const cell = (p, i, tier, r) => {
    const c = cellChips(p, i, tier);
    return `<div class="fc-board__cell${colClass(i)}${i === cur ? ' is-current' : ''}${rows[i].past ? ' is-past' : ''}" role="cell" data-drop-cell data-col="${i}" data-tier="${tier}" data-r="${r}" data-c="${i}" tabindex="${r === 0 && i === cur ? 0 : -1}">
      ${c.html}${c.hidden ? moreBtn(c.hidden, i, p) : ''}${c.total != null ? totalBtn(c.total, i, tier, p) : ''}
      <button class="fc-board__plus edit-only" data-act="addHere" data-col="${i}" data-tier="${tier}" data-start="${p.start}" data-end="${p.end}" data-past="${!!p.past}" aria-label="Add ${p.past ? 'a transaction' : 'a one-off'} to ${esc(tierById(tier).label)} in ${esc(p.label)}">${ICONS.plus}<span>Add</span></button></div>`;
  };
  const eventCell = (p, i) => `<div class="fc-board__cell${colClass(i)}" role="cell" data-r="${TIER_ROWS.length}" data-c="${i}" tabindex="-1">${p.events.map(e => `<span class="fc-chip fc-chip--event"><span class="fc-chip__name">${esc(e.name)}</span><b>${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount).replace('−', ''))}</b></span>`).join('') || '<span class="fc-board__none">—</span>'}</div>`;
  const showYear = frame.horizon === 'year' && hasAccounts && plan.items.some(x => x.status === 'confirmed');
  const ribbon = showYear ? yearRibbon(plan, monthsOnly, dailyBalances(plan, monthsOnly, opts), { second, drillSet, ins: ctx.ins }) : '';
  const grid = `${strip}${ribbon}
    <div class="fc-board__scroll"><div class="fc-board" role="table" aria-label="${esc(frameTitle(frame))}" style="grid-template-columns:${BOARD_GUTTER_W}px repeat(${rows.length}, minmax(${BOARD_COL_W}px, 1fr))">
      <div class="fc-board__corner" role="columnheader">${accountsCorner(plan)}</div>${rows.map(head).join('')}
      ${hasAccounts && !(showYear && !drillSet?.size) ? `<div class="fc-board__gutter fc-board__gutter--balance" role="rowheader"><span>Balance</span></div><div class="fc-board__balance" role="cell">${balanceLine(rows, { id: frame.id, days, second })}</div>` : ''}
      ${TIER_ROWS.map((tid, r) => `<div class="fc-board__gutter" role="rowheader"><button data-act="drawer" data-tier="${tid}" aria-label="All of ${esc(tierById(tid).label)}">${esc(tierById(tid).label)}</button></div>${rows.map((p, i) => cell(p, i, tid, r)).join('')}`).join('')}
      <div class="fc-board__gutter" role="rowheader"><span>Coming up</span></div>${rows.map(eventCell).join('')}
    </div></div>${empty}`;
  return shell(frame, grid, { pos, extraHead: seg });
}

export function frame(frameObj, plan, pos, ctx) {
  switch (frameObj.kind) {
    case 'tier': return tierFrame(frameObj, plan, pos);
    case 'list': return listFrame(frameObj, plan, pos);
    case 'note': case 'sticky': return noteFrame(frameObj, plan, pos, ctx);
    case 'events': return eventsFrame(frameObj, plan, pos);
    case 'runway': return runwayFrame(frameObj, plan, pos);
    case 'board': return boardFrame(frameObj, plan, pos, { ...ctx, expanded: ctx.expanded?.[frameObj.id], drill: ctx.drill?.[frameObj.id] });
    default: return '';
  }
}

export { TIERS };
