// HTML for frames and cards. Every value that came from a person, a file or an assistant goes through esc().

import { esc, money } from '../ds/js/nb.js';
import { FREQUENCIES, HORIZONS, monthly, project, runway, describeRunway, stability, counts } from './engine.js';
import { TIERS, tierById, ACCOUNT_TYPES, SOURCES } from './model.js';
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
  if (frame.kind === 'board') return HORIZONS[frame.horizon]?.detail || 'Horizon';
  return { runway: 'How long your money lasts', events: 'Coming up', list: 'List', note: 'Note' }[frame.kind];
}

// ---------- cards ----------
export function card(item, { horizontal = false } = {}) {
  const meta = [per(item.frequency), item.nextDate ? (item.frequency === 'once' ? 'on ' : 'next ') + fmtDate(item.nextDate) : '', item.endDate ? 'until ' + fmtDate(item.endDate) : ''].filter(Boolean).join(' · ');
  const status = item.status === 'proposed' ? 'Suggested' : item.status === 'cancelled' ? 'Cancelled' : '';
  return `<li class="fc-card${horizontal ? ' fc-card--h' : ''}" data-item="${esc(item.id)}" data-status="${esc(item.status)}" tabindex="0"
    aria-label="${esc(item.name)}, ${esc(money(item.amount))} ${esc(per(item.frequency))}${status ? ', ' + status : ''}">
    <div class="fc-card__top">${STATUS_MARK[item.status] || ''}<span class="fc-card__name">${esc(item.name)}</span><span class="fc-card__amt">${esc(money(item.amount))}</span></div>
    <div class="fc-card__meta">${esc(meta)}${item.parts?.length ? `<span class="fc-src">${item.parts.length} parts</span>` : ''}${item.source !== 'manual' ? `<span class="fc-src">${esc(SOURCES[item.source])}</span>` : ''}</div>
    ${item.status === 'proposed' ? `${item.reason ? `<p class="fc-card__reason">${esc(item.reason)}</p>` : ''}
      <div class="fc-card__actions edit-only"><button class="fc-mini fc-mini--solid" data-act="confirm">${ICONS.check}Confirm</button><button class="fc-mini" data-act="dismiss">Not right</button></div>` : ''}
    ${item.status === 'cancelled' ? '<p class="fc-card__reason">Cancelled — check the next payment doesn’t go out.</p>' : ''}
  </li>`;
}

// Suggestions first, so they're seen; cancelled last; then biggest monthly cost first.
const sortItems = list => [...list].sort((a, b) => (b.status === 'proposed') - (a.status === 'proposed') || (a.status === 'cancelled') - (b.status === 'cancelled') || monthly(b) - monthly(a) || b.amount - a.amount);

function listBody(items, frame, emptyText, addLabel, addAct) {
  const horizontal = frame.orientation === 'horizontal';
  return `<ul class="fc-list fc-list--${horizontal ? 'h' : 'v'}" role="list">
      ${items.length ? sortItems(items).map(i => card(i, { horizontal })).join('') : `<li class="fc-empty">${esc(emptyText)}</li>`}
      ${addAct ? `<li class="fc-add edit-only"><button class="fc-add__btn" data-act="${addAct}">${ICONS.plus}<span>${esc(addLabel)}</span></button></li>` : ''}
    </ul>`;
}

// ---------- frames ----------
function shell(frame, inner, { total = '', drop = '', pos, extraHead = '' } = {}) {
  const title = frameTitle(frame);
  const style = pos ? `left:${pos.x}px;top:${pos.y}px;width:${pos.w}px;height:${pos.h}px` : '';
  return `<section class="fc-frame fc-frame--${frame.kind}" id="f-${esc(frame.id)}" data-frame="${esc(frame.id)}" data-kind="${frame.kind}"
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
    <span class="fc-frame__resize edit-only" aria-hidden="true"></span>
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
  return shell(frame, listBody(items, frame, 'Drag cards here, or add from a card’s options.', '', ''), { total: monthlyTotal(items, `data-list="${esc(frame.id)}" data-monthly="1"`), drop: 'list', pos });
}

function noteFrame(frame, plan, pos, { mode }) {
  const inner = mode === 'plan'
    ? `<label class="nb-sr-only" for="n-${esc(frame.id)}">Note</label><textarea class="fc-note" id="n-${esc(frame.id)}" data-note="${esc(frame.id)}" placeholder="Anything you want to remember…">${esc(frame.body || '')}</textarea>`
    : `<p class="fc-note fc-note--read">${esc(frame.body || '')}</p>`;
  return shell(frame, inner, { pos });
}

function eventsFrame(frame, plan, pos) {
  const horizontal = frame.orientation !== 'vertical';
  const events = [...plan.events].sort((a, b) => a.date.localeCompare(b.date));
  const inner = `<ul class="fc-list fc-list--${horizontal ? 'h' : 'v'}" role="list">
    ${events.length ? events.map(e => `<li class="fc-card fc-card--event${horizontal ? ' fc-card--h' : ''}" data-event="${esc(e.id)}" data-status="${esc(e.status)}" tabindex="0">
        <div class="fc-card__top">${STATUS_MARK[e.status] || ''}<span class="fc-card__name">${esc(e.name)}</span><span class="fc-card__amt">${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount).replace('−', ''))}</span></div>
        <div class="fc-card__meta">${esc(fmtDate(e.date))}${e.source !== 'manual' ? `<span class="fc-src">${esc(SOURCES[e.source])}</span>` : ''}</div>
        ${e.status === 'proposed' ? `<div class="fc-card__actions edit-only"><button class="fc-mini fc-mini--solid" data-act="confirm">${ICONS.check}Confirm</button><button class="fc-mini" data-act="dismiss">Not right</button></div>` : ''}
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
      ? `<span class="nb-status nb-status--done nb-status--sm" aria-hidden="true">${ICONS.check}</span><span><strong>Steady.</strong> Your essentials are covered. You can start planning further ahead.</span>`
      : `<span class="nb-status nb-status--now nb-status--sm" aria-hidden="true"></span><span><strong>Getting steady.</strong> Focus on the next few weeks: what must be paid, and what can stop.</span>`}</p>
    <div class="nb-sum"><span><span class="nb-sum__label">Money available now</span><span class="nb-sum__working">${accounts.length ? 'From your accounts below' : 'Add your accounts below'}</span></span><span class="nb-sum__total">${esc(money(r.liquid))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">Essentials each month</span><span class="nb-sum__working">Must pay + Important + Budgets</span></span><span class="nb-sum__total">${esc(money(Math.round(r.essentials)))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">Money in each month</span></span><span class="nb-sum__total">${esc(money(Math.round(r.income)))}</span></div>
    <div class="nb-sum"><span><span class="nb-sum__label">${r.shortfall > 0 ? 'Gap each month' : 'Left over each month'}</span><span class="nb-sum__working">Essentials minus money in</span></span><span class="nb-sum__total">${esc(money(Math.abs(Math.round(r.shortfall))))}</span></div>
    <h3 class="fc-subhead">Accounts</h3>
    <ul class="fc-accounts" role="list">
      ${accounts.map(a => `<li><button class="fc-account" data-act="editAccount" data-account="${esc(a.id)}" data-status="${esc(a.status)}">
        ${STATUS_MARK[a.status] || ''}<span class="fc-account__name">${esc(a.name)}<small>${esc(ACCOUNT_TYPES[a.type])}${a.source !== 'manual' ? ' · ' + esc(SOURCES[a.source]) : ''}${a.status === 'proposed' ? ' · Suggested' : ''}</small></span>
        <span class="fc-account__bal">${a.type === 'credit' || a.type === 'loan' ? 'owe ' : ''}${esc(money(a.balance))}</span></button></li>`).join('')}
      <li class="edit-only"><button class="fc-add__btn" data-act="addAccount">${ICONS.plus}<span>Add an account</span></button></li>
    </ul>`;
  return shell(frame, inner, { pos });
}

const CHIP_LIMIT = 3;
const chipFor = i => `<span class="fc-chip" data-item="${esc(i.id)}" ${i.dates?.length ? `title="${esc(i.dates.map(d => fmtDate(d)).join(', '))}"` : ''}>
    <span>${esc(i.name)}</span>${i.parts ? `<small class="fc-chip__parts" title="Made up of ${i.parts} parts" aria-label="made up of ${i.parts} parts">${i.parts}</small>` : ''}<b>${esc(money(Math.round(i.amount)))}</b></span>`;

/**
 * A horizon board: tier rows × period columns. Cells show up to three items; "+N more" opens the whole column
 * (every row in that period), and the frame grows to fit. Every total is a button that opens what it's made of.
 */
function boardFrame(frame, plan, pos, { cls, mobilePeriod = 0, from, expanded }) {
  const rows = project(plan, frame.horizon, from);
  const detailed = frame.horizon === 'now' || frame.horizon === 'year';
  // Without any accounts the running balance starts at zero, so "short" would just be alarming noise.
  const hasAccounts = plan.accounts.some(a => a.status === 'confirmed');
  const single = cls === 'mobile';
  const idx = Math.min(rows.length - 1, Math.max(0, mobilePeriod));
  const cols = single ? [{ p: rows[idx], i: idx }] : rows.map((p, i) => ({ p, i }));
  const open = i => frame.showAll || single || expanded?.has(i);
  const tierOrder = ['income', 'must', 'important', 'nice', 'cancel', 'buffer'];
  const seg = `<div class="nb-segmented fc-seg" role="radiogroup" aria-label="Horizon">${Object.entries(HORIZONS).map(([k, h]) =>
    `<button role="radio" aria-checked="${k === frame.horizon}" data-act="horizon" data-horizon="${k}">${esc(h.label)}</button>`).join('')}</div>`;
  const colClass = i => (open(i) && !single && !frame.showAll ? ' is-expanded' : '');
  const head = ({ p, i }) => `<div class="fc-board__head${colClass(i)}" role="columnheader">
      <span class="fc-board__label">${esc(p.label)}</span>${p.sub ? `<span class="fc-board__sub">${esc(p.sub)}</span>` : ''}
      <button class="fc-board__net" data-act="breakdown" data-col="${i}" aria-label="What makes up ${esc(p.label)}">${p.net >= 0 ? '+' : '−'}${esc(money(Math.abs(Math.round(p.net))).replace('−', ''))}</button>
      ${!hasAccounts ? '' : `<span class="fc-board__bal" ${p.balance < 0 ? 'data-short="true"' : ''}>${p.balance < 0
        ? `<span class="nb-status nb-status--now nb-status--sm" aria-hidden="true"></span>${esc(money(Math.abs(Math.round(p.balance))).replace('−', ''))} short`
        : `${esc(money(Math.round(p.balance)))} left`}</span>`}
      ${expanded?.has(i) && !single && !frame.showAll ? `<button class="fc-board__less" data-act="collapseCol" data-col="${i}" aria-expanded="true">Show less</button>` : ''}
    </div>`;
  const cell = ({ p, i }, tier) => {
    const t = p.tiers[tier];
    if (!t) return `<div class="fc-board__cell${colClass(i)}" role="cell"><span class="fc-board__none">—</span></div>`;
    const shown = !detailed ? [] : open(i) ? t.items : t.items.slice(0, CHIP_LIMIT);
    const hidden = detailed ? t.items.length - shown.length : 0;
    return `<div class="fc-board__cell${colClass(i)}" role="cell">${shown.map(chipFor).join('')}
      ${hidden ? `<button class="fc-board__more" data-act="expandCol" data-col="${i}" aria-expanded="false" aria-label="Show ${hidden} more in ${esc(p.label)}">+${hidden} more</button>` : ''}
      <button class="fc-board__total" data-act="breakdown" data-col="${i}" data-tier="${tier}" aria-label="What makes up ${esc(money(Math.round(t.total)))} of ${esc(tierById(tier).label)} in ${esc(p.label)}">${esc(money(Math.round(t.total)))}</button></div>`;
  };
  const eventCell = ({ p, i }) => `<div class="fc-board__cell${colClass(i)}" role="cell">${p.events.map(e => `<span class="fc-chip fc-chip--event"><span>${esc(e.name)}</span><b>${e.direction === 'in' ? '+' : '−'}${esc(money(e.amount).replace('−', ''))}</b></span>`).join('') || '<span class="fc-board__none">—</span>'}</div>`;
  const grid = `
    ${single ? `<div class="fc-board__pager"><button class="nb-icon-button" data-act="period" data-step="-1" aria-label="Previous period" ${idx === 0 ? 'disabled' : ''}>${ICONS.left}</button>
      <span>${idx + 1} of ${rows.length}</span><button class="nb-icon-button" data-act="period" data-step="1" aria-label="Next period" ${idx === rows.length - 1 ? 'disabled' : ''}>${ICONS.right}</button></div>` : ''}
    <div class="fc-board__scroll"><div class="fc-board" role="table" aria-label="${esc(frameTitle(frame))}" style="grid-template-columns:${single ? '112px 1fr' : `${BOARD_GUTTER_W}px repeat(${cols.length}, ${BOARD_COL_W}px)`}">
      <div class="fc-board__corner" role="columnheader"><span class="nb-sr-only">Tier</span></div>${cols.map(head).join('')}
      ${tierOrder.map(tid => `<div class="fc-board__gutter" role="rowheader"><button data-act="breakdown" data-tier="${tid}" aria-label="What makes up ${esc(tierById(tid).label)}">${esc(tierById(tid).label)}</button></div>${cols.map(c => cell(c, tid)).join('')}`).join('')}
      <div class="fc-board__gutter" role="rowheader"><span>Coming up</span></div>${cols.map(eventCell).join('')}
    </div></div>
    ${!rows.some(r => r.in || r.out) ? '<p class="fc-hint">Confirmed items and events will appear here, spread across time.</p>' : ''}`;
  return shell(frame, grid, { pos, extraHead: seg });
}

export function frame(frameObj, plan, pos, ctx) {
  switch (frameObj.kind) {
    case 'tier': return tierFrame(frameObj, plan, pos);
    case 'list': return listFrame(frameObj, plan, pos);
    case 'note': return noteFrame(frameObj, plan, pos, ctx);
    case 'events': return eventsFrame(frameObj, plan, pos);
    case 'runway': return runwayFrame(frameObj, plan, pos);
    case 'board': return boardFrame(frameObj, plan, pos, { ...ctx, mobilePeriod: ctx.periods?.[frameObj.id] || 0, expanded: ctx.expanded?.[frameObj.id] });
    default: return '';
  }
}

export { TIERS };
