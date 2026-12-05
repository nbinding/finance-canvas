# Finance Canvas file formats

There are two JSON formats. Both are cleaned on import:
- unknown values fall back to safe defaults
- text is clipped
- amounts are made positive numbers in pounds

## Suggestions (`finance-canvas-proposal`)

This is what an AI assistant (or any other tool) sends. Everything in it arrives as a **suggestion**, so nothing counts until the person confirms it. Suggestions never overwrite confirmed items.

```json
{
  "format": "finance-canvas-proposal",
  "version": 1,
  "accounts": [{ "ref": "acc-1", "name": "Everyday account", "type": "current", "balance": 1240.5, "asOf": "2026-12-05" }],
  "items": [{ "ref": "rent", "name": "Rent", "amount": 950, "frequency": "monthly", "tier": "must", "nextDate": "2027-01-01", "reason": "Standing order on the 1st", "confidence": 0.95 }],
  "events": [{ "ref": "bonus", "name": "Annual bonus", "date": "2027-03-31", "amount": 1200, "direction": "in" }],
  "lists": [{ "title": "Could stop this week", "items": ["rent"] }]
}
```

| Field | Values |
|---|---|
| `tier` | `income`, `must`, `important`, `nice`, `cancel`, `buffer` |
| `frequency` | `weekly`, `fortnightly`, `four-weekly`, `monthly`, `quarterly`, `annual`, `once` |
| account `type` | `current`, `savings`, `cash`, `credit`, `loan`. For `credit` and `loan`, `balance` is the amount owed. |
| event `direction` | `in`, `out` |
| dates | `YYYY-MM-DD` |
| items: optional fields | `startDate`, `endDate`, `notes`, `parts` (what one payment is made of: `[{ "name": "iCloud+", "amount": 2.99 }]`, up to 50) |
| `lists[].items` | Each entry is an item's `ref` or `name`. |

**How duplicates are handled:**
- **Items** match on `ref` first, then on name + amount + frequency.
- **Accounts** match on `ref` or name.
- **Events** match on `ref`, or on name + date.

A match that is still a suggestion gets updated. A match the person has already confirmed is skipped.

## Plan (`finance-canvas`)

This is a whole plan, as saved by **File → Save a copy**: `meta`, `settings`, `accounts`, `items`, `events`, `frames` and `layouts`. Opening one replaces the plan on the device, after asking first. See `samples/` for complete examples.

These are the same tools the planned MCP server will expose (PLAN.md §8.1). The proposal format is the payload for `propose_items`, `propose_balances` and `add_list`.
