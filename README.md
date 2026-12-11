# ParkShine

Doorstep and apartment-parking car care booking, operations, and payment ledger platform built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS v4**, **Prisma 7**, and **PostgreSQL 16**.

---

## 1. Environment Variables

Copy `.env.example` to `.env` and configure the required values:

```env
DATABASE_URL="postgresql://parkshine:parkshine_dev_password@localhost:5432/parkshine?schema=public"
AUTH_SECRET="replace-with-a-secure-random-secret-at-least-32-chars"
```

Optional external service credentials (see [Simulated / Fallback Features](#5-simulated--fallback-features)):

- **Cloudflare R2 (Private Photo Storage)**: `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`
- **WhatsApp Business API (Notifications)**: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`
- **Razorpay (Online Payments)**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

---

## 2. Local Setup (Docker PostgreSQL, Prisma & BHIVE Brigade Seed)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Start PostgreSQL 16**:
   ```bash
   docker compose up -d
   ```
   This starts `postgres:16-alpine` on port `5432` with database `parkshine`, user `parkshine`, and password `parkshine_dev_password`.

3. **Generate Prisma client & apply schema**:
   ```bash
   npx prisma generate
   npx prisma migrate dev --name init
   ```

4. **Seed initial data (BHIVE Brigade)**:
   ```bash
   npx prisma db seed
   ```
   The idempotent seed (`prisma/seed.ts`, configured in `prisma7.config.ts`) creates:
   - **Organization**: `ParkShine` (`slug: "parkshine"`)
   - **Location**: `BHIVE Brigade` (`slug: "bhive-brigade"`, `BHIVE Workspace, Brigade Road, Bengaluru`, `Asia/Kolkata`)
   - **Schedules**: Monday–Saturday `09:30`–`18:30` (`30m` interval, `10m` buffer, `maxConcurrentBookings: 2`); Sunday closed
   - **Services**:
     - `Exterior Waterless` — ₹299 (`29900` paise, `25 min`)
     - `Exterior + Interior` — ₹499 (`49900` paise, `45 min`)
     - `Monthly Plan` — ₹999 (`99900` paise, `25 min`, recurring `4` washes/month)

5. **Run the development server**:
   ```bash
   npm run dev
   ```

6. **Run checks & tests**:
   ```bash
   npx tsc --noEmit
   npm run build
   npm test
   ```

---

## 3. Default Accounts

> Change these passwords immediately in any shared or production environment.

| Role  | Email                  | Password     | Assigned Location |
|-------|------------------------|--------------|-------------------|
| Admin | `admin@parkshine.in`   | `Admin@1234` | BHIVE Brigade     |
| Staff | `staff1@parkshine.in`  | `Staff@1234` | BHIVE Brigade     |
| Staff | `staff2@parkshine.in`  | `Staff@1234` | BHIVE Brigade     |

Staff and Admin sign in at `/login` (`ADMIN` redirects to `/admin`, `STAFF` redirects to `/staff`).

---

## 4. API Documentation

### Public & Customer Booking
- `GET /api/locations/[slug]` — Resolve active location and active services.
- `GET /api/availability?locationSlug=...&serviceId=...&date=YYYY-MM-DD` — Compute available `Asia/Kolkata` slots with buffer and concurrency checks.
- `POST /api/bookings` — Rate-limited, Zod-validated booking creation (`Serializable` transaction, `idempotencyKey` deduplication, 4-week Monthly Plan occurrences, sets `parkshine_booking_<code>` HttpOnly cookie, returns `bookingCode` + `accessToken`).
- `GET /api/bookings/[code]` — Authorized via customer `token` (query/header/cookie), `ADMIN`, or assigned `STAFF`.

### Authentication
- `POST /api/auth/login` — Rate-limited active `STAFF`/`ADMIN` login; sets `parkshine_session` (`HttpOnly`, `SameSite=Lax`) JWT cookie.
- `POST /api/auth/logout` — Clears `parkshine_session` cookie.
- `GET /api/auth/me` — Returns current authenticated user or `401`.

### Staff (`/staff`, requires `STAFF`)
- `GET /api/staff/jobs` — Active assigned jobs and completed job history for the authenticated staff member.
- `GET /api/staff/jobs/[id]` — Assigned job detail.
- `POST /api/staff/jobs/[id]/photos` — Upload `BEFORE` or `AFTER` photo (`image/jpeg`, `image/png`, `image/webp`, max `5 MB`).
- `POST /api/staff/jobs/[id]/transition` — Transition `ASSIGNED` → `IN_PROGRESS` (requires `BEFORE` photo) and `IN_PROGRESS` → `AWAITING_PAYMENT` or `COMPLETED` (requires `AFTER` photo).

### Private Photo Proxy
- `GET /api/photos/[photoId]` — Streams private photo bytes with `Cache-Control: private, no-store` only to `ADMIN`, assigned `STAFF`, or `CUSTOMER` with a valid booking `token`.

### Admin (`/admin`, requires `ADMIN`)
- `GET /api/admin/overview` — KPIs (today, upcoming, completed, cancelled, awaiting payment, paid revenue in paise, service distribution).
- `GET /api/admin/bookings` — Filterable by `date`, `status`, `serviceId`, `staffId`, `search`.
- `GET /api/admin/bookings/[id]` — Full booking detail.
- `PATCH /api/admin/bookings/[id]/status` — Validated status transition + `AuditLog`.
- `POST /api/admin/bookings/[id]/assign` — Assign active `STAFF`, transition `CONFIRMED` → `ASSIGNED`, log audit, dispatch `BOOKING_ASSIGNED`.
- `GET / POST / PATCH /api/admin/services` — Manage services, integer paise pricing, duration, and active state.
- `GET / PATCH /api/admin/schedules` — Manage operating days, hours, buffer minutes, and concurrent capacity.
- `GET / POST / PATCH /api/admin/staff` — List/create/toggle active `STAFF` accounts.
- `GET /api/admin/customers` — List customers with vehicles and booking counts.
- `GET / POST / PATCH /api/admin/payments` — List and record `UPI`/`CASH`/`RAZORPAY` payments; transitions `AWAITING_PAYMENT` → `COMPLETED` on `PAID`.

---

## 5. Simulated / Fallback Features

The following integrations are abstracted behind server adapters and run with local/dev fallbacks until production credentials are provided:

1. **Private Photo Storage (`src/server/storage/index.ts`)**:
   - Uses **Cloudflare R2** (AWS SigV4) when `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET` are set.
   - Falls back to local `.uploads/` directory in development. All photo reads are proxied through `/api/photos/[photoId]`.
2. **Customer & Staff Notifications (`src/server/notifications/index.ts`)**:
   - Uses **WhatsApp Business API** when `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` are set.
   - Falls back to structured console logging in development for all 5 events (`BOOKING_CONFIRMED`, `BOOKING_ASSIGNED`, `WASH_STARTED`, `WASH_COMPLETED`, `PAYMENT_CONFIRMED`).
3. **Online Payments (`src/server/services/payment.ts`)**:
   - Supports `UPI`, `CASH`, and `RAZORPAY` payment method records; Razorpay order/webhook verification can be wired using `providerRef` when `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` are added.

---

## 6. Vercel Deployment

1. Provision a managed PostgreSQL database (e.g., Neon, Supabase, or RDS) and set `DATABASE_URL` and a strong `AUTH_SECRET` (32+ random bytes) in Vercel Project Environment Variables.
2. Configure Cloudflare R2 (`R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`) — local `.uploads/` is ephemeral on serverless platforms.
3. Run migrations against production before or during deployment:
   ```bash
   npx prisma migrate deploy
   ```
4. Seed initial locations/services/admin (if starting fresh) via `npx prisma db seed`, then rotate the default Admin/Staff passwords.
5. Build command: `npm run build` (runs `next build`).

---

## 7. Production Readiness Checklist

- [ ] Strong, unique `AUTH_SECRET` set in production environment
- [ ] Managed PostgreSQL with SSL enabled and automated backups
- [ ] `npx prisma migrate deploy` applied to production database
- [ ] Default `admin@parkshine.in` and `staff*@parkshine.in` passwords rotated
- [ ] Cloudflare R2 credentials configured (no reliance on ephemeral `.uploads/`)
- [ ] WhatsApp Business API credentials configured and templates approved
- [ ] Rate-limiting reviewed (move from in-memory sliding window to Redis if scaling across multiple instances)
- [ ] `npx tsc --noEmit`, `npm run build`, and `npm test` passing cleanly
