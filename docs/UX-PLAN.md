# Finance Canvas: UX change plan, "The Weeks"

*Lead UX review · 5 Dec 2026 · Goal: best-in-class for people rebuilding their finances after separation, bereavement or becoming a single parent.*

---

## 1. Recommendation in one paragraph

**Make the 13-week view the product, and arrange everything else around it.**

Today it's one frame among ten. It's also the only view that answers the question our users actually lie awake with: *"Will I be OK on the 28th?"* It ties money to real dates, shows the running balance week by week, and makes payday-versus-bills timing visible. No spreadsheet or banking app does that calmly.

So:
- The tier lists, runway and longer horizons become **ways into and out of the Weeks**, not rival views.
- Every number on the Weeks can be **opened** to show what it's made of.
- Every list is shown **in full** when the user asks for it.

---

## 2. What the current build tells us

**Working**
- **The 13-week board.** It's concrete (real dates), honest (a "short" week is visible before it happens) and calm (one row per tier, no charts to decode).
- **Shape-before-colour status.** Dotted means a suggestion, a ring means attention, solid means done. It reads well under stress and in greyscale.
- **Suggestions that don't count until confirmed.** This builds trust with AI-sourced data.
- **Layouts per device and frames that never overlap.** These give power users on big screens a real workspace.

**Not working**

| # | Problem | Why it matters |
|---|---|---|
| 1 | The Weeks is a peer of 10 other frames, and it's below the fold on desktop | The most useful view is the hardest to find |
| 2 | The tier lists repeat what the Weeks rows already show, without dates | Two places to look for the same thing; users wonder which is "true" |
| 3 | Cells condense to "+2 more" with no way to see the rest *(fixed in Phase A)* | Hidden money is exactly what this audience fears |
| 4 | Totals are opaque: "£582" and "Apple £22" can't be opened *(fixed in Phase A)* | Trust breaks when a number can't be explained |
| 5 | The runway is in months; life happens in weeks and paydays | "8 weeks" is abstract; "short on Fri 15 Jan" is actionable |
| 6 | There's no "today" and no lowest point | Users must scan 13 columns to find the danger week |
| 7 | You can see a payment but can't act on it where it is (move, skip, mark paid) | Every action is a trip to a dialog or another frame |
| 8 | Weeks are fixed Monday-to-Sunday | People paid four-weekly (Universal Credit) or fortnightly think in pay cycles |
| 9 | Mobile shows one week at a time behind a pager | Okay for checking, poor for planning; there's no sense of the run of weeks |
| 10 | "Year", "5 years" and "Lifetime" are separate boards | The same table at different zooms feels like different tools |

---

## 3. Design principles (the bar for every change)

1. **Three answers, one screen.** What must I pay? How long am I OK for? What can stop? These are answered on the home view without scrolling, at any size.
2. **No black boxes.** Every total, badge and summary opens to show its parts, down to the single payment and what that payment is made of.
3. **Act where you look.** If you can see it, you can change it right there: move it, skip it, mark it paid, cancel it.
4. **Calm by default, complete on demand.** Condensed views are the starting point, never the ceiling. "Show everything" is always one tap away and always reversible.
5. **Shape before colour.** State is shown by shape and words first. Colour is extra.
6. **One mental model from 49" to 5".** Same rows, same words, same actions; only the density changes.
7. **Nothing changes behind your back.** That covers AI, imports and auto-layout alike. Movement is shown, explained and undoable.

---

## 4. The new structure

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  ANSWER STRIP   Must pay this week £632 · Lowest point £662 short, w/c 18 Jan │
│                 · Could stop £64 a month                         [ next step ]│
├──────────────────────────────────────────────────────────────────────────────┤
│  BALANCE LINE   ▁▂▃▂▁▁▅▃▂▁▁▂▆   (running balance; hatched below zero; today ▼) │
├───────────┬──────────────────────────────────────────────────────────────────┤
│ Money in  │  week columns × tier rows: the 13-week board, full width          │
│ Must pay  │  every cell expandable, every total openable,                     │
│ Important │  drag to move a payment to another week or tier                   │
│ Nice      │                                                                   │
│ Could stop│                                                                   │
│ Budgets   │                                                                   │
│ Coming up │                                                                   │
├───────────┴──────────────────────────────────────────────────────────────────┤
│  DRAWER (opens from a row, a cell or a total): the full list, the parts,     │
│  the working, and the actions                                                │
└──────────────────────────────────────────────────────────────────────────────┘
   Workspace around it (spatial canvas): notes, custom lists, scenarios, accounts
```

- **Home = the Weeks.** It opens on the current week and is pinned to the top of the canvas on every device.
- **Tier lists become row headers.** Clicking "Must pay" opens that row's **drawer**: every Must pay item, its next dates in the 13 weeks, and its monthly total. The separate tier frames stay available as optional workspace frames, off by default.
- **Runway becomes the Answer strip and the Balance line.** The working ("money available, essentials, gap") moves into the strip's drawer.
- **Horizons become zoom levels of the same table:** Weeks → Months → Years → Decades, as a semantic zoom with the same rows. The separate "Year" board is retired.
- **The canvas stays as the workspace around the Weeks.** It holds notes, custom lists ("Ask the solicitor"), scenarios and documents, arranged by the user; Tidy up and no-overlap apply.

---

## 5. Key interactions

### 5.1 Expand to see everything *(Phase A: built)*
- Cells show up to three payments, then **"+N more"**. Clicking it **opens the whole week column**: every row in that week shows every payment, and the column is tinted so you can see which week is open.
- **The board grows to fit, and frames below move down to make room.** Closing the week ("Show less") gives the space back and returns those frames to where they were.
- The board menu has **"Show every item"** to open all weeks at once.
- Keyboard: "+N more" is a button with `aria-expanded`. Focus moves to "Show less" and comes back when the week closes.
- **Next:** a density setting (Calm / Comfortable / Everything) saved per device, and `Alt+click` to open a week across every board.

### 5.2 Every summary can be opened *(Phase A: built)*
- **Every total is a button.** That includes cell totals, week net (+/−), row headers, and frame totals ("£1,557 a month"). Each opens a **breakdown**:
  - *A cell:* each payment in that week and tier, with its due date ("Due Fri 1 Jan") and where it came from.
  - *A week:* every tier with subtotals, then events, then the working: start + in − out = end.
  - *A row:* each item once across the 13 weeks, with how many payments fall in that time.
  - *Monthly totals:* each item's monthly equivalent, flagged where a weekly or annual cost has been averaged.
- **Parts.** One payment can be made of several things: Apple = iCloud+ + Apple Music + Headspace; a food shop budget = supermarket + top-ups. Parts show on the card ("3 parts"), as a counter on board chips, and indented in every breakdown. They're scaled to the period, and any **"Not accounted for £x"** remainder is shown.
- Every breakdown row opens the item, where parts can be edited ("Make the payment £26.96" when the parts don't match).
- The assistant message now asks for `parts` when an AI can tell what's in a bundled charge.
- **Next:**
  - **Split out a part:** "Move Headspace to Could cancel" makes it its own item, still linked to the Apple bill, so the bill's total and the tier totals both stay true.
  - **Budgets against reality:** once real bank data is in, a budget's breakdown shows the last 4 weeks of actual spending.

### 5.3 The Answer strip and Balance line *(Phase B)*
- **The strip has three answers in plain words.** Each is a button that opens its working:
  - "**Must pay this week:** £632 (4 payments)"
  - "**Lowest point:** £662 short in w/c 18 Jan"
  - "**Could stop:** £64 a month"
- **The Balance line is a running-balance sparkline above the columns.**
  - A **today** marker.
  - The **lowest point** labelled.
  - Weeks below zero **hatched**, not red.
  - Hovering or tapping a week highlights its column.
- **The next step:** a single action in the strip, driven by the data. For example: "Rent and council tax both fall before payday in w/c 11 Jan — see options."

### 5.4 Act where you look *(Phase C)*
- **Drag a chip** to another week (changes that one payment's date, with a reminder to "ask them to move it") or to another row (changes its tier).
- **Each payment has a menu:** Mark paid · Skip this one · Change this one's amount · Change from now on · Cancel · Open.
- **Each payment has its own state, shown by shape:**
  - upcoming: plain
  - due this week: ring
  - paid: solid tick
  - unsure: dotted
  - skipped: struck through
- **What-if switches:** toggle any item off and the Balance line and totals update instantly, in a "preview" state, before anything is committed.

### 5.5 Months that match real pay *(Phase B)*
- A "My weeks start on…" setting: Monday, payday, or a Universal Credit assessment date.
- **Pay-cycle view:** columns become pay periods (four-weekly, fortnightly, monthly), so "will this payday cover this period?" can be read straight off.

### 5.6 Onboarding into the Weeks *(Phase B)*
- The first run asks just enough to light up the Weeks: "When's your next payday, and roughly how much?", "Rent or mortgage, and what date?", "What's in your account today?"
- **Target: a useful Weeks view in under 2 minutes.** Everything else is optional and comes after.

---

## 6. Responsive behaviour

| Class | The Weeks | Workspace |
|---|---|---|
| **Ultrawide** (≥2560px) | All 13 weeks at full width with no horizontal scroll, plus the strip and Balance line | Rails on the left and right: notes and lists on one side, scenarios and accounts on the other |
| **Desktop** | 13 weeks; row headers and week headers stick while scrolling; today's week is pinned | Below the Weeks on the canvas |
| **Tablet** | 4–6 weeks visible, swipe sideways with snapping; the strip collapses to two lines | Flowing below |
| **Phone** | **Week agenda:** a vertical list of week cards. Each shows the week's end balance, then its payments grouped by row, with the Balance line as a scrubber at the top. Tap a week to open it in full. | Accessed through tabs |

---

## 7. Content and tone
- **Danger in plain words, without alarm:**
  - "£662 short" becomes "**£662 short** — this is the tightest week".
  - A short week is labelled "Tight week", never "Overdrawn" or "Deficit".
- **Dates as people say them:** "Fri 1 Jan", not "01/01/2027".
- **Every breakdown ends with "Tap anything to see or change it."** It teaches that the screen can be opened up.
- **The AI is named for what it did:** "From your assistant: saw a card payment to Apple each month."

---

## 8. Accessibility (best in class means AA at minimum, AAA where we can)
- The Weeks is a real table: `role="table"`, with row and column headers that screen readers announce ("Must pay, w/c 28 Dec, £1,275").
- **Grid keyboard navigation:** arrow keys between cells, Enter opens the breakdown, Space opens the week.
- Expanding announces "Week of 28 Dec opened, 9 payments". Frames moving out of the way respects reduced motion.
- Colour is never the only signal (already true). Contrast is checked automatically for every accent colour (already true).
- Works at 200% text and 320px wide, and with OpenDyslexic.

---

## 9. Phased delivery

| Phase | Scope | Status |
|---|---|---|
| **A: Make the Weeks complete and explainable** | "+N more" opens the whole week, with frames below moving out of the way and back; "Show every item"; every total opens a breakdown; parts on items, with editing and the remainder shown; assistant asks for parts | **Built** (this release) |
| **B: Weeks as home** | Answer strip; Balance line with today and lowest point; tier frames turned into row drawers; pay-cycle weeks; onboarding into the Weeks; Weeks pinned at the top of every layout | **Built** |
| **C: Act in place** | Per-payment states and menu; drag between weeks and rows; what-if switches; split a part into its own item | **Built** |
| **D: One table, many zooms** | Weeks → Months → Years → Lifetime as zoom levels of one board; retire separate horizon boards; phone week agenda | **Built.** Zoom is the switch on the board header; a smooth semantic zoom transition is still to do. |
| **E: Plan vs actual** | With real bank data (Connected tier): actual spending beside planned in breakdowns; the two-way hatch (planned one way, actual the other, solid where they match) | Waiting on bank transactions (Connected tier). Marking payments paid or skipped is the manual stand-in for now. |

---

## 10. How we'll know it's best in class

| Measure | Target |
|---|---|
| Users can answer "will I be OK on [date]?" unaided | ≥ 90% (task test, 8–10 users per round, across all three segments) |
| Time from first open to a useful Weeks view | < 2 minutes (median) |
| "Where does this number come from?" answered by opening the total | ≥ 90% find it first try |
| System Usability Scale | ≥ 85 (top-decile benchmark) |
| Self-reported "I feel more in control" | +1.5 on a 5-point scale after 2 weeks of use |
| Accessibility | WCAG 2.2 AA audit clean; screen reader task completion matches sighted users |
| Trust | ≥ 80% agree "I understand where every number comes from" |

**Research plan.** For each phase: a moderated usability round with each segment, plus a 2-week diary study with 6 participants once Phase B ships.

---

## 11. Risks and trade-offs
- **Density versus calm.** Showing everything can overwhelm. *Mitigation:* condensed by default, the "Calm" density setting, and "Show less" always within reach.
- **Weekly columns for monthly lives.** Most bills are monthly. *Mitigation:* pay-cycle weeks, and the Months zoom one step out.
- **Freedom versus structure.** The spatial canvas is loved by power users and confusing to newcomers. *Mitigation:* the Weeks is fixed at the top for everyone; the canvas only extends it.
- **Parts that don't add up.** *Mitigation:* show the remainder honestly. Never adjust the payment amount silently.
