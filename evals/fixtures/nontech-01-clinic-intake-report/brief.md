# Clinic weekly summary (plain brief)
Goal: Convert weekly patient visit CSV exports into a clean department summary JSON file.
Rules:
- Reject rows with missing dates or negative fees.
- Output JSON: { "departments": { "<name>": { "visits": n, "totalFees": n } }, "invalidRows": n }
- Keep only valid rows in totals.
