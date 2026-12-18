# HarvestLink Master Backend Architecture & Integration Plan – V3

## 1. Executive Summary

Architecture direction is approved:

- Flask application factory and existing Farmer blueprint.
- SQLite database.
- Existing HTML/CSS/JavaScript UI designs.
- Centralized Flask route → service → database access architecture.
- Session-based authentication and CSRF protection.
- Existing project structure and assets retained.
- Browser storage is UI/preview state only until it is replaced by SQLite-backed operations.

V3 makes the following corrections to V2:

1. Centre-isolation authorization is mandatory in Phase 1, not a later phase.
2. Exactly one active Admin per centre is recommended using a partial unique index, while historical memberships remain preserved.
3. Pending booking quantities must be separated from approved reservations, and the live `booked_quantity_kg` bug is an early safety task.
4. SQLite concurrency uses `BEGIN IMMEDIATE`, busy timeout, conditional updates, transactions, and rollback—not `SELECT FOR UPDATE`.
5. Booking completion and schedule completion have separate targets.
6. Token verification is defined as an arrival-verification event/timestamp, not an unnecessary persistent token lifecycle state.
7. The roadmap becomes Phases 0–11 and follows a stricter dependency order.

## 2. Verified Current Architecture

### Verified

- Flask application factory: `app.py`.
- Farmer blueprint: `routes/farmer_routes.py`.
- Farmer registration, login, profile, password change, crop CRUD, schedule view, booking request, booking list, token read, and notification read routes exist.
- Werkzeug password hashing is used for farmer accounts.
- `protect_state_changes()` validates CSRF for unsafe requests except tests.
- Request-scoped SQLite connections exist in `database/database.py`.
- Live SQLite contains migration-added operational tables.
- Update Procurement uses SQLite data and a transaction-oriented save endpoint.
- The live database has three procurement centres and three one-centre Admin mappings.

### Missing or frontend-only

- Admin login, logout, registration authorization, password reset and session management.
- Session membership verification on Admin routes.
- Centre ownership checks on every record operation.
- Database-backed schedule publishing.
- Database-backed booking approval/rejection/cancellation.
- Database-backed token generation/cancellation.
- Database-backed queue operations.
- Database-backed rescheduling approval/rejection.
- Database-backed Dashboard and reports.
- Notification read persistence.
- Complete receipt concurrency protection and duplicate prevention.

## 3. Current Project Structure

```text
HarvestLink/
├── app.py
├── config.py
├── README.md
├── requirements.txt
├── database/
│   ├── database.py
│   └── schema.sql
├── routes/
│   ├── __init__.py
│   └── farmer_routes.py
├── services/
│   ├── auth_service.py
│   └── __init__.py
├── templates/
│   ├── farmer/
│   └── procurement_center/
├── static/
│   ├── css/
│   ├── js/
│   ├── assets/
│   └── procurement_center/
├── instance/
│   ├── harvestlink.sqlite3
│   └── timestamped backup files
└── reference/HarvestLink_Asset_Library/
```

## 4. Actual Database Schema

### Migration state

The live database reports migrations 001–009 as applied.

The live database is richer than `database/schema.sql`:

- `database/schema.sql` defines only a basic farmer and legacy booking foundation.
- The live database contains migration-created Procurement Centre tables.
- Runtime and source schema must be reconciled before migration work.

### Live operational tables

- `procurement_centres`
- `admin_users`
- `admin_centre_memberships`
- `farmers`
- `submissions`
- `procurement_schedules`
- `procurement_demands`
- `procurement_slot_schedules`
- `procurement_bookings`
- `digital_tokens`
- `queue_entries`
- `queue_action_history`
- `procurement_receipts`
- `procurement_status_history`
- `booking_status_history`
- `booking_reschedule_requests`
- `notifications`
- `admin_activity_audit`
- `admin_password_reset_tokens`

### Legacy or unclear tables

- `bookings`
- `farmer_demand_offers`
- `offer_receipts`
- `offer_status_history`
- `demand_status_history`
- `demand_change_history`

These exist but are not the main verified slot/booking workflow.

### Important verified constraints

- `digital_tokens.booking_id` is UNIQUE.
- `digital_tokens.token_number` is UNIQUE.
- `(submission_id, schedule_id)` is UNIQUE in `procurement_bookings`.
- `queue_entries.booking_id` is UNIQUE.
- `procurement_slot_schedules.booked_quantity_kg <= capacity_kg` is enforced.
- Slot, booking, receipt, queue and reschedule foreign keys exist.
- `admin_centre_memberships` has a composite primary key on `(admin_id, centre_id)`.
- The composite key prevents duplicate exact membership pairs but does not enforce exactly one active Admin per centre.
- It has no `active` or historical-end column.

## 5. Verified Database Relationships

```text
procurement_centres
  ├── admin_centre_memberships ── admin_users
  ├── procurement_slot_schedules
  ├── procurement_demands
  ├── procurement_schedules
  └── queue_entries

farmers
  ├── submissions
  ├── procurement_bookings
  └── notifications

submissions
  ├── procurement_bookings
  ├── procurement_schedules
  └── procurement_status_history

procurement_slot_schedules
  ├── procurement_bookings
  ├── queue_entries
  └── booking_reschedule_requests

procurement_bookings
  ├── digital_tokens
  ├── procurement_receipts
  ├── queue_entries
  ├── booking_status_history
  └── booking_reschedule_requests
```

Missing or unverified relationships:

- Live slot rows have `demand_id = NULL` and are not currently verified as parent-demand children.
- `procurement_receipts` reaches a schedule indirectly through `procurement_bookings.schedule_id`.
- `procurement_schedules` represents submission assignment and may not represent the parent/slot schedule model.
- Notification booking/demand/offer foreign-key relationships are incomplete in the live schema.
- There is no explicit farmer-to-centre membership table.

## 6. Admin-Centre Membership Constraints

### Required interpretation

Two separate rules must not be confused:

1. **Exactly one active Admin per centre**.
2. **Whether one Admin may manage multiple centres**.

The latter is not established by the current live data and must remain configurable rather than assumed.

V3 recommends preserving the existing membership model and supporting one Admin managing multiple centres unless a future approved requirement explicitly forbids it.

### Historical memberships

Historical records must remain preserved. A membership row should not be deleted when an Admin leaves a centre.

Recommended migration additions:

- `active INTEGER NOT NULL DEFAULT 1`.
- `effective_from TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- `effective_to TEXT NULL`.

Alternative: use `ended_at` plus `active` if fewer columns are preferred. One convention should be selected before migration.

### Exactly-one-active constraint

On SQLite, use a partial unique index:

```sql
CREATE UNIQUE INDEX ux_admin_centre_memberships_active_centre
ON admin_centre_memberships (centre_id)
WHERE active = 1;
```

This guarantees no two active membership rows for the same centre.

Do **not** add `UNIQUE(admin_id)` unless the approved business rule says one Admin may manage exactly one centre.

Do **not** add `UNIQUE(centre_id)` directly to the membership table, because historical and inactive memberships must remain representable.

The migration should:

1. Detect duplicate centres.
2. Add `active` and history columns.
3. Mark current rows active.
4. Mark replaced historical assignments inactive.
5. Create the partial unique index.
6. Re-run integrity validation.

The composite primary key `(admin_id, centre_id)` can remain for exact pair uniqueness.

### New centre and first Admin

New centres must be created through an authorized setup process:

1. Create the `procurement_centre` record.
2. Create or verify the Admin account.
3. Insert the initial active centre membership in one transaction.
4. Activate the centre.
5. Log the setup action.

Normal Admin registration must not accept an arbitrary centre ID or permit claiming an existing centre. A setup token or approved admin/owner workflow is required.

## 7. Farmer and Centre Relationships

A farmer can book slots at multiple procurement centres because:

```text
procurement_bookings.farmer_id
procurement_bookings.schedule_id
procurement_slot_schedules.centre_id
```

No current farmer-centre membership is required for this flow.

Required checks:

- A booking is owned by exactly one farmer.
- A booking belongs to exactly one slot and centre through `schedule_id`.
- A slot belongs to exactly one centre.
- The farmer may retrieve only their own bookings.
- Admins may view farmers associated with their centre through submissions/bookings.

There is no verified relationship proving that a farmer is permanently assigned to one centre.

Admin Manage Farmers should show:

- Farmers with centre-related submissions or bookings.
- Only the relevant centre-specific booking and procurement data.

The farmer booking history remains available through farmer ID and slot centre joins.

## 8. Schedule Lifecycle

Existing support:

- `procurement_slot_schedules.status`: Open, Closed, Cancelled, Completed.
- `publish_status`: Published with a live default.
- `procurement_schedule_history` exists for submission assignment history.
- `demand_status_history` and `demand_change_history` exist for demand history.
- `procurement_schedules` is submission-based and should not be assumed to be the parent schedule model.

Recommended lifecycle:

```text
Draft
  → Published
  → Active
  → Completed
       or Cancelled
```

### Draft

- Editable.
- Date-wise capacities are stored only after validation.
- Not visible to farmers.

### Published

- Visible according to booking deadline.
- Daily slot records exist in SQLite.
- Repeated publishing is idempotent.

### Active

- Published schedule with a current procurement date and/or accepted bookings.
- Becoming Active must not silently alter approved reservations.

### Published schedule edits

Permitted edits:

- Instructions.
- Time changes if no attendance conflict exists.
- Booking deadline changes.
- Capacity increases.
- Non-destructive non-operational metadata.

Blocked or confirmed edits:

- Capacity below approved quantity.
- Date change while approved bookings, tokens or queue entries exist.
- Crop change that conflicts with approved bookings.
- Required quantity deletion or reversal.

A schedule edit must never invalidate approved bookings or tokens silently.

### Cancellation and deletion

Cancellation should preserve history.

Deletion is blocked if:

- Bookings exist.
- Approved quantities exist.
- Tokens exist.
- Queue entries exist.
- Receipts exist.
- Schedule history exists.

Existing tables can support this lifecycle, but the parent/slot relationship needs reconciliation before implementation.

## 9. Booking and Cancellation Lifecycle

### Booking states

Recommended logical states:

```text
Pending
  → Approved or Partially Approved
  → Rejected
  → Cancelled
```

After approval:

```text
Waiting for Procurement
→ Queued
→ In Progress
→ Completed
```

### Pending-booking capacity bug

Verified current behavior:

- Farmer booking creation increments `procurement_slot_schedules.booked_quantity_kg`.
- It also increments `submissions.booked_quantity_kg`.
- The slot list subtracts `booked_quantity_kg` to calculate available capacity.
- Submission edit/delete conditions use `booked_quantity_kg = 0`.
- `_load_dashboard_crop_progress()` distinguishes approved from reserved quantities inconsistently.

Therefore, existing `booked_quantity_kg` currently mixes pending and approved quantities in active code.

Required correction:

- Pending bookings must not reserve capacity.
- Approved bookings reserve approved quantity only.
- Define pending requests separately.
- Maintain approved quantity in `procurement_bookings` with explicit approval status.
- Recalculate slot totals from approved bookings only.
- Recalculate submission totals according to a documented rule.

Safe recalculation plan:

1. Copy the live database.
2. Export all bookings, submissions and slot records.
3. Calculate approved totals by `schedule_id` and booking status.
4. Recalculate slot `booked_quantity_kg` only from approved rows.
5. Recalculate submission booked quantities from approved or active booking quantities according to approved business rules.
6. Verify edit/delete behavior.
7. Verify pending request visibility.
8. Run tests on the copied database.
9. Back up the live database.
10. Apply only an approved migration/recalculation plan.

The live database must never be recalculated without an approved backup and migration plan.

### Cancellation rules

Farmer cancellation:

- Pending: cancellation can remove the pending request immediately according to policy.
- Approved: require Admin confirmation if procurement may have started.
- In Progress/Completed: block normal cancellation or require an exception workflow.

Admin cancellation:

- Pending: cancel and leave capacity unchanged.
- Approved before queue: cancel and release approved quantity.
- Waiting queue: cancel, release remaining approved quantity, cancel token.
- In Progress: block unless an exception is approved.
- Completed: block or require correction/audit workflow.

After receipts exist:

- Preserve the receipts.
- Reduce or release only the remaining unreceived approved quantity.
- Record the correction and cancellation reason.
- Do not silently delete procurement history.

Duplicate cancellation must be prevented through state-transition validation and atomic conditional updates.

## 10. Quantity and Capacity Rules

Use kilograms internally:

```text
1 Qtl = 100 kg
```

Separate values:

- Required schedule quantity.
- Daily capacity.
- Requested booking quantity.
- Approved booking quantity.
- Actual received quantity.
- Remaining approved quantity.
- Remaining schedule quantity.

### Formulas

Daily remaining capacity:

```text
capacity_kg - SUM(approved quantity_kg for date/schedule)
```

Remaining approved quantity:

```text
max(approved_quantity_kg - actual_received_kg, 0)
```

Remaining schedule quantity:

```text
max(required_schedule_quantity_kg - actual_received_kg, 0)
```

### Approval rules

- Pending and rejected quantities do not reserve capacity.
- Approved quantities reserve only their approved amount.
- Partial approval is supported.
- Approved quantity cannot exceed requested quantity.
- Approved quantity cannot exceed remaining daily capacity.
- Approved quantity cannot exceed remaining schedule capacity.
- Actual received quantity is tracked independently.
- Cancellation and rescheduling adjust capacity explicitly.

## 11. Digital Token Lifecycle

Existing support:

- `digital_tokens.booking_id` is UNIQUE.
- `digital_tokens.token_number` is UNIQUE.
- `token_status` exists with default `Active`.
- `verified_at` and `verified_by_admin_id` exist.
- The live database contains one token for one approved booking.

### Verification-event decision

V3 recommends that **Verified is an event/timestamp, not the primary persistent token state**:

- Token lifecycle status: `Active`, `Used`, `Cancelled`.
- Verification event: `verified_at`, `verified_by_admin_id`.
- Queue state: separate in `queue_entries`.

Reasons:

- Avoid duplicating the same state in token and queue records.
- A token can be verified but still Waiting in Queue.
- A generated token does not imply queue arrival.

The existing live token status `Verified` is historical legacy data and should be migrated into a consistent status model if verified explicitly.

Recommended migration mapping:

- `Verified` + no completed/cancelled state → `Active` plus verification timestamp.
- `Used` → `Used`.
- `Cancelled` → `Cancelled`.

No status should allow a Used or Cancelled token to be verified or queued again.

### Token rules

- Generate only after approval and capacity reservation commit.
- One token per approved booking.
- Token quantity equals approved quantity.
- Token belongs to the booking, farmer and centre.
- Duplicate token generation is blocked by database UNIQUE constraint and transaction checks.
- Cancellation invalidates the token.
- Verification validates token, ownership, centre and procurement date.
- A token does not create a queue entry.

## 12. Queue Lifecycle

Preserve the approved Hybrid Queue model:

- FIFO default.
- Admin manual reordering.
- Token verification before queue entry.
- No automatic entry after token generation.

Queue states:

```text
Waiting
In Progress
Completed
Missed
Cancelled
```

Database mapping:

- `Waiting`
- `In Service` may represent `In Progress`.
- `Completed`
- `Skipped` may represent `Missed`.
- `Cancelled`
- `Called` is an intermediate call state.

Queue operations:

1. Verify token and active state.
2. Validate booking, farmer, centre and date.
3. Reject duplicate check-in using `queue_entries.booking_id` unique constraint.
4. Create queue entry.
5. Assign stable sequence and current position.
6. Recalculate positions after reorder/missed/cancel/completion.
7. Estimate waiting time from position and average duration.
8. Persist queue action history.
9. Synchronize token and booking statuses.

The live `queue_entries` table is empty. No real queue workflow is currently implemented.

## 13. Procurement Completion and Receipt Lifecycle

### Booking Completed

```text
Actual received quantity >= Approved booking quantity
```

When this is reached:

- Booking fulfilment = 100% when approved quantity > 0.
- Booking status becomes Completed.

### Schedule Completed

```text
Actual received quantity >= Required schedule quantity
```

Schedule fulfilment is measured separately:

```text
Schedule progress = Actual received / Required schedule quantity × 100
```

A schedule must not be Completed merely because a small approved quantity is fully received.

### Separate calculations

Booking fulfilment:

```text
actual_received_kg / approved_booking_quantity_kg × 100
```

Schedule progress:

```text
actual_received_kg / required_schedule_quantity_kg × 100
```

Remaining approved quantity:

```text
approved_quantity_kg - actual_received_kg
```

Remaining schedule quantity:

```text
required_schedule_quantity_kg - actual_received_kg
```

### Statuses

- `Not Started`: no receipt.
- `In Progress`: some quantity received but target incomplete.
- `Completed`: approved booking target or required schedule target reached, according to entity.
- `Overreceived`: actual exceeds target and explicit handling is required.

### Overreceipt

Overreceipt must:

- Block silent automatic acceptance.
- Require explicit Admin confirmation and reason.
- Record the excess or exception.
- Never falsely change receipt quantity without audit/history.
- Update status only after explicit handling policy is satisfied.

Receipt updates must create `procurement_receipts`, update cumulative quantities, synchronize booking/schedule/queue/token status, and create audit/notification records in one transaction.

## 14. Notification and Audit Architecture

### Notifications

Create in-app notifications for:

- Booking submitted.
- Booking approved.
- Booking partially approved.
- Booking rejected.
- Token generated.
- Schedule changed.
- Reschedule approved/rejected.
- Booking cancelled.
- Procurement completed.

No external SMS/WhatsApp/email integration should be claimed unless implemented.

Notification read operations must update `is_read` and verify farmer ownership.

### Audit

Use `admin_activity_audit` to record:

- Admin ID.
- Centre ID.
- Action.
- Entity type.
- Entity ID.
- Previous/new value or structured details.
- Timestamp.

Ordinary Admin endpoints must not expose audit deletion or modification.

## 15. Centralized Date and Time Handling

Existing inconsistency:

- Dashboard date is hardcoded to 17 December 2026.
- Update Procurement uses Python `date.today()`.
- Queue, schedule and token JavaScript use browser `Date()`.

V3 recommendation:

- Store procurement dates in ISO `YYYY-MM-DD`.
- Store timestamps explicitly as UTC or in a documented application timezone.
- Centralize server-side date calculation.
- Remove hardcoded Dashboard dates.
- Share the same selected date across Dashboard, schedules, tokens, queue, receipts and reports.
- Do not use browser date arithmetic for operational decisions.

The exact centre timezone field is not verified in the current live schema.

## 16. SQLite Concurrency Strategy

PostgreSQL-style `SELECT FOR UPDATE` must not be used.

Recommended SQLite strategy:

- Set a busy timeout, for example 5–30 seconds depending on operation.
- Use `BEGIN IMMEDIATE` for approval, cancellation, receipt and capacity operations.
- Re-read and validate records after the immediate transaction starts.
- Use conditional `UPDATE` statements.
- Verify `cursor.rowcount`.
- Commit only after all related changes succeed.
- Roll back on every exception or validation conflict.
- Use UNIQUE constraints for duplicate prevention.
- Return HTTP conflict/retry guidance for `SQLITE_BUSY` or stale state.

### Approval concurrency

Two Admin actions can race for capacity:

1. Begin IMMEDIATE so the second writer waits.
2. Re-read remaining schedule and daily capacity.
3. Validate the new approval against current totals.
4. Conditional update booking status.
5. Update approved reservation totals.
6. Generate or confirm token.
7. Create notification/audit.
8. Commit.

### Receipt concurrency

Two receipt submissions can race:

1. Begin IMMEDIATE.
2. Re-read cumulative received quantity and approved target.
3. Reject stale quantity or duplicate request identifiers.
4. Insert receipt and update cumulative totals in the same transaction.
5. Validate target/overreceipt policy.
6. Commit.

### Duplicate protection

Use:

- UNIQUE booking/submission/schedule pair.
- UNIQUE token booking linkage.
- UNIQUE queue booking linkage.
- Idempotency keys for repeated receipt or cancellation requests.
- Conditional status transitions.
- Database constraints where practical.

## 17. Centralized Service Architecture

Recommended services:

- `auth_service.py`
- `centre_authorization_service.py`
- `schedule_service.py`
- `booking_service.py`
- `capacity_service.py`
- `calculation_service.py`
- `date_time_service.py`
- `token_service.py`
- `queue_service.py`
- `procurement_service.py`
- `reschedule_service.py`
- `notification_service.py`
- `audit_service.py`
- `report_service.py`

Routes should validate input and call services. Services should own transactions and business rules.

## 18. Error Handling and Transactions

Every atomic operation must be all-or-nothing:

- Approval + capacity + token + notification.
- Rejection + audit + notification.
- Cancellation + capacity release + token invalidation.
- Receipt + cumulative quantities + status updates.
- Queue check-in + queue history.
- Reschedule approval + old/new capacity adjustments.

On failure:

- Roll back.
- Never show success.
- Preserve audit records only if the operation intentionally records the failure.
- Return invalid-session, unauthorized, conflict, or validation responses appropriately.

## 19. Updated Data Flow Diagram

```mermaid
flowchart TD
    A[Admin Login] --> B[Verify Active Admin]
    B --> C[Verify Centre Membership]
    C --> D[Centre Session]

    D --> E[Create Draft Schedule]
    E --> F[Validate Daily Capacities]
    F --> G[Publish Schedule]

    G --> H[Farmer Registration/Login]
    H --> I[Submit Crop]
    I --> J[Pending Booking]

    J --> K[Admin Review]
    K -->|Reject| L[Rejected Booking]
    K -->|Approve| M[Reserve Approved Quantity]
    M --> N[Generate One Active Token]
    N --> O[Create Notification]

    O --> P[Farmer Arrives]
    P --> Q[Admin Verifies Token]
    Q --> R[Create Queue Entry]
    R --> S[Waiting]
    S --> T[In Progress]

    T --> U[Record Receipt]
    U --> V[Update Booking Fulfilment]
    V --> W[Update Schedule Progress]
    W --> X[Complete Queue/Booking/Schedule]
    X --> Y[Mark Token Used]

    J --> Z[Cancellation or Rescheduling]
    Z --> AA[Admin Review]
    AA --> AB[Release or Reassign Capacity]
```

## 20. Updated ER Diagram

```mermaid
erDiagram
    ADMIN_USER ||--o{ ADMIN_CENTRE_MEMBERSHIP : assigned
    PROCUREMENT_CENTRE ||--o{ ADMIN_CENTRE_MEMBERSHIP : contains
    PROCUREMENT_CENTRE ||--o{ PROCUREMENT_SLOT_SCHEDULE : publishes
    PROCUREMENT_CENTRE ||--o{ PROCUREMENT_DEMAND : owns

    FARMER ||--o{ SUBMISSION : submits
    SUBMISSION ||--o{ PROCUREMENT_BOOKING : creates
    PROCUREMENT_SLOT_SCHEDULE ||--o{ PROCUREMENT_BOOKING : receives
    FARMER ||--o{ PROCUREMENT_BOOKING : creates

    PROCUREMENT_BOOKING ||--o| DIGITAL_TOKEN : has
    PROCUREMENT_BOOKING ||--o{ PROCUREMENT_RECEIPT : receives
    PROCUREMENT_BOOKING ||--o| QUEUE_ENTRY : has
    PROCUREMENT_BOOKING ||--o{ BOOKING_RESCHEDULE_REQUEST : requests
    PROCUREMENT_BOOKING ||--o{ BOOKING_STATUS_HISTORY : tracks

    PROCUREMENT_SLOT_SCHEDULE ||--o{ QUEUE_ENTRY : schedules
    QUEUE_ENTRY ||--o{ QUEUE_ACTION_HISTORY : records
    SUBMISSION ||--o{ PROCUREMENT_STATUS_HISTORY : tracks
```

## 21. Recommended File Changes

### Phase 0–1

- `app.py`
- `routes/admin_auth_routes.py`
- `routes/procurement_center_routes.py`
- `services/auth_service.py`
- `services/centre_authorization_service.py`
- Procurement auth templates
- Database migration plan and tests

### Phase 2–4

- `routes/farmer_routes.py`
- `services/calculation_service.py`
- `services/capacity_service.py`
- `services/date_time_service.py`
- `services/booking_service.py`
- `services/schedule_service.py`
- Schedule and booking templates/JavaScript

### Phase 5–11

- Token route/service/template/JavaScript
- Queue route/service/template/JavaScript
- Procurement route/service/template/JavaScript
- Reschedule route/service/templates
- Dashboard/report routes/templates/services
- Profile/settings/reset-password implementations
- Test suite

## 22. Safe Migration Strategy

Before any migration:

1. Create a timestamped database backup.
2. Create a Git checkpoint only with approval.
3. Reconcile runtime migration 001–009 with source migration/schema files.
4. Export a data inventory.
5. Test migrations on a copied database.
6. Recalculate values before adding constraints.
7. Verify foreign-key integrity.
8. Verify all booking/history relationships.
9. Execute against the live database only after approval.

Recommended migration categories:

- Admin membership active/history fields and partial unique index.
- Booking approved/pending quantity separation or explicit recalculation.
- Token status normalization.
- Schedule parent/status lifecycle fields only if runtime data proves they are required.
- Reschedule lifecycle fields.
- Notification record foreign keys.
- Queue and receipt constraints/indexes.
- Audit integrity fields.

## 23. Testing Strategy

### Admin security

- Duplicate Admin assignment blocked.
- One active Admin per centre.
- Admin can manage multiple centres only if business-approved.
- Unauthorized centre registration blocked.
- Invalid login.
- Session expiration.
- Cross-centre direct URL blocked.
- Modified centre ID ignored.
- Record ownership verified.

### Schedule

- Draft creation.
- Publish.
- Edit draft.
- Edit published schedule.
- Capacity reduction blocked below approved quantity.
- Existing bookings unaffected.
- Cancel and delete protection.

### Booking

- Pending booking does not reserve capacity.
- Partial approval.
- Full approval.
- Rejection.
- Cancellation states.
- Duplicate request protection.
- Concurrent approval does not overbook.

### Token

- Automatic generation after approval.
- One token per approved booking.
- Duplicate prevention.
- Invalid/cancelled/used token rejection.
- Verified timestamp/actor recorded.
- Token does not create queue entry.

### Queue

- FIFO.
- Manual reorder.
- Duplicate check-in.
- Call Next.
- Missed.
- Return to Waiting.
- Completion.
- Cancellation.
- Waiting estimate recalculation.

### Procurement

- Cumulative receipts.
- Duplicate receipt protection.
- Overreceipt handling.
- Booking fulfilment.
- Schedule progress.
- Status synchronization.
- Concurrent receipt update test.

### Reports

- Dashboard/report parity.
- Date filtering.
- Centre isolation.
- Zero denominators.
- Export consistency.

Include unit, Flask test-client, SQLite concurrency and browser tests.

## 24. Updated Phased Implementation Roadmap

### Phase 0: Backup, Git Checkpoint and Schema Reconciliation

Objective:

- Preserve existing work and establish a verified migration baseline.

Files:

- Git working tree
- `instance/harvestlink.sqlite3`
- `database/schema.sql`
- Migration files/history
- Runtime migration table

Tables:

- All live operational tables

Backend:

- No application behavior change.
- Establish backup and test-database procedures.

Frontend:

- No change.

Security:

- Protect live database.
- Confirm no data loss.

Test cases:

- Database backup restore.
- Migration inventory comparison.
- Foreign-key integrity check.
- Data-count baseline.

Completion criteria:

- Verified backup.
- Approved checkpoint procedure.
- Runtime/source schema reconciliation report.

Dependencies:

- None.

### Phase 1: Admin Authentication and Centre Isolation

Objective:

- Secure the Admin portal and establish a centre-aware session.

Files:

- `app.py`
- Admin auth routes/templates/JavaScript
- `services/auth_service.py`
- New centre authorization service/decorators
- `config.py`

Tables:

- `admin_users`
- `admin_centre_memberships`
- `procurement_centres`
- `admin_password_reset_tokens`
- `admin_activity_audit`

Backend:

- Admin login/logout.
- Password hashing and verification.
- Session expiry.
- Active Admin verification.
- Centre membership verification.
- Record ownership verification.
- Direct URL protection.
- Cross-centre access prevention.
- Exactly-one-active-centre constraint as migration.

Frontend:

- Replace preview Admin auth actions.
- Preserve approved UI.

Test cases:

- Valid/invalid login.
- Expired session.
- Duplicate Admin assignment.
- Unauthorized centre registration.
- Cross-centre direct URL access.
- Modified centre ID.
- Record ownership denial.

Completion criteria:

- Authenticated Admin.
- Active Admin verified.
- Centre membership verified.
- Record ownership verified.
- Cross-centre access prevented.
- Modified IDs cannot escape isolation.

Dependencies:

- Phase 0.

### Phase 2: Booking Capacity Correction, Calculations and Date Services

Objective:

- Correct capacity safety and centralize calculations before new booking operations.

Files:

- `routes/farmer_routes.py`
- `services/calculation_service.py`
- `services/capacity_service.py`
- `services/date_time_service.py`
- database migration/recalculation scripts

Tables:

- `procurement_slot_schedules`
- `submissions`
- `procurement_bookings`

Backend:

- Recalculate approved/pending quantities on copied database.
- Separate pending requests from approved reservations.
- Centralize quantity, progress and date calculations.
- Remove pending increments from booked capacity.
- Preserve submission edit/delete behavior.

Test cases:

- Pending booking capacity remains free.
- Existing live records remain preserved.
- Copied database recalculation.
- Submission edit/delete behavior.
- Concurrent approval setup.

Completion criteria:

- Approved-only reserved capacity.
- Pending requests represented separately.
- Centralized calculation/date services pass tests.

Dependencies:

- Phase 0.
- Phase 1 centre/auth context.

### Phase 3: Schedule Creation and Publishing

Objective:

- Persist schedule draft/published/active/completed/cancelled lifecycle.

Files:

- Procurement schedule routes
- `admin-schedules.js`
- Schedule template
- `schedule_service.py`

Tables:

- `procurement_demands`
- `procurement_slot_schedules`
- `procurement_schedules`
- Schedule history tables

Completion criteria:

- Publishing is atomic.
- Date capacities persist.
- Editing published schedules is protected.
- Cancellation and deletion rules work.

Dependencies:

- Phase 1.
- Phase 2 calculations.

### Phase 4: Booking Approval, Rejection and Cancellation

Objective:

- Implement database-backed booking decisions and capacity release.

Files:

- Booking routes/template/JavaScript
- `booking_service.py`
- `notification_service.py`
- `audit_service.py`

Tables:

- `procurement_bookings`
- `procurement_slot_schedules`
- `submissions`
- `booking_status_history`

Backend:

- SQLite `BEGIN IMMEDIATE` approval/cancellation transactions.
- Conditional capacity updates.
- Partial approval.
- Rejection/cancellation.
- Duplicate request protection.

Completion criteria:

- Approval reserves only approved quantity.
- Pending/rejected bookings reserve no quantity.
- Concurrent approvals cannot overbook.
- Cancellation/release rules pass tests.

Dependencies:

- Phase 2.
- Phase 3.

### Phase 5: Digital Tokens and Notifications

Objective:

- Generate approval-linked tokens and notifications transactionally.

Files:

- Token route/template/JavaScript
- `token_service.py`
- `notification_service.py`

Tables:

- `digital_tokens`
- `notifications`
- `booking_status_history`

Backend:

- One token per approved booking.
- Unique generation.
- Active/Used/Cancelled status.
- Verification event/timestamp separate.

Completion criteria:

- Approval and token commit together.
- Duplicate token prevented.
- Cancelled/used token rejected.

Dependencies:

- Phase 4.

### Phase 6: Queue Management

Objective:

- Replace localStorage queue state with SQLite persistence.

Files:

- Queue route/template/JavaScript
- `queue_service.py`

Tables:

- `queue_entries`
- `queue_action_history`
- `digital_tokens`
- `procurement_bookings`

Completion criteria:

- Token alone does not queue.
- Verified arrival creates queue entry.
- FIFO/manual reorder persist.
- Missed/return/cancel/completion pass tests.

Dependencies:

- Phase 5.

### Phase 7: Procurement and Receipt Management

Objective:

- Centralize cumulative receipts and completion calculations.

Files:

- Update Procurement route/template/JavaScript
- `procurement_service.py`
- `calculation_service.py`
- `queue_service.py`

Tables:

- `procurement_receipts`
- `procurement_slot_schedules`
- `procurement_bookings`
- `queue_entries`
- `digital_tokens`

Completion criteria:

- Receipt is cumulative and transactional.
- Booking and schedule completion definitions are separate.
- Overreceipt requires explicit handling.
- Concurrent receipts do not over-record.

Dependencies:

- Phase 6.
- Phase 2.

### Phase 8: Rescheduling

Objective:

- Implement reschedule requests and capacity adjustment.

Files:

- Farmer reschedule routes/templates
- Admin reschedule route/template/JavaScript
- `reschedule_service.py`

Tables:

- `booking_reschedule_requests`
- `procurement_bookings`
- `procurement_slot_schedules`
- `booking_status_history`
- `notifications`

Completion criteria:

- Approval adjusts old/new capacity atomically.
- Rejection changes no capacity.
- Existing receipts remain preserved.

Dependencies:

- Phase 4.
- Phase 3.

### Phase 9: Dashboard and Reports

Objective:

- Replace static/mock dashboard and reports with verified database calculations.

Files:

- Dashboard route/template
- Report routes/templates
- `report_service.py`
- `calculation_service.py`

Tables:

- All operational procurement tables

Completion criteria:

- Centre-isolated values.
- Dashboard/report consistency.
- One date policy.
- Zero denominator handling.

Dependencies:

- Phases 2–7.

### Phase 10: Profile, Settings and Password Reset

Objective:

- Complete Admin profile/settings and secure reset flows.

Files:

- Admin profile/settings routes/templates/JavaScript
- Password reset routes/templates
- `auth_service.py`

Tables:

- `admin_users`
- `admin_centre_memberships`
- `admin_password_reset_tokens`
- `admin_activity_audit`

Completion criteria:

- Password reset is verified and expiring.
- Session invalidation works.
- Profile changes remain centre-scoped.

Dependencies:

- Phase 1.
- Auth/password hashing validation.

### Phase 11: Complete Testing and Stabilization

Objective:

- Validate all workflows and stabilize the implementation.

Files:

- `tests/`
- Existing templates/JavaScript
- README/configuration

Test areas:

- Unit tests.
- Flask test client.
- SQLite concurrency.
- Browser desktop/mobile.
- Cross-centre isolation.
- Data migration rollback.

Completion criteria:

- End-to-end workflow passes.
- No real operation relies on localStorage.
- No cross-centre access.
- Backup and rollback procedures documented.

Dependencies:

- All previous phases.

## 25. Risks and Dependencies

### High risks

- Live database differs from source schema.
- Pending bookings reserve capacity incorrectly.
- Admin authentication is absent.
- Admin-centre uniqueness is not fully constrained.
- Frontend and backend workflows conflict.
- Schedule/demand relationships are unclear.
- Queue table is empty.
- Receipt and token synchronization is incomplete.
- Dashboard values are static.
- Notification reads are not persisted.

### Dependencies

- Phase 1 must precede all operational Admin work.
- Phase 2 must precede live approval and publishing.
- Schedule publishing must precede booking approval.
- Approval must precede token generation.
- Token generation must precede queue verification.
- Queue completion must precede receipt synchronization.
- Rescheduling depends on stable schedule and booking relationships.

## 26. Final Implementation Readiness Checklist

### Critical before coding

- Admin authentication and centre isolation.
- Exactly one active Admin per centre constraint decision.
- Pending capacity bug correction on copied database.
- `booked_quantity_kg` recalculation and migration plan.
- Runtime/source database reconciliation.
- SQLite transaction/concurrency strategy.
- Booking/schedule completion separation.
- Token lifecycle normalization.

### Issues for later phases

- Profile/settings UI.
- Password reset UI.
- Reports UI.
- External notification delivery.
- Centre timezone configuration.
- Report exports.

### Architecture approval status

**The Flask/SQLite architecture remains approved.**

Implementation should not begin until Phase 0 backup and Phase 1 authentication/centre-isolation design are approved.

### Critical issues

1. No Admin authentication or centre isolation.
2. No exactly-one-active-Admin database constraint.
3. Pending bookings reserve capacity incorrectly.
4. Scheduling, approval, token and queue workflows remain frontend-only.
5. Live/source database mismatch.

### Issues for later phases

- Rescheduling UI.
- Reports UI.
- Profile/settings/password reset.
- External notification delivery.
- Advanced exports.

### Recommended first implementation phase

**Phase 0: backup, Git checkpoint and live/source schema reconciliation.**

Implementation then proceeds to **Phase 1: Admin Authentication and Centre Isolation**.
