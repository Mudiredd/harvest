# Phase 1.3 — Booking Request Identity Migration Design

**Status:** Design only — not executed.  
**Design target:** verified disposable database `testing/phase1/harvestlink_test.sqlite3`.  
**Source of evidence:** read-only inspection of that copy. No database or application files were changed to produce this design.

## 1. Goals and non-goals

The future migration must:

1. Remove legacy `UNIQUE(submission_id, schedule_id)` from `procurement_bookings`.
2. Retain `UNIQUE(public_ref)`.
3. Add a UUID idempotency identity for each new booking request intent.
4. Allow multiple distinct booking requests for the same submission and schedule.
5. Make retries using the same request intent return/identify the original booking rather than creating another booking.
6. Preserve every existing booking row, ID, public reference, field value, and associated history/dependent row.

This document does **not** create migration files, execute SQL, rebuild tables, or modify the test copy.

## 2. Read-only baseline observations

The disposable database was inspected with a read-only SQLite connection. It contains four booking rows with IDs `1`, `7`, `10`, and `11`; its current `sqlite_sequence` value for `procurement_bookings` is `11`. The existing table has 19 columns, including `id INTEGER PRIMARY KEY AUTOINCREMENT`, `public_ref TEXT NOT NULL UNIQUE`, the request/booking status fields and timestamps, received quantity, arrival state, approval fields, reason fields and requested timestamp.

The current composite unique constraint is table-level `UNIQUE (submission_id, schedule_id)`. SQLite represents it and `public_ref` uniqueness as autoindexes. There are no triggers or views in the inspected database. No migration or rebuild was run.

## 3. Complete dependency analysis

### 3.1 Declared foreign keys referencing bookings

A complete scan of `PRAGMA foreign_key_list` across every table found these five referencing tables:

| Child table | Child column → parent column | `ON DELETE` | Child index/constraint evidence | Current rows |
|---|---|---|---|---:|
| `booking_reschedule_requests` | `booking_id → procurement_bookings.id` | `RESTRICT` | `idx_reschedule_booking_status (booking_id, status)` | 0 |
| `booking_status_history` | `booking_id → procurement_bookings.id` | **`CASCADE`** | No explicit index; no declared unique constraint | 2 |
| `digital_tokens` | `booking_id → procurement_bookings.id` | `RESTRICT` | Unique `booking_id`; unique `token_number` | 1 |
| `procurement_receipts` | `booking_id → procurement_bookings.id` | `RESTRICT` | `idx_receipt_booking (booking_id, received_at)` | 3 |
| `queue_entries` | `booking_id → procurement_bookings.id` | `RESTRICT` | Unique `booking_id`; `idx_queue_centre_schedule_status (centre_id, schedule_id, queue_status, stable_sequence)` | 0 |

All declare `ON UPDATE NO ACTION`. Their full DDL, check constraints, unrelated foreign keys, indexes and column definitions must be preserved unchanged by the booking-table rebuild.

### 3.2 Soft references and indirect references

These are **not declared foreign keys** to bookings, but must be considered during preservation checks:

- `notifications.booking_id` is a nullable integer containing booking references. It has no FK to bookings. Existing rows include `booking_id = 1` as well as nulls. The notification table and all its rows/values must remain unchanged.
- `admin_activity_audit.entity_type/entity_id` can identify a booking or another entity using text fields; there is no FK. Preserve all audit rows and values.
- Other records reach bookings through related entities, such as a token or receipt; all their direct references are covered above.

### 3.3 Parent indexes, uniqueness, constraints and triggers

Current explicit indexes on `procurement_bookings`:

- `idx_booking_request_status (booking_request_status)`
- `idx_booking_request_status_pending (booking_request_status)` — same non-partial key as the prior index; preserve or remove only under a separately reviewed index decision, not incidentally during this rebuild.
- `idx_booking_schedule_status (schedule_id, status)`
- `idx_procurement_bookings_farmer (farmer_id, created_at)`
- `idx_procurement_bookings_schedule_queue (schedule_id, queue_sequence)`

Current autoindexes/uniqueness:

- Primary key `id` (`INTEGER PRIMARY KEY AUTOINCREMENT`).
- Unique `public_ref`.
- Legacy unique `(submission_id, schedule_id)` — must be removed.

No triggers or views were found. There is no declared FK from `approved_by_admin_id` to `admin_users`; do not silently add/drop one as part of this migration.

## 4. Target booking request identity

### 4.1 Column and legacy nullability

Recommended new column:

```sql
request_idempotency_key TEXT NULL
```

Recommended uniqueness:

```sql
CREATE UNIQUE INDEX ux_procurement_bookings_request_idempotency_key
ON procurement_bookings (request_idempotency_key)
WHERE request_idempotency_key IS NOT NULL;
```

The partial unique index allows all migrated historical rows to have `NULL` because their original request-intent UUIDs are unknowable; SQLite unique indexes permit multiple nulls in this design. Do not invent historical keys or change old booking content. Every new booking creation must supply a non-null canonical UUID. Unique `public_ref` stays in the rebuilt table.

A future validation check can require the canonical UUID text form for non-null values (36 characters, hyphens in canonical positions, hex characters), but application code must also parse/canonicalize UUIDs. The exact SQL `CHECK` expression should be validated against the supported SQLite versions before adoption. The identity should be opaque and contain no farmer or booking data.

### 4.2 Intent creation and retry contract

- Generate a UUID **once** when the user creates a booking-request intent, before its first submission.
- Keep that UUID with the same intent across transport retries, refresh/retry handling, and uncertain responses. A retry must not generate a replacement UUID.
- A deliberately new request for an unapproved balance gets a fresh UUID even when `submission_id` and `schedule_id` are the same as the prior request.
- Bind the UUID to an immutable request payload, at minimum farmer, submission, schedule and requested quantity; include any request fields whose change would constitute a different intent. If a previously used UUID is sent with different intent fields, reject it as a conflict; do not treat it as an update to the original booking.
- On a matching retry, return or display the original booking result. Do not re-run capacity reservation, token generation, notifications, or other side effects.
- A collision with an existing key and a different payload is a `409 Conflict` and is audited/logged without revealing another farmer's booking data.

The proposed key belongs on `procurement_bookings` and is unique per request intent; do not reintroduce unique `(submission_id, schedule_id)` or an equivalent index. Do not add a partial unique constraint on those two columns for “active” statuses: that would still prevent separate legitimate requests while an earlier request is active/pending/approved.

### 4.3 Database guard strategy

The unique index provides the concurrency-safe duplicate-key guard. The service must handle unique-key conflict by reading the existing booking in the same appropriate transaction and comparing its immutable intent payload. Matching payload means idempotent retry; different payload means conflict.

For enforcement that new inserts cannot omit the key, either:

1. Deploy the application change atomically with the migration and ensure every insert path supplies a UUID (recommended operational approach); or
2. Add a `BEFORE INSERT` trigger that rejects null keys after legacy rows are copied, and remove that trigger only if a later reviewed design changes enforcement.

The trigger option is stricter if an old application process might still write, but it makes old clients fail closed. Do not add it without verifying all writers and the deploy order. A nullable column without coordinated application enforcement permits new null-key writes and is not sufficient by itself for duplicate-retry protection.

## 5. SQLite table rebuild design (not executed)

### 5.1 Why a naive drop/rename is unsafe

`booking_status_history.booking_id` uses `ON DELETE CASCADE`. With FK enforcement on, dropping `procurement_bookings` can cascade-delete its two history rows (and any future rows). A simple `DROP TABLE procurement_bookings; ALTER TABLE procurement_bookings_new RENAME TO procurement_bookings;` is not acceptable without controlling FK enforcement and validating how SQLite updates dependent references. Renaming the original table first is also risky: SQLite versions may rewrite child FK definitions to the old renamed table, leaving them pointed at the wrong parent after cleanup.

### 5.2 Recommended rebuild outline for a separately approved test run

Use a migration runner with explicit version checks and a pre-operation snapshot of the disposable test DB. Rebuild only the disposable copy until the result is reviewed.

1. Confirm the source copy path, expected ledger 001–009, baseline hashes, object definitions, and row-ID manifests. Refuse to run if the destination is not the approved disposable database or the expected ledger/schema differs.
2. Close application writers. Open one dedicated SQLite connection to the disposable copy. Record `PRAGMA foreign_keys` and current `sqlite_sequence` value for `procurement_bookings` (observed `11`). Record every parent/child count and identifier set.
3. Set `PRAGMA foreign_keys = OFF` **before** beginning a transaction. SQLite does not allow toggling this setting effectively in the middle of a transaction. Check the pragma result is `0`. This is a controlled rebuild window, not a way to bypass post-migration validation.
4. Start `BEGIN IMMEDIATE` so no other writer can race the rebuild.
5. Create a distinctly named replacement table, for example `procurement_bookings_new`, with every existing column, default, `NOT NULL`, primary key, `CHECK`, and the three existing FKs and actions preserved; keep `public_ref UNIQUE`; omit only the composite unique constraint; add `request_idempotency_key TEXT NULL` and its non-null uniqueness design.
6. Copy every old column explicitly by name, including the original `id`, and set the new key to `NULL` for all legacy rows. Do not regenerate IDs, public references, status fields, timestamps or request quantities.
7. Verify inside the transaction that row count, exact booking IDs, `public_ref`, and every copied old-column value match the pre-rebuild snapshot. Verify the added key is null for all legacy rows. Check unique `public_ref` and all preserved checks.
8. Drop the old parent table **only while FK enforcement is off and within the same transaction**, after the copied rows are verified. This avoids executing the `ON DELETE CASCADE` actions against `booking_status_history`. Immediately rename the replacement table to `procurement_bookings` (the child FK SQL continues to name that canonical table name because the old table was dropped, not renamed).
9. Recreate every explicit parent index from the baseline DDL. Create the unique partial idempotency index. Preserve other child tables, indexes, triggers, and soft references unchanged. If a future insert-enforcement trigger is approved, create it after copying legacy rows.
10. Restore the `sqlite_sequence` value for `procurement_bookings` to at least the previous sequence and maximum preserved ID (`11` observed). Verify next-ID behavior on a throwaway transactional test row and roll that test insert back; do not consume or alter persistent records for validation.
11. Run structural checks and compare every parent/child row/ID/value against captured baseline manifests before commit. Ensure no child FK now points to `procurement_bookings_new` or another name.
12. Run `PRAGMA foreign_key_check` while FK enforcement is still off; it still checks declared relationships. If clean, set `PRAGMA foreign_keys = ON` outside any transaction, confirm it reads `1`, and run `PRAGMA foreign_key_check` again. Run `PRAGMA integrity_check` and require `ok`.
13. Commit only after every validation passes. If any assertion/check fails, issue `ROLLBACK` while still in the transaction, restore FK enforcement, and verify the database equals the pre-migration baseline. Do not proceed to later migration work.

**Version-dependent concern:** SQLite DDL and `ALTER TABLE` behavior vary by runtime version. The deployed and test SQLite versions must be recorded. Validate this rebuild sequence on the disposable copy under the exact runtime version before considering any production migration. If any dependent FK is rewritten unexpectedly or SQLite cannot guarantee the sequence, choose a reviewed alternative (e.g. rebuild dependent tables in a coordinated transaction) rather than improvising.

## 6. Record and relationship preservation validation

Capture before-and-after snapshots for the parent and all declared/soft-reference dependents. Compare full row contents, not only counts:

- `procurement_bookings`: count, all 19 old columns, primary keys, `public_ref`, and `sqlite_sequence`; new key null for legacy records.
- `procurement_receipts`: all columns, IDs, booking IDs, quantities and timestamps.
- `digital_tokens`: all columns, IDs, booking IDs, token values/status, and legacy verification fields/history.
- `queue_entries`: all rows/IDs/booking IDs and centre/schedule values (currently empty).
- `booking_reschedule_requests`: all rows/IDs/booking IDs/target slots (currently empty).
- `booking_status_history`: all rows/IDs and `booking_id` values (currently two rows; special CASCADE risk).
- `notifications`: all rows/IDs and nullable `booking_id` values (soft FK, currently booking-linked values exist).
- `admin_activity_audit`: all rows/IDs and entity references (generic text references).
- Check parent-child joins for missing references, wrong parent IDs, and wrong related schedules; compare declared FK definitions/actions exactly before and after.

Also compare the full `sqlite_master` table/index/trigger/view DDL, `PRAGMA table_info`, `index_list`, `index_xinfo`, `foreign_key_list`, and `sqlite_sequence` state. Expected intentional differences are only: removal of `UNIQUE(submission_id, schedule_id)`, addition of the idempotency key/unique index (and any explicitly approved UUID validation/insert trigger), and the corresponding replacement table DDL.

## 7. Required test cases

1. **Legacy data preservation:** Rebuild a fresh disposable copy; assert every old booking field, `id`, `public_ref`, and all dependent rows are identical. Confirm all legacy key values are null and no old values were synthesized.
2. **Existing public-reference uniqueness:** Attempt a duplicate `public_ref` in a rollback-only transaction; expect a uniqueness failure.
3. **Request-key uniqueness:** Insert a valid UUID key in a rollback-only transaction; a second distinct booking with the same UUID must be rejected by uniqueness.
4. **Idempotent same-intent retry:** Submit the same UUID and same immutable payload twice through the service; exactly one booking/capacity reservation and one set of side effects exists, and the retry resolves to the original booking.
5. **UUID reused with different intent:** Reuse the UUID with a changed farmer, submission, schedule or quantity; expect a conflict and no second booking or side effects.
6. **Legitimate separate request:** Use a fresh UUID for the same submission and schedule as an existing booking; the insert must succeed subject to capacity and all approved workflow rules. Do not rely on testing only different quantities; prove same pair acceptance.
7. **Concurrent duplicate retry:** Two concurrent requests with the same UUID result in one booking and one set of effects; the other resolves as idempotent retry/conflict according to payload comparison.
8. **Different UUIDs same pair:** Distinct request intents for the same submission/schedule are not rejected by a pair-based index. Capacity remains independently enforced.
9. **Legacy null behavior:** Multiple migrated legacy rows may retain NULL keys; new application writes must be required to provide UUIDs by the approved code/trigger deployment strategy.
10. **Foreign-key/cascade safety:** With enforcement restored, all original history/receipt/token/queue/reschedule FKs remain valid; confirm no rows were deleted by `DROP TABLE` cascade.
11. **Integrity and rollback:** `PRAGMA integrity_check='ok'`, `PRAGMA foreign_key_check` returns no rows, expected counts/IDs/schema match, and a forced failure before commit restores the pre-migration DB exactly at the logical/schema level.
12. **Sequence preservation:** A rollback-only test insert receives an ID greater than the pre-migration sequence; rollback leaves row counts and sequence at baseline.

## 8. Rollback and recovery plan

- The migration must be atomic on the disposable database. Do not commit partial DDL/data copy.
- Before a later approved test execution, preserve a separate immutable baseline snapshot and record its SHA-256; do not overwrite the source snapshot or the verified copy in place without approval. Prefer creating a new uniquely named experiment copy for each run.
- On any failure before commit: rollback the transaction, re-enable FK enforcement outside the transaction, run integrity/FK checks, and compare all baseline objects/IDs/counts. If it differs, stop and restore from the separately preserved copy; do not attempt ad hoc cleanup.
- After commit but failed validation: do not continue. Restore the pre-migration disposable snapshot as a whole, verify its hash/schema/ledger and integrity, and preserve the failed experiment separately only if approved.
- Never use deleting/reinserting bookings as rollback; it risks changing IDs, cascades and histories.
- Live database changes require a separate explicit approval and separate backup/maintenance plan. This design does not authorize them.

## 9. Future application changes required (not implemented)

- Add a request-intent UUID generation point and persist/reuse the UUID across retries before posting.
- Pass the UUID to the booking service/database on every create path; do not generate a new UUID on each retry.
- Implement atomic idempotent create: on unique-key conflict, load the existing booking, compare immutable intent fields, return existing result for an exact retry, otherwise return conflict.
- Ensure repeated requests do not reserve capacity twice or duplicate token, notification, status-history or audit side effects.
- Ensure a fresh request UUID is generated for a deliberate balance resubmission.
- Coordinate deployment with the new nullable legacy column and any approved null-key guard trigger; all application writers must be upgraded or deliberately fail closed.
- Update booking form, API/route validation, service-layer transaction logic, and tests. No application changes were made in this phase.

## 10. Approval gate

This design is ready for review only. Approval is still required before executing any migration on the disposable copy, selecting whether a null-key trigger is part of the migration, or making application-code changes. No SQL-changing action has been performed; stop here pending approval.
