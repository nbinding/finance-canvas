# Finance Canvas

A calm, visual place to see **what must be paid, how long your money lasts, and what can stop**, for people whose finances have just been upended by separation, bereavement or becoming a single parent.

This is the MVP from [PLAN.md](PLAN.md). It's a static site with no build step and no server. Plans are saved in the browser on the device, and moved around as JSON files.

## Run it

```sh
npm start          # serves the folder at http://localhost:8080 (python3 -m http.server)
npm test           # engine, model and layout tests (node --test, no dependencies)
```

Opening `index.html` straight from disk mostly works. The example plans need a server, because browsers block `fetch` from `file://` pages.

## What's in it

**Focus mode (current):** the app shows just the main table, opening on Months, as a normal scrolling page. Everything else below (lists, notes, stickies, canvas tools) is still in the code and kept in saved plans, but hidden. Set `FOCUS = false` in `src/app.js` to bring the canvas back.

- **A spatial canvas of semi-structured lists.** Frames are placed freely around the Weeks; each frame lays its cards out down the frame or across it. Tier lists start hidden (View → Show on the canvas). The frame types are:
  - tier lists: Must pay, Important, Nice to have, Could cancel, Budgets & buffers, Money in
  - horizon boards: Now, Year, 5 years, Lifetime
  - runway
  - coming up
  - custom lists
  - notes
  - sticky notes: a classic yellow Post-it for quick reminders (*+ Add → A sticky note*)
- **Layouts per device class.**
  - **Ultrawide** opens in *Panorama*. **Desktop** fits its width on open.
  - **Tablet** and **phone** flow the frames in reading order.
  - Moving frames on one device class never disturbs another. Use *View → Layout for…* to preview the tablet or phone layout on a big screen.
- **The Weeks come first.** The 13-week board opens first and runs full width.
  - **Answer strip:** must pay this week, the lowest point ahead, and what could stop. Each answer opens its working.
  - **Balance line:** day by day on Weeks and Months, so dips between paydays show, with today marked, the lowest point labelled, and anything below zero hatched. Hover over it, or drag a finger along it, to read any day's balance and what went in or out.
  - **Columns:** Weeks always run Monday to Sunday. Months can be calendar months or **pay months**: payday to the day before the next, so each closing balance is the one just before pay arrives. Pay months work for monthly or four-weekly pay. Change them in the board menu → Columns; quick setup switches pay months on for monthly or four-weekly pay.
  - **Zoom:** the same board zooms out to Months, Years and Lifetime.
  - **Phones** get a week agenda: one card per week.
- **Act where you look.**
  - Tap a payment to mark it paid, skip it once, change this one's amount, move it to another date, or change it from now on.
  - Drag a payment to another week to move it, or to another row to change its tier.
  - Row names open a drawer listing everything in that row.
  - **What if** (from "Could stop") switches things off and previews the difference before anything is cancelled.
  - Arrow keys move around the board. Enter opens a cell; Space opens a week.
- **Two balances every week or month.**
  - **Bold: your true balance.** Today's money plus income, minus everything listed except Budgets & buffers.
  - **Lighter: all in.** The same, after budgets, and buffers too if you choose.
  - Items in Budgets & buffers are each marked as a *budget* (planned spending, like food) or a *buffer* (a cushion for the unexpected). The board menu sets whether the lighter balance includes budgets only, or budgets and buffers.
  - The balance line draws both: solid for the true balance, dashed and lighter for all in. The Lowest point answer shows both too.
- **Glass controls.** The toolbar, zoom controls, dock and menus are frosted and softly glow, with blurred fades at the top and bottom of the screen, so the canvas never fights with the controls. This turns off if you've asked your device for reduced transparency.
- **Balances you can trust.**
  - The weeks start from today's money. If your balances are a few days old, everything due since then is taken off, and the corner shows "Estimated today" and the date the balance came from.
  - **Check the numbers** (under the answers) flags anything that would make closing balances wrong, each with a fix:
    - balances out of date
    - suggestions not yet counted (you can count them for now as a preview)
    - bills with no date (spread evenly, shown with a dotted underline)
    - one-offs with no date (not counted)
    - no everyday spending planned
- **Past weeks, corrected:** Weeks shows the last few weeks before this one. They use the statement's real transactions where it covers them, and the estimate elsewhere.
  - **Correct it** sets a week's real closing balance. Everything after it runs from that, and where a newer balance disagrees, the difference shows as more or less than expected.
- **Add to any week:** the **+** in each cell adds a transaction (past) or a one-off payment (future) to that row and week.
- **Payments in flux:** a payment's menu can set this one's actual amount, or **Change for a while…** (for example sick pay instead of salary between two dates).
- **Net worth:** accounts include investments, pensions, property, credit lines (with limits), loans and mortgages. The accounts panel shows net worth, what's spendable now and credit available.
- **Budgets already spent this month** come off the rest of the month's estimate.
- **See your year:** on Months, a ribbon shows where you'll be in 12 months, the tightest day on the way, and each month's closing balance over a day-by-day landscape. Tap a month (its tile or its column) to open it into its weeks in place.
- **Sort your spending:** after importing a statement, each transaction is a bill, a budget, unplanned, money in, or not spending (a transfer).
  - Most are sorted automatically. The rest come one card at a time, biggest first, with number keys on desktop.
  - Each choice teaches the payee, so its other transactions are sorted too.
  - **What your spending says** turns the results into one-tap plan fixes: real budget costs, unplanned spending, bills that changed.
  - Budgets show this month's use as a meter.
- **Import your own transactions (CSV):** *File → Download a CSV template* gives you Date, Merchant, Description, Amount and Category columns, with your own bill names as examples.
  - **Category** decides where each row goes: a bill or budget name attaches it to that bill or budget; *Ad hoc* (or *unplanned*, *one-off*) is unplanned spending; *Income* is money in; *Transfer* isn't spending.
  - Amounts can all be positive.
  - Unrecognised categories are left for you to sort.
- **Import a bank statement** (*Add* or *File → Import a bank statement…*, or drop the file on the page): a CSV or OFX/QFX download from your bank's website.
  - It's read in the browser, nothing is uploaded, and only the payments you tick are kept.
  - It finds regular payments and income, guesses each one's row and next date, and turns supermarket and fuel spending into weekly budgets.
  - It offers the statement's closing balance for your account. Everything arrives as suggestions to confirm.
  - Try it with `samples/example-statement.csv`.
- **All payments** (toolbar, or *View → All payments…*): every regular payment and income in one sheet, and **everything is editable in place**: name, row, amount, how often, per month (which works the amount back out), and next payment. Add a line, delete a line, or tick several to change together.
  - Search, and filter by money in, going out, suggestions, no date and possible duplicates.
  - Change a payment's row inline, and see the per-month figure for each.
  - Tick several to move, confirm, mark cancelled or delete together.
- **Your own lists** (like "Ask the solicitor") group payments from any row and don't change totals. "Add or remove" picks what's in them, and each card shows its row.
- **Nothing is hidden, and every number can be opened.**
  - On a horizon board, "+N more" opens that whole week or month, and the board grows to fit while the frames below move down. "Show every item" in the board's menu opens every week at once.
  - Every total (cells, week totals, row headers, "£1,557 a month") opens a breakdown of what it's made of, down to each payment's due date.
  - A payment can list its **parts**, for example an Apple bill = iCloud+ + Apple Music + Headspace. Parts appear in every breakdown, with any amount not accounted for.
- **Columns** (button beside Tidy up, or *View → Line up as columns*): on ultrawide and desktop screens, every frame lines up side by side in one row, in reading order. It's the phone's stack turned sideways. Each column matches the Weeks' height and scrolls inside if needed. Drag a header to move a frame along the row, or drag its right edge to widen it. This setting is saved per device.
- **Frames never overlap.** Resizing or dropping a frame pushes whatever it lands on down the canvas, live as you drag. **Tidy up** (bottom left, or in *View*) lines frames up again in the rows you've made, and sets the reading order that tablet and phone follow.
- **Templates** (*View → Start again from a layout*): Emergency, Full picture, Panorama.
- **Appearance** (*View → Appearance…*): System, Light or Dark, plus nine accent colours or your own. All the other colours are worked out from the accent, and contrast is checked automatically: text at least 4.5:1, shapes 3:1. This setting is saved on the device, not in the plan file.
- **Runway and emergency mode.** "Your money covers about 8 weeks of essentials", with the working shown underneath.
- **Bring your own AI.** *File → Bring in from your AI assistant* gives you a message to paste into Claude (with a finance connector such as Era Context). You paste its JSON reply back in. Everything it sends arrives as dotted *suggestions* that don't count until you confirm them.
- **Import and export.** *File → Save a copy* saves the plan as a JSON file. You can open a file from the File menu or drop it onto the window.
- **Safety and comfort features:**
  - an **Exit this page** button that leaves the site quickly
  - press-and-hold to delete everything on this device
  - undo (⌘Z)
  - find (⌘K)
  - Plan and Review modes
  - keyboard moves for frames: focus the grip, then use the arrow keys (Shift moves further)
  - dark mode

## Files

| Path | What |
|---|---|
| `index.html`, `styles/app.css` | Page shell and styles (design system tokens only) |
| `src/engine.js` | Pure calculations: payment dates, amounts per period, runway, projection. No DOM. |
| `src/model.js` | Plan format, cleaning of untrusted input, merging suggestions |
| `src/layout.js` | Device classes, default sizes, templates, snapping |
| `src/stage.js` | Pan, zoom and pinch, frame move and resize, card drag (ported from App Profiler) |
| `src/render.js` | HTML for frames and cards (every value escaped) |
| `src/app.js` | State, saving, menus, dialogs, import and export |
| `src/assistant.js` | The message people send to their AI assistant |
| `src/spending.js` | Sorts transactions into bills, budgets and unplanned spending; insights |
| `src/statement.js` | Reads bank statements (CSV, OFX) and finds regular payments |
| `src/theme.js` | Builds light and dark palettes from one accent colour, with contrast checks |
| `ds/` | A copy of the [nbinding design system](https://nbinding.github.io/nbinding-design-system/) (Stead look) |
| `samples/` | Example plans: Sam (separating), Alex (bereaved), Jo (new single parent) |
| `docs/FORMAT.md` | The plan and suggestion JSON formats |
| `docs/DESIGN-NOTES.md` | Design notes for Import, Sort, See your year |
| `docs/DESIGN-SYSTEM-CHANGES.md` | Design system additions to upstream (`nb-meter`, `nb-key`) |
| `docs/UX-PLAN.md` | UX change plan: rebuilding the product around the 13-week view |

## Hosting on GitHub Pages

The repo root is the site, and `.nojekyll` is already included. Push to GitHub, then go to **Settings → Pages → Deploy from a branch** and choose `main` / root.

## Privacy

There's no backend, no analytics and no third-party requests. A Content Security Policy only allows the site's own files. A plan lives in that browser's `localStorage` until it's exported, so clearing site data deletes it. Remind people to save a copy.
