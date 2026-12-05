// The message a person pastes into their own AI assistant (e.g. Claude with a finance connector such as Era Context).
// The assistant reads their bank data with its own tools and answers with a JSON block of suggestions in our proposal format.
// Until Finance Canvas has an MCP server, this is the "bring your own AI" path.

export const ASSISTANT_PROMPT = `I'm using Finance Canvas to get a clear, calm picture of my money. Please help me fill it in.

1. Use your finance tools (for example Era) to look at my accounts and the last 3 months of transactions.
2. Find my regular money in and money out: pay, benefits, maintenance, rent or mortgage, council tax, bills, subscriptions, loan and card repayments, and typical spending on food and travel.
3. Put each one in a tier:
   - "income": money coming in
   - "must": can't stop (housing, council tax, energy, water, legal/solicitor costs, minimum debt repayments)
   - "important": strongly recommended (insurance, phone, broadband, childcare, travel to work)
   - "nice": entertainment and extras
   - "cancel": easy to stop and probably not worth much to me right now (unused or duplicate subscriptions)
   - "buffer": budgets for variable spending (food shop, fuel, kids' costs) and a cushion for the unexpected
4. Reply with ONE JSON code block in exactly this shape, and nothing I'd need to edit:

\`\`\`json
{
  "format": "finance-canvas-proposal",
  "version": 1,
  "accounts": [
    { "ref": "acc-1", "name": "Everyday account", "type": "current", "balance": 1240.50, "asOf": "2026-12-05" }
  ],
  "items": [
    { "ref": "rent", "name": "Rent", "amount": 950, "frequency": "monthly", "tier": "must", "nextDate": "2027-01-01", "reason": "Standing order on the 1st each month", "confidence": 0.95 }
  ],
  "events": [
    { "ref": "bonus", "name": "Annual bonus", "date": "2027-03-31", "amount": 1200, "direction": "in" }
  ],
  "lists": [
    { "title": "Ask the solicitor", "items": ["ref-of-an-item"] }
  ]
}
\`\`\`

Rules:
- "type" is one of: current, savings, cash, credit, loan. For credit cards and loans, "balance" is the amount owed, as a positive number.
- "frequency" is one of: weekly, fortnightly, four-weekly, monthly, quarterly, annual, once.
- Amounts are positive numbers in pounds. Dates are YYYY-MM-DD. "nextDate" is the next expected payment date.
- Give every item a short, plain "ref" and a one-line "reason" saying what you saw.
- If one payment covers several things (an Apple, Google, Amazon or PayPal charge, say) and you can tell what's in it, add "parts": [{ "name": "iCloud+", "amount": 2.99 }, ...]. If you can't tell, leave "parts" out.
- Don't include individual transactions, account numbers, sort codes or card numbers.
- Only include "events" for dated one-off changes you can actually see or that I've told you about.
- "lists" are optional. Only add one for something the tiers don't already say, like questions for a solicitor or things to check with the bank. Don't make lists such as "fixed costs", "essentials", "could stop" or "nice to have": the tiers already do that.

Please keep the tone gentle and plain. Don't recommend specific financial products. If anything suggests I'm behind on priority bills or in serious difficulty, mention that free, confidential help is available from StepChange, Citizens Advice or National Debtline.`;
