# DriveDeal — Build Phases

> Short checklist. The full reference covers architecture, data model, APIs, Deal Score, security, testing, deployment and the detailed Phase 7–8 plans. It is in [`DRIVEDEAL_IMPLEMENTATION.md`](DRIVEDEAL_IMPLEMENTATION.md).

The DriveDeal idea is built **into the existing stack**: React (CRA), Express, PostgreSQL, Docker, K8s and Jenkins.
It does not move to Next.js, Supabase or FastAPI, because that would break the CI/CD pipeline and the Selenium suite.
Here is how each item in the master prompt maps to this stack:
Zod → express-validator, Supabase RLS → Express auth/role middleware, FastAPI scorer → `backend/services/dealScore.js`.
That file is a pure module, so it can be moved into a separate service later.

## UI palette (light only, three colours)
| Token | Hex | Use |
|---|---|---|
| Warm Ivory | `#F7F8F4` | ~75%: page, cards, surfaces |
| Deep Forest | `#183D35` | ~20%: text, nav, buttons, borders (use alpha for secondary text and borders) |
| Fresh Pistachio | `#C5E8B7` | ~5%: Deal Score, selected filters, in-stock badges |

Only one non-brand colour is allowed: a red for form errors and destructive actions.

## Phase 1A: Database and scoring engine (done)
- [x] `backend/migrations/001_base_schema.sql`: legacy tables, safe to re-run
- [x] `backend/migrations/002_drivedeal_marketplace.sql`: brands, models, variants, dealers, inventory, offers, scoring_config, score history, saved_cars, enquiries, quotations, reviews, notifications, audit_logs
- [x] `backend/scripts/migrate.js`: runs each migration once, under an advisory lock
- [x] `backend/scripts/seed-demo.js`: DEMO seed that can be re-run (7 brands, 10 models, 20 variants, 5 "(Demo)" dealers, offers, reviews, enquiries, quotations)
- [x] `backend/services/dealScore.js`: transparent 0–100 Deal Score. It handles missing data, never uses sponsorship as an input, and is versioned.

## Phase 1B: Wiring and verification (done)
- [x] `backend/package.json`: `db:migrate` and `db:seed` added; `start:prod` now runs the migrations before starting the server
- [x] `docker-compose.yml` and `backend/.env.example`: `SEED_DEMO_DATA` (compose default `true`) and `SEED_DEMO_PASSWORD`
- [x] `backend/__tests__/dealScore.test.js`: 13 tests. All 22 backend tests pass.
- [x] Migrations and seed run twice against PGlite (Postgres in WASM). The second run applies nothing new and creates no duplicates. The CHECK constraints reject a price with no source and a discount larger than the base price.
- Note: the K8s manifests don't set `SEED_DEMO_DATA`, so K8s only runs the migrations. Add the variable there if the cluster should show demo data.

## Phase 2: Catalogue API (done)
- [x] `services/catalogRepository.js`: SQL only. A "live offer" is published, unexpired, not flagged, and from a verified dealer.
- [x] `services/catalogService.js`: scores each variant's offers, builds listing summaries, applies city/stock/delivery filters, sorts, paginates
- [x] `routes/catalog.js`: `GET /api/catalog/brands | models?brand= | variants?model= | cities | stats | cars | cars/:slug?city=`
  - `cars` filters: `q, brand, model, variant, body_type, transmission, fuel_type, min_price, max_price, city, availability (in_stock|has_offers), max_delivery_days, page, limit (max 48)`
  - `cars` sorts: `highest_score` (default), `lowest_total`, `fastest_delivery`, `available_now`, `most_offers`, `price_asc`, `price_desc`
  - `lowest_total` only counts offers that disclosed every cost; `has_incomplete_pricing` flags the rest
  - Dealer rating is shown only with at least 3 reviews, and response rate only with at least 5 enquiries
- [x] `routes/dealScore.js`: `GET /api/v1/health`, `GET /api/v1/deal-score/config`, `POST /api/v1/deal-score` (rate-limited, at most 50 offers, unique ids, custom weights optional)
- [x] `routes/enquiries.js`: `POST /api/enquiries` (buyers only, rate-limited; dealer and variant come from the offer on the server; 409 on a duplicate open enquiry; notifies the dealer) and `GET /api/enquiries/mine`
- [x] Tests: `__tests__/catalog.test.js` adds 16 route tests (38 backend tests in total). 35 integration checks were run against the real app plus PGlite with seeded data.

## Phase 3: Design system and landing page (done)
- [x] `App.css` rewritten with only Ivory, Forest and Pistachio (secondary tones are Forest at lower opacity) and one functional red. Legacy variable names are kept as aliases and every legacy class name is restyled.
- [x] `brand/BrandMark.js` (SVG), `public/favicon.svg`, Inter font, page title, meta description and manifest. `logo.png` is no longer used.
- [x] Navbar and Footer rebranded. Hash links (`/#deal-score` and the others) work from any page through `ScrollManager.js`. The dead `#help`, `#faq` and social buttons are removed.
- [x] `LandingPage.js` sections: hero plus `HeroSearch` (Brand → Model → Variant cascade, City, Budget; goes to `/cars?…`), live stats with a DEMO notice, popular cars (`VariantCard`), how it works, an illustrative comparison of complete costs, the Deal Score with weights read from the API, benefits, and the dealer CTA (`/signup?role=dealer` preselects the role).
- [x] Shared pieces for Phase 4: `lib/format.js` (PKR, lakh/crore, labels) and `VariantCard.js` plus its skeleton
- [x] Tests: Navbar and App tests rewritten. A failure in `CarCard.test.js` that already existed before this phase is fixed (it used `resetModules`, which loads a duplicate React, and had no ToastProvider). 9/9 pass, and the production build compiles with zero warnings.
- [x] Selenium TC-02, 04 and 07 now expect "drivedeal"
- Verified visually with headless Chrome at 1440px and 600px against the real backend and seeded data.
- The Phase 3 gap (the `/cars` search and "View deals" links) was closed in Phase 4.

## Phase 4: Marketplace and car details (done)
- [x] `CarsPage.js` rebuilt as the new-car marketplace
  - The URL is the single source of truth: hero-search links, back and forward, and shared links all work.
  - Filters: brand → model, city, price range, availability, delivery time, body type, transmission, fuel. Active filters show as removable chips.
  - All 7 sorts; pagination; search and price inputs are debounced
  - Loading, empty and error states. Below 1024px the filters open as a drawer.
  - Selenium hooks kept: `.search-box input`, `select.filter-select[name=make]` (falls back to the 7 launch brands), `.sort-select`
- [x] `VariantDetail.js` at `/cars/:slug`
  - Breadcrumb, price panel with source, date and DEMO label, and summary stats
  - City switcher, which changes the peer group the score is calculated against; offers can be sorted
  - Specifications, features and safety, plus links to sibling variants
- [x] `offers/OfferCard.js`: rank, dealer badges (Demo, Verified or Unverified, plus Sponsored), total cost with a count of undisclosed costs, availability, delivery, Deal Score, and a "Why #1" line
  - Expandable cost breakdown that shows "Not provided" for missing costs
  - Booking terms, factor bars with their effective weights, and the list of missing information
- [x] `offers/ComparePanel.js`: side-by-side comparison of 2–3 offers, with the best value in each row highlighted; an incomplete total is never highlighted
- [x] `offers/QuoteDialog.js`: quotation or contact request through `POST /api/enquiries`
  - A logged-out user goes to `/login?redirect=…` and comes back afterwards.
  - Dealer and admin accounts are blocked with a message.
  - Clear messages for 409, 404 and 429 responses
  - Demo dealers' placeholder phone numbers are never shown.
- [x] The legacy used-car detail page moved to `/listings/:id`; `CarCard`, `MyListings` and `SellCar` now point there.
- [x] `__tests__/Marketplace.test.js`: 9 tests (18 frontend tests in total). The production build has zero warnings.
- Verified visually at 1440, 960 and 600px against the real backend and seeded data. Fixed an overlapping offer grid between 600 and 1100px, a wrapping sibling price, and deep links to `#offers` not scrolling.
- Not built yet: "Save car" (the `saved_cars` table exists but has no API or page; planned for Phase 5), and "request availability" when a variant has no offers. Enquiries need a dealer, so the empty state points to other cities and variants instead.

## Phase 5: Buyer dashboard (done)
- [x] Migration `003_buyer_dashboard.sql`: `enquiries.dealer_response`, `enquiries.cancelled_at`, and an index on saved cars
- [x] `routes/savedCars.js`: `GET /api/saved-cars` (live offer summaries, newest first), `GET /ids`, `POST` and `DELETE /:variantId`
  - Buyers only; idempotent; capped at 50 saved cars; the server checks the car exists
- [x] `routes/enquiries.js`
  - `GET /mine` now returns nested `car`, `dealer`, `dealer_response` and the full `quotation` (breakdown, terms, `is_expired`)
  - New `PATCH /:id/cancel`: owner only, open enquiries only (409 otherwise), notifies the dealer
- [x] `GET/PUT /api/auth/me` now include `city`, `budget_max` (returned as a number) and `preferred_brands`, which must exist in `car_brands`
- [x] `GET /api/catalog/summaries?slugs=` (at most 12), used for recently viewed cars; results keep the requested order
- [x] The seed spreads enquiry statuses across demo buyers, so every buyer sees new, replied and quoted enquiries
- [x] Frontend
  - `SavedCarsContext` + `SaveCarButton` (optimistic, rolled back on error) on cards and the detail page
  - `lib/recentCars.js`: stored on the device only, with a "clear history" link
  - `ProtectedRoute roles=…`, and `/dashboard` redirects each role to its home
  - Buyer pages `/buyer/dashboard | saved-cars | enquiries | profile`: stat tiles, active enquiries, saved and recent cars; enquiry tabs with withdraw confirmation; profile preferences with validation
  - Navbar account links depend on the role
- [x] Tests: 10 backend tests (48 in total) and 9 frontend tests (27 in total). 23 real-SQL Phase 5 checks plus the Phase 1–4 checks pass. The build has zero warnings.
- Verified visually at 1440 and 600px against seeded data, signed in as the demo buyer. Shortened the account tab labels so they fit at narrow widths.
- Deferred: `/dashboard` sends dealer and admin accounts to `/profile` until their portals exist (Phases 6 and 7). Buyers can't clear a phone number they've saved (the legacy `/me` validator rejects empty values).

## Phase 6: Dealer portal (done)
- No migration was needed; every table already existed.
- [x] Backend (`/api/dealer`, dealer accounts only)
  - `middleware/dealer.js` loads `req.dealer` once, so every query is scoped to that dealership. It also holds the suspension guard plus the audit and notification helpers.
  - `middleware/validate.js` is a shared express-validator helper.
  - `routes/dealer.js`: `GET /me`; `POST /onboarding` (always `pending`, unique slug); `PUT /me` (verification fields can't be changed); `GET /stats`; `GET /analytics` (8-week trend, top vehicles, median reply time)
  - `routes/dealerInventory.js`: CRUD with stock and status consistency checks; status changes flow through to linked offers; a line used by a live offer can't be deleted
  - `routes/dealerOffers.js`
    - Null costs are stored as "not provided". Only verified dealers can publish; pending dealers can save drafts.
    - Editing an offer resets its admin verification.
    - Status transitions: draft or paused → published; published → paused; anything → expired. Only drafts can be deleted.
    - The offer list shows each live offer's Deal Score rank among its peers.
  - `routes/dealerLeads.js`
    - Buyer contact details appear only on enquiries sent to that dealer.
    - Endpoints: respond; quotation (the total is computed on the server and numbered per enquiry); close as won or lost. Closed and withdrawn leads are read-only.
  - `routes/notifications.js`: list with unread count, mark one read, mark all read (own rows only)
  - Dealer actions are written to `audit_logs`, and buyers are notified of replies and quotations.
- [x] Frontend (`/dealer/*`, behind `ProtectedRoute roles=['dealer']` and `DealerGate`)
  - Onboarding form; verification banners (pending, rejected, suspended); overview tiles, new leads and notifications
  - Inventory table with add, edit and remove modals
  - Offers: tabs, Deal Score rank, accurate tips about missing details, confirmed status changes. The offer form shows a live total and warns about each undisclosed cost.
  - Leads: buyer contact, reply, quotation form with a live total, mark sold or lost
  - Analytics: stat tiles; a single-series column chart following the dataviz procedure (Forest passes contrast ≥3:1 on the surface; per-bar focus tooltip; table view; empty state when there is no data); top vehicles, with the rate hidden below 20 views
  - Dealership profile page
  - Shared `AccountLayout` (BuyerLayout now uses it too) and `ui/Modal`
  - `/dashboard` sends dealers to their dashboard; sign-up and sign-in now land on `/dashboard`.
- [x] Fixed during verification
  - The seed no longer marks demo offers as admin-verified; nobody checked them.
  - Seeded replies now arrive a few hours after each enquiry; previously the median reply time showed a bogus 120 h.
  - Quotation numbering is per enquiry, with collision handling; it used to be a count across the whole dealership.
  - The offer tip no longer claims "missing costs" when the missing information isn't a cost.
- [x] Tests: 15 backend tests (63 in total), 7 frontend tests (35 in total), and 56 real-SQL Phase 6 checks. The Phase 1, 2 and 5 suites were re-run and pass. The build has zero warnings.
- Not built: dealer document upload. It needs private storage; Cloudinary in this project is set up for public images. The `dealer_documents` table is ready, and admin review comes in Phase 7.

## Phases 7–8 (from the master prompt)
7. Admin: dealer verification, catalogue and prices, offer moderation, scoring weights, audit log
8. Hardening: rate limits, upload validation, tests, README and deployment docs

## Selenium constraints (keep CI green)
`nav.navbar`, `.nav-logo`, `a.nav-link[href='/cars']`, `.hero-section`, `.hero-search-box input[type=text]`, `footer.footer` (with ©),
`/cars` `.search-box input[type=text]`, `select.filter-select[name=make]`, login and signup input names, `.alert.alert-error`, `/sell` → `/login`, `/healthz`.
