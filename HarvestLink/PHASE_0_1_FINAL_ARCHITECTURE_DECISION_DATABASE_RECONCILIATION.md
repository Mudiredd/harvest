# Phase 0.1 — Final Architecture Decision and Database Reconciliation

**Date:** 2026-12-18  
**Scope:** Read-only reconciliation and implementation design only. No code, UI, database records, schema, migrations, or dependencies were changed.

## 1. Executive Result

The V3 plan is the architectural target. It does not exactly match the live SQLite database or application behavior. The most important reconciliations are:

1. Admin authentication and centre isolation do not exist.
2. Admin membership is currently one pair per Admin/centre and has no active/history lifecycle.
3. Pending bookings currently increment `booked_quantity_kg`; this is the confirmed capacity defect.
4. Existing live data has one approved/completed booking and three pending booking rows.
5. `procurement_schedules` is submission assignment data, while `procurement_slot_schedules` is the operational capacity/slot entity.
6. `procurement_demands` and offer tables are separate empty marketplace/demand workflows, not currently connected to slot bookings.
7. `database/schema.sql` does not describe the live operational database.
8. Migration source files are absent even though `schema_migrations` records versions 001–009.
9. The live database has a single historical token and three receipt rows, but no queue rows or rescheduling rows.
10. The procurement update endpoint is partially connected but unsafe for centre isolation, concurrency, receipt allocation and schedule completion.

No implementation phase should start until the decision register is approved.

## 2. V3 to Live SQLite Comparison

### 2.1 Convergent areas

| Area | V3 position | Live evidence | Status |
|---|---|---|---|
| Flask application factory | Approved | `app.py` uses `create_app()` | Verified |
| Farmer blueprint | Approved | `routes/farmer_routes.py` registered at `/farmer` | Verified |
| SQLite | Approved | Live database and `database/database.py` | Verified |
| Session authentication | Approved | Farmer sessions exist; Admin sessions do not | Partially verified |
| CSRF | Approved | Global unsafe-request CSRF check exists | Partially verified |
| Centre/slot relationship | Slot belongs to one centre | Slot has `centre_id` FK | Verified |
| Booking/slot relationship | Booking belongs to one slot | `procurement_bookings.schedule_id` FK | Verified |
| Booking/farmer relationship | Booking belongs to one farmer | `procurement_bookings.farmer_id` FK | Verified |
| Unique token linkage | One token per booking | `booking_id` UNIQUE | Verified |
| Unique queue linkage | One queue row per booking | `booking_id` UNIQUE | Verified |
| Separate receipt history | Receipts stored separately | `procurement_receipts` exists | Verified |
| SQLite constraints | No PostgreSQL row-lock assumptions | SQLite and application source | Verified |

### 2.2 Mismatches and gaps

| Topic | Existing state | V3 requirement | Classification |
|---|---|---|---|
| Admin authentication | Static Admin pages; no login/logout/session | Authenticated Admin session | Not implemented |
| Centre isolation | Most Admin routes are public; update endpoint hardcodes centre 1 | Every route/query derives and enforces centre | Not implemented |
| Exactly one active Admin | Composite membership PK only | Partial unique index for active centre | Not implemented |
| Historical membership | Membership rows have only `role`/`created_at` | Active/effective history retained | Not implemented |
| Pending reservations | Booking POST increments `booked_quantity_kg` | Pending never reserves capacity | Mismatch |
| Approved reservations | No separate approved quantity column | Approval quantity is reserved | Mismatch |
| Slot daily capacity | No approved/daily aggregate protection | Slot and date-wise capacity enforced | Missing |
| Booking approval | Frontend-only | Atomic database approval | Not implemented |
| Token state | One legacy `Verified` status | Active/Used/Cancelled plus verification event | Legacy mismatch |
| Queue | Table empty; Farmer queue derives sequence from bookings | Verified arrival creates queue entry | Not implemented |
| Receipt | Single booking is updated, receipt is allocated to first approved booking | Receipt allocation and statuses are transactional | Partially unsafe |
| Schedule completion | Slot status not synchronized | Separate schedule and booking completion | Not implemented |
| Notifications | Read is not persisted | In-app events and read state | Partially implemented |
| Rescheduling | POST redirects only; Admin uses localStorage | Database-backed review and capacity adjustments | Not implemented |
| Reports | Static/browser fixtures | Centre-scoped SQLite reports | Not implemented |
| Migration source | `schema_migrations` only; versions 001–009 have no source files | Reconstruct and track migrations | Missing |
| Runtime schema | 27 application tables beyond the initial schema | Reconciled migration baseline | Mismatch |

## 3. Admin Authentication and Centre Isolation Design

### 3.1 Admin registration

Recommended implementation:

- Public registration must not accept an arbitrary centre ID or permit self-assignment to an existing centre.
- The Admin registration form must collect:
  - Name
  - Email
  - Password
  - Password confirmation
  - Optional setup/registration token
- A setup-authorized route or a separate super-admin provisioning workflow creates:
  1. `admin_users` record.
  2. Active membership in the selected centre.
  3. Audit record.
- Membership and account creation must be one transaction.
- Passwords must use Werkzeug `generate_password_hash()` with the project-compatible default and must never be stored raw.
- Registration must normalize email, check uniqueness, validate password policy and log the setup actor.
- A normal visitor-facing registration page should remain unavailable until a provisioning policy is approved.

Recommended routes:

- `GET/POST /procurement-center/register`
- `POST /procurement-center/logout`
- `GET/POST /procurement-center/login`
- `GET/POST /procurement-center/reset-password`

Exact route names should be decided during implementation; no existing names should be invented or renamed in this Phase 0.1 report.

### 3.2 Login

Recommended flow:

1. Normalize the email.
2. Re-read the active `admin_users` row.
3. Verify the password hash.
4. Load all active centre memberships.
5. Revoke or reject Admin with no active membership.
6. Create a regenerated session and store:
   - `admin_id`
   - `admin_name`
   - `active_centre_id`
   - optional `allowed_centre_ids`
7. Rotate the CSRF token.

Session membership must be revalidated against SQLite for sensitive operations. A stale session must not retain access after membership deactivation.

### 3.3 Logout

- Clear the whole session.
- Regenerate or invalidate the CSRF token.
- Preserve audit history.
- Redirect to Admin login.
- Do not delete membership or account records.

### 3.4 Membership lifecycle

Recommended membership columns:

- `active INTEGER NOT NULL DEFAULT 1`
- `effective_from TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `effective_to TEXT NULL`
- retain `role`
- retain `created_at`

Recommended constraint:

```sql
CREATE UNIQUE INDEX ux_admin_centre_memberships_active_centre
ON admin_centre_memberships (centre_id)
WHERE active = 1;
```

Recommended historical assignment behavior:

- Deactivation sets `active = 0` and `effective_to = CURRENT_TIMESTAMP`.
- It does not delete the row.
- Reassignment creates a new membership row or reactivates the same row according to an approved policy.
- A centre cannot have two active memberships.
- The data model may allow one Admin to manage multiple centres unless explicitly forbidden; do not add `UNIQUE(admin_id)`.

### 3.5 Centre isolation

Recommended session resolution:

- Do not trust a request `centre_id` for identity or authorization.
- Resolve `active_centre_id` from the authenticated session.
- Verify it against active `admin_centre_memberships` in the transaction or request setup.
- For an Admin with multiple centres, require an explicit centre-selection state and verify the new selection belongs to active memberships.
- Every operational query must include `centre_id` in joins or SQL predicates.

Examples of required checks:

- Slot: `slot.centre_id = authenticated_centre_id`
- Submission/booking: derive centre through `procurement_bookings.schedule_id -> procurement_slot_schedules.centre_id`
- Queue: derive centre through booking/slot and compare both queue `centre_id` and slot `centre_id`
- Receipt: derive centre through booking/slot before writing
- Reschedule: derive centre through current and proposed slot
- Token: derive centre through booking/slot
- Reports: filter every base table through centre-scoped joins

Recommended decorators:

- `@admin_login_required`
- `@admin_centre_required`
- `@admin_permission_required(...)` only if a role model is approved

The service layer must repeat authorization checks; route-only filtering is insufficient for direct service calls or future APIs.

### 3.6 CSRF and session controls

- Existing global CSRF protection should remain.
- Session should be invalidated after password reset or membership removal.
- Login should regenerate session ID.
- Cookies must remain HTTP-only and SameSite; secure cookies must be deployment-configurable.
- `X-CSRF-Token` or hidden form fields must be required on unsafe Admin requests.
- Admin ID and centre ID must never be accepted from hidden fields as authoritative values.

## 4. Booking and Schedule Relationship Reconciliation

### 4.1 Existing parent-child model

Verified live relationships:

```text
procurement_centres
  └── procurement_slot_schedules
       └── procurement_bookings
            ├── digital_tokens
            ├── procurement_receipts
            ├── queue_entries
            ├── booking_status_history
            └── booking_reschedule_requests

farmer
  └── submissions
       └── procurement_bookings

submissions
  └── procurement_schedules
       └── procurement_centres
```

Detailed interpretation:

- `procurement_slot_schedules` is the operational schedule/slot row:
  - one centre
  - one crop
  - one procurement date
  - capacity
  - approved reservation counter candidate
  - received quantity
  - publish/status fields
- `procurement_bookings.schedule_id` points to `procurement_slot_schedules.id`.
- `submissions` contains farmer crop quantity and preferences.
- `procurement_bookings.submission_id` is the link to submitted crop capacity.
- `procurement_schedules` is a submission assignment row with `submission_id`, `centre_id`, assigned date/time and assigning Admin.
- `procurement_demands` is a separate procurement-demand/offer workflow. It is empty and is not currently connected by slot/demand in live records; `demand_id` on the two live slots is null.
- `procurement_centre_memberships` does not exist; use `admin_centre_memberships` for Admin-centre access.

Recommendation: preserve the two assignment concepts for now:

- Treat `procurement_slot_schedules` as the booking and capacity source of truth.
- Preserve `procurement_schedules` as historical/admin assignment data, but do not use it for live capacity without an explicit join rule.
- Do not merge or delete the tables in Phase 0/1.
- Require future migration to document an explicit relationship between submission assignments and slot schedules if demand/offer or assigned schedules are introduced.

### 4.2 Live record impact

Current live data:

- 3 centres.
- 3 Admin-centre mappings, one mapping per centre.
- 2 slot schedules for Centre A on 2026-12-18:
  - Slot 1: capacity 3200 kg, current booked 6 kg, received 6 kg.
  - Slot 2: capacity 3400 kg, current booked 2700 kg, received 0 kg.
- 4 procurement bookings:
  - one Approved and Completed, 6 kg
  - three Pending, 2300 kg, 200 kg and 200 kg
- One historical `Verified` token belongs to the approved booking.
- 3 receipts exist and sum to the 6 kg received for that approved booking.
- `queue_entries` is empty.
- `booking_reschedule_requests` is empty.
- `procurement_demands` is empty.

The slot 2 booked total of 2700 kg is entirely inconsistent with a pending-only reservation policy. It must be recalculated from approved rows, not trusted in place.

### 4.3 Capacity model

Internal quantity unit:

- Store approved/requested/received/capacity quantities in kilograms.
- Use `1 quintal = 100 kg` only for conversion at UI/boundary layers.
- Store the source submission quantity and unit, but do not infer operational quantity from UI text at each route.

Recommended values:

```text
slot_required_capacity_kg
slot_approved_reserved_kg
slot_received_kg
slot_remaining_capacity_kg
slot_remaining_required_kg

submission_requested_kg
submission_approved_reserved_kg
submission_received_kg
submission_remaining_kg

daily_approved_reserved_kg
approved_booking_quantity_kg
requested_booking_quantity_kg
received_booking_quantity_kg
```

Slot remaining capacity:

```text
capacity_kg - SUM(approved quantity_kg for all approved bookings on that slot)
```

Date-wise remaining capacity:

```text
sum of slot/daily limits - SUM(approved quantity_kg for centre/date)
```

The exact date-wise capacity rule depends on whether each crop/slot shares a centre-wide date capacity or separate per-crop limits. V3 requires date-wise capacity but the live schema has no dedicated centre/date daily-capacity table. The recommendation is to add a normalized date-capacity table or explicitly document that each slot is the daily capacity source. Approval is unresolved until the owner decides.

Booking approval:

- Requested quantity remains `quantity_kg`.
- Approval must store the approved quantity separately.
- A partial approval stores `approved_quantity_kg < quantity_kg`.
- Pending, rejected and cancelled quantities do not reserve capacity.
- Approved quantity must not exceed requested quantity.
- Approved quantity must not exceed remaining slot capacity.
- Approved quantity must not exceed remaining centre/date capacity.
- Rejection leaves no reservation.
- Partial approval reserves only the approved amount.

### 4.4 Safe correction of `booked_quantity_kg`

Recommended meaning:

- `booked_quantity_kg` becomes the sum of approved booking quantities for the slot.
- It must never be incremented for pending bookings.
- It must increase only after approval commits.
- It must decrease only after an approved cancellation/rescheduling release commits.
- It must remain separate from `received_quantity_kg`.

Correction migration steps:

1. Create backup and copied test database.
2. Start `BEGIN IMMEDIATE` during the recalculation transaction.
3. Set every slot `booked_quantity_kg = 0` only in the copied/live approved recalculation transaction.
4. Aggregate live bookings by `schedule_id` where status is Approved or an approved legacy status.
5. Set approved totals per slot.
6. Verify `SUM(booked_quantity_kg) <= capacity_kg` for every slot.
7. Recalculate submission `booked_quantity_kg` using an approved policy:
   - Recommended: sum of approved quantities across active/approved bookings.
   - Alternative: preserve pending and approved separately, with no mixed interpretation.
8. Verify pending submissions remain visible and editable according to no-approved-booking rules.
9. Update submission status only with a documented transition map.
10. Run foreign-key and integrity checks.
11. Back up live database again before applying.
12. Apply only after explicit approval and on a copied database first.

For live data, the expected recalculation is:

- Slot 1: booked = 6 kg.
- Slot 2: booked = 0 kg because all 2700 kg of current pending requests are not approved.
- Submission 6: 6 kg remains approved reservation.
- Submissions 7, 13 and 18: pending rows contribute zero to approved reservation.

### 4.5 Submission reserved quantity

`submissions.booked_quantity_kg` should not be a pending reservation. Recommended meaning:

- Approved or active booking quantity linked to the submission.
- It does not include pending or rejected quantity.
- Edit/delete should remain blocked once any approved booking or live procurement exists.
- Pending-only submissions may continue to be cancelled/re-edited according to product policy.

The migration should preserve the raw submission quantity and status columns until a separate approved transition is implemented.

## 5. SQLite Transaction Strategy

### 5.1 Connection configuration

Recommended database connection setup:

- Enable `PRAGMA foreign_keys = ON` on every connection.
- Set `PRAGMA busy_timeout = 5000` or 30000, depending on operation.
- Use SQLite connections scoped to Flask request/application context.
- Use `conn.execute("BEGIN IMMEDIATE")` for all capacity-changing operations.
- Use a transaction helper that commits or rolls back exactly once.
- Map `SQLITE_BUSY` and busy-snapshot conflicts to HTTP 409/retry guidance.

Do not use PostgreSQL `SELECT FOR UPDATE`.

### 5.2 Booking approval

```text
BEGIN IMMEDIATE
1. Re-read booking with submission and slot.
2. Verify booking belongs to authenticated centre.
3. Verify booking is Pending.
4. Validate approved_quantity.
5. Calculate remaining slot and date capacity after locks begin.
6. Conditional update booking to Approved if Pending.
7. Update slot booked_quantity_kg using an approved-total or delta condition.
8. Update submission booked_quantity_kg.
9. Insert digital token.
10. Insert booking status history.
11. Insert notification and audit records.
COMMIT
```

If any rowcount or validation fails, rollback and no token or notification is committed.

### 5.3 Partial approval

- Store both `quantity_kg` and `approved_quantity_kg`.
- Add or retain an approval status/history.
- Conditional slot update must use `booked_quantity_kg + approved_delta` and a capacity check.
- Rejected or partially rejected quantities must never reserve capacity.

### 5.4 Booking cancellation or rejection

- Re-read current state inside `BEGIN IMMEDIATE`.
- Reject duplicate state changes.
- Pending rejection/cancellation: no approved delta release.
- Approved before procurement: release approved quantity, cancel token and update statuses.
- In Progress/Completed: block normal cancellation unless an explicit exception policy is approved.
- Preserve receipts and status history.

### 5.5 Receipt recording

```text
BEGIN IMMEDIATE
1. Re-read slot and booking ownership.
2. Validate centre and Admin membership.
3. Re-read cumulative received values.
4. Verify idempotency key or receipt request identifier.
5. Insert receipt.
6. Update booking cumulative received quantity conditionally.
7. Update slot cumulative received quantity conditionally.
8. Evaluate booking and schedule targets separately.
9. Update booking/schedule/queue statuses in the same transaction.
10. Insert status histories, audit and notification records.
COMMIT
```

An overreceipt must not silently be accepted. It requires an explicit approved policy and audit.

### 5.6 Queue verification

- Verify token is `Active` and belongs to booking/farmer/centre.
- Verify `verified_at IS NULL` before first verification.
- Start `BEGIN IMMEDIATE`.
- Insert queue entry through `UNIQUE(booking_id)`.
- Assign stable sequence/current position.
- Update the token verification event and queue history.
- A token remains separate from queue state.

### 5.7 Concurrent test design

Required tests:

- Two approvals against the same slot leave the reservation total exactly at capacity.
- Two approvals against overlapping centre/date capacity leave total at date limit.
- One approval and one cancellation do not lose or double-apply capacity.
- Two receipt submissions do not over-record unless overreceipt policy permits.
- Two queue verifications create only one queue entry.
- Two token-generation calls produce one token or retry without a duplicate.
- A stale booking status causes conditional-update rowcount zero and HTTP conflict.
- Busy-lock tests hold an immediate transaction and verify timeout/retry behavior.

## 6. Migration and Schema Baseline Strategy

### 6.1 Required baseline

Before any migration execution:

1. Preserve timestamped backup(s).
2. Copy live database to a migration-test database.
3. Inventory runtime migration 001–009.
4. Reconstruct source migration files or create a baseline migration that declares the live schema.
5. Do not execute `database/schema.sql` as an incremental migration.
6. Mark approved migration versions consistently in `schema_migrations`.
7. Add rollback instructions for each migration.

Recommended migration baseline convention:

- `001`–`009`: historical baseline already applied in live database.
- Recreated source files should not be inserted as duplicate migrations unless they become a clean baseline declaration.
- New migrations begin at `010` and later only after approved baseline reconciliation.

### 6.2 Legacy tables

Preserve initially:

- `bookings`
- `procurement_schedules`
- `procurement_demands`
- `farmer_demand_offers`
- `offer_receipts`
- `offer_status_history`
- `demand_status_history`
- `demand_change_history`
- `procurement_status_history`
- `submissions.status`
- booking overlapping status fields

Do not merge or delete legacy/demand concepts until separate data ownership is approved and usage is verified.

### 6.3 Missing and recommended constraints

Before implementation, migration review should add:

- Membership `active`, `effective_from`, `effective_to` and partial unique index.
- `approved_quantity_kg` on `procurement_bookings`.
- Check `0 <= approved_quantity_kg <= quantity_kg`.
- Check `received_quantity_kg >= 0` and approved/received semantics documented.
- `procurement_bookings.queue_sequence` positive and operational only after approval if needed.
- Missing/normalized booking status constraints and transition audit.
- A centre/date capacity table or an explicit documented daily capacity formula.
- Receipt idempotency key/unique request key.
- Queue status and position recalculation indexes.
- Indexes for centre/date/booking/receipt and notification queries.
- Foreign keys for notification booking/demand/offer fields if those relationships are adopted.
- A safer relationship from `procurement_receipts` to slot or schedule in addition to booking, if direct reporting requires it.

Specific missing index candidates:

- `(schedule_id, booking_request_status, quantity_kg)`
- `(centre_id, procurement_date, status, publish_status)` already substantially covered
- `(booking_id, received_at)` already exists
- `(centre_id, schedule_id, queue_status, current_position)`
- `(farmer_id, is_read, created_at)`
- `(centre_id, active)` on membership

No index should be declared required until its query plan and data volume justify it.

### 6.4 Recalculation migration

The first approved data correction should be a separate migration/recalculation step:

- Add `approved_quantity_kg` without breaking existing approved rows.
- Backfill Approved booking approved quantity from `quantity_kg` for existing status `Approved` and approved legacy statuses.
- Keep Pending/Rejected/Cancelled quantities at approved quantity `0`.
- Recalculate slot `booked_quantity_kg` from approved quantities only.
- Recalculate submission `booked_quantity_kg` only for approved quantities.
- Normalize token `Verified` legacy status plus verification timestamp.
- Preserve original status values in a legacy snapshot or history if rollback is needed.

### 6.5 Rollback and backup

Every migration must provide:

- Pre-migration backup.
- Copy database test execution.
- Foreign-key and integrity verification.
- Row-count and aggregate comparison.
- Down/rollback SQL or a restoration runbook.
- Do not rely on SQLite `DROP COLUMN` for broad compatibility; use table rebuild only if necessary and tested.
- Restore from backup if integrity or reconciliation fails.

## 7. Final Decision Register

| Decision | Existing State | Recommended Design | Database Impact | Approval Required |
|---|---|---|---|---|
| Flask/SQLite architecture | Flask + SQLite | Retain | None | Already approved V3 |
| Session-based authentication | Farmer sessions only | Retain; add Admin sessions | No schema required initially | Already approved V3 |
| CSRF | Existing global check | Retain and include all Admin unsafe actions | None | Already approved V3 |
| Password hashing | Farmer uses Werkzeug | Use Werkzeug for Admin | `admin_users.password_hash` | Already approved V3 |
| Admin registration | Static preview | Provisioning/setup-authorized only; no public centre claiming | Add audit/membership transaction | New recommendation |
| Exactly one active Admin/centre | Membership table lacks active/history | Partial unique index on active centre | Add active/effective columns and index | Already recommended V3 |
| Admin may manage multiple centres | No rule established | Permit unless explicitly forbidden | No uniqueness on admin | Recommended; unresolved policy |
| Active centre session | No Admin session | Session stores Admin ID and active centre; membership revalidated | Membership reads | Already approved V3 |
| Route centre authorization | Public/hardcoded centre | Every route/service filters and verifies centre | Query predicates/joins | Already approved V3 |
| Booking capacity | Pending increments booked quantity | Approved-only reservation | Recalculate slots/submissions | Already approved V3 |
| Approved quantity | Only `quantity_kg` | Add `approved_quantity_kg` | New column and check | New recommendation; required by V3 |
| Partial approval | No live support | Requested and approved quantities separate | Booking state and audit | Already approved V3 |
| Daily capacity | No dedicated table | Decide slot-only aggregate or add date capacity table | Possible new table | Unresolved question |
| Slot/demand relationship | Slots have nullable demand_id; demand rows empty | Preserve for separate future demand/offer workflow | No merge | New recommendation |
| `procurement_schedules` | Submission assignment | Preserve but not capacity source until relationship approved | No immediate change | Unresolved question |
| `procurement_slot_schedules` | Operational slot | Capacity and booking source of truth | Recalculation only | New recommendation |
| Pending cancellation | Not implemented | Atomic Pending cancellation, no release | State/audit | V3-aligned |
| Approved cancellation | Not implemented | Release approved unreceived remainder, preserve receipt history | Capacity update/audit | V3-aligned |
| Token generation | Frontend preview; one legacy row | Generate transactionally after approval | Unique linkage retained | Already approved V3 |
| Token status | Legacy `Verified` | `Active`, `Used`, `Cancelled`; verification timestamp/event separate | Normalize existing status | Already recommended V3 |
| Token queue behavior | Separate table empty | Token alone never creates queue row | Queue constraint | Already approved V3 |
| Queue | Frontend localStorage | Verified arrival creates SQLite queue entry | Live table ready | Already approved V3 |
| Queue ordering | No live workflow | Stable sequence plus current position; FIFO default/manual reorder | Queue action history | Already approved V3 |
| Receipt | Single booking update/partial allocation | Transactional receipt allocation by booking/schedule policy | Idempotency key/index | Already approved V3 |
| Booking completion | Booking marked complete from cumulative approved total | Actual >= approved quantity | Existing received fields; status audit | Already approved V3 |
| Schedule completion | Slot status never updated | Actual >= required slot quantity | Slot status/update | Already approved V3 |
| Overreceipt | Not controlled | Block by default; require explicit override and audit | Exception field/receipt policy | Already approved V3 |
| Rescheduling | Frontend-only | DB request/review and atomic capacity reassignment | Existing table usable | Already approved V3 |
| Notification read | No persistence | Update is_read with owner/admin scope | Existing table usable | Already approved V3 |
| Notification targets | Loose admin/demand/offer fields | Add FKs only after target model approval | Schema extension | Unresolved/new recommendation |
| Reports | Fixtures | Centre-scoped SQLite queries | Read-only/service work | Already approved V3 |
| Migration source | Missing | Recover baseline and create versioned migrations from 010 | `schema_migrations` | New recommendation |
| Date/time | Browser/Python/DB mixed | ISO procurement date; documented timezone/UTC timestamps | Centre timezone field unresolved | Already approved V3 |
| LocalStorage | Used extensively in Admin preview | UI state only; replace operational state with SQLite | No DB table needed | Already approved V3 |

## 8. Implementation Blueprint

### Phase 1 — Reconciliation baseline and migration safety

Files involved:

- `database/database.py`
- `database/schema.sql`
- new migration source files
- `instance/` backup procedures
- Tests

Routes involved:

- None initially; read-only migration verification only

Services involved:

- No business services yet

Tables involved:

- All live operational tables

Dependencies:

- Approved Phase 0.1 decision register
- Restored copied database

Tests:

- Backup restore
- Foreign-key integrity
- Migration inventory
- Row-count baseline
- Aggregate baseline
- Rollback restore

Risks:

- Running against live data
- Conflating migration ledger with source history
- Recalculation without approved policy

### Phase 2 — Admin authentication and centre isolation

Files involved:

- `app.py`
- new `routes/admin_auth_routes.py`
- new `routes/procurement_center_routes.py` or an approved Admin route module
- `services/auth_service.py`
- `services/centre_authorization_service.py`
- Admin auth/profile templates
- `config.py`

Routes involved:

- Existing Admin login/register/reset/profile/dashboard routes
- Logout and membership-dependent routes
- Procurement update route must become centre-aware

Tables involved:

- `admin_users`
- `admin_centre_memberships`
- `procurement_centres`
- `admin_password_reset_tokens`
- `admin_activity_audit`

Database impact:

- Add membership active/history fields
- Add partial unique index
- Reconciled migration/source files

Tests:

- Valid/invalid login
- Session expiration
- Logout
- No active membership
- Cross-centre direct URL
- Modified centre ID
- Duplicate centre assignment
- Membership deactivation/historical preservation

Risks:

- Stale session centre
- Public procurement update route
- Self-claim registration
- Password reset abuse

### Phase 3 — Capacity correction and date calculations

Files involved:

- `routes/farmer_routes.py`
- `services/calculation_service.py`
- `services/capacity_service.py`
- `services/date_time_service.py`
- migration/recalculation script

Tables involved:

- `procurement_slot_schedules`
- `procurement_bookings`
- `submissions`
- optional centre/date capacity table

Tests:

- Pending creates no reservation
- Slot availability
- Date capacity
- Partial approval
- Live data recalculation on copy
- Submission edit/delete behavior

Risks:

- Existing pending quantities appear as booked
- Data reconciliation disagreement
- Double-counting status fields

### Phase 4 — Schedule publishing

Files involved:

- Procurement schedule routes
- `schedule_service.py`
- schedule template and JS

Tables involved:

- `procurement_slot_schedules`
- `procurement_schedules`
- `procurement_demands` if demand workflow is approved
- schedule history tables

Tests:

- Draft/publish
- Capacity edit reduction blocked
- Date/crop rules
- Cancel/delete protection
- Centre isolation

Risks:

- Unclear slot/demand/assignment ownership
- Approved booking invalidation

### Phase 5 — Booking approval/rejection/cancellation

Files involved:

- `routes/farmer_routes.py`
- Admin booking routes
- `booking_service.py`
- `notification_service.py`
- `audit_service.py`

Tables involved:

- `procurement_bookings`
- `procurement_slot_schedules`
- `submissions`
- `booking_status_history`
- `notifications`
- `admin_activity_audit`

Tests:

- Partial/full approval
- Rejection
- Cancellation
- Concurrent approval
- Conditional capacity update
- Rollback/HTTP conflict

Risks:

- Approved and pending quantities are mixed
- Status strings are inconsistent
- Missing approved quantity column

### Phase 6 — Token generation and notifications

Files involved:

- Token routes/template/JS
- `token_service.py`
- `notification_service.py`

Tables involved:

- `digital_tokens`
- `procurement_bookings`
- `notifications`
- `booking_status_history`

Tests:

- One token per approved booking
- Duplicate approval or generation
- Used/cancelled rejection
- Legacy Verified normalization
- Token not entering queue automatically

Risks:

- Legacy status interpretation
- Approval and token non-atomic commits

### Phase 7 — Queue management

Files involved:

- Queue routes/template/JS
- `queue_service.py`

Tables involved:

- `queue_entries`
- `queue_action_history`
- `digital_tokens`
- `procurement_bookings`

Tests:

- FIFO
- Manual reorder
- Duplicate verification
- Missed/return/cancel/completion
- Stable/current position consistency

Risks:

- Queue sequence currently stored on bookings without queue rows
- Reordering races

### Phase 8 — Procurement, receipts and completion

Files involved:

- Update Procurement route/template/JS
- `procurement_service.py`
- `calculation_service.py`
- `queue_service.py`

Tables involved:

- `procurement_receipts`
- `procurement_slot_schedules`
- `procurement_bookings`
- `queue_entries`
- `digital_tokens`

Tests:

- Cumulative receipt
- Duplicate receipt protection
- Overreceipt policy
- Concurrent receipt update
- Booking vs schedule completion
- Centre and Admin isolation

Risks:

- First-approved-booking allocation bug
- Schedule completion vs booking completion confusion
- No idempotency key

### Phase 9 — Rescheduling, dashboard and reports

Files involved:

- Reschedule routes/templates/JS
- `reschedule_service.py`
- `report_service.py`
- dashboard/report templates

Tables involved:

- `booking_reschedule_requests`
- `procurement_bookings`
- `procurement_slot_schedules`
- all operational tables for reports

Tests:

- Rejection/no capacity change
- Approval moves capacity atomically
- Receipts are preserved
- Dashboard/report parity
- Centre isolation
- Date/time consistency

Risks:

- Capacity reassignment before target slot validation
- Existing receipts or partial fulfilment
- Hardcoded dashboard dates/statistics

### Phase 10 — Profile, password reset and stabilization

Files involved:

- Admin profile/reset routes/templates/JS
- `auth_service.py`
- tests and README/config docs

Tables involved:

- `admin_users`
- `admin_password_reset_tokens`
- `admin_centre_memberships`
- `admin_activity_audit`

Tests:

- Reset token expiry/use
- Session invalidation
- Profile update authorization
- Password hashing
- Full workflow browser tests

## 9. Unresolved Questions Requiring Approval

1. Is an Admin allowed to manage more than one centre?
2. What authoritative process provisions the first Admin and new centres?
3. What is the date-wise centre capacity source?
4. Is each slot a separate date/crop limit or does the centre-wide date require a new table?
5. What is the approved meaning of `submissions.booked_quantity_kg`?
6. Should pending submissions remain editable while pending bookings exist?
7. How should a partial approval affect remaining submission quantity and edit/delete behavior?
8. What receipt allocation policy applies when several approved bookings share a slot?
9. Does “schedule completed” use `capacity_kg` or required quantity from `procurement_demands`/`procurement_schedules`?
10. How should overreceipt be handled: block, explicit confirmation, or audited acceptance?
11. Is legacy token `Verified` verified arrival or only historical display state?
12. What is the exact Admin role model if not just `centre_admin`?
13. What centre timezone and timestamp format should be used operationally?
14. Can `procurement_schedules` remain historical assignment data alongside slot schedules?
15. Are `procurement_demands` and farmer offer tables in scope or deferred legacy workflows?
16. Are notification database targets to demand/offer/booking to remain loose or receive foreign keys?

## 10. Phase 0.1 Completion Criteria

Phase 0.1 is complete when this register and implementation blueprint are reviewed and approved. It stops at reconciliation and design only.

No source code was modified.

No database records were modified.

No migrations were executed.

No UI or route behavior was changed.

No files were renamed or moved.

No dependencies were added.

Implementation remains stopped pending explicit approval of the unresolved decisions.