# Phase 1.2 — Disposable Database Copy Verification

**Result:** PASS — disposable test copy created and verified. This report documents read-only verification of the source and copied database; no migrations or schema changes were performed.

## Safety and scope

- Flask application was not started; `init_db()` was not invoked.
- No migration was executed and no existing database records were changed.
- The active database and existing backups were only inspected read-only.
- The destination did not exist before copy creation. It was created exclusively, without overwriting an existing file.
- The copy is outside `instance/`.

## Source and destination

| Item | Path | Size | SHA-256 |
|---|---|---:|---|
| Authoritative source snapshot | `instance/harvestlink.phase0-20261218T143756700130.sqlite3.bak` | 348,160 bytes | `6ae4164c34cdb48894b9878b49c18a4c5a5b4bfb68ba00198483ad4ef63b8388` |
| Disposable test copy | `testing/phase1/harvestlink_test.sqlite3` | 348,160 bytes | `28844ceaa97ca7642578d2e5c7f6811bcf6711cf7052bcc7d400c72ae8e36128` |

Source SHA-256 was checked before copying and after copying; both values were `6ae4164c34cdb48894b9878b49c18a4c5a5b4bfb68ba00198483ad4ef63b8388` (matches the approved expected hash). Source file size also remained 348,160 bytes.

SQLite's online backup API copied from a read-only source connection to the newly and exclusively created destination. Source journal mode was `delete`. No `-wal`, `-shm`, or `-journal` sidecar was present for the authoritative snapshot; no sidecar was present for the active database at preflight. The source ledger contained versions 001–009.

The source and copy SHA-256 hashes differ, but exact logical comparison confirms all table names, row counts, schema objects/DDL (including indexes and constraints), migration rows, important IDs, and inspected dependent foreign keys match. SQLite's backup operation can result in different file-level bytes despite equivalent database contents.

## Table counts and row counts

Source and copy have the same 27 non-internal tables and counts:

| Table | Rows | Table | Rows |
|---|---:|---|---:|
| `admin_activity_audit` | 4 | `admin_centre_memberships` | 3 |
| `admin_password_reset_tokens` | 1 | `admin_users` | 3 |
| `booking_reschedule_requests` | 0 | `booking_status_history` | 2 |
| `bookings` | 0 | `demand_change_history` | 0 |
| `demand_status_history` | 0 | `digital_tokens` | 1 |
| `farmer_demand_offers` | 0 | `farmers` | 3 |
| `notifications` | 6 | `offer_receipts` | 0 |
| `offer_status_history` | 0 | `procurement_bookings` | 4 |
| `procurement_centres` | 3 | `procurement_demands` | 0 |
| `procurement_receipts` | 3 | `procurement_schedule_history` | 1 |
| `procurement_schedules` | 1 | `procurement_slot_schedules` | 2 |
| `procurement_status_history` | 4 | `queue_action_history` | 0 |
| `queue_entries` | 0 | `schema_migrations` | 9 |
| `submissions` | 5 |  |  |

## Migration ledger

Source and copy match exactly:

| Version | Applied at |
|---|---|
| 001 | 2026-12-16 09:10:00 |
| 002 | 2026-12-16 11:31:11 |
| 003 | 2026-12-16 13:16:41 |
| 004 | 2026-12-16 14:52:14 |
| 005 | 2026-12-16 15:54:06 |
| 006 | 2026-12-16 15:55:03 |
| 007 | 2026-12-16 16:56:17 |
| 008 | 2026-12-16 17:31:08 |
| 009 | 2026-12-16 17:37:11 |

## Integrity, schema, constraints, and relationships

| Check | Source | Test copy |
|---|---|---|
| `PRAGMA integrity_check` | `ok` | `ok` |
| `PRAGMA foreign_key_check` | no rows | no rows |
| Table names and row counts | 27 tables; see above | exact match |
| Schema objects/DDL, indexes, constraints | baseline | exact match |
| Inspected dependent foreign keys | baseline | exact match |

The copied `procurement_bookings` table still contains the legacy `UNIQUE (submission_id, schedule_id)` constraint. It has not been removed or replaced.

## Important record ID comparisons

Source and copy match exactly:

- Booking IDs and `public_ref`: `1 / BKG-977D040B7F`, `7 / BKG-05CDAC3442`, `10 / BKG-D109EE454C`, `11 / BKG-FE49097285`.
- Procurement receipt IDs: `1, 2, 3`.
- Digital token IDs: `1`.
- Booking status-history IDs: `1, 2`.
- Procurement status-history IDs: `1, 5, 10, 11`.
- Procurement schedule-history ID: `2`.
- Admin activity audit IDs: `1, 2, 3, 4`.

All inspected FK relationships for receipts, tokens, booking history, queue entries, reschedule requests, and notifications matched between source and copy.

## Active database and existing backups

The active database `instance/harvestlink.sqlite3` was not written. Its SHA-256 at the end of verification remained `6ae4164c34cdb48894b9878b49c18a4c5a5b4bfb68ba00198483ad4ef63b8388` and its size remained 348,160 bytes, matching the pre-copy value recorded during source verification. Existing backups were not modified or overwritten.

## Stop point

The disposable test database is ready for a separately approved migration experiment. No migration design was executed, no SQLite table rebuild was performed, and no further database action was taken.
