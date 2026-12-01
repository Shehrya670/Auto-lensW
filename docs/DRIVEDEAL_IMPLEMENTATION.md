# DriveDeal — Implementation Guide

> **Pakistan's new-car deal intelligence marketplace.**
> One car. Multiple dealers. One best deal.

This document describes how DriveDeal is built: the architecture, the data model, every API, the Deal Score engine, the frontend, and how it is tested and deployed. It records what was delivered in **Phases 1–6** and the detailed plan for **Phases 7–8**.

`docs/DRIVEDEAL_PHASES.md` is the short checklist. This file is the full reference.

**Contents**

1. [Product summary](#1-product-summary)
2. [Architecture & stack decisions](#2-architecture--stack-decisions)
3. [Design system](#3-design-system)
4. [Repository layout](#4-repository-layout)
5. [Data model](#5-data-model)
6. [Deal Score engine](#6-deal-score-engine)
7. [API reference](#7-api-reference)
8. [Frontend](#8-frontend)
9. [Security model](#9-security-model)
10. [Demo data](#10-demo-data)
11. [Testing](#11-testing)
12. [Running & deploying](#12-running--deploying)
13. [Phase-by-phase record (1–6, done)](#13-phase-by-phase-record-phases-16--done)
14. [Plan for Phase 7 — Admin panel](#14-plan-for-phase-7--admin-panel)
15. [Plan for Phase 8 — Hardening, remaining features, deployment](#15-plan-for-phase-8--hardening-remaining-features-deployment)
16. [Known gaps & open decisions](#16-known-gaps--open-decisions)

---

## 1. Product summary

DriveDeal helps a buyer compare **verified dealer offers for the exact same new-car variant** in one place. An offer is compared on its complete purchase cost, availability, delivery time, booking terms and dealer reliability, not on its advertised price alone.

| Role | Can do (today) |
|---|---|
| **Buyer** | Search and filter cars, compare dealer offers side by side, read the Deal Score breakdown, save cars, request quotations, track replies and quotations, set preferences |
| **Dealer** | Register a dealership (pending until verified), manage inventory, create, publish, pause and end offers, answer leads, send quotations, view analytics |
| **Administrator** | *Phase 7.* Verify dealers, manage catalogue and prices, moderate offers, manage users, set Deal Score weights |

The launch market is Islamabad and Rawalpindi. City is a column on dealers and offers, not a hard-coded list, so new cities need no code change.

---

## 2. Architecture & stack decisions

```
 Browser (React SPA)
     │  REST/JSON  (x-auth-token: JWT)
     ▼
 Express API  ──────────────►  PostgreSQL
   routes/      thin HTTP + validation
   services/    business logic (Deal Score, catalogue aggregation)
   middleware/  auth, role, dealer scoping, validation
   scripts/     migrations + demo seed
```

### Why the existing stack, not Next.js, Supabase and FastAPI

The master prompt proposed Next.js, Supabase and a Python FastAPI scoring service. This repository already had React (CRA), Express and PostgreSQL, plus a working **Jenkins → Docker → EC2/K8s pipeline** and a **Selenium suite** run by CI. A rewrite would have broken all of that. Each requirement was mapped onto the existing stack instead:

| Master-prompt requirement | Implemented as |
|---|---|
| Next.js App Router | React 18 + React Router 6 (CRA) |
| Supabase Auth | Existing JWT auth (`routes/auth.js`, `middleware/auth.js`) |
| Supabase RLS | Server-side authorisation: role middleware + `loadDealer` scoping + `WHERE owner = $user` in every query |
| Zod | `express-validator` on every route; the frontend validates too, for UX |
| Python FastAPI Deal Score service | `backend/services/dealScore.js`: a **pure module** with the same contract, exposed at `POST /api/v1/deal-score`. It can be moved into a separate service later without changing callers. |
| Supabase Storage | Cloudinary (existing, public images). Private dealer documents are still open (§16). |
| shadcn/ui + Tailwind | Hand-built component styles in `App.css`, using the three-colour design system |

---

## 3. Design system

A **light UI built from three brand colours only**:

| Token | Hex | Share | Used for |
|---|---|---|---|
| Warm Ivory | `#F7F8F4` | ~75% | Page and card surfaces |
| Deep Forest | `#183D35` | ~20% | Text, navigation, primary buttons, borders, icons, chart bars |
| Fresh Pistachio | `#C5E8B7` | ~5% | Deal Score pills, selected filters, in-stock and positive states |

- Secondary tones are **Deep Forest at lower opacity** (`--text-2`, `--text-3`, `--line`, `--tint`), not new colours.
- **One functional exception:** `--danger #B42318`, used only for errors and destructive actions.
- No dark sections, no gradients, no glassmorphism, no neon. Corner radius is 6–12px. Font is Inter. Money uses `font-variant-numeric: tabular-nums`.
- Legacy variable names (`--primary`, `--text-muted`, …) are kept as aliases, so the older used-car pages restyle automatically.
- **Brand mark:** an SVG in `components/brand/BrandMark.js` and `public/favicon.svg`. It replaces the old dark "AUTOLENS" PNG.
- **Charts** follow the dataviz procedure: one hue for a single series, thin bars with 4px rounded tops, a recessive grid, a hover and focus tooltip, a table view, and an empty state when there is no data. Deep Forest passed the contrast check against the card surface.

---

## 4. Repository layout

New and changed parts only.

```
backend/
  migrations/
    001_base_schema.sql            accounts + legacy listing tables (idempotent)
    002_drivedeal_marketplace.sql  catalogue, dealers, inventory, offers, scoring, buyer activity, audit
    003_buyer_dashboard.sql        enquiries.dealer_response, enquiries.cancelled_at, saved-cars index
  scripts/
    migrate.js                     applies each migration once, under an advisory lock
    seed-demo.js                   rerunnable DEMO data
  services/
    dealScore.js                   pure Deal Score engine
    catalogRepository.js           catalogue/offer SQL (definition of a "live offer")
    catalogService.js              scoring per variant, summaries, filters, sorting, paging
  middleware/
    auth.js                        (existing) JWT + authorize(...roles)
    dealer.js                      loadDealer, requireActiveDealer, audit(), notify()
    validate.js                    express-validator result → 400 + req.valid
  routes/
    catalog.js  dealScore.js  enquiries.js  savedCars.js  notifications.js
    dealer.js  dealerInventory.js  dealerOffers.js  dealerLeads.js
    auth.js                        (extended) buyer preferences on /me
  __tests__/
    server.test.js dealScore.test.js catalog.test.js buyer.test.js dealer.test.js

frontend/src/
  App.css                          design system (rewritten)
  App.js                           routes, role guards, providers
  lib/        format.js  recentCars.js
  context/    AuthContext.js (existing)  SavedCarsContext.js  DealerContext.js
  components/
    brand/BrandMark.js  CarSilhouette.js  ScrollManager.js  ui/Modal.js
    LandingPage.js  HeroSearch.js  VariantCard.js  SaveCarButton.js
    CarsPage.js (marketplace)  VariantDetail.js (car + offers)
    offers/      OfferCard.js  ComparePanel.js  QuoteDialog.js
    account/     AccountLayout.js
    buyer/       BuyerLayout BuyerDashboard SavedCars Enquiries EnquiryCard BuyerProfile enquiryStatus
    dealer/      DealerLayout DealerOnboarding DealerProfileForm DealerDashboard DealerInventory
                 VariantPicker DealerOffers OfferForm DealerLeads DealerAnalytics DealerProfile
    __tests__/   Navbar CarCard Marketplace Buyer Dealer (+ App.test.js)

docs/
  DRIVEDEAL_PHASES.md              checklist
  DRIVEDEAL_IMPLEMENTATION.md      this file
```

---

## 5. Data model

PostgreSQL schema, versioned in `backend/migrations`.

### Conventions

- **Money** is `NUMERIC(14,0)` whole rupees. The API returns it as JS numbers (`toNum` / `Number()`).
- **`NULL` cost = "not provided".** It is never treated as zero, by the database, the engine or the UI.
- **`is_demo`** marks seed rows on users, dealers and offers. Variants use `price_is_demo`. The UI always labels them.
- **Every price needs a source:** `CHECK (ex_factory_price IS NULL OR price_source IS NOT NULL)`.
- `updated_at` triggers on users, cars, car_variants, dealers, dealer_inventory, dealer_offers and enquiries.

### Tables

| Table | Purpose | Key rules |
|---|---|---|
| `users` *(existing, extended)* | Accounts. `user_type` is buyer, dealer or admin; legacy rows may say `seller`, treated as buyer | Added `city`, `budget_max`, `preferred_brands TEXT[]`, `is_demo` |
| `car_brands` | Brands | Unique name and slug |
| `car_models` | Models | `body_type` CHECK (sedan, hatchback, suv, crossover, pickup, van); unique (brand, name) |
| `car_variants` | **The unit buyers compare.** One exact variant | Transmission and fuel CHECKs; price-has-source CHECK; `specifications JSONB`; unique (model, name, year) |
| `dealers` | Dealerships, one per user (`owner_user_id UNIQUE`) | `verification_status` is pending, verified, rejected or suspended; a verified dealer must have `verified_at` |
| `dealer_documents` | Private verification documents | Table exists; upload and review flow is Phase 7/8 |
| `dealer_inventory` | Stock lines | Unique (dealer, variant, colour); `stock_quantity >= 0`; availability CHECK |
| `dealer_offers` | Offers | Nullable cost columns; `discount ≤ base`, `booking ≤ base`; status is draft, published, paused, expired or suspended; offer verification is unverified, verified or flagged; `is_sponsored`; `view_count` |
| `scoring_config` | Admin-configurable Deal Score weights | At most one active row (partial unique index); seeded with `v1.0.0` |
| `offer_score_history` | Persisted score snapshots | Table ready; scores are currently computed live (§15) |
| `saved_cars` | Buyer shortlist | Unique (user, variant) |
| `enquiries` | Buyer → dealer requests | Type is quotation, availability or contact; status is new, responded, quoted, closed_won, closed_lost or cancelled; `dealer_response`, `responded_at`, `cancelled_at` |
| `quotations` | Dealer quotations | Unique `quotation_number`; `cost_breakdown JSONB`; `valid_until` |
| `dealer_reviews` | Ratings | 1–5; unique (buyer, dealer). Used for reliability; buyers can't submit yet (§15) |
| `notifications` | In-app notifications | Partial index on unread |
| `audit_logs` | Who did what | Written for dealer actions today, admin actions in Phase 7 |
| `schema_migrations` | Applied migrations | Managed by `scripts/migrate.js` |

### Definition of a "live" (public) offer

This is centralised in `catalogRepository.LIVE_OFFER_SQL`:

```
status = 'published' AND offer_expiry > now()
AND offer verification_status <> 'flagged'
AND dealer verification_status = 'verified'
```

So drafts, paused, expired and flagged offers never reach buyers, and neither does anything from a pending, rejected or suspended dealer.

---

## 6. Deal Score engine

`backend/services/dealScore.js` is pure: no I/O and no DB. It is engine version `v1.0.0`. Offers are scored **only against other offers for the same exact variant**. On the car page the comparison set can be narrowed to one city.

### Factors (each 0–100) and default weights

| Factor | Weight | Rule |
|---|---|---|
| Total cost | 35 | Cheapest estimated total = 100. **Each 1% above the cheapest loses 10 points.** |
| Availability | 25 | in_stock 100 · incoming 70 · on_order 40 · unavailable 0 |
| Delivery | 20 | 0 days = 100, falling linearly to 0 at 60+ days |
| Dealer reliability | 10 | Only scored with evidence: ≥3 reviews and/or ≥5 enquiries. It is the average of rating (1–5 → 0–100) and response rate. An unverified dealer scores 0. |
| Booking flexibility | 10 | 60% booking size (0% of price = 100, 50% or more = 0) + 40% refundability |

Final score = weighted average of the factors that have a score, from 0 to 100, rounded to one decimal.

### Missing-data rules (the core of "transparent")

- **Undisclosed cost.** It is estimated at the **highest value any other dealer disclosed** for that cost; an undisclosed discount counts as no discount. *Hiding a cost can never make an offer look cheaper.*
- **Unknown availability, delivery, booking amount or refundability** earn **0** for that part, and each is listed in `missing_data`.
- **Not enough reliability evidence.** The factor is left out, and its weight is shared among the other factors (`effective_weight`). No dealer gets a reliability score it hasn't earned.
- Any estimate sets `is_estimated: true`, and the explanation says so.
- **`is_sponsored` is never read by the engine.** A unit test asserts that sponsored and unsponsored inputs score identically.

### Output (per offer)

```json
{ "offer_id": 12, "rank": 1, "total_score": 96.0, "is_estimated": true,
  "factors": { "cost": { "score": 100, "weight": 35, "effective_weight": 38.9, "weighted": 38.9, "note": "...", "estimated": true }, "...": {} },
  "cost": { "base_price": 6700000, "discount_amount": 75000, "insurance_cost": null, "disclosed_total": 6791000, "estimated_total": 6950000, "is_complete": false, "missing_fields": ["additional_charges","insurance_cost"] },
  "missing_data": ["Insurance not provided — estimated at PKR 135,000, the highest value disclosed by other dealers for this car."],
  "explanation": "Ranked #1 because it has the lowest total purchase cost, the car is in stock now and delivery is almost immediate. Some costs were not disclosed, so this score is an estimate.",
  "scoring_version": "v1.0.0", "calculated_at": "2026-12-01T00:00:00.000Z" }
```

Ties are broken by lower estimated total, then by offer id. Weights come from the active `scoring_config` row, falling back to the defaults. Scores are **calculated on every read**, so they always reflect current offer data.

---

## 7. API reference

Auth header: `x-auth-token: <JWT>`. Errors are `{ success:false, error, errors?[{field,message}] }`.

### Public catalogue: `/api/catalog`

| Method & path | Notes |
|---|---|
| `GET /brands` | With model and variant counts |
| `GET /models?brand=` | |
| `GET /variants?model=` | Required `model` slug |
| `GET /cities` | Cities with live offers, plus the launch cities |
| `GET /stats` | Brands, variants, verified dealers, demo dealers, live offers, cities |
| `GET /cars` | See the parameters below |
| `GET /summaries?slugs=a,b` | At most 12; keeps the requested order (used for recently viewed) |
| `GET /cars/:slug?city=` | Car, ranked offers with full score, cities, sibling variants, scoring metadata. Counts offer views. |

`GET /cars` details:

- **Filters:** `q, brand, model, variant, body_type, transmission, fuel_type, min_price, max_price, city, availability (in_stock|has_offers), max_delivery_days`
- **Sorts:** `highest_score` (default), `lowest_total`, `fastest_delivery`, `available_now`, `most_offers`, `price_asc`, `price_desc`
- **Paging:** `page`, `limit` (at most 48)
- **`lowest_total`** only counts offers that disclosed every cost.

### Deal Score: `/api/v1`

| Method & path | Notes |
|---|---|
| `GET /health` | `{status:'ok', scoring_version}` |
| `GET /deal-score/config` | Active weights and version |
| `POST /deal-score` | Body: `{offers:[…], weights?}`. At most 50 offers, unique ids. Rate-limited to 60 per minute. Returns ranked results (§6). |

### Buyer

| Method & path | Notes |
|---|---|
| `POST /api/enquiries` | Buyer only. Body: `{offer_id, enquiry_type, message?}`. Dealer and variant are **taken from the offer on the server**. 409 if an enquiry for that offer is already open; 404 if the offer isn't live. Rate-limited to 20 per hour. Notifies the dealer. |
| `GET /api/enquiries/mine` | Nested `car`, `dealer`, `dealer_response`, `quotation {number,total_cost,valid_until,is_expired,breakdown,terms}` |
| `PATCH /api/enquiries/:id/cancel` | Owner only, open enquiries only (409 otherwise). Notifies the dealer. |
| `GET /api/saved-cars` · `/ids` · `POST`/`DELETE /:variantId` | Buyer only. Idempotent; at most 50; the server checks the car exists |
| `GET /api/auth/me` · `PUT /api/auth/me` | Adds `city`, `budget_max` (number) and `preferred_brands` (must exist in `car_brands`) |
| `GET /api/notifications` · `POST /:id/read` · `POST /read-all` | Any user, own rows only |

### Dealer: `/api/dealer` (dealer role; every query is scoped to `req.dealer.id`)

| Method & path | Notes |
|---|---|
| `GET /me` | `{dealer}` or `{dealer:null}` when onboarding is needed |
| `POST /onboarding` | Creates the dealership as **pending**; unique slug; 409 if it already exists |
| `PUT /me` | Business details only; verification fields are ignored |
| `GET /stats` | Live, draft and expiring offers; inventory lines and units; views; enquiries; pending; response rate; lead conversion |
| `GET /analytics` | 8 weekly buckets, top vehicles, median reply hours |
| `GET/POST /inventory`, `PUT/DELETE /inventory/:id` | Stock and status consistency; changes flow through to linked offers; a line used by a live offer can't be deleted |
| `GET /offers` | With `deal_score {rank, of, total, explanation, missing_data}` for live offers, plus `can_publish` |
| `POST /offers` · `PUT /offers/:id` | Null costs are allowed. Discount and booking ≤ base; expiry in the future and ≤ 90 days. Editing resets the admin verification. |
| `POST /offers/:id/status` | Draft or paused → published (verified dealers only); published → paused; anything → expired |
| `DELETE /offers/:id` | Drafts only |
| `GET /leads?status=` | Includes buyer name, email, phone and city |
| `POST /leads/:id/respond` | Notifies the buyer |
| `POST /leads/:id/quotation` | **The total is computed on the server** from the breakdown. Number `DD-<dealer>-<enquiry>-<n>`. Valid for at most 60 days. Notifies the buyer. |
| `POST /leads/:id/status` | closed_won or closed_lost; closed leads are read-only |

A dealer with no dealership gets `409 {code:'ONBOARDING_REQUIRED'}` from every route except `/me` and `/onboarding`. A suspended dealer gets `403 {code:'DEALER_SUSPENDED'}` on every write.

Legacy used-car endpoints (`/api/cars`, `/api/search`, `/api/favorites`, `/api/user/cars`, `/healthz`, `/readyz`) are unchanged.

---

## 8. Frontend

### Routes

| Route | Access | Component |
|---|---|---|
| `/` | Public | `LandingPage`: hero and search, live stats, popular cars, how it works, an illustrative cost comparison, the Deal Score explainer (weights from the API), benefits, dealer CTA |
| `/cars` | Public | `CarsPage`: marketplace; **the URL is the single source of truth for filters** |
| `/cars/:slug` | Public | `VariantDetail`: car details, ranked `OfferCard`s, `ComparePanel` (up to 3), `QuoteDialog` |
| `/login`, `/signup` | Public | They redirect to `/dashboard`, or to `?redirect=`. `?role=dealer` preselects the dealer role. |
| `/dashboard` | Signed in | Sends each role to its home |
| `/buyer/dashboard \| saved-cars \| enquiries \| profile` | Buyer | Buyer pages |
| `/dealer/dashboard \| inventory \| offers \| leads \| analytics \| profile` | Dealer | Behind `DealerGate`, which shows onboarding first if there is no dealership |
| `/listings/:id`, `/sell`, `/my-listings`, `/profile`, `/favorites` | Legacy | Kept from Auto-Lens; restyled |

### Shared pieces

- `SavedCarsContext`: one shared set of saved ids, with optimistic toggle and rollback.
- `DealerContext` / `DealerGate`
- `AccountLayout` (side nav that becomes a tab strip on mobile)
- `ui/Modal`: Escape to close, focus management, scroll lock.
- `ProtectedRoute roles=[…]`
- `ScrollManager` (hash links)
- `lib/format.js` (PKR, lakh/crore, labels)

### UX rules applied everywhere

- Loading skeletons; empty and error states with a way forward; confirmation before destructive or visible-to-buyers actions; toasts for outcomes.
- **"Not provided" instead of 0** for any missing value.
- **DEMO labels** on demo dealers, prices and offers. Demo dealers' placeholder phone numbers are never shown.
- Responsive at 1440, 1024, 860 and 560px breakpoints. Keyboard-reachable controls; `aria-*` on tabs, dialogs, toggles and chart bars.

---

## 9. Security model

- **Authentication:** JWT (existing). Signup can't create admin accounts: `user_type` is limited to buyer, seller or dealer.
- **Authorisation is server-side only.** Frontend guards just shape navigation.
  - `authorize(...)` checks the role.
  - `loadDealer` scopes every dealer query to the caller's dealership.
  - Buyer queries filter by `buyer_id/user_id = req.user.id`. Notification updates filter by `user_id`.
- **Trust boundaries:**
  - Enquiries take dealer and variant from the offer, not the request.
  - Quotation totals are computed on the server.
  - A dealer can't change its own verification fields.
  - Editing an offer clears its admin verification.
- **Validation:** `express-validator` on every route (types, enums, lengths, ranges), plus cross-field rules (discount ≤ price, expiry windows, stock and status consistency). The database CHECK constraints back these up.
- **Rate limits:** `/api/auth` (100 per 15 minutes), Deal Score scoring (60 per minute), enquiries (20 per hour).
- **Audit log:** dealer onboarding, profile, inventory, offer and lead actions.
- **Secrets:** environment variables only (`.env.example`). Seeded demo accounts get `SEED_DEMO_PASSWORD`, or a random password printed once, never a fixed default.

---

## 10. Demo data

`npm run db:seed`, or automatically when `SEED_DEMO_DATA=true`.

- **7 brands**: Toyota, Honda, Suzuki, Kia, Hyundai, Changan, Haval.
- **10 models** and **20 variants**. Every price is labelled *"DEMO — illustrative value for the competition MVP, not an official price."*
- **5 fictional dealerships**, each named "… (Demo)": 3 in Islamabad, 2 in Rawalpindi. `is_demo`. They are approved by the seed, with a note saying no documents were reviewed.
- **59 offers**, with deliberately missing costs and terms to demonstrate "Not provided". One sponsored offer. Offers are **unverified**, because no administrator checked them.
- **Reviews** for two dealers, so reliability can be scored. **Enquiries** with a mix of new, replied and quoted for every demo buyer. Replies arrive a few hours after each enquiry. **10 demo quotations.**
- **Accounts** (`@drivedeal.test`): `buyer`, `buyer2`–`buyer4`, `admin`, and dealers `margalla`, `bluearea`, `expressway`, `saddar`, `murree-road`.
- **Rerun-safe.** Catalogue, accounts and dealers are upserted. Demo activity is deleted and recreated, so offer expiry dates stay in the future. Non-demo rows are never touched.

---

## 11. Testing

| Suite | Where | Runs in CI | Count |
|---|---|---|---|
| Backend unit and route (Jest, mocked DB) | `backend/__tests__` (`npm test`) | **No**: Jenkins doesn't run it yet | 63 |
| Frontend (Jest, React Testing Library) | `frontend/src/**/__tests__`, `App.test.js` (`CI=true npm test`) | **No**: Jenkins doesn't run it yet | 35 |
| Selenium end-to-end | `selenium-tests/test_autolens.py` | **Yes**: the only suite Jenkins runs (stage 4) | 15. Brand checks updated to "drivedeal"; **not re-run locally** (Selenium isn't installed here) |
| Real-SQL integration | Run during development against PGlite (Postgres in WASM); not committed | No | 4 scripts, ~140 checks (migrations, seed rerun, CHECK constraints, every endpoint and role rule) |

> The Jest suites currently run only when a developer runs them. Adding them to Jenkins is the first Phase 8 item (§15.3).

- Production build: `CI=true npm run build` compiles with **zero warnings**. CI treats warnings as errors.
- Visual checks: headless-Chrome screenshots at 1440, 960 and 600px for every page, against seeded data. Several layout and data-honesty bugs were found and fixed this way (§13).
- **Recommended for Phase 8:** turn the PGlite integration scripts into a committed `npm run test:integration` (§15).

---

## 12. Running & deploying

### Local

```bash
# backend
cd backend && cp .env.example .env     # set JWT_SECRET and DB_* values
npm install
npm run db:migrate                     # apply migrations
SEED_DEMO_DATA=true SEED_DEMO_PASSWORD=DemoPass123 npm run db:migrate   # or: npm run db:seed
npm run dev                            # http://localhost:5000

# frontend
cd frontend && npm install && npm start   # http://localhost:3000
```

### Environment variables (backend)

| Variable | Purpose |
|---|---|
| `JWT_SECRET`, `JWT_EXPIRE` | Auth |
| `DATABASE_URL` or `DB_*` | Database |
| `CLIENT_URLS` | CORS |
| `SEED_DEMO_DATA` | `true` loads demo data on start |
| `SEED_DEMO_PASSWORD` | Demo account password; random if empty |
| `CLOUDINARY_*` | Image uploads (legacy listings) |

### Docker, K8s and Jenkins

- `npm run start:prod` = `node scripts/migrate.js && node server.js`. **Every deployment migrates automatically.** Before this work, no environment applied the schema at all.
- `docker-compose.yml` passes `SEED_DEMO_DATA` (default `true`) and `SEED_DEMO_PASSWORD`.
- **K8s:** `kubernetes/backend-deployment.yaml` does **not** set `SEED_DEMO_DATA`, so a cluster gets the schema but no demo data. Add the variable if the cluster should show demo cars.
- Concurrent replicas (HPA) are safe: migrations hold a Postgres advisory lock.

---

## 13. Phase-by-phase record (Phases 1–6 — done)

### Phase 1: Foundation (schema, migrations, seed, Deal Score engine)

- **Analysis findings:**
  - The repo was the Auto-Lens used-car app with a CI/CD pipeline.
  - **No environment applied the database schema.**
  - Selenium asserted the old brand text.
  - The legacy `schema.sql` inserted sample rows without conflict handling, so they duplicated on every rerun.
- **Delivered:**
  - Migrations 001 and 002; `migrate.js` with an advisory lock; `start:prod` now migrates.
  - Rerunnable DEMO seed.
  - `dealScore.js` with 13 unit tests; npm scripts `db:migrate` and `db:seed`; env and compose variables.
- **Verified:** migrations and seed run twice on real Postgres (PGlite) with no duplicates. CHECK constraints reject a price without a source, and a discount larger than the price.

### Phase 2: Catalogue API

- Repository, service and route layers.
- Catalogue endpoints with filters, sorts and paging; car detail with ranked offers; the Deal Score API; buyer enquiries.
- Dealer rating is only shown with at least 3 reviews, and response rate with at least 5 enquiries.
- 16 route tests; 35 integration checks.
- Two integration "failures" turned out to be test-data clashes, where the API was correct; the tests were fixed, not the API.

### Phase 3: Design system & landing page

- `App.css` rewritten in three colours.
- SVG brand, favicon, Inter font, title and manifest. Navbar and footer rebranded; dead placeholder links removed.
- Hash navigation through `ScrollManager`.
- **Landing page** built entirely on live API data, except the explicitly labelled illustrative comparison.
- **Tests:**
  - Navbar and App tests rewritten. The CRA boilerplate test could never pass.
  - A failure in `CarCard.test.js` that existed before this work was fixed: `resetModules` loaded a duplicate React, and there was no ToastProvider.
  - Selenium brand checks updated.
- **Bugs found in screenshots:** "PKR -0" in the example table, and an awkward break in the headline at "new-car".

### Phase 4: Marketplace & car details

- `CarsPage` rebuilt; the URL drives filters, filters show as chips, and there's a mobile filter drawer.
- `VariantDetail`:
  - city peer group, offer sorting, `OfferCard` with cost breakdown and factor bars;
  - comparing 2–3 offers side by side;
  - `QuoteDialog` with a login redirect, role guard and 409/404/429 messages;
  - demo phone numbers hidden.
- Legacy detail page moved to `/listings/:id`.
- 9 tests.
- **Bugs found in screenshots:** offer grid overlapping between 600 and 1100px, a wrapping sibling price, and deep links to `#offers` not scrolling.

### Phase 5: Buyer dashboard

- Migration 003.
- APIs: saved cars, enquiry cancel, richer `/mine`, summaries, profile preferences.
- **Frontend:**
  - `SavedCarsContext` and `SaveCarButton` on cards and the car page; recently viewed cars stored on the device.
  - Role-aware `ProtectedRoute`; buyer overview, saved cars, enquiries (tabs, withdraw) and profile.
- **Tests:** 10 backend, 9 frontend, 23 integration checks.
- **Fixed:**
  - The seed never gave the demo buyer a plain dealer reply.
  - `budget_max` was returned as a string.
  - Account tabs were truncated on mobile.

### Phase 6: Dealer portal

- Dealer middleware (scoping, suspension, audit, notify) and a shared validator.
- Onboarding, profile, stats, analytics, inventory, offers, leads, notifications. Full frontend portal (§8). Analytics chart built following the dataviz procedure.
- **Tests:** 15 backend, 7 frontend, 56 integration checks; all earlier suites re-run.
- **Fixed during verification:**
  - Demo offers were shown as "Checked by DriveDeal" though no admin checked them.
  - The median reply time showed a fake 120 h because seeded replies were stamped at seed time.
  - Quotation numbering could collide; it's now per enquiry, with collision handling.
  - The offer tip claimed "missing costs" for non-cost gaps.
  - One integration check was hollow and could never fail; it was rewritten.

---

## 14. Plan for Phase 7 — Admin panel

**Goal:** administrators can verify dealers, manage the catalogue and official prices, moderate offers, manage users, configure the Deal Score, and see a full audit trail. Every admin action is authorised on the server and written to `audit_logs`.

### 14.1 Bootstrap & access

- **No public route can create an admin.** Add `npm run admin:create -- --email …`, a CLI that promotes an existing user and writes an audit entry. It is run by an operator.
- `router.use(authMiddleware, authorize('admin'))` on `/api/admin`.
- `/dashboard` sends admins to `/admin/dashboard`. A frontend `ProtectedRoute roles=['admin']`, plus the server check.

### 14.2 Migration `004_admin.sql` (proposed)

| Change | Why |
|---|---|
| `offer_reports (id, offer_id, reporter_user_id, reason CHECK(...), details, status CHECK(open, resolved, dismissed), resolved_by, resolved_at, created_at)` | Buyers report misleading offers; admins review them |
| `dealers.rejected_at`, `dealers.suspended_at` | Timestamps for the verification history |
| `car_price_history (variant_id, ex_factory_price, price_source, price_effective_date, changed_by, changed_at)` | Keeps every official price change, with its source |
| `users.suspended_at`, `users.suspension_reason` | Account suspension (login already checks `is_active`) |
| Index on `audit_logs (created_at DESC)` | Admin audit viewer |

### 14.3 API: `/api/admin`

| Area | Endpoints | Rules |
|---|---|---|
| Overview | `GET /overview` | Users by role; dealers by status; pending applications; live offers; enquiries; open reports; offer accuracy (share of quotation totals within 2% of the advertised disclosed total) |
| Dealers | `GET /dealers?status=&q=`, `GET /dealers/:id` (with documents), `POST /dealers/:id/approve` · `/reject` · `/suspend` · `/revoke` `{notes}` | Notes are required for reject, suspend and revoke. Each transition sets its timestamp, notifies the owner and writes an audit entry. Suspension hides the dealer's offers automatically (`LIVE_OFFER_SQL`). |
| Documents | `GET /dealers/:id/documents/:docId` | Short-lived signed URL to private storage; never a public link |
| Catalogue | CRUD for `/brands`, `/models`, `/variants`; `PUT /variants/:id/price {price, source, effective_date}` | A price change requires a **source and effective date**; the history row is written in the same transaction; deactivate rather than delete if offers exist |
| Offers | `GET /offers?status=&verification=&reported=`, `POST /offers/:id/verify` · `/flag` · `/suspend` · `/restore` `{notes}` | Flagged and suspended offers leave buyer views immediately; the dealer is notified with the reason |
| Reports | `GET /reports`, `POST /reports/:id/resolve` · `/dismiss` | Public `POST /api/offers/:id/report` (any signed-in user, rate-limited, one open report per user per offer) |
| Users | `GET /users?role=&q=`, `PUT /users/:id/role`, `POST /users/:id/suspend` · `/restore` | An admin can't change its own role or suspend itself, and the last remaining admin can't be demoted |
| Enquiries | `GET /enquiries?status=&dealer=` | Read-only oversight and dispute handling |
| Settings | `GET /scoring`, `POST /scoring {weights}` creates the next version, `POST /scoring/:version/activate` | Weights ≥ 0 and not all zero (reuses `normaliseWeights`); activation is atomic (partial unique index); the public explainer reads the active version |
| Audit | `GET /audit?entity=&actor=&from=&to=` | Paginated, read-only |

### 14.4 Frontend: `/admin/*`

`AdminLayout` reuses `AccountLayout`. Pages:

- **Dashboard:** tiles plus a "needs attention" queue (pending dealers, open reports, flagged offers).
- **Dealers:** a filterable table and a review drawer with documents, history and notes, plus approve, reject and suspend actions with confirmation and required notes.
- **Cars:** brand → model → variant tree with editors; a price editor with required source and date, and price history.
- **Offers:** moderation queue with a full cost breakdown and score.
- **Users**, **Enquiries**, **Audit log**.
- **Settings:** a Deal Score weights editor with a **live preview** that re-scores a sample variant's offers under the draft weights, using `POST /api/v1/deal-score`, before activating.
- **Buyer and dealer side:** a "Report this offer" action on `OfferCard`; the dealer's verification banner shows the admin notes (already wired).

### 14.5 Tests & definition of done

- Unit tests for every admin rule: last admin, self-demotion, notes required, a price change needs a source, weights validation, transition legality.
- Real-SQL checks: an approval makes the dealer able to publish; a suspension hides offers; a flag hides an offer; the weights change ranking order; history and audit rows are written.
- Frontend tests: approve flow, price editor validation, weights preview.
- Screenshots of every admin page at desktop and narrow widths.

---

## 15. Plan for Phase 8 — Hardening, remaining features, deployment

### 15.1 Features from the master prompt not yet built

| Item | Plan |
|---|---|
| `/compare` page | Shareable comparison: `/compare?offers=1,2,3`, reusing `ComparePanel`, limited to one variant |
| `/dealers`, `/dealers/:slug` | Public directory and profile: verified dealers only, city filter, live offers, rating once evidence exists, demo label |
| `/how-it-works`, `/about`, `/contact` | Static pages, plus a contact form stored in a `contact_messages` table (rate-limited) |
| `/forgot-password`, email verification | Signed, single-use, expiring tokens table. An `EmailService` interface with a dev console logger, and SMTP or SendGrid behind env vars |
| Dealer document upload | Private storage (Cloudinary `type: authenticated` or S3 with signed URLs); allow PDF, JPG and PNG only; check the file signature, not just the extension; at most 8 MB; no public URLs |
| Buyer reviews | Buyers may review a dealer only after an enquiry with that dealer reached `closed_won`; this sets `purchase_verified` |
| "Request availability" when there are no offers | An enquiry to any verified dealer stocking that brand in the buyer's city, or a waitlist table |
| Persisted scores | Write `offer_score_history` when an offer changes or weights are activated; show "score changed" to dealers. Live calculation remains the source of truth |
| Sponsored placement | Admin-controlled; a labelled slot only; the engine stays blind to it (already tested) |

### 15.2 Security hardening

- Rate limits on every write route (per user and per IP), plus a login back-off.
- Helmet CSP for the API. Security headers for nginx: CSP, `X-Content-Type-Options`, `Referrer-Policy`.
- Consider moving the JWT from `localStorage`/`sessionStorage` to an httpOnly SameSite cookie, with CSRF protection.
- Password policy and breached-password check at signup; account lockout after repeated failures.
- Review the committed `Autolens.pem` private key (§16).
- `npm audit` in CI; Dependabot.

### 15.3 Testing & CI

- **Add a Jenkins "Unit tests" stage before Deploy.** Run `backend: npm ci && npm test` and `frontend: npm ci && CI=true npm test`, and fail the build on any failure. Today only Selenium runs in CI.
- Commit the PGlite integration scripts as `backend/npm run test:integration` and run them in the same stage (no external DB needed).
- Extend Selenium with the main journeys:
  - buyer: search → car → compare → request quotation;
  - dealer: sign in → publish → reply;
  - admin: verify dealer.
- Accessibility pass with axe-core in CI.

### 15.4 Documentation & deployment

- Rewrite `README.md` for DriveDeal: it still describes Auto-Lens.
- Add `SEED_DEMO_DATA` and `SEED_DEMO_PASSWORD` to the K8s manifests and Jenkins environment, as decided.
- Deployment runbook: environment variables, first admin creation, migrations, rollback.

---

## 16. Known gaps & open decisions

| Item | Status |
|---|---|
| Dealer document upload | Not built; needs private storage (Phase 8). The table is ready. |
| Admin panel | Phase 7. Until then, dealer verification can only be done in SQL, and admin accounts land on `/profile`. |
| Public pages: compare, dealers, how-it-works, about, contact, forgot-password | Phase 8 (§15.1) |
| Buyers can't clear a saved phone number | The legacy `/me` validator rejects empty values; a one-line fix |
| K8s demo data | `SEED_DEMO_DATA` not set in the manifests; a decision is needed |
| Selenium suite | Brand checks updated but not re-run locally; confirm in Jenkins |
| Jest suites in CI | Backend (63) and frontend (35) pass locally but **Jenkins doesn't run them yet**; first Phase 8 item |
| `Autolens.pem` | A private key is committed in the repo (commit `bf62fb9`). If it grants access to a real server, rotate it and remove it from history. |
| Root `package-lock.json` | Untracked file that was already there before this work; left as is |
| Legacy used-car pages | Kept and restyled; can be retired once the dealer portal fully replaces listings |
