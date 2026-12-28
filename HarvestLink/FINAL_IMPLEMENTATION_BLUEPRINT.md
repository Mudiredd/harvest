# Final Implementation Blueprint

**Date:** 2026-12-18
**Scope:** Planning only. This report defines implementation readiness and sequencing. It does not authorize or execute implementation.

## 1. Executive Summary

HarvestLink is a Flask application with a request-scoped SQLite connection, a Farmer blueprint, app-level Procurement Centre routes, Jinja templates, static CSS/JavaScript assets and a live operational SQLite database materially richer than `database/schema.sql`.

The approved target architecture is:

- Flask application factory and existing Farmer blueprint.
- SQLite as the sole operational database.
- Session authentication and CSRF protection.
- Centralized route → service → transaction → database access.
- Approved-only procurement capacity reservations.
- `procurement_slot_schedules` as the operational slot/capacity source.
- Separate booking fulfilment and schedule completion.
- Token verification as an arrival event; queue entry remains separate.
- Hybrid FIFO queue with Admin manual reordering.
- Centre-scoped Admin authorization on every operational route.
- In-app notifications and audit history.
- No PostgreSQL locking constructs.

Implementation must follow the approved business rules in this report. Only the genuine technical choices listed in Section 22 remain for implementation planning; they do not reopen approved business decisions.

## 2. 18 Approved Architecture Decisions Applied

1. Use Flask application factory and preserve existing UI structure.
2. Use SQLite and session-based authentication with CSRF.
3. Keep browser storage as preview state only; operational state uses SQLite.
4. Make Admin centre isolation mandatory before operational Admin work.
5. Enforce exactly one active Admin per procurement centre and exactly one centre per Admin; preserve historical memberships.
6. Use `BEGIN IMMEDIATE`, busy timeout, conditional updates and rollback for SQLite writes.
7. Keep pending bookings outside approved capacity.
8. Support partial approval; preserve requested quantity, store approved quantity separately, and leave the unapproved balance unreserved for a separate booking request subject to capacity.
9. Enforce both per-slot capacity and one canonical crop-wise daily capacity per centre/date/crop, shared across slots.
10. Generate one token only after approval and token/booking commit together.
11. Treat token verification as a timestamp/actor arrival event, not automatic queue entry.
12. Preserve Hybrid Queue: FIFO default, Admin manual reorder, queue entry only after token verification.
13. Track actual received kilograms separately from approved kilograms.
14. Complete a booking separately from completing a schedule.
15. Record receipts as cumulative procurement events in one transaction after Admin explicitly selects one farmer booking; never auto-allocate them.
16. Implement in-app notifications and persistent read state.
17. Centralize quantities, dates, status transitions and business calculations in services.
18. Migrate live SQLite through copied-database testing, backup, rollback and explicit approval.

The approved business rules also require system-owner provisioning of the first Admin and new centres; public Admin self-registration and centre claiming remain disabled; separate booking and schedule completion targets; overreceipt blocked by default with an authorized, reasoned, audited override only; preservation of legacy `Verified` token values and verification history; Asia/Kolkata procurement display dates/times with UTC storage timestamps; deferred marketplace demand/offers kept outside normal booking/capacity calculations; and preservation of the distinction between `procurement_schedules` (historical submission assignment) and `procurement_slot_schedules` (operational capacity/slot source).

Provisioning is owner-only: the system owner creates the initial Admin and every new centre. Public Admin registration and centre claiming are disabled, not pending approval.

Preserve every existing database record and the applied migration ledger/history. Any approved recalculation may correct derived aggregate counters but must not delete booking, submission, receipt, token, membership, notification, status-history, audit, or migration-history rows. Preserve the existing `procurement_schedules` assignment history and do not repurpose it as the slot capacity source.

### 2.1 Decision coverage cross-check

| # | Approved decision | Blueprint coverage |
|---:|---|---|
| 1 | Flask application factory; preserve existing UI | Sections 1, 3, 7, 18 |
| 2 | SQLite, session authentication and CSRF | Sections 1, 6, 16, 17 |
| 3 | Browser storage is preview-only; operational state in SQLite | Sections 1, 7, 15, 18 |
| 4 | Enforce Admin centre isolation before operational work | Sections 1, 6, 17 |
| 5 | Exactly one active Admin per centre; one centre per Admin; preserve membership history | Sections 2, 5.2 M010, 6 |
| 6 | SQLite `BEGIN IMMEDIATE`, busy timeout, conditional updates and rollback | Sections 2, 5, 16 |
| 7 | Pending bookings do not reserve capacity | Sections 2, 8, 9 |
| 8 | Partial approval reserves only approved quantity and preserves the request | Sections 2, 5.2 M011, 9 |
| 9 | Enforce slot plus shared crop-wise daily capacity | Sections 5.2 M013, 8, 16 |
| 10 | Generate one token only after approval, transactionally | Sections 2, 10 |
| 11 | Token verification records arrival and does not create queue entry | Sections 2, 10, 11 |
| 12 | Hybrid FIFO queue with Admin reorder; verified arrival required | Sections 2, 11 |
| 13 | Track actual received quantity separately from approved quantity | Sections 2, 12 |
| 14 | Booking and schedule completion use distinct targets | Sections 2, 12 |
| 15 | Receipt events are cumulative, transactional and explicitly assigned to a booking | Sections 2, 12, 16 |
| 16 | In-app notifications with persistent read state | Sections 2, 14 |
| 17 | Centralize business calculations and transitions in services | Sections 2, 7, 16 |
| 18 | Preserve/migrate live SQLite safely via copy, backup, rollback and explicit approval | Sections 2, 5, 19, 23 |

## 3. Current Repository Architecture

### 3.1 Runtime layout

```text
app.py
config.py
database/
  database.py
  schema.sql
routes/
  farmer_routes.py
services/
  auth_service.py
migrations/             # currently absent
instance/               # live DB and backups
templates/farmer/
templates/procurement_center/
static/css/
static/js/
static/assets/
static/procurement_center/
reference/HarvestLink_Asset_Library/
```

### 3.2 Application behavior

- `app.create_app()` configures templates, static assets, instance-relative configuration, SQLite initialization and the Farmer blueprint.
- Unsafe methods are protected by a global CSRF check except during testing.
- `init_db()` executes `database/schema.sql` on startup.
- The live operational Admin routes are app-level functions in `app.py`; no active Admin blueprint is currently registered.
- `database/database.py` returns a request-scoped connection and enables `PRAGMA foreign_keys = ON`.
- Farmer registration/login/profile/crop/booking/schedule/token/notification routes contain some direct SQLite operations.
- Direct SQL is spread across `app.py` and `routes/farmer_routes.py` rather than a complete service layer.

### 3.3 Live database baseline

At inspection:

- 27 non-internal tables.
- SQLite integrity check: `ok`.
- Foreign-key check: no violations.
- Journal mode: `delete`.
- Busy timeout: 5000 ms.
- Migration ledger: versions 001–009.
- Active database: `instance/harvestlink.sqlite3`.
- Existing Phase 0 backup: `instance/harvestlink.phase0-20261218T143756700130.sqlite3.bak`.

## 4. Live Schema and `schema.sql` Differences

`database/schema.sql` creates only:

- `farmers`
- legacy `bookings`
- two booking indexes

The live database instead has migration-created operational tables and evolved columns. It must not be treated as source truth for migrations.

### 4.1 Live table inventory and row counts

| Table | Rows | Role |
|---|---:|---|
| `admin_activity_audit` | 4 | Admin audit events |
| `admin_centre_memberships` | 3 | One-centre membership rows |
| `admin_password_reset_tokens` | 1 | Admin reset-token lifecycle |
| `admin_users` | 3 | Admin accounts |
| `booking_reschedule_requests` | 0 | Reschedule requests |
| `booking_status_history` | 2 | Booking status transitions |
| `bookings` | 0 | Legacy booking table |
| `demand_change_history` | 0 | Demand edit history |
| `demand_status_history` | 0 | Demand status history |
| `digital_tokens` | 1 | Existing token |
| `farmer_demand_offers` | 0 | Marketplace demand offers |
| `farmers` | 3 | Farmer accounts |
| `notifications` | 6 | Existing in-app notifications |
| `offer_receipts` | 0 | Offer receipts |
| `offer_status_history` | 0 | Offer status history |
| `procurement_bookings` | 4 | Farmer booking requests |
| `procurement_centres` | 3 | Active centres |
| `procurement_demands` | 0 | Demand workflow |
| `procurement_receipts` | 3 | Procurement receipts |
| `procurement_schedule_history` | 1 | Schedule history |
| `procurement_schedules` | 1 | Submission assignment record |
| `procurement_slot_schedules` | 2 | Operational capacity slots |
| `procurement_status_history` | 4 | Submission status history |
| `queue_action_history` | 0 | Queue action history |
| `queue_entries` | 0 | Queue entries |
| `schema_migrations` | 9 | Applied migration ledger |
| `submissions` | 5 | Crop submissions |

### 4.2 Relationship model

```text
procurement_centres
  ├── admin_centre_memberships -> admin_users
  ├── procurement_slot_schedules
  └── procurement_schedules

farmers
  ├── submissions
  │    ├── procurement_bookings
  │    └── procurement_schedules
  └── procurement_bookings

procurement_slot_schedules
  └── procurement_bookings
       ├── digital_tokens
       ├── procurement_receipts
       ├── queue_entries
       ├── booking_status_history
       └── booking_reschedule_requests
```

Important relationship facts:

- `procurement_slot_schedules.centre_id` is the only direct live centre link to active booking slots.
- `procurement_bookings.schedule_id` references the slot schedule.
- `procurement_bookings.submission_id` references a farmer crop submission.
- `procurement_schedules.submission_id` represents submission assignment and is not the active capacity slot parent.
- `procurement_receipts.booking_id` reaches the slot only by joining the booking.
- `procurement_demands.demand_id` on live slots is null; the demand/offer workflow is separate and deferred.
- `queue_entries` has no live rows.

### 4.3 Critical live columns

`admin_users`:

- `id INTEGER PRIMARY KEY`
- `email TEXT NOT NULL UNIQUE`
- `name TEXT NOT NULL`
- `password_hash TEXT NOT NULL`
- `active INTEGER NOT NULL DEFAULT 1`
- `created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`

`admin_centre_memberships`:

- Composite primary key `(admin_id, centre_id)`.
- `role TEXT NOT NULL DEFAULT 'centre_admin'`.
- `created_at TEXT NOT NULL`.
- No active/effective/history columns.

`procurement_slot_schedules`:

- `id`, `public_ref`, `centre_id`, crop/date/time fields.
- `capacity_kg`, `booked_quantity_kg`, `received_quantity_kg`.
- `status`, `publish_status`, `booking_deadline`, `instructions`.
- `created_by_admin_id`, `demand_id`, `queue_policy`.
- Constraint: `booked_quantity_kg <= capacity_kg`.

`procurement_bookings`:

- Requested quantity: `quantity_kg`.
- No approved quantity column.
- `received_quantity_kg` exists.
- `booking_request_status`, `status`, `procurement_status` overlap.
- `approved_by_admin_id`, `approved_at`, `rejection_reason` exist.
- Legacy database constraint: `UNIQUE(submission_id, schedule_id)` is currently present. It is not part of the target schema and must be replaced during the approved booking-request identity migration. Retain unique `public_ref`.

`submissions`:

- Farmer submission quantity and unit.
- `booked_quantity_kg` currently mixed with pending reservations.
- `submission_status` and legacy `status` overlap.

`digital_tokens`:

- Unique `booking_id` and `token_number`.
- `token_status` default `Active`.
- `verified_at` and `verified_by_admin_id`.
- Existing value is legacy `Verified`.

`queue_entries`:

- Unique `booking_id`.
- `stable_sequence`, `current_position`, `queue_status`, `arrival_status`.
- Empty in the live database.

### 4.4 Index state

Existing critical indexes include:

- membership centre index.
- slot centre/date/status and demand indexes.
- booking schedule/status, farmer, request status and queue indexes.
- receipt booking/date index.
- reschedule booking/status index.
- notification farmer/admin indexes.
- queue centre/schedule/status/sequence index.
- status-history indexes.

Missing structural enforcement includes:

- Active membership partial unique index.
- Approved quantity column and check constraints.
- Daily crop/date capacity source.
- Receipt idempotency key.
- Safer notification target foreign keys, subject to scope approval.

## 5. Safe Migration Strategy

### 5.1 Migration baseline

Migration source files 001–009 are absent even though the live ledger records them as applied. Reconcile the ledger versions 001–009 against the live `sqlite_master` schema, repository/audit evidence, and data before creating migration 010. Do not blindly execute `database/schema.sql` or invent a baseline that conflicts with the live database.

Required sequence:

1. Create a timestamped live backup.
2. Create a copy of the live SQLite database for migration testing.
3. Inventory ledger 001–009, available historical evidence, and live `sqlite_master` structure; document any irrecoverable source gaps.
4. Reconcile and approve a baseline that represents the verified live database as of migration 009.
5. Add migration 010 only after that reconciliation and copied-database validation.
6. Preserve the existing `schema_migrations` ledger.
7. Do not run `database/schema.sql` as an incremental migration.
8. Add or select an explicit migration runner with backup/version verification only after the baseline is agreed.

### 5.2 Proposed migration family

No migration is to be executed during planning. Implementation preparation proposes these future migrations:

#### M010 — Admin membership history

Existing table: `admin_centre_memberships`.

Recommended migration: replace the current composite primary key `(admin_id, centre_id)` with a surrogate membership-row key (for example `membership_id`) while retaining ordinary indexes on `admin_id` and `centre_id`. The current composite key permits only one row for an Admin/centre pair and therefore cannot preserve multiple ended/restarted membership episodes for the same pair.

Add:

- `membership_id INTEGER PRIMARY KEY` (table rebuild required in SQLite; preserve all existing row values and references)
- `active INTEGER NOT NULL DEFAULT 1`
- `effective_from TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `effective_to TEXT NULL`

Add partial unique index:

```sql
CREATE UNIQUE INDEX ux_admin_centre_memberships_active_centre
ON admin_centre_memberships (centre_id)
WHERE active = 1;
```

Also enforce at most one active centre per Admin with a corresponding partial unique index on `admin_id` where `active = 1`. Together these constraints encode the approved one-Admin/one-centre active assignment while allowing inactive historical membership rows to remain preserved.

Existing data impact:

- Reconcile the current one-to-one assignment for every active centre before creating either partial unique index. Set the current assigned membership active and end any superseded assignment; preserve every original row as history rather than deleting it.
- Preserve existing membership row identities through a documented old-key-to-new-key mapping if any referencing table needs a membership-row reference. Do not silently drop membership rows or audit references.
- Set `effective_from` to `created_at` or a documented baseline timestamp; document unknown historical end dates rather than fabricating them.
- The indexes enforce at most one active membership per centre and per Admin. Provisioning/reassignment transactions must additionally ensure each operational centre has exactly one active Admin; uniqueness alone cannot enforce the existence of a membership row.

Rollback:

- Drop the partial index.
- Remove only migrations 010-added columns using a tested table rebuild if SQLite compatibility requires it.
- Restore from backup if the rebuild is ambiguous.

#### M011 — Approved booking quantity and request identity

Existing table: `procurement_bookings`.

Add:

- `approved_quantity_kg INTEGER NOT NULL DEFAULT 0`
- Check `approved_quantity_kg >= 0`
- Check `approved_quantity_kg <= quantity_kg`

Booking-request identity migration: the legacy database currently has `UNIQUE(submission_id, schedule_id)`. Replace this constraint in the target schema so a farmer can create a separate booking request for the unapproved balance against the same submission and schedule. Preserve unique `public_ref` and add an active-duplicate guard that rejects only an unintended duplicate of the same active request; it must not block a legitimate separate request, including a resubmission after a partial approval. Preserve every existing booking row and its status/receipt/audit history; do not merge records or rewrite the original requested quantity. Implement the constraint replacement as a tested SQLite table rebuild after migration 001–009 reconciliation.

Backfill:

- Reconcile every existing request/procurement status against status history and receipts before mapping it.
- Set `approved_quantity_kg = quantity_kg` only for records verified to have been approved; set it to zero for verified pending, rejected or cancelled requests.
- Quarantine ambiguous legacy statuses for explicit data review; do not infer approval solely from a loosely overlapping status column.

Existing data impact:

- Existing 6 kg completed booking becomes approved 6 kg.
- The three pending/live reservations become approved 0 kg.

Rollback:

- Preserve original status and quantity columns.
- Restore backup or drop/rebuild the added column only after copied-database verification.

#### M012 — Capacity recalculation

Existing tables:

- `procurement_slot_schedules`
- `submissions`
- `procurement_bookings`

Recalculate:

- Slot `booked_quantity_kg = SUM(approved_quantity_kg)` for approved bookings only.
- Submission `booked_quantity_kg = SUM(approved_quantity_kg)` for approved bookings by submission.

Existing data impact:

- Slot 1: 6 kg booked.
- Slot 2: 2700 kg pending becomes 0 kg booked.
- Submission 6: 6 kg remains approved reservation.
- Pending submissions: approved reservation 0 kg.

Rollback:

- Snapshot old totals in a temporary migration table or a backup.
- Restore from backup if recalculation is not reversible.

#### M013 — Crop-wise daily capacity

Approved business rule: each centre has one crop-wise capacity for a procurement date, and every slot for that same centre/date/crop consumes from that shared limit. Slot capacities remain separate per-slot upper bounds. Multiple slots must not each receive a duplicate copy of the daily allowance.

Recommended technical design: add a normalized `procurement_daily_capacities` table with one canonical row per `(centre_id, procurement_date, crop_id)` (or the project's reconciled canonical crop key). Slot rows reference this daily-capacity row, or capacity services resolve the unique row by the same composite key. Store and update the daily approved-reservation aggregate transactionally. Do not copy the full daily limit onto every slot and sum those copies.

Proposed table:

- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `centre_id INTEGER NOT NULL`
- `procurement_date TEXT NOT NULL`
- `crop_id INTEGER NOT NULL` when a canonical crop table exists (with FK); otherwise use `crop_key TEXT NOT NULL` with one documented normalization/collation rule and unique key
- `required_quantity_kg INTEGER NOT NULL`
- `booked_quantity_kg INTEGER NOT NULL DEFAULT 0`
- `received_quantity_kg INTEGER NOT NULL DEFAULT 0`
- `status TEXT NOT NULL DEFAULT 'Open'`
- `created_by_admin_id INTEGER NOT NULL`
- `created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP`

Foreign keys:

- `centre_id -> procurement_centres(id)`
- `created_by_admin_id -> admin_users(id)`
- `crop_id -> crops(id)` when using the canonical crop table; otherwise no crop FK is possible until a crop entity is introduced

Unique constraint (choose the column matching the reconciled crop representation):

- `(centre_id, procurement_date, crop_id)` when using a canonical crop FK, or
- `(centre_id, procurement_date, crop_key)` when using the normalized text key.

Check constraints:

- `required_quantity_kg > 0`
- `booked_quantity_kg >= 0`
- `booked_quantity_kg <= required_quantity_kg`
- `received_quantity_kg >= 0`

Existing data/migration impact:

- Reconcile crop identity and the authoritative daily capacity value for every existing centre/date/crop. Do not infer the approved daily limit by summing slot capacities unless those slot limits are explicitly confirmed as non-overlapping components of the daily cap.
- Backfill exactly one row for each centre/date/crop; link every matching slot to that row or use the unique composite key in service queries.
- Add FK/unique/check constraints using a tested SQLite table rebuild if required. New slot creation must reuse/update the same daily-capacity row, not insert another row for the same key.
- During booking approval, reserve against both the selected slot remainder and the shared daily remainder inside the same `BEGIN IMMEDIATE` transaction. Release only the approved unreceived quantity under approved cancellation/reschedule rules.
- Test two or more slots of the same crop/date concurrently and verify their combined approved quantity never exceeds the single daily limit.
- This is a material schema migration and historical data reconciliation; it must be tested on a copied database after ledger 001–009 has been reconciled. It must not be implemented by editing `schema.sql` and running it against the live database.

Rollback:

- Drop table and its indexes only after live backup restoration or copy verification.

#### M014 — Receipt idempotency

Existing table: `procurement_receipts`.

Add:

- `idempotency_key TEXT NULL UNIQUE`
- optional `receipt_ref TEXT NOT NULL UNIQUE`

Existing data impact:

- Existing rows receive null idempotency keys or are backfilled from stable row IDs.
- Do not alter existing received totals.

Rollback:

- Drop indexes/columns through a tested rebuild or restore backup.

#### M015 — Preserve legacy token state and verification history

Existing table: `digital_tokens`.

Preserve unique constraints.

Do not normalize legacy `Verified` to `Active` or `Used` without an explicitly approved mapping. Preserve the existing status string, verification timestamp, verification actor and related history as-is. Any future status model must support a compatibility representation or a reversible, explicitly approved mapping that retains the original value and verification evidence.

Existing data impact:

- Existing `Verified` row and its verification history remain unchanged by default.

Rollback:

- No token-state rewrite is proposed. If a later explicitly approved mapping is implemented, preserve the original token status and verification data in an auditable, reversible form.

#### M016 — Queue and notification indexes

Add indexes only after query profiling on the copied database:

- booking schedule/request status.
- `(centre_id, schedule_id, queue_status, current_position)`.
- `(farmer_id, is_read, created_at)`.
- active membership centre index.
- receipt `(booking_id, received_at)` already exists.

No proposed structural change should be applied until each index's query need is demonstrated.

## 6. Admin Authentication and Centre Authorization

### 6.1 Routes

Planning routes:

- Existing Admin login/register/reset/profile/dashboard routes remain as UI targets unless explicitly renamed.
- Add or replace GET/POST handlers in an approved Admin route module.
- All operational routes require a valid active Admin session.
- Every route derives centre membership server-side.

### 6.2 Owner-controlled provisioning

- The system owner provisions the first Admin and every new procurement centre.
- Public Admin self-registration and centre claiming are disabled; the registration UI must not imply public access is available.
- One Admin manages exactly one centre. One active Admin is assigned to each centre at a time.
- Owner provisioning creates/validates the centre, Admin account, one active membership and audit record atomically.
- Validate unique email and password policy; hash passwords using Werkzeug.

### 6.3 Login/logout

- Normalize email.
- Verify active Admin and password hash.
- Load the single active centre membership.
- Reject Admin with no active membership.
- Store Admin ID and the server-resolved centre ID in the session; do not accept centre identity from browser state or request data.
- Regenerate session and rotate CSRF on login.
- Logout clears session and rotates/invalidates CSRF.

### 6.4 Centre membership

- Each Admin is associated with exactly one centre; each centre has exactly one active Admin.
- Preserve historical rows with `active`, `effective_from`, and `effective_to`.
- Enforce one active Admin per centre with a partial unique index on active memberships and one centre per Admin with the corresponding active-membership uniqueness constraint. Do not delete prior membership rows when Admins are replaced.
- On reassignment, end the prior membership and create a new active membership in one transaction; preserve all historical records and audit evidence.

### 6.5 Centre enforcement

For every Admin operation:

1. Verify Admin session.
2. Re-load active membership.
3. Resolve active centre.
4. Verify entity centre via joins.
5. Reject cross-centre request with 403/404 as approved.
6. Repeat authorization inside service-layer operations.

No route should trust a supplied centre ID or the browser's localStorage centre value.

### 6.6 Session and CSRF

- HTTP-only cookies.
- SameSite Lax unless a deployment requirement changes it.
- Secure cookie when HTTPS is used.
- Session expiry and password-reset invalidation.
- Existing global CSRF remains for unsafe requests.
- Authorization is separate from CSRF.

## 7. Farmer and Admin Route Connectivity

### 7.1 Farmer routes currently registered

- Welcome and account-choice routes are app-level UI routes.
- Registration/login/crop/profile/booking/schedule/routes contain SQLite-backed work in `farmer_routes.py`.
- Notification, token and queue reads include SQLite joins.
- Reschedule POST and notification mark-read POST do not persist the intended state.
- Marketplace templates have no active routes. Marketplace demand/offer work is explicitly deferred and must not feed normal procurement bookings, capacity, receipts, reports, or completion calculations. Existing demand/offer rows and tables are preserved but remain outside the operational booking model.
- Several templates are not rendered by a route and should not be assumed connected.

### 7.2 Admin routes currently registered

All operational Admin routes are app-level and public at present:

- Login/register
- Dashboard
- Farmers
- Schedules
- Booking requests
- Tokens
- Queue
- Procurement
- Rescheduling
- Reports
- Profile/reset password

The only substantive write route is procurement update. It currently hardcodes centre 1 and Admin 1 and does not implement complete centre authorization or receipt allocation.

### 7.3 Target route architecture

Routes should become thin:

- Validate request shape.
- Resolve current Farmer/Admin session.
- Call service with explicit entity IDs and authoritative centre context.
- Translate service result to success/error template or JSON.

Business logic must move to services; direct SQL should not remain in route handlers.

## 8. Crop-Wise Daily Procurement Capacity

### 8.1 Approved rule

Use kilograms internally:

- `1 quintal = 100 kg`.
- Pending quantities do not reserve capacity.
- Approved and partially approved quantities reserve only approved kilograms.
- Rejected/cancelled quantities reserve zero.

### 8.2 Crop-wise capacity formula

For a slot:

```text
slot_remaining_kg
= slot.capacity_kg
- SUM(approved_quantity_kg for approved bookings on slot)
```

For a centre/date/crop:

```text
daily_remaining_kg
 = daily_capacity.required_quantity_kg
- SUM(approved_quantity_kg for approved bookings
      across all slots for that centre/date/crop)
```

Approved rule: there is one crop-wise capacity per centre/date, shared across every slot for that same crop/date. Recommended implementation: one normalized daily-capacity row and a unique `(centre_id, procurement_date, crop_id)` key; it must not be duplicated per slot. Remaining technical choices are how to represent canonical crop identity and how to reconcile authoritative daily-limit values against live data.

### 8.3 Approval validation

Before approval:

- Booking must be Pending.
- Booking must belong to active centre.
- Approved quantity must be greater than zero.
- Approved quantity must not exceed requested quantity.
- Approved quantity must not exceed remaining slot capacity.
- Approved quantity must not exceed remaining crop-wise daily capacity.
- Existing receipt or procurement state must not allow quantity increase after procurement starts.

## 9. Booking Approval, Partial Approval, Rejection and Cancellation

### 9.1 Booking states

Existing overlap must be reconciliated before new transitions. Proposed target fields retain historical values only until migration mapping is approved:

- `booking_request_status`: Pending, Approved, Partially Approved, Rejected, Cancelled.
- `procurement_status`: Waiting for Procurement, Queued, In Progress, Completed.
- `status`: compatibility or legacy field, no longer a separate source of truth after migration.

### 9.2 Action workflow

Admin approval:

- Begin immediate transaction.
- Re-read booking and slot.
- Validate centre and requested/approved quantities.
- Atomically update booking status and approved quantity.
- Increase slot and submission approved totals.
- Create status history.
- Create notification.
- Create audit event.
- Commit.

Partial approval:

- Store approved quantity separately.
- Keep an audit/reason for the partial quantity.
- Reserve only approved quantity.
- Preserve the original requested quantity; the unapproved balance is unreserved and remains available as a separate booking request subject to then-available capacity.

Rejection:

- Set Rejected.
- Store rejection reason.
- Reserve zero.
- Create status history, notification and audit.

Cancellation:

- Pending: cancel with no capacity release.
- Approved before procurement/queue: release remaining unreceived approved quantity and cancel token.
- In Progress/Completed: block normal cancellation unless an explicit exception workflow is approved.
- Preserve receipts and status history.

### 9.3 Success/failure

- 200/redirect with confirmed state for success.
- 400 for invalid quantity or invalid transition.
- 403 for cross-centre/unauthorized access.
- 409 for stale state, busy timeout or concurrent capacity conflict.
- 500 for unexpected transaction failure.
- No success response before commit.

## 10. Digital Token Generation and Verification

### 10.1 Generation

- Generate only after Approved or Partially Approved quantity commit.
- One token per booking through unique `booking_id`.
- Token quantity equals approved quantity.
- Active status only.
- Duplicate generation must be blocked by constraint and transaction checks.
- Approval, token, notification and audit must commit together.

### 10.2 Verification

- Verify token belongs to the booking, farmer, active centre and procurement date.
- Newly generated tokens begin Active; verification records an arrival event/actor and does not change or replace the approved legacy-token history model.
- Preserve legacy `Verified` rows and their verification evidence unchanged. A future query may interpret verified history for operational eligibility, but migration must not relabel the token or discard its original timestamp/actor.
- Set `verified_at` and `verified_by_admin_id`.
- Verification only verifies arrival; it does not queue automatically.

### 10.3 Token failure responses

- 404 for unknown or inaccessible token.
- 409 for already verified, used or cancelled token.
- 400 for wrong procurement date/invalid state.
- 403 for cross-centre verification.

## 11. FIFO Queue and Manual Reordering

### 11.1 Queue entry creation

- Requires an authenticated, centre-scoped verification event; newly generated tokens must be Active before verification. Existing legacy `Verified` rows may qualify through their stored verification evidence, with the original status/history left unchanged.
- Requires approved booking.
- Requires centre/date validation.
- Reject duplicate check-in using `UNIQUE(booking_id)`.
- Begin immediate transaction.
- Assign stable sequence and current position.
- Create queue action history.

### 11.2 Ordering

- FIFO default by stable sequence/approval sequence.
- Admin manual reordering updates current position transactionally.
- Stable sequence is preserved for arrival/FIFO identity.
- Position recalculation must cover cancel, missed, skip and return operations.

### 11.3 Queue states

Map approved V3 lifecycle to existing live values:

- Waiting
- Called
- In Service / In Progress
- Completed
- Skipped / Missed
- Cancelled

Existing live queue schema already supports these categories.

### 11.4 Queue completion

Queue completion follows successful procurement completion. A queue row must not be completed merely because a receipt exists unless the procurement target and any approved booking target are complete.

## 12. Actual Procurement Receipts and Completion

### 12.1 Receipt recording

Admin action:

- Select slot/booking and enter received kilograms, status and note.
- Confirm centre/booking access.
- Begin immediate transaction.
- Re-read approved quantity and cumulative received quantities.
- Insert receipt and update cumulative booking/slot quantity.
- Update booking fulfilment separately.
- Update slot progress separately.
- Update queue status only when the booking target is complete.
- Create histories, audit and notification records.

### 12.2 Completion formulas

Booking:

```text
booking complete when actual received quantity for that booking
>= that booking's approved_quantity_kg
```

Schedule/slot:

Completed only when actual received quantity for that schedule reaches its planned `capacity_kg`. Keep this schedule-level total and decision independent of every individual booking's approved quantity and completion status. A schedule is not completed merely because a smaller booking is fulfilled.

### 12.3 Receipt allocation

- The Admin explicitly selects the individual farmer booking whose produce is being received and records the receipt against that booking.
- Never allocate automatically to the first approved booking, proportionally across bookings, or by any implicit FIFO rule.
- Validate selected booking belongs to the selected slot and authenticated Admin's centre; update that booking's cumulative received quantity and the slot/schedule cumulative quantity transactionally.

### 12.4 Overreceipt

- Block overreceipt by default at both booking and planned schedule capacity boundaries.
- A permitted override requires an authorized Admin's explicit confirmation, a reason, and durable audit/history identifying the actor, affected quantities and exception.
- Never silently clamp, discard or auto-allocate excess quantity. Apply the override and all dependent totals/statuses atomically only after validation.

### 12.5 Failure responses

- 400 for invalid quantity/status.
- 403 for wrong centre/Admin.
- 409 for stale cumulative totals or duplicate receipt request.
- 500 for transaction failure.

## 13. Rescheduling Requests

### 13.1 Existing table

`booking_reschedule_requests` supports:

- Booking ID.
- Preferred date.
- Preferred schedule ID.
- Reason.
- Status.
- Reviewer and review note.

### 13.2 Workflow

Farmer:

- Create request for an owned active booking.
- Validate target slot/date/crop/centre and capacity.
- Preserve original booking and receipt history.

Admin:

- Begin immediate transaction.
- Re-read request and target/current slots.
- Reject: no capacity change.
- Approve: atomically release old capacity and reserve target capacity, update booking/schedule link and histories.
- Block approval if target capacity is insufficient or existing receipts make reassignment unsafe.

Success/failure:

- 400 invalid target or state.
- 403 cross-centre access.
- 409 stale/capacity conflict.

## 14. In-App Notifications

### 14.1 Existing table

`notifications` supports:

- Farmer or Admin recipient.
- Submission, booking, demand, offer and Admin links.
- Read state and timestamp.

### 14.2 Required events

- Booking submitted.
- Booking approved.
- Booking partially approved.
- Booking rejected.
- Token generated.
- Schedule changed.
- Reschedule approved/rejected.
- Booking cancelled.
- Procurement completed.

### 14.3 Notification rules

- Notification creation occurs in the same transaction as the triggering state change.
- Farmer notification read operations verify ownership before update.
- Admin notification reads verify Admin scope.
- Mark-read operations update `is_read`, not browser state only.
- Notification rows do not imply external SMS/email delivery.

## 15. Reports and Dashboard

### 15.1 Dashboard

Replace static values and browser profile state with centre-scoped database queries:

- Active/pending/approved bookings.
- Capacity by centre/date/crop.
- Queue counts.
- Receipts and procurement progress.
- Reschedule counts.
- Farmer/booking activity.

All calculations must use the authenticated Admin's active centre.

### 15.2 Reports

Reports must filter by:

- Active centre.
- Date range.
- Crop.
- Booking status.
- Procurement/receipt status.

Recommended service:

- `report_service.py`
- Read-only queries.
- No browser fixture or localStorage source.
- Consistent date and quantity conversions with dashboard/calculation services.

## 16. SQLite Transaction and Concurrency Strategy

### 16.1 Connection policy

- Foreign keys enabled on every connection.
- Configure busy timeout 5–30 seconds per operation policy.
- Use request-scoped connections.
- Use `BEGIN IMMEDIATE` for approval, rejection, cancellation, receipt, token, queue and rescheduling writes.
- Re-read records after the transaction begins.
- Use conditional updates and check row counts.
- Commit only after all dependent writes succeed.
- Roll back all writes on every exception.

### 16.2 Approval concurrency

Two Admins or requests racing for a remaining 100 kg capacity:

1. First transaction obtains immediate writer lock.
2. Re-read slot/daily totals.
3. Approve quantity only if remaining capacity permits it.
4. Conditionally update booking and reserved totals.
5. Generate token and history/notification.
6. Commit.
7. Second waits, re-reads updated values and succeeds or conflicts.

### 16.3 Receipt concurrency

Two receipts racing:

1. Immediate transaction obtains writer lock.
2. Re-read cumulative received quantity.
3. Apply idempotency check.
4. Insert receipt and cumulative updates.
5. Evaluate booking/schedule targets separately.
6. Commit only if the overreceipt policy passes.

### 16.4 Duplicate protection

Use existing constraints plus proposed idempotency:

- Unique booking public reference.
- Legacy-only: `UNIQUE(submission_id, schedule_id)` currently exists but must be removed/replaced by the booking-request identity migration; it must not remain in the final schema.
- Target active-duplicate protection must distinguish an unintended repeat of the same request from a legitimate separate request for an unapproved balance. Define the request identity and active-state guard during the migration; do not use `(submission_id, schedule_id)` alone as a final uniqueness key.
- Unique token booking linkage.
- Unique token number.
- Unique queue booking linkage.
- Receipt idempotency key for repeat submissions.
- Conditional status transitions.

## 17. Security, Validation and Error Handling

### 17.1 Authentication

- Active accounts only.
- Password verification with Werkzeug.
- Session invalidation after reset/logout/membership change.
- No demo credentials in Admin authentication.

### 17.2 Authorization

- Server-derived Admin and centre identity.
- No hidden field or URL centre ID accepted without membership verification.
- Every service operation validates ownership/centre even if called outside a route.
- Admin activity audit for privileged changes.

### 17.3 Validation

- Integer kilograms internally.
- Positive approved/requested quantities.
- ISO `YYYY-MM-DD` procurement dates.
- Display procurement dates and times in `Asia/Kolkata`; store timestamps consistently in UTC and convert only at input/display boundaries.
- Valid enum/status transitions.
- Duplicate public refs/token numbers blocked.
- Booking requested quantity cannot be exceeded by approval.

### 17.4 Error handling

- 400: malformed or invalid input.
- 401: no/expired session.
- 403: authenticated but unauthorized cross-centre/action.
- 404: inaccessible or unknown entity.
- 409: stale state, capacity conflict or duplicate operation.
- 500: unexpected database/service failure.
- Roll back first and never render success before commit.
- Log server-side details without exposing passwords or secrets.

## 18. Automated Testing Strategy

### 18.1 Unit tests

- Quantity conversions.
- Slot/daily remaining capacity.
- Booking approval and partial approval.
- Status transition validation.
- Receipt/booking/schedule completion formulas.
- Queue position calculations.
- Notification event creation.
- Date/time and timezone boundaries.

### 18.2 Flask tests

- Valid/invalid Admin login.
- Registration/provisioning policy.
- Logout/session expiry.
- Cross-centre direct URL denial.
- Every unsafe request with/without CSRF.
- Farmer ownership checks.
- Each route's 400/403/404/409 responses.

### 18.3 SQLite concurrency tests

- Parallel pending booking requests.
- Parallel slot approvals.
- Parallel daily crop approvals.
- Parallel receipt submissions.
- Parallel token generation.
- Parallel queue verification.
- Busy timeout and retry behavior.
- Conditional update rowcount zero.

### 18.4 Migration tests

- Copy live database.
- Apply baseline and migrations 010+.
- Verify row counts, foreign keys and integrity.
- Verify slot 1 = 6 kg booked.
- Verify slot 2 = 0 kg booked pending after recalculation.
- Verify one approved/completed 6 kg booking and no pending reservation.
- Verify legacy `Verified` status and its verification history remain unchanged by default.
- Restore from backup and compare.

### 18.5 Browser tests

- Preserve approved Farmer mobile UI and bottom navigation.
- Preserve Admin desktop UI.
- Verify no operation relies on localStorage after integration.
- Session/password/CSRF flows.
- Test 320/375/430/768/1024/1366/1920 widths.

## 19. Backup, Rollback and Recovery

### 19.1 Before implementation

- Preserve Git checkpoint `faf5409b76c4acbf09f005267659332`.
- Preserve the existing Phase 0 backup.
- Create a new timestamped backup immediately before each migration.
- Confirm backup exists and opens.
- Run `PRAGMA integrity_check` and `PRAGMA foreign_key_check`.

### 19.2 Copied-database procedure

- Copy live DB to a test path outside live `instance/`.
- Apply migrations and recalculations only to copy.
- Run integrity, foreign keys and workflow tests.
- Compare row counts and critical aggregates.
- Record exact backup/restore commands in a runbook.

### 19.3 Live migration

- Stop application writes if the deployment permits it.
- Open live DB and begin migration transaction where SQLite supports it.
- Verify migration ledger.
- Commit only after post-migration checks.
- Keep backup available until end-to-end smoke testing passes.

### 19.4 Rollback

- Restore timestamped backup if migration or recalculation fails.
- Do not overwrite historical backups.
- Preserve a migration log in Git and `schema_migrations`.
- Database rollback should not delete or rewrite UI source.

## 20. Implementation Phases and Dependencies

### Phase 1 — Reconcile migrations and capacity baseline

Dependencies:

- All Phase 0.1 decisions approved.
- Live backup approved.

Files involved:

- `database/database.py`
- `database/schema.sql`
- Future `migrations/`
- Test files.

Tables:

- all operational tables.

Work:

- Reconstruct source baseline.
- Add migration runner only if approved.
- Test migrations on copy.

Acceptance:

- Copied DB passes integrity/foreign-key checks.
- Ledger and live structure are reconciled.
- Backup/restore runbook passes.

### Phase 2 — Admin authentication and centre isolation

Dependencies:

- Migration baseline.
- Membership lifecycle approved.

Files:

- `app.py`
- Admin route modules
- `services/auth_service.py`
- centre authorization service
- Admin templates/JS

Tables:

- Admin users, memberships, centres, reset tokens, audit.

Acceptance:

- Valid login/logout.
- No public operational Admin route.
- Cross-centre requests denied.
- Exactly one active membership per centre and one active centre per Admin, with historical rows preserved.
- CSRF and session controls pass tests.

### Phase 3 — Capacity correction and calculation services

Dependencies:

- Admin authentication context for testing.
- Shared crop/date capacity rule is approved; reconcile canonical crop identity and historical capacity values against live data.

Files:

- `routes/farmer_routes.py`
- calculation/capacity/date/time services
- migration/recalculation scripts

Tables:

- slots, bookings, submissions.

Acceptance:

- Pending bookings reserve zero.
- Approved quantities reserve capacity.
- Slot and crop/daily capacity remain within limits.
- Live pending totals are recalculated safely on copy.

### Phase 4 — Schedule publishing

Dependencies:

- Phase 2.
- Phase 3.
- Preserve the distinct `procurement_schedules` assignment and `procurement_slot_schedules` capacity roles; marketplace demand/offers are deferred.

Files:

- schedule routes/templates/JS
- schedule service

Tables:

- slot schedules, schedule history, optional demands.

Acceptance:

- Draft/publish/edit/cancel lifecycle works.
- Capacity reduction below approved quantity is blocked.
- Existing bookings/tokens are protected.

### Phase 5 — Booking decisions and cancellation

Dependencies:

- Schedule publishing.
- Approved quantity migration.

Files:

- booking routes/templates/JS
- booking/capacity/notification/audit services

Tables:

- bookings, slots, submissions, history, notifications, audit.

Acceptance:

- Full and partial approval reserve correct quantity.
- Pending/rejected/cancelled reserve zero.
- Concurrent approval cannot overbook.
- Cancellation rules pass tests.

### Phase 6 — Token and notification integration

Dependencies:

- Phase 5.

Files:

- token routes/templates/JS
- token/notification services

Tables:

- digital tokens, bookings, notifications, history.

Acceptance:

- Approval generates exactly one token transactionally.
- Cancellation/used states are enforced.
- Token does not create queue entry.
- Legacy `Verified` value and verification history remain intact unless a separately approved reversible mapping is later adopted.

### Phase 7 — Queue management

Dependencies:

- Phase 6.

Files:

- queue routes/templates/JS
- queue service.

Tables:

- queue entries/history, tokens, bookings.

Acceptance:

- Verified token creates one queue entry.
- FIFO and manual reorder persist.
- Duplicate check-in is rejected.
- Queue completion follows procurement completion.

### Phase 8 — Receipt and procurement completion

Dependencies:

- Phases 3, 5 and 7.
- Explicit booking selection and the approved overreceipt/audit controls are implemented.

Files:

- procurement routes/templates/JS
- procurement/receipt/calculation/queue services.

Tables:

- receipts, bookings, slots, queues, tokens.

Acceptance:

- Receipt is cumulative and idempotent.
- Booking and slot completion are separate.
- Concurrent receipt writes cannot over-record accidentally.
- Cross-centre writes are denied.

### Phase 9 — Rescheduling

Dependencies:

- Phases 3–5.
- Rescheduling must maintain per-slot and shared crop/date capacity atomically.

Files:

- reschedule routes/templates/JS
- reschedule service.

Tables:

- reschedule requests, bookings, slots, history, notifications.

Acceptance:

- Rejection leaves capacity unchanged.
- Approval atomically changes old/new capacity.
- Existing receipts remain preserved.

### Phase 10 — Dashboard and reports

Dependencies:

- Phases 3–9.

Files:

- dashboard/report routes/templates/JS
- report/calculation services.

Tables:

- all operational tables.

Acceptance:

- Centre-isolated values.
- Dashboard/report parity.
- Quantities and dates are consistent.
- No mock/localStorage operational data.

### Phase 11 — Profile, password reset and stabilization

Dependencies:

- Admin authentication.

Files:

- profile/reset routes/templates/JS
- auth service
- tests/docs.

Tables:

- Admin users, memberships, reset tokens, audit.

Acceptance:

- Expiring reset tokens.
- Session invalidation.
- Password change works.
- End-to-end workflow passes.

### Phase 12 — Full testing and release

Acceptance:

- Unit, Flask, concurrency, migration and browser suites pass.
- No cross-centre access.
- No operational localStorage dependency.
- Backups and rollback are verified.
- Existing UI is preserved.

## 21. Risks and Dependencies

### High risks

- Live/source migration mismatch.
- Pending bookings already polluted slot/submission totals.
- Existing status fields overlap and need controlled reconciliation.
- No Admin authentication or centre isolation.
- No approved quantity column yet.
- No dedicated crop-wise daily capacity source in the live schema.
- Existing procurement receipt allocation targets the first approved booking and must be replaced with explicit booking selection.
- Legacy token state is `Verified` and must be preserved unless an explicit future mapping is approved.
- Queue table is empty and not yet used.
- Reschedule and notification workflows are not implemented.

### External implementation dependencies

- Reconcile migration ledger 001–009 against the complete live schema before authoring migration 010.
- Obtain explicit system-owner operational values for daily crop/date capacity where no authoritative historical value exists; the shared-capacity rule itself is approved.
- Apply the already-approved owner-provisioning, single-centre Admin, partial-approval, explicit receipt-allocation, overreceipt, completion, token-history, timezone, and marketplace-scope rules.

## 22. Remaining Genuine Technical Decisions

These are implementation choices, not unresolved business rules. Recommendations are provided; no item below reopens the approved decisions in Sections 2 and 22's preceding requirements.

| Technical choice | Alternatives and tradeoffs | Recommendation |
|---|---|---|
| Crop identity and canonical daily-capacity schema | Reuse normalized crop table/key if it exists (strong referential integrity; may require mapping legacy free-text crops); otherwise normalized crop key (smaller migration; risk of aliases/case/spacing drift). Add a `daily_capacity_id` FK to slots (strong linkage; table rebuild complexity) or resolve via unique centre/date/crop key in services (less schema churn; every query must use the exact canonical key). | Reconcile existing crop representation first; prefer canonical crop FK plus one unique `procurement_daily_capacities` row per centre/date/crop. Add slot FK only if SQLite rebuild impact is acceptable; otherwise enforce the unique composite key in all transactional capacity queries. Never duplicate the daily limit across slots. |
| Existing daily-capacity values | Derive from slot sums (simple, but valid only where slot capacities are explicitly non-overlapping components); require owner-entered daily totals (authoritative but needs operational backfill); or leave capacity unset until verified (safest but blocks approvals). | Do not infer by summing slots without evidence. Reconcile historical semantics and have the system owner supply/confirm missing values before enforcement; record provenance for backfills. |
| Migration 001–009 baseline reconstruction | Recover original scripts from Git/backup/audit artifacts (best provenance, may be incomplete); document a verified schema-at-009 baseline and reconcile it to ledger and data (practical, must expose uncertainty); or postpone migration 010 (safest if mismatch cannot be explained, blocks changes). | Inventory all evidence and live DDL, produce a reviewed baseline and migration ledger reconciliation, then test migration 010 on a copied database. Do not run `database/schema.sql` as a migration. If any ledger/schema mismatch remains unexplained, stop before 010. |
| SQLite representation of temporal membership | Rebuild with surrogate membership ID plus `active/effective_from/effective_to` (preserves repeated assignment episodes, SQLite table-rebuild and FK validation required); keep composite key and reactivate prior row (less schema churn, loses separate episodes); or add a separate history table (preserves old table shape, more joins and dual-write risk). | Prefer a surrogate membership-row key plus one row per assignment episode, partial unique indexes by active centre and active Admin, and transactional history. Test the SQLite rebuild and dependent FKs on a copied database; preserve all existing rows and map any references explicitly. |
| Audit payload and overreceipt evidence shape | Dedicated typed columns (easy reports, schema changes per exception); structured JSON/details field (flexible, weaker SQL validation); separate exception table (clear lifecycle, more schema/joins). | Reuse existing audit/history fields with a structured, versioned payload if adequate; otherwise add a dedicated overreceipt exception record. In either case require authorized confirmation, reason, actor, quantities and durable history. |
| Receipt duplicate/idempotency mechanism | Client-generated idempotency key (safe retries, requires key lifecycle); unique receipt reference (operationally visible, reference generation); no key with duplicate detection by data tuple (can reject legitimate identical deliveries). | Add a nullable unique idempotency key for retried submissions and retain an optional human receipt reference if needed. This is separate from the approved explicit booking selection. |
| Booking status compatibility | Keep legacy overlapping columns temporarily (minimal immediate migration, dual-write risk); migrate to one canonical request status plus procurement status (cleaner, requires full history/backfill mapping). | Reconcile all current values/history first; introduce a canonical status model incrementally, document transition mapping and avoid destructive normalization. This does not change the approved partial-approval behavior. |
| Separate booking request identity | Use a unique client/request idempotency key (strong retry protection, requires key lifecycle); use a distinct booking-request identity plus transactional active-duplicate validation (supports separate requests, validation must define equivalent duplicates); or create a new submission per request (clear request identity, duplicates crop details). | The legacy `UNIQUE(submission_id, schedule_id)` is not a target option: replace it in the approved booking-request identity migration. Retain unique `public_ref`; use a request/idempotency identity plus an active-duplicate guard that rejects only unintended repeats while allowing a legitimate separate request for the unapproved balance. Preserve every existing booking row and history. |
| Notification target constraints | Add FKs to supported target tables (integrity, potentially multiple nullable FKs); use a typed subject table/association (clean polymorphism, more schema); retain loose references (least migration, orphan risk). | Defer structural change until notification subject requirements are inventoried; add constraints only for stable supported targets and preserve existing notification rows. Marketplace targets remain outside current workflow. |
| Queue sequence strategy | Monotonic centre/schedule sequence (simple FIFO and audit, sequence allocation transaction needed); derive order from arrival timestamp (simpler but ties/time precision); mutable position only (easy display, loses original order). | Preserve immutable stable sequence for FIFO identity and maintain current position separately for Admin reorder, with transactional reindexing and action history. |
| Admin setup interface | Owner-only CLI (small attack surface, operational shell access); authenticated owner-only web console (more convenient, larger security surface); offline/manual DB provisioning (simple but weak audit/repeatability). | Start with a documented owner-only CLI or controlled setup command that writes Admin, centre, membership and audit atomically; keep public self-registration and centre claiming disabled. |
| Schema migration tooling | Custom versioned SQL runner (small dependency surface, SQLite-specific control); established migration library (conventions/tooling, dependency and SQLite rebuild constraints); manual SQL (few moving parts, weak repeatability). | Select only after 001–009 reconciliation; use a versioned, repeatable runner with explicit transaction/backups and copied-database tests. Preserve the existing ledger and data. |

Other operational items previously listed as questions are approved decisions: one Admin per one centre; system-owner provisioning; shared crop-wise daily capacity; partial-approval remainder as a separate request; explicit receipt booking selection; schedule target `capacity_kg` versus booking target approved quantity; default overreceipt block and audited authorized override; preserved legacy `Verified`; Asia/Kolkata display with UTC storage; marketplace deferred; and separate `procurement_schedules`/`procurement_slot_schedules` roles.

### Separate future product policies (not unresolved approved decisions)

These items are not among the 18 approved architecture decisions or the additional confirmed rules in this task. They must not be used to reopen those decisions; define them only before implementing the corresponding feature:

- **Editing/deleting a submission with a pending booking:** decide whether pending-only requests are cancelled, invalidated, or must be withdrawn before editing/deletion. Regardless, approved/received history must remain preserved and pending quantities must not reserve capacity.
- **Rescheduling after procurement has started:** decide whether any receipt permanently blocks reassignment or whether only an unreceived remainder may move, with a fully audited source/target quantity transfer. Until specified, block ambiguous/partially received reschedules rather than silently moving receipts.
- **Additional Admin roles/permissions:** the approved model is one centre Admin per centre, provisioned by the system owner. Any additional role/permission hierarchy is a separate future scope decision; do not infer multi-centre or public provisioning rights from it.

## 23. Pre-Implementation Safety Checklist

- [ ] Existing Git work is reviewed and preserved.
- [ ] Git checkpoint is recorded.
- [ ] Live database backup exists and integrity is verified.
- [ ] Test copy of live database exists.
- [ ] Migration 001–009 source baseline is recovered or created.
- [ ] Migration ledger and live schema are reconciled.
- [ ] Remaining technical choices are resolved or explicitly recorded before the corresponding implementation work.
- [ ] Approved quantity migration is tested.
- [ ] Pending booking recalculation is tested.
- [ ] Slot and shared crop/date capacity rules are implemented and tested without duplicate daily capacity across slots.
- [ ] System-owner provisioning is implemented; public Admin self-registration and centre claiming remain disabled.
- [ ] Membership partial uniqueness is tested.
- [ ] Cross-centre authorization tests exist.
- [ ] Receipts require explicit booking selection; overreceipt override is authorized, reasoned and audited.
- [ ] Legacy `Verified` token value and verification history are preserved unless an explicit mapping is approved.
- [ ] FIFO default, stable sequence, Admin manual reorder, and verification-before-queue behavior are implemented and tested.
- [ ] No UI changes or route changes begin before migration and auth acceptance.
- [ ] Rollback restore has been tested.

## 24. Inspected Artifacts and Change Confirmation

Inspected:

- `app.py`
- `config.py`
- `database/database.py`
- `database/schema.sql`
- `routes/farmer_routes.py`
- `services/auth_service.py`
- V3 master architecture document
- Phase 0 and Phase 0.1 reports
- Active Flask URL map
- Active SQLite tables, columns, foreign keys, indexes and row counts
- Active SQLite PRAGMA integrity and foreign-key status
- Farmer/Admin templates and static asset structure
- Existing route and `localStorage`/`sessionStorage` usage evidence
- Git status and checkpoint context

No application code was modified.

No HTML, CSS or JavaScript was modified.

No SQLite database, table, record or migration ledger was modified.

No migration was created or executed.

No dependency was installed or updated.

No route or project structure was changed except for creating the requested planning report `FINAL_IMPLEMENTATION_BLUEPRINT.md`.