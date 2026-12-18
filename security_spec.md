# TSP Exchange System — Firestore Security Specification

## 1. Data Invariants
1. **Authentication Gate Without Admin Roles**: Every user authenticates via Firebase Auth (Google Sign-In or Email/Password) before accessing the dashboard or Firestore collections. No admin role or elevated privilege collection exists.
2. **Owner-Only Isolation (`user_id == request.auth.uid`)**: Every document in `users`, `money_changers`, `exchange_amounts`, `currencies`, and `send_money_amounts` belongs to a single `user_id` (`uid` on `/users/{userId}`). Both `get` and `list` queries enforce owner equality in Firestore Security Rules so users can only ever read or mutate their own data across any phone or computer.
3. **Strict Schema Keys**: Every document creation enforces both `hasAll` and `hasOnly` to reject shadow fields like `isAdmin: true`.
4. **Immutable Ownership & Timestamps**: `user_id` (`uid`) and `created_at` cannot be altered after creation; `created_at` must equal `request.time` on creation.
5. **Validated Formats & Bounds**:
   - `money_changers.changer_id` must be 1–24 numeric digits (`^[0-9]{1,24}$`), and `name` must be 1–100 chars.
   - `currencies.code` must be 2–12 uppercase alphanumeric chars (`^[A-Z0-9]{2,12}$`), and `name` must be 1–80 chars.
   - `exchange_amounts.amount` and `send_money_amounts.amount` must be positive finite numbers `> 0` and `<= 1000000000`.
   - `send_money_amounts.currency` must strictly be `'USD'` or `'SLSH'`.
6. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) enforces `isValidId(docId)` (`1–128` chars, `^[a-zA-Z0-9_-]+$`).
7. **One-Time Registration Payment Integrity**: Newly created `/users/{userId}` profiles require `registration_paid: bool`. Marking `registration_paid: true` requires `registration_payment_amount == 4000`, `registration_payment_recipient == '51134045'`, `registration_payment_sms` proving transfer (`ku shubtay`, `bank account`, `Cabdifaatax Axmed Cismaan`, `511...`, `4000`), `registration_paid_at == request.time`, and terminal locking so `registration_paid: true` can never be reverted.


