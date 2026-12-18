# HarvestLink Backend Integration — Phase 0 Readiness Audit

**Audit date:** 2026-12-18  
**Scope:** Safety, backup, architecture reconciliation, workflow and schema audit only. No Phase 1 implementation, migrations, record changes, dependency changes, or `.gitignore` changes were performed.

## Executive outcome

**Phase 0 evidence collected; implementation is not ready to start.** The active SQLite database was backed up and the backup passed SQLite integrity verification. The live schema is materially richer than the checked-in `database/schema.sql`, has migration history 001–009 but no migration source files, and contains schema/business-state mismatches. The UI is largely complete, but almost all Procurement Centre operations remain browser previews; the one substantive Admin write endpoint has no Admin authentication or centre authorization and has receipt/status logic that conflicts with V3.

A Git safety checkpoint was created as commit `ba1bdb35bfa8e079fbd428b7ca66a6cbea17b6b2` after preserving the reviewed source/UI changes and excluding ignored database, environment, virtual-environment, and editor data. The branch is one commit ahead of `origin/main` and the working tree is clean.

## Finding classifications

- **Verified:** directly inspected in repository, read-only SQLite queries, or local HTTP/browser checks.
- **Partially verified:** some implementation/evidence is present, but not enough to establish full correctness or all cases.
- **Not implemented:** no working route/service/persistence found for the required behavior.
- **Requires investigation:** evidence is ambiguous, records are legacy/inconsistent, or the architecture decision/data semantics need owner confirmation.

## 1. Git safety checkpoint

### Repository state — Verified

- Repository root: `/run/media/vishnu/New Volume/harvest`.
- Branch: `main`; upstream: `origin/main`.
- Existing history inspected: one commit, `62efb73` (`Initial commit`); HEAD equals origin/main.
- No staged changes were present. `git diff --check` reported no whitespace errors.
- `.gitignore` already excludes `instance/`, `.env`, SQLite files, virtual environments, bytecode, and test/editor artifacts. It was not modified.
- Active DB and both new backups are ignored by the existing `instance/` rule. No database or backup file is tracked.
- Git identity is configured (`mudiredd`, `vishnu12shiva@gmail.com`).

### Worktree classification — Verified

**Modified tracked:** `HarvestLink/README.md`, `app.py`, `config.py`, `routes/farmer_routes.py`, `services/auth_service.py`, `static/css/farmer-pages.css`, `static/js/farmer-pages.js`, `templates/farmer/base.html`.

**Deleted tracked:** 12 WhatsApp reference JPEGs; `routes/admin_routes.py`; `services/booking_service.py`; `static/css/admin.css`; `static/css/common.css`; `static/js/admin.js`; the prior Farmer `pages` templates (auth, landing, mobile base, booking, crop, dashboard, schedule, status, token, role selection); `templates/shared/home.html`; and `tests/__init__.py` plus `tests/test_app.py`.

**Untracked:** V3 architecture plan; Farmer crop SVGs; Procurement Centre CSS/JS; feature-based Farmer and Procurement Centre templates. Full list was enumerated with `git ls-files --others --exclude-standard` during this audit.

**Sensitive/generated review — Verified:** No `.env`, database, backup, or bytecode candidates are in the listed untracked paths. Runtime database files are ignored. The tracked README and config contain a documented local demo account/password default; it is intended for local testing, not a production credential, but should be reviewed before deployment. The sqlite DB contains personal-looking farmer phone/name fields and admin test emails, but remains ignored and was not staged.

### Checkpoint result

**Committed successfully:** `ba1bdb35bfa8e079fbd428b7ca66a6cbea17b6b2` (`Phase 0 UI architecture checkpoint`). The commit is on `main`, directly after `62efb73`, and the working tree is clean. Ignored files remain excluded: `.venv/`, `.vscode/`, `instance/`, `.env`, SQLite and bytecode artifacts. No reset, revert, clean, stash, or discard was run. No existing commit was overwritten.

## 2. SQLite backup

### Active database — Verified

- The Flask factory defaults `DATABASE` to `instance/harvestlink.sqlite3` when no override is configured.
- Active path: `HarvestLink/instance/harvestlink.sqlite3`.
- Active file size during verification: **348,160 bytes**.
- Active file last modified at approximately `2026-12-18T13:59:13+05:30`.
- Read-only `PRAGMA integrity_check` returned `ok`; `PRAGMA foreign_key_check` returned no violations.
- Audit code opened the original DB read-only for backup and metadata inspection. No migrations or application DB writes were run by this audit. The running app and other users could independently write to it.

### Verified backups — Verified

1. `/run/media/vishnu/New Volume/harvest/HarvestLink/instance/harvestlink.phase0-20261218T143756700130.sqlite3.bak` — **348,160 bytes**, opens successfully, `integrity_check=ok`, `foreign_key_check=[]`.
2. `/run/media/vishnu/New Volume/harvest/HarvestLink/instance/harvestlink.pre-phase0-20261218T083551Z.sqlite3.bak` — **348,160 bytes**, opens successfully, `integrity_check=ok`.
3. Final audit snapshot: `/run/media/vishnu/New Volume/harvest/HarvestLink/instance/harvestlink.pre-phase0-final-20261218T084949731235Z.sqlite3.bak` — **348,160 bytes**, opens successfully, `integrity_check=ok`. It contains the same 26 user-table names and row counts reported below.

All were created with unique timestamped names using SQLite's online copy/backup API, without overwriting existing backups. No original DB modification was made. Existing historical `.bak` files were left untouched.

## 3. Project structure and separation

### Runtime and backend — Verified

```text
HarvestLink/
├── app.py                         Flask factory, Farmer blueprint, static Admin routes and procurement write endpoint
├── config.py                      environment-backed config
├── database/
│   ├── database.py                request-scoped SQLite connection and schema initializer
│   └── schema.sql                 small initial/legacy schema only
├── routes/
│   └── farmer_routes.py           Farmer routes and direct SQL
├── services/
│   └── auth_service.py            Farmer/demo authentication only
├── instance/                      ignored live SQLite DB and timestamped backups
├── reference/HarvestLink_Asset_Library/
├── static/
│   ├── assets/                    Farmer/general icons, images and crop SVGs
│   ├── css/                       design tokens and Farmer CSS
│   ├── js/                        common and Farmer JavaScript
│   └── procurement_center/        Admin CSS/JS and empty image/SVG directories
└── templates/
    ├── farmer/                    feature folders: auth, bookings, crops, dashboard, marketplace, notifications, profile, queue, reschedules, schedules, tokens; shared and partials
    ├── procurement_center/        auth, bookings, dashboard, farmers, procurement, queue, reports, rescheduling, schedules, settings, tokens
    └── shared/                    empty
```

- No `migrations/` directory or migration scripts were found. `schema_migrations` exists only in the live DB.
- `routes/admin_routes.py` and `services/booking_service.py` are deleted in the current Git worktree. No active Admin blueprint is registered; Admin page routing is embedded in `app.py`.
- `services/` lacks schedule, booking, token, queue, receipt, rescheduling, report, notification, and Admin-auth services.
- `tests/` test files are deleted in the current Git worktree. Therefore, no current tracked test suite is available to establish regression coverage.
- Admin CSS/JS is separately organized under `static/procurement_center`; Farmer templates/assets are now separately grouped by feature. `templates/shared` and Admin static image/SVG folders are empty. These may be intentional placeholders; no deletion was done.

### Farmer structure and responsive bottom navigation — Verified

- Farmer route targets and Jinja inheritance use the feature-based folders; no stale `farmer/pages/` references remained in active routes/templates after the migration.
- All 29 Farmer Jinja templates were loaded through the Jinja environment without syntax/template-loading errors.
- Browser checks at 320, 375, 430, 768, 1024, 1366, and 1920 px confirmed one fixed five-item Farmer nav, within the viewport, with routes: Home `/farmer/`, Schedules `/farmer/schedule`, Bookings `/farmer/bookings`, Track `/farmer/queue`, Profile `/farmer/profile`.
- My Bookings has no Submitted Crops, Digital Tokens, or Reschedules sections. Track opens the Farmer queue overview.
- UI checks establish navigation/rendering only; they do not prove queue data is operationally correct.

### Duplicates, unused and disconnected assets — Requires investigation

- Legacy `bookings` overlaps with `procurement_bookings`; `procurement_schedules` overlaps conceptually with `procurement_slot_schedules`; demand/offer tables are empty and appear disconnected from the current slot-booking flow.
- `templates/farmer/bookings/confirmed.html`, `bookings/details.html`, `crops/submitted.html`, and the marketplace templates have no matching active render targets identified in the Farmer routes; some may be intended future pages or are linked indirectly. Do not remove without reference/call-site audit.
- `templates/farmer/partials/dashboard-content.html` is active through the new dashboard template. `templates/farmer/shared/mobile-bottom-nav.html` is used by Farmer pages.
- Empty shared/Admin static directories and unused/deleted legacy files should be reconciled in a separate approved cleanup, not Phase 0.

## 4. Existing backend functionality and UI-to-backend matrix

| Feature | Classification | Evidence and actual connection |
|---|---|---|
| Farmer registration | **Partially verified** | `POST /farmer/register` validates basic fields, inserts `farmers`, hashes password with Werkzeug, commits/rolls back, then sets session. No email/phone verification; uniqueness handled via DB exception. |
| Farmer login | **Partially verified** | `POST /farmer/login` authenticates active SQLite farmer via `services/auth_service.py`; optional demo auth is config-driven. Session is cleared then populated. |
| Farmer profile | **Partially verified** | Profile GET reads farmer row. Edit POST updates SQLite. Password POST checks current hash and updates hash. No transactional abstraction; demo profile is not editable through DB. |
| Crop submission | **Partially verified** | Farmer POST inserts `submissions`; edit/delete are owner-scoped and constrained to unbooked rows. Input validation differs across create/edit; create accepts arbitrary crop/unit and uses float quantity. |
| Procurement schedule display | **Partially verified** | Farmer route reads published/open `procurement_slot_schedules`; computes available quantity from `booked_quantity_kg`, which currently includes pending requests. |
| Farmer booking request | **Partially verified** | Route inserts `procurement_bookings` as Pending and updates slot and submission booked totals in one implicit transaction with rollback. No `BEGIN IMMEDIATE` or conditional capacity update; pending requests incorrectly reserve capacity. |
| Booking list/status | **Partially verified** | Farmer-scoped booking SELECT, but status/history behavior reflects existing fields and legacy state; queue sequence is shown as position even without queue entry. |
| Admin registration/login | **Frontend-only / not implemented** | GET routes render UI. No Admin POST login/register route, authentication service, session, or provisioning CLI found. Browser JS is preview behavior. README mentions CLI commands that were not found in app command registration. |
| Admin-centre membership/access | **Not implemented** | Membership table and sample mappings exist, but no Admin session or centre authorization. |
| Admin dashboard | **Frontend-only** | Static page and sample statistics; profile name can be localStorage-driven. No dashboard query route. |
| Manage farmers | **Frontend-only** | Generated/sample records and browser rendering. No Admin read/write API. |
| Create/publish schedules | **Frontend-only** | JS draft/publish state uses localStorage; no persistence endpoint. Existing DB slots are separate seeded/manual data. |
| Booking approval/rejection | **Frontend-only** | JS sample bookings and localStorage. It calculates approval in browser; no Admin decision endpoint. |
| Automatic digital token generation | **Not implemented in backend** | Table contains one historical token. Browser booking preview can generate mock tokens; no SQLite approval-triggered generation service. |
| Token verification | **Frontend-only** | Queue JS validates mock tokens and persists browser state. No Admin verification endpoint. DB has `verified_at` and `verified_by_admin_id`, but no route operates them. |
| Queue management | **Frontend-only** | LocalStorage-backed queue simulation. `queue_entries` and `queue_action_history` are empty. Farmer queue read route uses `procurement_bookings.queue_sequence`, not queue entries. |
| Procurement receipts/update | **Partially connected; unsafe/incomplete** | `/procurement-center/procurement` reads centre 1 schedule and receipt data. POST update writes schedule cumulative received amount, receipt row, and first approved booking only. No Admin auth/centre context; hardcoded actor/admin and centre IDs; missing schedule-level completion and multi-booking allocation; no immediate transaction/conditional guard. |
| Procurement status | **Partially connected** | Procurement endpoint updates first approved booking status when receipts reach approved total. It does not consistently distribute receipt quantity or synchronize schedule, queue, token, status history, notification, audit. |
| Rescheduling requests | **Partially connected for read; otherwise frontend-only** | Farmer GET reads DB requests. Farmer POST only redirects; Admin page uses localStorage, no review endpoint. Current records table is empty. |
| Notifications | **Partially connected** | Farmer GET reads SQLite. Mark-read POST endpoints only redirect and do not update `is_read`. Admin token preview creates browser notifications only. |
| Reports | **Frontend-only** | JS fixture records and derived charts/tables; no database report endpoint. |
| Admin profile/settings | **Frontend-only** | localStorage profile/preferences; no Admin identity/session or persistence. |
| Admin reset password | **Frontend-only** | Static/client-side form validation only. Reset token table exists but no reset route/service. |
| Farmer marketplace/demand offers | **Not implemented in active routes** | Demand/offer schema tables exist but are empty; no identified Farmer routes for offer creation/receipt lifecycle. |

## 5. Actual SQLite schema and data reconciliation

### Migration/source mismatch — Verified

- Live DB has `schema_migrations` versions `001`–`009`, applied 2026-12-16.
- No migration source directory/scripts exist in the current project tree or tracked-file inventory.
- `database/schema.sql` creates only `farmers` and legacy `bookings` plus two indexes. It does not define the 24 other live tables or their evolved columns.
- `create_app()` executes `init_db()` at startup, and `init_db()` executes this old schema with `CREATE TABLE IF NOT EXISTS`. That does not reconcile or upgrade existing live tables; adding migrations without establishing a baseline would be risky.
- No schema migration was run during this audit.

### Active table inventory and counts — Verified

There are 27 non-internal tables:

| Table | Rows | Notes |
|---|---:|---|
| `admin_activity_audit` | 4 | Admin/centre audit rows exist. |
| `admin_centre_memberships` | 3 | One row per each of three centres in current sample. |
| `admin_password_reset_tokens` | 1 | Existing token row; lifecycle/expiry/use state needs investigation. |
| `admin_users` | 3 | Test-like Admin accounts. |
| `booking_reschedule_requests` | 0 | Empty. |
| `booking_status_history` | 2 | Some history. |
| `bookings` | 0 | Legacy table. |
| `demand_change_history` | 0 | Empty demand workflow history. |
| `demand_status_history` | 0 | Empty. |
| `digital_tokens` | 1 | Token for booking 1; status is legacy `Verified`. |
| `farmer_demand_offers` | 0 | Empty marketplace workflow. |
| `farmers` | 3 | Active sample/local farmer accounts. |
| `notifications` | 6 | Rows exist; only farmer/submission have foreign keys. |
| `offer_receipts` | 0 | Empty; FK points to `farmer_demand_offers`. |
| `offer_status_history` | 0 | Empty. |
| `procurement_bookings` | 4 | 1 Approved, 3 Pending. |
| `procurement_centres` | 3 | Centres A/B/C, all active. |
| `procurement_demands` | 0 | Empty. |
| `procurement_receipts` | 3 | All for booking 1. |
| `procurement_schedule_history` | 1 | Schedule assignment history. |
| `procurement_schedules` | 1 | Submission assignment concept. |
| `procurement_slot_schedules` | 2 | Both for centre 1 and same procurement date. |
| `procurement_status_history` | 4 | FK is to submission, not slot schedule. |
| `queue_action_history` | 0 | Empty. |
| `queue_entries` | 0 | Empty. |
| `submissions` | 5 | Farmer crop records with legacy and new status columns. |
| `schema_migrations` | 9 | Versions 001–009. |

### Relationships, constraints and indices — Verified

- Foreign keys are present for core farmer→submission→booking→slot paths, slot→centre, booking→token/receipt/queue/reschedule/history, and Admin/centre membership/audit references. `PRAGMA foreign_key_check` is clean.
- `admin_centre_memberships` has `(admin_id, centre_id)` composite PK and both FKs, but **no active/effective dates and no one-active-admin-per-centre unique constraint**. Three current rows happen to map three different admins to three centres; that does not prove enforcement.
- `procurement_slot_schedules` checks positive capacity, nonnegative booked quantity, and `booked_quantity_kg <= capacity_kg`; it does not ensure the stored total is approved quantity.
- `procurement_bookings` has unique `public_ref` and `(submission_id, schedule_id)`, positive quantity/sequence, but no declared FKs for `approved_by_admin_id`; it has overlapping `status`, `procurement_status`, and `booking_request_status` fields with inconsistent vocabularies.
- `digital_tokens.booking_id` and `token_number` are unique. `verified_by_admin_id` is not a declared FK. Existing status value `Verified` differs from the V3-preferred active/used/cancelled lifecycle.
- `queue_entries.booking_id` is unique; queue row separately stores centre/schedule, but no composite FK ensures those match the linked booking. Queue tables have no data.
- `procurement_receipts` allows multiple positive receipts per booking, but has no idempotency/duplicate-submission key. It links to booking and Admin, and schedule is only derivable through booking.
- `booking_reschedule_requests` links booking and optional target schedule; table empty.
- `notifications` has nullable booking/admin/demand/offer fields without FKs for those fields; only farmer/submission FKs are declared.
- `procurement_status_history` belongs to submission and constrains lowercase values (`pending`, `scheduled`, `completed`), while operational booking/schedule statuses use other case-sensitive values. There is no `schedule_status_history` identified.
- A redundant `idx_booking_request_status_pending` index appears alongside `idx_booking_request_status`; whether they differ in SQL/partial condition should be investigated. Both were listed with explicit SQL and `partial=0` in SQLite.
- SQLite runtime `journal_mode=delete`; DB `user_version=0`. A read-only connection reports `PRAGMA foreign_keys=0` by default, while app `get_db()` explicitly enables it on each request connection. No `busy_timeout` is configured in Python source.

### Legacy and overlapping concepts — Requires investigation

- `bookings` is empty and duplicates the broad concept of `procurement_bookings`.
- `procurement_schedules` assigns a submission to a centre/date; `procurement_slot_schedules` is the published capacity/slot entity. Relationship and intended ownership need an explicit source-of-truth decision.
- `procurement_demands`/offer tables and histories are empty and represent a second demand/offer procurement concept.
- `submissions.status` coexists with `submission_status`; booking `status` coexists with `booking_request_status` and `procurement_status`; slot has both status and publish status. Historical data and allowed transitions need reconciliation.
- Notification target relationships are loose. Legacy token state `Verified` is present.

## 6. V3 business-rule verification

| # | Business rule | Finding |
|---:|---|---|
| 1 | Exactly one active Admin per centre, preserve history | **Not implemented.** Current membership table has neither active/history fields nor partial unique index. Three current mappings are one-per-centre only by observed data. |
| 2 | Admin only assigned centre data | **Not implemented.** No Admin authentication/session or centre-scoped authorization. Procurement update hardcodes centre 1. |
| 3 | Pending bookings do not reserve capacity | **Violated.** Farmer booking creation increments slot and submission `booked_quantity_kg` immediately while writing booking status Pending. Live schedule 2 has 2,700 kg booked while its bookings are all pending and approved sum is zero. |
| 4 | Approved bookings respect schedule and daily capacity | **Partially implemented / unsafe.** Browser booking approval calculates sample capacity only. Farmer request checks a pre-read available amount, but does not atomically condition/update the capacity; no server-side Admin approval path. DB slot check only enforces stored booked ≤ capacity. |
| 5 | Admin manually approves quantities | **Frontend-only.** Browser mock approval only; no persisted approval endpoint or approval amount operation. |
| 6 | Token automatically generated after approval | **Not implemented in backend.** A historical token exists; Admin JS preview can generate a mock token. No approval transaction or token service. |
| 7 | Token alone does not enter queue | **Partially represented in schema; not operationally verified.** Separate queue table exists and is empty; mock queue uses browser state. No persisted event path to assert rule. |
| 8 | Admin verifies token before queue entry | **Frontend-only.** Mock verification in JS. DB fields exist for token verified timestamp/admin, but route does not write them and no Admin auth. |
| 9 | FIFO plus manual queue reorder | **Partially represented.** Queue sequence in bookings and stable/current position in queue schema; no queue rows or server operations. Farmer queue view derives a position from booking sequence, not queue. |
| 10 | Actual received quantity separate from approved quantity | **Partially represented.** Separate booking/schedule received fields and receipt rows exist. Endpoint records a receipt, but all schedule receipt quantities are assigned to the first approved booking. |
| 11 | Booking fulfilment and schedule completion separate | **Violated/incomplete.** Endpoint marks a booking Completed when schedule cumulative receipt reaches total approved quantity; schedule status is not independently completed. |
| 12 | Schedule completion based on actual vs required schedule quantity | **Violated.** UI/API validation compares received cumulative quantity to approved booking total, not required `capacity_kg`; schedule status is not updated. |
| 13 | Receipt recording during procurement | **Partially implemented.** Admin update endpoint writes receipt rows; lacks auth/centre isolation and robust allocation/transaction strategy. |
| 14 | Queue completion follows procurement completion | **Not implemented.** No persisted queue workflow; queue table empty and receipt endpoint does not synchronize queue. |
| 15 | SQLite concurrency: BEGIN IMMEDIATE, busy timeout, conditional updates, rollback | **Partially implemented.** Some Farmer POSTs and procurement endpoint commit/rollback. No `BEGIN IMMEDIATE`, `busy_timeout`, or conditional capacity update found. |

## 7. Workflow connectivity maps

### Farmer — Verified routes and breakpoints

`Registration` → SQLite insert/password hash/session (connected, basic validation) → `Login` → SQLite password verification/session (connected; demo option) → `Dashboard` → SQLite crop/progress reads, but no fully account-specific queue snapshot in UI → `Add Crop Details` → SQLite insert (connected) → `View Procurement Schedules` → DB SELECT (connected, but availability polluted by pending requests) → `Book Slot` → pending booking and counters written (partially connected, capacity bug and concurrency gap) → `Booking Status` → farmer-scoped DB read (connected) → `Digital Token` → DB read only; no automatic approval/token workflow → `Centre Arrival` → Admin token check is JS/localStorage; no server event → `Queue Tracking` → Farmer booking-sequence view is DB-backed but queue table untouched; Admin queue is browser preview → `Procurement Status` → partial receipt endpoint writes DB without Admin authorization and incomplete sync → `Rescheduling` → farmer POST just redirects; Admin review is localStorage → `Notifications` → read route queries DB; mark-read POSTs are no-ops; no reliable transactional event notifications.

### Admin — Verified routes and breakpoints

`Registration/Login` → GET-only static pages; no credential processing/session → `Dashboard` → static/JS data → `Manage Farmers` → sample JS records → `Create Procurement Schedule` → localStorage draft/publish → `Manage Booking Requests` → mock records/localStorage → `Approve Booking` → browser-only calculation, mock token/notification → `Verify Token` → browser-only → `Manage Queue` → browser-only → `Update Procurement` → only workflow with substantive DB read/write; fixed centre/Admin IDs, limited checks and incomplete synchronization → `Manage Rescheduling` → browser localStorage → `Reports` → fixture data → `Profile & Settings` → browser localStorage → `Reset Password` → client validation only. All Admin page routes are public GET routes with no centre authorization.

## 8. Architecture/data risks

- **Critical / Verified:** no Admin authentication/session or centre-level authorization, including procurement write endpoint.
- **Critical / Verified:** hardcoded `centre_id=1` and `received_by_admin_id=1`; centre name fallback is hardcoded.
- **Critical / Verified:** pending requests consume booking counters and reduce shown schedule availability.
- **Critical / Verified:** SQLite schema source does not represent live schema; no migration scripts despite runtime migration ledger.
- **High / Verified:** direct SQL and business rules are in Farmer routes and `app.py`; only Farmer auth is in a service. Required domain service layer is absent.
- **High / Verified:** no `BEGIN IMMEDIATE`, configured busy timeout, or conditional capacity update. Receipt/read-check/write can race.
- **High / Verified:** procurement receipt allocation picks the first approved booking, not the booking being weighed or a controlled schedule allocation.
- **High / Verified:** update endpoint status target uses approved total rather than required schedule quantity and does not complete schedule record.
- **High / Verified:** no persisted booking approval/rejection, token verification, queue, reschedule review, Admin password reset, report query or notifications-read write.
- **High / Verified:** dashboard/date/capacity and Admin lists/reports contain static fixtures; localStorage is used for preview business state across bookings/tokens/queue/schedules/reschedules/profile.
- **High / Verified:** booking request capacity check is based on earlier reads and arithmetic float conversion; no atomic revalidation at insert/update.
- **High / Verified:** inconsistent status columns/casing and lifecycle ownership; histories do not consistently attach to slot/queue/receipt actions.
- **High / Verified:** quantity conversion conventions vary. DB stores kg for operational bookings/capacities; UI uses quintals. Farmer routes use float values and `startswith("quintal")`; Admin procurement converts qtl to kg. Legacy submissions store a REAL quantity/unit. Validation and rounding need central rules.
- **High / Verified:** dates use ISO text and SQLite UTC-ish `CURRENT_TIMESTAMP`, while UI uses browser local `Date()` and Python `date.today()`; no centre timezone policy.
- **Medium / Verified:** Farmer token detail can synthesize a “Pending” fallback for missing token; Farmer queue route lacks explicit token/approval eligibility gating; reschedule GET can render arbitrary reference without an ownership lookup.
- **Medium / Verified:** notification mark-read endpoints do not persist changes. Form CSRF is global for unsafe requests outside TESTING, but this does not replace authentication or authorization.
- **Medium / Verified:** session secret falls back to a newly generated random key if not configured (sessions invalidate across restarts); demo password default is documented/configured for local use.
- **Medium / Verified:** old browser fixture data is duplicated across Admin JS feature files and cross-feature state via localStorage, not a canonical server source.
- **Requires investigation:** whether historical “Verified” token means used/check-in or only verified arrival; whether two schedule entities are both required; how old rows should be normalized; intended maximum active Admin assignment cardinality and replacement history policy.
- **Broken navigation:** current feature-based Farmer bottom nav works at tested widths. Other links/workflows still point to no-op or preview behavior (e.g. rescheduling POST); legacy marketplace route connectivity is uncertain.

## 9. Critical dependencies and proposed Phase 1 plan (recommendation only)

**Do not start Phase 1 until this report and the V3 decisions are reviewed and explicitly approved.** Recommended order after approval:

1. Establish canonical live-schema baseline from backed-up DB; restore/copy the DB for experiments; recover or recreate auditable migration scripts from 001–009 evidence. Do not rely on `CREATE TABLE IF NOT EXISTS` as migrations.
2. Confirm Admin identity, provisioning/reset process, and exactly-one-active-membership semantics (including historical effective dates) with the owner.
3. Implement Admin authentication and session lifecycle; derive Admin’s centre from active membership on the server, never from request/localStorage. Add centre-scoped authorization tests before exposing any existing endpoint.
4. Secure or disable the current public procurement write endpoint until Admin auth and centre context are enforced.
5. Create focused test fixtures from a copied DB and tests for unauthorized/no-membership/cross-centre access; retain pre-change row counts and foreign-key/integrity baselines.
6. No schema changes or migration execution are part of this Phase 0 report. The later pending-capacity reconciliation and operational workflows should proceed only in their approved phases and against a copied DB first.

## 10. Phase 0 verification record

- Active app Flask routes inspected; live SQLite inspected read-only.
- Two timestamped online backups created and independently opened; both integrity checks passed.
- Live schema metadata, explicit indexes, foreign keys, table counts, representative operational rows, membership assignments, and migration versions inspected.
- Farmer templates compiled; main Farmer routes rendered in Flask test client. Browser navigation measured at seven viewport widths.
- Python compilation succeeded for `app.py` and `routes`; no migration was run and no schema or live record was intentionally changed.
- Procurement Centre Admin UI was categorized from route declarations, markup/JavaScript evidence, localStorage keys, and the sole procurement JSON write handler. No Admin operation was assumed persistent from UI appearance alone.
