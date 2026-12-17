# TSP Exchange System — Firestore Security Specification

## 1. Data Invariants
1. **No Login Wall**: The application operates without user accounts or admin sign-in screens.
2. **Strict Schema Keys**: Every document creation must contain exactly the required keys (`hasAll` + `hasOnly`) so shadow fields like `isAdmin: true` or arbitrary blobs cannot be injected.
3. **Immutable Creation Timestamps**: `created_at` must equal `request.time` on creation and cannot be modified on update.
4. **Validated Formats & Bounds**:
   - `money_changers.changer_id` must be 1–24 numeric digits (`^[0-9]{1,24}$`), and `name` must be 1–100 chars.
   - `currencies.code` must be 2–12 uppercase alphanumeric chars (`^[A-Z0-9]{2,12}$`), and `name` must be 1–80 chars.
   - `exchange_amounts.amount` and `send_money_amounts.amount` must be positive finite numbers `> 0` and `<= 1000000000`.
   - `send_money_amounts.currency` must strictly be `'USD'` or `'SLSH'`.
5. **Path Variable Hardening**: Every single-document target (`get`, `create`, `update`, `delete`) enforces `isValidId(docId)` (`<= 128` chars, `^[a-zA-Z0-9_-]+$`).
