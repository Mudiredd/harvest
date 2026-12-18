# Phase 0 — Farmer and Procurement Centre Architecture Discovery

**Date:** 2026-12-18  
**Scope:** Read-only inventory and route/component discovery. No files were moved, renamed, deleted, rewritten, or redesigned for this supplement. The existing Farmer mobile-first UI and Admin-specific styling remain separate.

## Classification and evidence rules

- **Verified** means the file tree, Jinja source, route decorator, or asset reference was directly inspected.
- **Not implemented / no route found** means no matching route function or template render call was located in `app.py` or `routes/farmer_routes.py`; it does not assert that a future route was never planned.
- Page-to-style/script dependencies are HTML references. The Farmer page inherits global dependencies from its base; Admin pages currently declare dependencies individually.
- This is not a backend integration phase. Endpoint mapping does not imply persistence or authorization.

## 1. Complete Farmer template tree

```text
templates/farmer/
├── auth/
│   ├── forgot_password.html
│   ├── login.html
│   ├── register.html
│   └── verify_otp.html
├── bookings/
│   ├── confirmed.html
│   ├── details.html
│   ├── form.html
│   ├── index.html
│   └── request_status.html
├── crops/
│   ├── form.html
│   └── submitted.html
├── dashboard/
│   └── index.html
├── marketplace/
│   ├── demand_detail.html
│   ├── my_offers.html
│   ├── offer_detail.html
│   └── opportunities.html
├── notifications/
│   └── index.html
├── partials/
│   └── dashboard-content.html
├── profile/
│   └── index.html
├── queue/
│   └── detail.html
├── reschedules/
│   ├── form.html
│   └── index.html
├── schedules/
│   └── index.html
├── shared/
│   └── mobile-bottom-nav.html
├── tokens/
│   ├── detail.html
│   └── index.html
├── base.html
├── landing.html
└── role-selection.html
```

This lists all files found recursively in `templates/farmer` at audit time, including currently unwired templates.

## 2. Farmer shared components and reuse

| Component | Purpose/dependencies | Confirmed consumers | Reuse assessment |
|---|---|---|---|
| `farmer/base.html` | Shared HTML head, mobile viewport, fonts, Farmer CSS (`design-tokens.css`, `farmer-pages.css`), shared JS (`common.js`, `farmer-pages.js`), and `title`/`screen` blocks. | All 27 route/page templates extend it; `dashboard-content.html` itself also declares inheritance, see below. | Genuine shared layout; preserves the Farmer portal-wide mobile-first visual language. |
| `farmer/shared/mobile-bottom-nav.html` | Five destinations: Home, Schedules, Bookings, Track queue, Profile. `active_page` selects current state. Uses SVG/icons from `asset_library` plus `static/assets/icons/document.svg`. | Direct include found in `bookings/details.html`, `bookings/index.html`, `marketplace/my_offers.html`, `marketplace/opportunities.html`, `notifications/index.html`, `partials/dashboard-content.html`, `profile/index.html`, `queue/detail.html`, `reschedules/index.html`, `schedules/index.html`, `tokens/index.html`. | Genuine reusable component, shared across 11 source templates. Marketplace includes are latent because those pages have no active render routes. |
| `farmer/partials/dashboard-content.html` | Contains the entire dashboard screen: welcome/header, quick actions, submitted crops, progress summary, dialog, and bottom-nav include. | Included by `dashboard/index.html`. | Reuse is not established (one consumer). It contains a full `<main>` document-screen fragment but also has `{% extends "farmer/base.html" %}` and a `screen` block. In the actual dashboard include, that inheritance is redundant and makes the component boundary less clear. No duplicated second dashboard markup was found in the active dashboard entry template. |
| `static/js/common.js` | Global client behaviors (read source before attributing exact components); loaded from Farmer base. | All Farmer pages through base. | Shared script, not a Jinja component. |
| `static/js/farmer-pages.js` | Farmer form, tab/dialog, and preview behaviors; loaded from Farmer base. | All Farmer pages through base. | Shared script, includes some page-scoped handlers guarded by element selectors. |
| `static/css/design-tokens.css` | Shared design-token definitions. | All Farmer pages through base. | Shared across Farmer pages only in current references. |
| `static/css/farmer-pages.css` | Farmer mobile-first screen/page styles including fixed nav and page styles. | All Farmer pages through base. | Shared Farmer stylesheet; no Admin template references it. |

**Other shared locations:** `static/shared/` has no files. `templates/shared/` has no files. There is no shared Jinja layout currently used by Admin pages. No Farmer/Admin CSS or JS cross-import was found in page source; both portals do use the common asset-library route for branding/icons.

### Farmer navigation verification

A browser run at 320, 375, 430, 768, 1024, 1366, and 1920 px confirmed the nav is `position: fixed`, five items, and does not exceed the viewport. The nav target URLs are `/farmer/`, `/farmer/schedule`, `/farmer/bookings`, `/farmer/queue`, `/farmer/profile`. Existing responsive design remains unchanged in this audit.

## 3. Farmer page-to-route and dependency map

All route-backed Farmer pages inherit these dependencies unless noted: Google Fonts Inter/Poppins; `static/css/design-tokens.css`; `static/css/farmer-pages.css`; `static/js/common.js`; `static/js/farmer-pages.js` (via `templates/farmer/base.html`). Navigation entry points below are verified from route/template links where present; a route can be reachable through other Farmer UI links too.

| Template | Route / endpoint / blueprint | Parent or component | Page-specific CSS/JS and assets | Navigation and connectivity |
|---|---|---|---|---|
| `landing.html` | `GET /`, endpoint `home`, app route in `app.py` | `farmer/base.html` | Inherited Farmer CSS/JS; bundled illustration/logo asset refs | Welcome screen; entry to role choice. UI route. |
| `role-selection.html` | `GET /choose-account`, endpoint `choose_account`, app route | Farmer base | Inherited dependencies; asset-library icons/art | Links Farmer login and Procurer login. UI route. |
| `auth/login.html` | GET/POST `/farmer/login`, `farmer.login`/`farmer.login_submit`, Farmer blueprint | Farmer base | Inherited; asset-library auth icons | Linked from role choice/profile redirects. Login POST checks Farmer auth service/SQLite or configured demo. |
| `auth/register.html` | GET/POST `/farmer/register`, endpoint `farmer.register`, Farmer blueprint | Farmer base | Inherited; asset-library auth icons | Linked from login. POST inserts Farmer in SQLite. |
| `auth/forgot_password.html` | GET `/farmer/forgot-password`, `farmer.forgot_password`; also rendered by GET `/farmer/reset-password`, `farmer.reset_password` | Farmer base | Inherited; landscape/icon assets | Login links to it. Form posts to `farmer.forgot_password`, which is GET-only. Reset-password handler reuses this same template. |
| `auth/verify_otp.html` | GET `/farmer/verify-otp`, `farmer.verify_otp` | Farmer base | Inherited; inherited JS has OTP-input UI behavior | Forgot-password page may link here. Form posts to same GET-only endpoint; no OTP POST handler found. |
| `dashboard/index.html` | GET `/farmer/`, `farmer.dashboard`, Farmer blueprint | Farmer base; includes `partials/dashboard-content.html` | Inherited; crop SVGs in `static/assets/images/crops/`, farmer illustration, nav icons | Main Farmer navigation entry. Data reads submissions/progress/tokens/reschedule lists. |
| `partials/dashboard-content.html` | No route; included by dashboard index | Declares base inheritance and screen block despite being included; contains full main screen | Inherited through dashboard; crop SVGs/icons; nav include | One consumer. Includes quick-action links and bottom nav. Naming/inheritance boundary merits review. |
| `profile/index.html` | GET `/farmer/profile`, `farmer.farmer_profile` | Farmer base; bottom-nav include | Inherited; farmer illustration and nav icons | Header/dashboard/nav Profile. Forms target profile edit/password/logout routes. |
| `crops/form.html` | GET `/farmer/crops/new`, `farmer.crop_submission`; POST same path, `farmer.crop_submission_submit`; GET/POST `/farmer/crops/<submission_id>/edit`, `farmer.edit_crop_submission` | Farmer base | Inherited; crop SVGs and field art | Dashboard action, schedule booking form link. Create/edit data stored in SQLite. |
| `crops/submitted.html` | No render route found | Farmer base | Inherited; confirmation artwork | Links to matching schedules and dashboard; currently no matching route render call. |
| `schedules/index.html` | GET `/farmer/schedule`, `farmer.procurement_schedule` | Farmer base; bottom-nav include | Inherited; calendar/icon/landscape assets | Dashboard and nav Schedules. Reads published/open slot schedules. |
| `bookings/form.html` | GET/POST `/farmer/schedule/<schedule_id>/book`, `farmer.request_schedule_booking` | Farmer base | Inherited; calendar/crop art | Schedule page booking link. POST creates pending DB booking. |
| `bookings/index.html` | GET `/farmer/bookings`, `farmer.my_bookings` | Farmer base; bottom-nav include | Inherited; nav icons/landscape | Dashboard and nav Bookings. Reads farmer’s DB bookings. |
| `bookings/request_status.html` | GET `/farmer/bookings/<public_ref>/request`, `farmer.booking_request_submitted` | Farmer base | Inherited; confirmation styling/art | Linked by pending/rejected booking card; DB read with owner filter. |
| `bookings/confirmed.html` | No render route found | Farmer base | Inherited; confirmation styles/assets | Links bookings/tokens/dashboard. Orphan candidate pending verification. |
| `bookings/details.html` | No render route found | Farmer base; bottom-nav include | Inherited; booking detail styles/icons | Has link to `farmer.view_token` without required `booking_ref`; not currently reached by a found route. |
| `tokens/index.html` | GET `/farmer/tokens`, `farmer.my_tokens` | Farmer base; bottom-nav include | Inherited; token icons | Dashboard action/nav profile-related pages. Reads tokens through Farmer-owned bookings. |
| `tokens/detail.html` | GET `/farmer/tokens/<booking_ref>`, `farmer.view_token` | Farmer base | Inherited; token/QR-related assets | Token list links with public booking reference. Route currently has fallback placeholder behavior when token missing. |
| `queue/detail.html` | GET `/farmer/bookings/<public_ref>/queue`, `farmer.booking_queue`; and GET `/farmer/queue`, `farmer.farmer_queue` | Farmer base; bottom-nav include | Inherited; hourglass/nav art | Track nav/dashboard action, plus booking/token links. Queue overview may query booking sequence rather than `queue_entries`. |
| `reschedules/index.html` | GET `/farmer/reschedules`, `farmer.my_reschedules` | Farmer base; bottom-nav include | Inherited; calendar-clock icon | Dashboard/booking links. Reads DB reschedule requests. |
| `reschedules/form.html` | GET/POST `/farmer/bookings/<public_ref>/reschedule`, `farmer.reschedule_booking` | Farmer base | Inherited; calendar assets | Queue/token/booking workflows. POST currently redirects only. |
| `notifications/index.html` | GET `/farmer/notifications`, `farmer.notification` | Farmer base; bottom-nav include | Inherited; bell/nav assets | Dashboard header link. GET reads DB; read POST routes are separate and do not persist read state. |
| `marketplace/opportunities.html` | No render route found; template references `farmer.opportunities` | Farmer base; bottom-nav include | Inherited; marketplace images/icons if any | Endpoint refs unresolved; no matching route functions found. |
| `marketplace/demand_detail.html` | No render route found; references opportunity endpoint | Farmer base | Inherited | No active route. |
| `marketplace/my_offers.html` | No render route found; references offer detail endpoint | Farmer base; bottom-nav include | Inherited | No active route. |
| `marketplace/offer_detail.html` | No render route found; references my-offers endpoint | Farmer base | Inherited | No active route. |

### Farmer route-only handlers without standalone page

- `farmer.edit_profile` (GET redirect, POST write), `farmer.change_password`, and `farmer.logout`: return redirects, no page template.
- `farmer.crop_submission_submit` (POST), `farmer.edit_crop_submission` (GET/POST reuses crops/form), `farmer.delete_crop_submission` (POST): form/redirect behavior.
- `farmer.mark_notifications_read` and `farmer.mark_notification_read`: redirect handlers; observed code does not write read state.
- `farmer.matching_schedules`: redirects to schedule page.
- Helpers `_load_farmer_submissions`, `_load_farmer_tokens`, `_load_farmer_reschedule_requests`, `_load_dashboard_crop_progress` are not routes.

## 4. Complete Procurement Centre/Admin tree

```text
templates/procurement_center/
├── auth/
│   ├── login.html
│   └── register.html
├── bookings/
│   └── booking_requests.html
├── dashboard/
│   └── dashboard.html
├── farmers/
│   └── manage_farmers.html
├── procurement/
│   └── update_procurement.html
├── queue/
│   └── queue_management.html
├── reports/
│   └── generate_reports.html
├── rescheduling/
│   └── manage_rescheduling.html
├── schedules/
│   └── procurement_schedules.html
├── settings/
│   ├── profile_settings.html
│   └── reset_password.html
└── tokens/
    └── token_management.html
```

**Admin assets:**

```text
static/procurement_center/
├── css/
│   ├── admin-bookings.css
│   ├── admin-components.css
│   ├── admin-dashboard.css
│   ├── admin-design-tokens.css
│   ├── admin-layout.css
│   ├── admin-manage-farmers.css
│   ├── admin-profile-settings.css
│   ├── admin-queue.css
│   ├── admin-reports.css
│   ├── admin-rescheduling.css
│   ├── admin-reset-password.css
│   ├── admin-schedules.css
│   ├── admin-tokens.css
│   └── admin-update-procurement.css
├── images/  (empty at audit time)
├── js/
│   ├── admin-auth.js
│   ├── admin-bookings.js
│   ├── admin-dashboard.js
│   ├── admin-manage-farmers.js
│   ├── admin-profile-settings.js
│   ├── admin-queue.js
│   ├── admin-reports.js
│   ├── admin-rescheduling.js
│   ├── admin-reset-password.js
│   ├── admin-schedules.js
│   ├── admin-tokens.js
│   └── admin-update-procurement.js
└── svg/  (empty at audit time)
```

`static/shared/` and `templates/shared/` are empty. No Admin Jinja base or shared include was found; portal navigation/header markup is repeated in individual full-page HTML templates. Admin page CSS/JS dependencies are explicit in each template. `admin-dashboard.js` is loaded on all 11 operational Admin page templates and handles shared dashboard shell behavior; it also applies saved localStorage profile preview data.

## 5. Admin page-to-route and dependency map

All Admin templates are standalone documents (no Jinja `extends` / `include` found). Shared dependency for all 13: Google Fonts, `admin-design-tokens.css`, `admin-layout.css`, `admin-components.css`. The 11 non-auth pages additionally load `admin-dashboard.css` and `admin-dashboard.js`.

| Template | Route / endpoint / blueprint | Additional CSS / JS | Navigation and backend connectivity |
|---|---|---|---|
| `auth/login.html` | GET `/procurement-center/login`, `procurement_center_login`, app route | `admin-auth.js` | Account navigation to register. Form is client preview; no POST route. |
| `auth/register.html` | GET `/procurement-center/register`, `procurement_center_register`, app route | `admin-auth.js` | Login/register links. Form is client preview; no POST route. |
| `dashboard/dashboard.html` | GET `/procurement-center/dashboard`, `procurement_center_dashboard`, app route | `admin-dashboard.css`, `admin-dashboard.js` | Main sidebar/navigation. Data/statistics are preview/static. Update Procurement shown as disabled planned item here. |
| `farmers/manage_farmers.html` | GET `/procurement-center/farmers`, `procurement_center_manage_farmers`, app route | `admin-dashboard.css`, `admin-manage-farmers.css`; `admin-dashboard.js`, `admin-manage-farmers.js` | Sidebar nav. Sample/generated client data, no Admin DB endpoint. |
| `schedules/procurement_schedules.html` | GET `/procurement-center/schedules`, `procurement_center_schedules`, app route | `admin-dashboard.css`, `admin-schedules.css`; dashboard and schedules JS | Sidebar nav. Draft/publish preview/localStorage, no DB schedule creation endpoint. |
| `bookings/booking_requests.html` | GET `/procurement-center/bookings`, `procurement_center_bookings`, app route | `admin-dashboard.css`, `admin-bookings.css`; dashboard and bookings JS | Sidebar nav. Sample bookings/localStorage, no approval/rejection API. |
| `tokens/token_management.html` | GET `/procurement-center/tokens`, `procurement_center_tokens`, app route | `admin-dashboard.css`, `admin-tokens.css`; dashboard JS, CDN qrcodejs, `admin-tokens.js` | Sidebar nav. Browser preview state; no backend token action endpoint. |
| `queue/queue_management.html` | GET `/procurement-center/queue`, `procurement_center_queue`, app route | `admin-dashboard.css`, `admin-queue.css`; dashboard JS, CDN jsQR, queue JS | Sidebar nav. Browser verification/queue preview. |
| `procurement/update_procurement.html` | GET `/procurement-center/procurement`, `procurement_center_procurement`; POST `/procurement-center/procurement/update`, `procurement_center_procurement_update`, app routes | `admin-dashboard.css`, `admin-update-procurement.css`; dashboard and update JS | Sidebar nav on most pages; disabled span in dashboard, bookings, queue, and tokens pages. This page loads JSON data from route and POSTs updates; DB write exists but has no Admin auth/centre authorization and uses hardcoded centre/Admin IDs. |
| `rescheduling/manage_rescheduling.html` | GET `/procurement-center/rescheduling`, `procurement_center_rescheduling`, app route | `admin-dashboard.css`, `admin-rescheduling.css`; dashboard and rescheduling JS | Sidebar nav. Mock/localStorage decision state; no DB review endpoint. |
| `reports/generate_reports.html` | GET `/procurement-center/reports`, `procurement_center_reports`, app route | `admin-dashboard.css`, `admin-reports.css`; dashboard and reports JS | Sidebar nav. Fixture records/charts; no DB report service. |
| `settings/profile_settings.html` | GET `/procurement-center/profile`, `procurement_center_profile`, app route | `admin-dashboard.css`, `admin-profile-settings.css`; dashboard and profile JS | Sidebar nav. Browser localStorage profile/preferences; no Admin identity write endpoint. |
| `settings/reset_password.html` | GET `/procurement-center/reset-password`, `procurement_center_reset_password`, app route | `admin-dashboard.css`, `admin-reset-password.css`; dashboard and reset JS | Sidebar nav and profile link. Client validation; no password reset POST route. |

There is no Admin blueprint in active app registration. Admin routes are Flask application route functions declared in `app.py`. `routes/admin_routes.py` appears deleted in current Git worktree; it is not the active source for these pages.

## 6. Cross-portal comparison

| Concern | Farmer | Procurement Centre/Admin | Discovery |
|---|---|---|---|
| Page grouping | Feature folders under `templates/farmer` | Feature folders under `templates/procurement_center` | Both now group templates by feature. Farmer route renders them via blueprint; Admin via app-level routes. |
| Shared layout | `farmer/base.html` used for global mobile shell | No base template; 13 standalone HTML documents | Farmer has centralized shared dependencies; Admin duplicates document shell and navigation. |
| Reusable template components | One mobile bottom nav; one dashboard-content include | No Jinja include/extends components identified | Admin navigation/topbar markup is repeated; Farmer nav genuinely reused. |
| Styling isolation | `static/css/design-tokens.css`, `farmer-pages.css` | `static/procurement_center/css/admin-*` | Clear CSS separation; no reason to combine visual systems. |
| JS isolation | `static/js/common.js`, `farmer-pages.js` | `static/procurement_center/js/admin-*` | Clear role-specific directories. `admin-dashboard.js` is repeated shared Admin dependency. |
| Images/icons | `static/assets` plus reference asset-library route | Primarily reference asset-library route; Admin local images/SVG dirs empty | Common asset library is cross-portal; role-specific asset buckets exist. |
| Route grouping | One Farmer blueprint at `/farmer` | App-level named `procurement_center_*` functions | Admin has no blueprint despite page grouping. |
| Connectivity | Selected Farmer CRUD/auth/schedule/booking reads/writes; other lifecycle gaps | Almost all preview, with one procurement-write exception | UI presentation should not be mistaken for persistence. |
| Static shared folders | `static/shared/` empty; `templates/shared/` empty | Same shared areas are not used | Existing empty folders may be reserved; verify before any removal. |

## 7. Reuse map and duplicate markup findings

### Confirmed reuse

- `farmer/base.html`: all Farmer route-backed pages inherit it. It is the only Farmer global layout.
- `mobile-bottom-nav.html`: 11 Farmer templates include the same five-item nav. It is a genuine reusable component. On profile-related subpages, the Profile item is the parent destination for notifications, reschedules and tokens.
- Dashboard screen partial: one consumer (`dashboard/index.html`); not cross-page reuse.
- Admin shared CSS: three base stylesheets loaded by all 13 Admin pages; dashboard stylesheet and JS loaded by all 11 non-auth pages.
- Admin sidebar/topbar: markup repeated across all operational page templates. This is visual duplication rather than shared-template reuse.

### Duplicate or unclear structure

- `partials/dashboard-content.html` declares `extends` and a `screen` block while being included inside an extending dashboard page. It should be confirmed whether to make it a pure include or make it a route-level page; do not change in Phase 0.
- `bookings/confirmed.html`, `bookings/details.html`, and `crops/submitted.html` are route-unrendered templates. `bookings/details.html` has a `view_token` link missing the route’s required argument. Confirm intended lifecycle and call sites before cleanup.
- All four marketplace pages are route-unrendered and reference endpoint names not found in route definitions. They may be deferred UI, disconnected files, or future scope; confirm before wiring or renaming.
- `auth/forgot_password.html` is used for both forgot-password and reset-password GET routes; determine whether those screens represent the same phase of the flow before splitting/renaming.
- `mobile-bottom-nav.html` is in `shared/` and is a single explicit shared component. The user-provided sample showed it at the Farmer root; actual verified path is `templates/farmer/shared/mobile-bottom-nav.html`.
- `static/shared/`, `templates/shared/`, `static/procurement_center/images/`, and `static/procurement_center/svg/` are empty. Do not remove without confirming planned use.

## 8. Naming review and safe rename plan — recommendations only

No rename is proposed as an immediate action. Before any separately approved rename, update all `render_template()`, `{% extends %}`, `{% include %}`, CSS/JS `url_for('static', filename=...)`, and external asset references together; then Jinja-compile every template and exercise route/browser checks.

| Current name | Possible proposed name | Reason | References to update / verify before rename |
|---|---|---|---|
| `templates/farmer/partials/dashboard-content.html` | `templates/farmer/partials/dashboard-screen.html` **or** `dashboard-content.html` retained but made include-only | Name says content/partial, but file owns a full screen and declares base inheritance/block. Decide component boundary first. | `templates/farmer/dashboard/index.html` include; internal base inheritance/blocks; route render `farmer/dashboard/index.html`; no broad other include found. |
| `templates/farmer/auth/forgot_password.html` | `forgot_password_request.html` (only if distinct reset screen is added) | Current generic name serves both `/forgot-password` and `/reset-password`, which may represent different stages. | `farmer_routes.py` render calls in `forgot_password()` and `reset_password()`; any template links/form target; no other render refs found. |
| `templates/farmer/bookings/confirmed.html` | `confirmation.html` or retain until lifecycle decision | Filename does not establish whether it means request-created, admin-approved, or procurement-complete. | Search all `render_template` calls and template links; currently no route render found; inspect workflow/architecture decision before rename. |
| `templates/farmer/bookings/details.html` | `detail.html` or `booking_detail.html` | Inconsistent with `tokens/detail.html` and route has no matching handler; content also has unresolved route argument. | Future/legacy render call not found; template-internal `url_for('farmer.view_token')` and route signature; all booking-link callers if a route is approved. |
| `templates/farmer/crops/submitted.html` | `confirmation.html` or `submission_status.html` | Meaning is a post-submit success page, but current create handler redirects back to form and never renders it. | `farmer_routes.py` crop submission success path and template links; currently no render call. |
| `templates/procurement_center/dashboard/dashboard.html` | `index.html` | Admin directory already provides category, making repeated `dashboard/dashboard` redundant; not technically wrong. | `app.py` `procurement_center_dashboard()` render target; any admin template links only reference route endpoint. |
| `templates/procurement_center/farmers/manage_farmers.html` | `index.html` or `list.html` | Page category already says farmers; other categories use `index.html` for lists. | `app.py` `procurement_center_manage_farmers()`; route name/path unchanged; templates use route endpoint for navigation. |
| `templates/procurement_center/schedules/procurement_schedules.html` | `index.html` or `create.html` | Category says schedules; page is a create/publish preview, so clarify list vs form intent before renaming. | `app.py` `procurement_center_schedules()` and endpoint links; CSS/JS names are independent but verify static refs. |
| `templates/procurement_center/bookings/booking_requests.html` | `requests.html` or `index.html` | Category repeats “booking”; other feature folders use concise page roles. | `app.py` `procurement_center_bookings()` plus all route-based navigation; static dependencies remain namespaced. |
| `templates/procurement_center/queue/queue_management.html` | `index.html` | Category already states queue; naming differs from Farmer `queue/detail.html`. | `app.py` `procurement_center_queue()`; route navigation endpoints. |
| `templates/procurement_center/tokens/token_management.html` | `index.html` | Category already states tokens; page is listing/management. | `app.py` `procurement_center_tokens()`; route navigation endpoints; verify any hardcoded references. |
| `static/js/common.js` | retain, or `static/js/farmer-common.js` only after scope confirmation | It is currently included by Farmer base, while “common” can imply cross-portal scope. | `templates/farmer/base.html`; search all HTML/JS references first; Admin does not currently load it. |
| `static/procurement_center/js/admin-dashboard.js` | retain or `admin-shell.js` after responsibility review | It is loaded on all Admin operational pages and includes shell/profile-preview behavior beyond dashboard-only use. | All 11 operational Admin templates’ script tags; localStorage profile key and CSS/DOM selectors; verify page-level consumers. |
| `static/css/farmer-pages.css` | retain or split into Farmer base/components/page styles in a separate architecture change | File is shared by all Farmer screens but contains a large set of page-specific rules. | `templates/farmer/base.html`; inspect all class references and visual regressions before splitting. |

The proposed alternatives are naming/organization suggestions, not instructions to rename; intent and call sites require approval first.

## 9. Safe organization recommendations

1. Preserve the existing separate Farmer mobile design system and Admin dashboard design system; do not combine styles/scripts.
2. Keep feature-based directories. Consider consistent leaf naming (`index.html`, `detail.html`, `form.html`) only after template purpose and route ownership are verified.
3. For any future Admin layout reuse, first create a separate Admin base/sidebar partial scoped strictly to `templates/procurement_center`; do not reuse Farmer base or Farmer CSS.
4. Keep role-shared assets in a clearly named shared asset root only if both portals actually consume them. At present, `static/shared/` is empty and the reference asset-library route is the observed cross-portal source.
5. Keep `partials/` for include-only fragments and avoid a partial simultaneously behaving as a standalone inherited page unless there is an explicit reason.
6. Leave unrendered templates and empty directories in place until their status and Git history are reviewed. The current worktree has tracked deletions and untracked replacements; use a reviewed Git diff before any cleanup/rename plan is approved.
7. After any future approved renames: update all render/include/inheritance/static references atomically, compile all Jinja templates, enumerate Flask URL map, and exercise each route plus page navigation at mobile/desktop widths.

## 10. Unresolved architecture questions

| Question | What must be verified/decided | Relevant source |
|---|---|---|
| What is the intended role of the four Marketplace templates? | Whether marketplace UI is in current scope, and which route/service owns each page and form. | `templates/farmer/marketplace/*.html`; `routes/farmer_routes.py` route list; live `procurement_demands`/offer tables. |
| Are `bookings/confirmed.html`, `bookings/details.html`, `crops/submitted.html` obsolete or future pages? | Intended route lifecycle, caller, expected data contract, and whether to retain/wire/remove later. | Those three templates; `render_template()` calls in `routes/farmer_routes.py`. |
| Does forgot-password differ from reset-password? | Whether OTP delivery/verification and final password reset are distinct user journeys. | `templates/farmer/auth/forgot_password.html`, `verify_otp.html`; `forgot_password`, `verify_otp`, `reset_password` in `routes/farmer_routes.py`. |
| What is the Farmer dashboard partial boundary? | Should it be a pure include or a standalone route page? | `templates/farmer/dashboard/index.html`, `templates/farmer/partials/dashboard-content.html`. |
| Is an Admin base/sidebar component approved? | Shared Admin shell should be separate from Farmer mobile shell; decide before refactor. | Repeated header/sidebar markup in all non-auth `templates/procurement_center/**/*.html`; repeated dependencies. |
| What does `/procurement-center/register` mean operationally? | The Admin page says registration, but no POST route exists; decide public registration vs owner-provisioned Admin creation. | `templates/procurement_center/auth/register.html`, `app.py` route declarations, V3 membership/provisioning section. |
| Which endpoint must link to Update Procurement? | Dashboard, bookings, queue and token templates use disabled planned spans, while other pages link to procurement route. | `templates/procurement_center/dashboard/dashboard.html`, `bookings/booking_requests.html`, `queue/queue_management.html`, `tokens/token_management.html`, `app.py`. |
| Should static/shared and empty Admin asset dirs remain? | Determine intended future use or remove only in a separately approved cleanup. | `static/shared/`, `templates/shared/`, `static/procurement_center/images/`, `static/procurement_center/svg/`. |
| Are external QR libraries acceptable for deployment? | Confirm dependency/security/CDN policy, fallback behavior, and whether assets should be locally vendored (no change made). | `templates/procurement_center/queue/queue_management.html` (jsQR), `tokens/token_management.html` (QRCode.js). |
| Are all page routes intentionally public previews? | Identify the point when authentication and centre-level authorization must gate Admin page GETs and JSON POST. | `app.py` Admin routes and `procurement_center_procurement_update()`. |

## 11. Verification summary

- Recursive inventory: **29 Farmer template files, 13 Admin template files, 0 `templates/shared` files, 0 `static/shared` files**.
- Farmer dependency inheritance checked from actual `base.html`; Admin per-page styles/scripts checked from actual templates.
- Farmer bottom nav rendered with five verified destinations at seven widths.
- All 29 Farmer Jinja templates were previously compiled successfully in the Phase 0 audit; route map and render calls were re-checked for this supplement.
- No UI, backend, database, file path, or Git state was changed by this architecture-discovery supplement.
