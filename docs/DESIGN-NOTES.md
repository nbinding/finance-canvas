# Design notes: Import, Sort, See your year

**The goal:** let someone plan their next 12 months, down to the week, starting from their own bank statement. Their spending is sorted into what the plan already knows about (bills and budgets) and what it doesn't (unplanned).

## The three moments

1. **Import:** a CSV or OFX from online banking. It's read in the browser.
   - Regular payments and income are found automatically.
   - The closing balance becomes the starting point.
   - The transactions are kept on the device so they can be sorted.
2. **Sort:** each transaction is one of five things:
   - part of a bill
   - a budget
   - unplanned
   - money in
   - not spending (a transfer)

   Most are sorted automatically: by matching planned bills (payee and amount), budgets (supermarkets, fuel), transfers and income. The rest are shown one at a time, biggest first, as a card with three main choices (number keys on desktop, large buttons on a phone). Each choice teaches the payee, so its other transactions are sorted too.
3. **See your year:** the 12-month table with a ribbon above it.
   - **The ribbon:** where you'll be at the end of the year, the tightest day on the way, and each month's closing balance as a tile over a day-by-day landscape of the balance.
   - **In place:** tapping a month (tile or column) opens it into its weeks inside the table, and the balances keep running across.
   - **Budget meters:** this month's budgets show a meter of what's already been spent.

**What your spending says** closes the loop. It shows:
- the real monthly cost of each budget
- unplanned spending a month and where it goes
- bills whose latest amount changed

Each has a one-tap fix that updates the plan.

## Principles followed
- **One surface:** you never leave the year to see a week.
- **Numbers first, set big in the system's serif.** The working sits underneath when you want it.
- **Shape before colour (from the design system):**
  - short balances are marked with a ring and a wavy underline
  - money below zero is hatched
  - meters are solid for used and hatched for what's left
  - "over" shows as a ring plus words
- **Plain words, no jargon or hype.** No emoji, sparkle icons or gradient decoration.
- **Touch and keyboard are equal.** Number keys and Esc for sorting; on touch, keyboard hints are hidden.
- **Responsive throughout:**
  - **Desktop:** the ribbon sits beside the lead figures.
  - **Tablet:** the lead runs across, above the ribbon.
  - **Phone:** the ribbon becomes a swipeable strip, and months are cards that open into week cards.

## Design system additions
`nb-meter` and `nb-key`, documented in `docs/DESIGN-SYSTEM-CHANGES.md` and added to `ds/components/figures.css`.

## Not done yet
- **This month's projection** doesn't yet subtract the budget already spent. The meter shows it, and "What your spending says" suggests new amounts.
- **No swipe gestures for sorting on a phone.** Buttons are clearer, and swipes have no visible cue.
