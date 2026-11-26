# GerkiFarms Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Core Security Invariants

1. **Zero-Trust Default Deny**: Every unmatched Firestore path is denied (`allow read, write: if false`).
2. **No Self-Privilege Escalation**: Newly created `/users/{uid}` documents MUST have `role == 'buyer'`. Users cannot modify their own `role`. Vendor privileges are verified strictly via the Admin-only `/vendors/{uid}` registry or verified Owner Admin email (`adityadongamer.adu@gmail.com` with `email_verified == true`).
3. **Strict PII Isolation**: `/users/{uid}` and `/orders/{orderId}` contain PII (phone, email, address, GSTIN) and are NEVER readable by unauthenticated guests or unrelated buyers.
4. **Non-Enumerable Guest Tracking**: `/orderTracking/{orderNumber}` contains zero PII and allows exact single-document `get` only (`allow list: if false`).
5. **Payment & Financial Integrity**: New orders MUST be created with `status == 'placed'` and `paymentStatus == 'pending'`. Financial fields (`subtotalInr`, `bulkSavingsInr`, `deliveryFeeInr`, `totalInr`, `items`, `buyerUid`) are immutable after creation. Only verified Vendors/Admins can mark `paymentStatus == 'verified'`.
6. **Terminal State Locking**: Once an order reaches `delivered` or `cancelled`, non-admin updates are strictly rejected.
7. **Append-Only Accountability**: `/auditLogs/{logId}` prohibits `update` and `delete` for all clients, preserving every price, stock, asset, payment, and role event.
8. **Temporal & Volumetric Bounds**: All timestamps must equal `request.time`; every string and array enforces explicit `.size()` ceilings; all document IDs enforce `^[a-zA-Z0-9_\-]+$` (max 128 chars).

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Self-Admin Escalation on Signup**: Buyer creates `/users/buyer1` with `role: "admin"`.
2. **Self-Role Escalation on Update**: Existing buyer updates `/users/buyer1` changing `role` from `"buyer"` to `"vendor"`.
3. **Shadow / Ghost Field Injection**: User updates `/users/buyer1` injecting `isSuperAdmin: true`.
4. **Cross-User PII Snooping**: `buyer2` calls `get` on `/users/buyer1` or `/orders/order_of_buyer1`.
5. **Unauthenticated Order Enumeration**: Guest attempts `list` on `/orders` or `/orderTracking`.
6. **Checkout Payment Spoofing**: Buyer/Guest creates `/orders/ord_spoof` with `paymentStatus: "verified"` or `status: "delivered"`.
7. **Post-Checkout Invoice Tampering**: Signed-in buyer attempts to update `totalInr` or `items` on their own order.
8. **Terminal State Mutation**: Vendor attempts to revert a `delivered` order back to `placed`.
9. **Unauthorized Catalog Price Tampering**: Buyer attempts to update `pricePerKg` on `/products/prod_onion`.
10. **Negative Stock / Resource Poisoning**: Attacker attempts to create `/products/prod_bad` with `stockKg: -50` or a 1,500-char ID.
11. **Unverified Admin Email Spoofing**: Token has `email: "adityadongamer.adu@gmail.com"` with `email_verified: false` attempting to create `/vendors/evil_uid`.
12. **Audit Log Deletion / Tampering**: Vendor or Admin attempts `update` or `delete` on `/auditLogs/log_1`.
