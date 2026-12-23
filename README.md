# Grand Hotel — booking platform

A full-stack hotel booking app: guests search and book rooms, receptionists run the front desk, admins manage the hotel and see analytics. Built as the final project for Zenvio Solutions.

**Live demo:** https://grand-hotel-ruby.vercel.app  
**API:** https://grand-hotel-api.onrender.com/api/health  
**Code:** this repository  
**Case study:** [docs/case-study.pdf](docs/case-study.pdf)

> The API runs on a free Render plan and sleeps when idle. The first request after a quiet period can take about 30 seconds.

**Demo accounts** (all three share the same demo password; it only protects this demo project):

| Role | Email | Password |
|---|---|---|
| Guest | guest@grandhotel.test | `DemoPass123` |
| Receptionist | reception@grandhotel.test | `DemoPass123` |
| Admin | admin@grandhotel.test | `DemoPass123` |

## Screenshots

| Room search | Room details |
|---|---|
| ![Room search](docs/screenshots/home.png) | ![Room details](docs/screenshots/room-details.png) |
| **Booking and price summary** | **My bookings** |
| ![Booking](docs/screenshots/booking.png) | ![My bookings](docs/screenshots/my-bookings.png) |
| **Receptionist panel** | **Admin analytics** |
| ![Reception](docs/screenshots/reception.png) | ![Analytics](docs/screenshots/analytics.png) |

## Features

**Guests**
- Search by dates, room type, price and capacity. Only rooms free on every night of the stay are shown.
- Room details with photo gallery, amenities, guest reviews and a live price.
- Booking with optional extras (room service, laundry, spa), a discount code, and an itemised price: nights, extras, discount, tax, total.
- My bookings: change dates, cancel (the room is released immediately), download the PDF invoice, leave a review after check-out.

**Receptionists**
- Arrivals and in-house lists, check-in and check-out, walk-in bookings for guests without an account, add services to a stay, room status (available, occupied, cleaning, maintenance).

**Admins**
- Full CRUD for rooms (with multi-image upload), services, staff and guests.
- Analytics with date-range filter: occupancy over time, revenue by month, bookings by room type.
- Seasonal rates and discount codes.

**Bonus features**
- **Reviews and ratings:** one review per completed stay, 1–5 stars, average shown on every room.
- **Seasonal pricing and discount codes:** weekend and peak-season rules priced night by night; percentage codes with validity dates and usage limits.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React + TypeScript] -- "HTTPS / JSON + JWT" --> A[Express API<br/>Node + TypeScript]
  A -- "service-role key<br/>(server only)" --> D[(Supabase Postgres)]
  A -- "images" --> S[Supabase Storage<br/>room-images bucket]
  B -. "public image URLs" .-> S
  subgraph Vercel
    B
  end
  subgraph Render
    A
  end
  subgraph Supabase
    D
    S
  end
```

```
grand-hotel/
├─ client/    React 18 + Vite + TypeScript, Tailwind, TanStack Query, react-hook-form + zod
├─ server/    Express + TypeScript, zod validation, JWT auth, pdf-lib invoices
└─ supabase/  SQL migrations, seed data, database tests
```

The browser never talks to the database. Every request goes through the API, which checks the JWT and the user's role, validates the input, and uses the Supabase service-role key (kept on the server only). Row Level Security is enabled on every table with no public policies, and privileges are revoked from the `anon` and `authenticated` roles, so a leaked public key can read nothing.

### How double-booking is prevented

Checking "is the room free?" in application code is not enough: two guests can pass the check at the same moment. The guarantee lives in the database instead, as an exclusion constraint:

```sql
exclude using gist (
  room_id with =,
  daterange(check_in, check_out, '[)') with &&
) where (status in ('confirmed', 'checked_in'))
```

- Two active bookings for the same room can never have overlapping nights. Postgres rejects the second one even under concurrent requests, and the API turns that error (SQLSTATE `23P01`) into a clear HTTP 409.
- Ranges are half-open, so a guest can check in on the day another checks out.
- Cancelled and checked-out bookings are outside the constraint, so cancelling frees the dates immediately.
- Booking, service lines and discount-code redemption happen in one transaction (`create_booking`), so a failed booking never uses up a code.

### Prices are computed on the server

The client sends a room, dates, extras and an optional code. The server loads the real prices and rules and computes everything: each night's rate (seasonal rules add together), the discount on the room total, tax on the discounted subtotal, and extras. Prices are saved as a snapshot on the booking, so later rule changes never alter an existing booking or invoice.

### Roles and protected routes

| Role | Can |
|---|---|
| guest | search, book, manage own bookings, review own stays |
| receptionist | everything a guest can, plus the front desk for all bookings and rooms |
| admin | everything, plus rooms, services, users, pricing and analytics |

Roles are enforced in the API (middleware) and mirrored in the client's protected routes. Signup always creates a guest; the role can't be chosen by the client.

## Local setup

**Requirements:** Node 20+ and a free Supabase project.

1. **Install**
   ```bash
   npm install
   ```
2. **Database.** In the Supabase SQL editor, run these files in order:
   `supabase/migrations/001_schema.sql`, `002_grants.sql`, `003_analytics_and_lockdown.sql`, `004_storage.sql`, `005_reviews.sql`, `006_pricing.sql`, then `supabase/seed.sql` (rooms and services). Optional demo pricing: `supabase/seed-pricing.sql`.
3. **Server environment.** Copy `server/.env.example` to `server/.env` and fill in:

   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | the `service_role` key (never expose it to the client) |
   | `JWT_SECRET` | a long random string |
   | `CLIENT_URL` | `http://localhost:5173` (comma-separated for several sites) |
   | `TAX_RATE` | for example `0.10` |
   | `PORT`, `JWT_EXPIRES_IN` | optional (`4000`, `7d`) |
4. **Client environment.** Leave `client/.env` empty in development; Vite proxies `/api` to the server.
5. **Create the demo users** (prints their passwords once):
   ```bash
   npm run seed:users --workspace server
   ```
6. **Run**
   ```bash
   npm run dev:server    # http://localhost:4000
   npm run dev:client    # http://localhost:5173
   ```

## Tests

```bash
npm test                # server + client unit and integration tests
npm run test:e2e        # end-to-end test in a real browser
```

| Suite | What it covers |
|---|---|
| `server/tests` | Auth, role protection, validation, booking rules (overlap rejection returns 409, cancel, check-in/out, services), pricing math, reviews, discount codes, admin pricing routes. The API runs for real; the database is replaced by a fake so tests are instant. |
| `client/src/test` | Form schemas (same rules as the server), room search page, protected routes, price breakdown, star rating. |
| `client/e2e` | Playwright: guest signs up, books a room, a second guest is refused the same dates, the first guest cancels, the second now succeeds. |
| `supabase/tests/overlap.test.sql` | 21 checks of the real database constraint (overlap, back-to-back stays, cancel frees dates, room status triggers). |
| `supabase/tests/bonus.test.sql` | 29 checks of price-rule limits, discount-code redemption and limits, and review rules. |

Run the SQL tests against your database; each one ends with `ALL PASSED` and rolls everything back:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/overlap.test.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/bonus.test.sql
```

The E2E test needs the browser once: `npx playwright install chromium`. It starts the API and client itself, or you can test the live site with `E2E_BASE_URL=https://grand-hotel-ruby.vercel.app npm run test:e2e`.

## Deployment

- **API on Render**, from `render.yaml` or a manual Web Service. Build: `npm install && npm run build --workspace server`. Start: `npm run start --workspace server`. Health check: `/api/health`. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `TAX_RATE` and `CLIENT_URL` (the Vercel address).
- **Client on Vercel**, root directory `client`. Set `VITE_API_URL` to `https://YOUR-API.onrender.com/api`. `client/vercel.json` adds the single-page-app fallback, long caching for built assets, and security headers.

## Lighthouse (mobile, live site)

| | Before | After |
|---|---|---|
| Performance | 99 | **100** |
| Accessibility | 96 | **98** |
| Best practices | 96 | **100** |
| SEO | 91 | **100** |

Issues found and fixed:

1. **Render-blocking Google Fonts** (about 860 ms): fonts now load without blocking the first paint.
2. **Invalid `robots.txt`** (the SPA fallback served HTML for it): added a real `robots.txt`.
3. **Console error, `/api/rooms` returned 500:** ratings are now optional, so the room list never fails because of them.
4. **Heading order:** room card titles go from `h3` to `h2` so headings don't skip a level.

## API overview

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| Rooms | `GET /api/rooms` (search), `GET /api/rooms/:id`, admin `POST/PATCH/DELETE`, image upload and delete |
| Quote | `POST /api/quote` (exact price, no booking created) |
| Bookings | `POST /api/bookings`, `GET /api/bookings/mine`, change dates, cancel, check-in, check-out, services, `GET /api/bookings/:id/invoice` |
| Reviews | `GET /api/rooms/:id/reviews`, `POST /api/bookings/:id/review` |
| Services, users | CRUD (admin), public list of active services |
| Pricing | admin CRUD for `/api/pricing/rules` and `/api/pricing/codes` |
| Analytics | `GET /api/analytics?from=&to=` (admin) |

Errors share one shape: `{ "error": { "message": "...", "details": { "field": ["..."] } } }`.

## Tech

React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, react-hook-form, zod, Recharts · Node, Express, zod, JWT, bcrypt, multer, pdf-lib · Supabase (Postgres, Storage) · Vitest, Testing Library, Supertest, Playwright.
