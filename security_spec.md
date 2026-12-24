# Security Specification — Taiba Petroleum Wholesale & CRM

## 1. Data Invariants
1. **PII Isolation**: Customer phone numbers (`customerPhone`), detailed street addresses (`address`), and exact unloading GPS coordinates (`lat`, `lng`) reside exclusively in `/orders/{orderId}` and are readable only by authenticated, verified, active Sales Team members or Supervisors.
2. **Non-PII Public Tracking**: `/order_tracking/{orderId}` stores zero phone numbers or street addresses. Unauthenticated clients may only `get` a specific document by its exact `WR-XX-XXXXX` tracking number; `list` queries on `/order_tracking` are strictly restricted to authenticated Sales Team members.
3. **Atomicity Guarantee**: Creating a new order in `/orders/{orderId}` MUST atomically create the corresponding `/order_tracking/{orderId}` document in the same batch (`existsAfter`).
4. **Action-Based State Transitions**:
   - Guests creating an order MUST set `status == 'new'`, `otpVerified == true`, and server timestamps (`request.time`).
   - Guests updating `/order_tracking/{orderId}` (and syncing `/orders/{orderId}`) for digital approval can ONLY act when `existing().status == 'awaiting_approval'`, transitioning strictly to `'accepted'` or `'revision_requested'`, and touching ONLY `['status', 'clientActionType', 'clientActionNote', 'clientActionAt', 'updatedAt']`.
   - Terminal statuses (`completed`, `rejected`) cannot be modified except by a Supervisor.
5. **Privilege Escalation Prevention**: Only the bootstrapped Supervisor (`crmtaiba95@gmail.com` with `email_verified == true`) or an existing active Supervisor in `/sales_users/{uid}` may create/modify `/fuel_prices`, `/price_audit_logs`, `/sales_invites`, or elevate user roles in `/sales_users`.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated List on PII Orders**: Guest calls `list` on `/orders`.
2. **Unauthenticated List on Tracking**: Guest calls `list` on `/order_tracking` to scrape tracking numbers.
3. **Ghost Field Injection on Order Create**: Guest creates `/orders/WR-26-99999` with an extra shadow field `isApproved: true`.
4. **Status Shortcutting on Order Create**: Guest creates `/orders/WR-26-99999` with `status: 'completed'` instead of `'new'`.
5. **Unverified OTP Spoof**: Guest creates `/orders/WR-26-99999` with `otpVerified: false`.
6. **Client Timestamp Tampering**: Guest creates `/orders/WR-26-99999` with a forged past `createdAt`.
7. **Orphan Order Create (Missing Tracking Sync)**: Guest creates `/orders/WR-26-99999` without batch-writing `/order_tracking/WR-26-99999`.
8. **Guest Quote Tampering**: Guest attempts to update `quoteTotalPrice: 1` on `/order_tracking/WR-26-12345`.
9. **Approval State Bypass**: Guest attempts to accept an order whose current status is `'new'` (not `'awaiting_approval'`).
10. **Self-Assigned Supervisor Role**: Random authenticated user creates `/sales_users/{uid}` with `role: 'supervisor'`.
11. **Sales Rep Price Tampering**: Non-supervisor `sales_rep` attempts to update `/fuel_prices/mazot`.
12. **Terminal State Mutation by Sales Rep**: Sales rep attempts to modify an order whose status is already `'completed'`.
