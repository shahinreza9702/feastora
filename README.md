# Feastora

Feastora is a full-stack catering discovery and service-management platform built as a monorepo:

- `apps/web` — Next.js App Router frontend for customers, catering managers, and administrators
- `apps/api` — Express.js + MongoDB REST API with Better Auth, JWT verification, SSLCommerz payments, and an optional Gemini-powered customer assistant

## Submission details

These values must be filled in by the person who deploys the project. They are not available in the local repository.

| Item | Value |
| --- | --- |
| Live site URL | `https://your-production-domain.example` (replace after deployment) |
| Admin email | `admin@your-production-domain.example` (replace with the deployed admin account) |
| Admin password | Not stored in this repository; set or deliver through a secure channel |
| GitHub repo (server) | `https://github.com/your-account/feastora-server` (replace) |
| GitHub repo (client) | `https://github.com/your-account/feastora-client` (replace) |

> Never commit real credentials, `.env` files, or admin passwords.

## Key features

- Responsive public landing page with hero, featured packages (live API data with skeleton/empty/error states), "How Feastora Works", popular category showcase (with fallback categories), "Why Choose Feastora", customer reviews/testimonials with graceful empty state, partner CTA, newsletter preview, and footer with quick links, contact details, and inline social icons including the current X logo.
- Motion animations (`motion/react`) through a reusable `Reveal` component that respects reduced-motion preferences.
- Public catalog at `/packages` with backend-driven search, category filter, min/max price range, price sorting, pagination, total count, active filter summary, and a Clear Filters control.
- Package detail page at `/packages/[id]` with image gallery, category, per-person price, minimum guests, full embedded menu list (dish images optional), additional info, assigned catering manager/business card, and "Book This Package" flow.
- Customer booking request form with Zod validation, server-computed totals (price per person × guest count; the client cannot set amounts), future event date validation, contact phone, and redirect to booking detail.
- Role-aware authenticated dashboards with persistent sidebar/top bar for administrators and managers, public navigation for customers, and customer-only floating AI assistant.
- Customer overview with today-default UTC range (accepts `from`/`to`), stat cards, charts, and recent bookings. Customers can explore packages, submit/track bookings, cancel pending requests with a confirmation dialog, pay completed bookings, view payment history, submit verified-booking reviews, and update profile details (name, image, phone, address).
- Manager overview, package CRUD with embedded menu items and dish images, booking request review (accept/reject, no price editing or quotations), confirmed event progress workflow (`confirmed → preparation → in progress → completed`), payment overview, and business/personal profile editing.
- Administrator overview with today-first range presets, custom UTC ranges, payment health, revenue/trend/status/popularity/manager charts, CSV export, and recent activity. Manager/customer/user management, category CRUD, all-package management, and all-booking management with search/filter, issue/fraud review notes, and all-transactions management are available under `/dashboard/admin/*`.
- Better Auth email/password with optional Google OAuth, MongoDB adapter, JWT plugin, session revalidation on API requests, role guards, ownership guards, and disabled-account enforcement.
- Booking issue/fraud tracking: administrators can mark a reported issue `OPEN` (with a required note) or `RESOLVED` from booking details, and filter bookings by issue state.
- Contact form at `/contact` with client and server validation; submissions are stored in MongoDB (`ContactMessage`). No outbound email delivery is configured.
- Newsletter subscription UI in the footer is a UI-only preview with a clear notice and toast; no email provider is connected and no subscription is stored.
- Toast notifications, reusable confirmation dialogs, skeleton/loading states, error boundaries, custom 404, and role-aware Unauthorized handling.
- SSLCommerz hosted checkout for completed bookings with server-side validation of callbacks/IPN, idempotent settlement, duplicate-payment prevention, and payment history for customers, managers, and administrators.
- Optional Gemini customer assistant (`POST /api/ai/chat`) that reads live packages/menus/prices from MongoDB through backend-constrained prompts and server-side estimate calculation. The API key stays on the server.
- Health endpoint `GET /api/health`, security headers, CORS allow-list, rate limiting, and JSON error responses.

## Honest implementation status

- **Verified locally:** TypeScript checks for API and web, ESLint for web, API test suite (mocked provider/unit/route tests), API build, production Next.js build (with example HTTPS env values), `git diff --check`, and file encoding checks.
- **Not verified locally:** live SSLCommerz sandbox/production transactions, live Gemini responses, live Google OAuth, live ImgBB uploads, outbound email delivery (not implemented), and any deployed environment.
- **Deployment not performed:** the live URL, admin credentials, and GitHub repository links above are placeholders until a deployer provisions MongoDB Atlas, the API host, the web host, and provider credentials.
- **Git history requirement:** at the time of this audit, the repository history contains 25 commits touching `apps/web` and 15 commits touching `apps/api`. The assignment asks for at least 20 meaningful web commits and 12 API commits; both thresholds are satisfied. The current uncommitted work has not been committed in this pass. Commit in logical increments only when authorized.
- **Email delivery:** intentionally omitted. Email verification is disabled in Better Auth. The Contact page now persists messages to MongoDB but does not send email.
- **Legacy overview endpoint:** `GET /api/admin/overview` remains for backwards compatibility, while the admin dashboard uses `GET /api/dashboard/overview`.

## Tech stack

### Web (`apps/web`)

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4
- Motion (`motion`, Framer Motion successor) for tasteful reveal animations
- ShadCN-style helper primitives (`components.json`, `lib/utils.ts` `cn`, `components/ui/button.tsx`) built on Radix Slot, `class-variance-authority`, `clsx`, and `tailwind-merge`
- Zod for client-side form and payload validation
- Better Auth client for authentication
- Lucide React for icons (inline SVGs used for social brand marks where needed)

Web npm packages:

- Dependencies: `@radix-ui/react-slot`, `better-auth`, `class-variance-authority`, `clsx`, `lucide-react`, `motion`, `next`, `react`, `react-dom`, `tailwind-merge`, `zod`
- Dev dependencies: `@tailwindcss/turbopack`, `@types/node`, `@types/react`, `@types/react-dom`, `eslint`, `eslint-config-next`, `tailwindcss`, `typescript`

### API (`apps/api`)

- Node.js, Express 5, TypeScript, Mongoose 9, MongoDB, Zod 4
- Better Auth with MongoDB adapter and JWT plugin; `jose` for token verification
- SSLCommerz hosted checkout integration
- `@google/genai` for Gemini
- `helmet`, `cors`, `express-rate-limit`, `multer`, `dotenv`

API npm packages:

- Dependencies: `@better-auth/mongo-adapter`, `@google/genai`, `better-auth`, `cors`, `dotenv`, `express`, `express-rate-limit`, `helmet`, `jose`, `mongodb`, `mongoose`, `multer`, `zod`
- Dev dependencies: `@types/cors`, `@types/express`, `@types/multer`, `@types/node`, `tsx`, `typescript`

## Requirements

- Node.js 20.9 or later
- npm
- MongoDB replica set or `mongos` for payment workflows (MongoDB transactions); other features work on MongoDB generally

## Setup

If an environment file does not already exist, copy its example and provide a MongoDB connection string:

```powershell
if (-not (Test-Path apps\api\.env)) { Copy-Item apps\api\.env.example apps\api\.env }
if (-not (Test-Path apps\web\.env.local)) { Copy-Item apps\web\.env.example apps\web\.env.local }
```

Keep existing `.env` values intact. The API requires `MONGODB_URI` and a `BETTER_AUTH_SECRET` of at least 32 characters. To generate a secret directly into a blank API env entry without printing it or replacing a populated value:

```powershell
$envPath = 'apps\api\.env'
$lines = Get-Content $envPath
if (Select-String -Quiet -Path $envPath -Pattern '^BETTER_AUTH_SECRET=.+$') {
  throw 'BETTER_AUTH_SECRET is already populated; it was not changed.'
}
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$secret = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
if ($lines -match '^BETTER_AUTH_SECRET=$') {
  $lines = $lines | ForEach-Object { $_ -replace '^BETTER_AUTH_SECRET=$', "BETTER_AUTH_SECRET=$secret" }
} else {
  $lines += "BETTER_AUTH_SECRET=$secret"
}
$encoding = New-Object System.Text.UTF8Encoding -ArgumentList $false
[System.IO.File]::WriteAllLines((Resolve-Path $envPath).Path, [string[]]$lines, $encoding)
$rng.Dispose()
Remove-Variable secret, bytes, lines, rng
```

Set the public web URLs in `apps/web/.env.local`; the checked-in example contains local defaults. Production must use public HTTPS URLs for `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL`. The web production build rejects HTTP and loopback URL values. Never commit `.env` or `.env.local` files.

New email/password accounts are always assigned the `CUSTOMER` role and must supply a valid phone number and contact address. Passwords must be at least 12 characters and include uppercase and lowercase letters, a number, and a symbol. Email verification is not enabled because no outbound email provider is configured.

Administrator accounts must be created deliberately by an administrator (`POST /api/admin/users` creates an authorized Manager account with required name, email, phone, address, and temporary password) or promoted using the restricted bootstrap command. The initial-admin command fails closed unless the configured bootstrap account is already verified. Verify ownership and provision/verify the initial administrator through a trusted out-of-band process before running:

```powershell
$bootstrapEmail = Read-Host "Verified bootstrap account email"
npm run auth:promote-admin --prefix apps\api -- $bootstrapEmail
```

The command only promotes the configured account and verifies the stored role; it is safe to rerun. Do not promote an unverified public signup. Subsequent role changes are restricted to administrators.

Install dependencies within each app:

```powershell
npm install --prefix apps\api
npm install --prefix apps\web
```

Start the API and web app in separate terminals:

```powershell
npm run dev:api
npm run dev:web
```

The API listens on port `5000` by default. `GET /api/health` reports API and MongoDB availability. The web app runs on port `3000`.

## Production deployment

Deploy the web and API as separate services; do not upload either local environment file.

- **Web:** configure the Next.js project root as `apps/web`, install from that app's lockfile, and run `npm run build` / `npm run start`. Add `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` as build-time variables; both must be the final public HTTPS URLs. Confirm the deployment's public URL matches the API's `WEB_ORIGIN` allow-list.
- **API:** use a Node.js 20.9+ service rooted at `apps/api`. Run `npm ci`, `npm run build`, then `npm run start`; provide `PORT` if required by the host. Configure `MONGODB_URI`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `WEB_ORIGIN` in the host's secret/configuration manager. Add provider credentials only when enabling those integrations. Expose the API over HTTPS and configure the host's reverse proxy so forwarded client IPs are trustworthy; the API currently trusts one proxy hop.
- **Health and shutdown:** configure the host's health check to call `GET /api/health`. It reports database readiness, so wait for MongoDB connectivity before routing traffic. On `SIGTERM`/`SIGINT` the API stops accepting requests and drains HTTP connections; the shutdown timeout is 10 seconds.
- **MongoDB:** use a production database with TLS, network access restricted to the API, monitoring, and tested backups. Verify the Mongoose model indexes exist before serving traffic; do not run destructive index synchronization as part of deployment. SSLCommerz payment workflows use MongoDB transactions and therefore require a replica set or `mongos`. Catalog, authentication, contact messages, and booking features do not require payment credentials.
- **First administrator:** email verification is not currently implemented. Do not promote an ordinary unverified public signup. Verify ownership and provision/verify the configured bootstrap account through a trusted out-of-band operation before using the restricted promotion command, or create authorized managers from an existing administrator.
- **SEO and access:** `robots.txt` and `sitemap.xml` expose public site routes; signed-in dashboards, customer booking pages, and authentication pages are marked `noindex`. Package detail pages remain reachable through the public catalog.

After deployment, verify the web and API health endpoints, login and role-specific access, callback URLs, and logs using non-production test accounts. OAuth, live Gemini/ImgBB uploads, and real payment transactions have not been verified by this project validation; do not enable a live provider without its own configuration and end-to-end checks. Submit real deployment details in the "Submission details" table before handing in.

## Environment configuration

- Root `.env`: not used; application variables belong in their app-specific files.
- API local secrets and server config: `apps/api/.env` (ignored by Git); template: `apps/api/.env.example`.
- Web public config: `apps/web/.env.local` (ignored by Git); template: `apps/web/.env.example`.

| Variable | File | Requirement |
| --- | --- | --- |
| `MONGODB_URI` | API | Required. Used by Mongoose and the Better Auth MongoDB adapter. |
| `BETTER_AUTH_SECRET` | API | Required. Use a randomly generated secret of at least 32 characters; never expose it to the web app. |
| `BETTER_AUTH_URL` | API | Required in production; exact HTTP(S) API origin. Development defaults to localhost. |
| `WEB_ORIGIN` | API | Required in production; comma-separated explicit allowed web origins (for example `https://feastora-web-alpha.vercel.app,http://localhost:3000`). Development defaults to `http://localhost:3000`. Put the public HTTPS origin first because SSLCommerz return links use the first origin. |
| `PORT` | API | Optional; defaults to `5000`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | API | Optional pair. Google OAuth is disabled unless both are supplied. |
| `GEMINI_API_KEY` | API | Optional. Enables the customer assistant; keep private and never expose it to the web app. |
| `IMGBB_API_KEY` | API | Optional. Enables authenticated package/category/profile/business image uploads; keep private and never expose it to the web app. |
| `AUTH_COOKIE_DOMAIN` | API | Optional; set only when web and API use subdomains sharing a parent domain. |
| `AUTH_TEST_MONGODB_URI` | API | Optional; only for the Better Auth integration test, and must target a dedicated database ending in `_test`. Tests never fall back to `MONGODB_URI`. |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | API | Optional pair; both are required to enable SSLCommerz hosted checkout. Keep private. |
| `SSLCOMMERZ_IS_SANDBOX` | API | Optional; defaults to `true`. Set to `false` for live merchant credentials; live API and web origins must use HTTPS. |
| `NEXT_PUBLIC_API_URL` | Web | Required for production builds; public API base URL ending in `/api`. |
| `NEXT_PUBLIC_APP_URL` | Web | Required for production builds; public web origin. |

Development API startup validates MongoDB and Better Auth configuration; production also requires explicit public HTTPS `BETTER_AUTH_URL` and `WEB_ORIGIN` values. In production, `WEB_ORIGIN` must contain at least one public HTTPS origin; non-loopback origins must be public HTTPS origins, while an explicitly listed local loopback origin (such as `http://localhost:3000`) may be included alongside it for local frontend testing. Production Next.js builds require both public URL variables to use HTTPS and reject loopback hosts. Email login, registration, and Google OAuth callbacks resolve to the configured public web origin; validated internal `returnTo` paths are preserved, while external redirect destinations are rejected. Missing Google credentials do not prevent email/password or catalog functionality; a partial Google configuration produces a warning and leaves Google sign-in disabled.

**Google OAuth:** set both API variables and register `https://<api-host>/api/auth/callback/google` as the provider's authorized redirect URI. For local development, the callback is `http://localhost:5000/api/auth/callback/google`. OAuth was not externally tested because provider credentials are absent.

**JWT:** no separate `JWT_SECRET` is used. Better Auth's JWT plugin signs EdDSA tokens using keys stored in the MongoDB `jwks` collection; `BETTER_AUTH_URL` supplies the issuer/audience. The API verifies tokens via the Better Auth JWKS endpoint and checks the live session and current role.

**Email:** there is no SMTP integration or outbound email-sending code. Email/password sign-in works, but email verification is disabled. Contact form submissions are persisted in MongoDB; no email is sent. Do not add email credentials until an email provider is implemented.

**Gemini:** the customer assistant is an optional API-only integration. Set `GEMINI_API_KEY` in `apps/api/.env` to enable it. It is not required for API startup, catalog browsing, authentication, bookings, or payments. Live provider responses were not externally tested without a configured key.

**Payments:** SSLCommerz is an optional API-only integration. Configure the three `SSLCOMMERZ_*` variables above to enable sandbox or live checkout. No payment credential belongs in `apps/web/.env.local`, `NEXT_PUBLIC_*`, or browser code. Stripe is not implemented and has no environment variables.

The root and API ignore rules exclude `.env` and `.env.*` while allowing `.env.example`; the web app also ignores local `.env*` files. The tracked environment examples contain no live credentials. A MongoDB URI was previously exposed in an API environment example: rotate that database credential. Removing it from the current file does not erase it from Git history; no shared history was rewritten.

## Checks and builds

```powershell
npm run typecheck:api
npm run typecheck:web
npm run test:api
npm run lint:web
npm run build:api
npm run build:web
```

Notes:

- The production web build requires `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` to be HTTPS and non-loopback. For local build verification, use example HTTPS values (for example `https://api.feastora.example/api` and `https://feastora.example`) without committing them.
- API tests mock external providers (SSLCommerz, Gemini, ImgBB) and do not require a live database, except the Better Auth integration test, which runs only when `AUTH_TEST_MONGODB_URI` points to an isolated `_test` database.

## API overview

- Health: `GET /api/health`
- Auth: Better Auth routes under `/api/auth/*` plus `GET /api/me` and role-scoped `/api/customer/me`, `/api/manager/me`, `/api/admin/me`
- Profile: `GET`/`PATCH /api/profile` (name, image, phone, address; managers also store `businessName`, `businessDescription`, `businessImage`, `contactNumber`, `businessAddress`)
- Catalog: `GET /api/packages` with `search`, `category`, `minPrice`, `maxPrice`, `sort=priceAsc|priceDesc`, `page`, `pageSize`, `featured`; `GET /api/packages/:id`; `GET /api/categories`
- Contact: `POST /api/contact` (validated and stored in MongoDB)
- Bookings:
  - Customer: `POST /api/bookings`, `GET /api/bookings/my`, `GET /api/bookings/:bookingId`, `POST /api/bookings/:bookingId/cancel`
  - Manager: `GET /api/manager/bookings`, `POST /api/manager/bookings/:bookingId/accept`, `POST /api/manager/bookings/:bookingId/reject`, `PATCH /api/manager/bookings/:bookingId/progress`
  - Admin: `GET /api/admin/bookings`, `GET /api/admin/bookings/:bookingId`, `PATCH /api/admin/bookings/:bookingId/issue` (body `{ status: "OPEN" | "RESOLVED", note }`)
- Payments:
  - `POST /api/payments/initiate`, `GET /api/payments/my`, `GET /api/payments/:paymentId` — customers
  - `GET /api/payments/manager`, `GET /api/payments/:paymentId` — managers (assigned bookings only)
  - `GET /api/payments/admin`, `GET /api/payments/admin/:paymentId` — administrators
  - SSLCommerz callbacks: `POST /api/payments/callbacks/success`, `/fail`, `/cancel`, and `/ipn`
- Reviews: `POST /api/reviews` (one per completed and successfully paid booking), `GET /api/reviews` (public rating/comment/date only)
- Notifications: `GET /api/notifications`, `PATCH /api/notifications/:notificationId/read`, `PATCH /api/notifications/read-all`
- AI: `POST /api/ai/chat` (customer only; reads live catalog data; key stays server-side)
- Dashboard/analytics: `GET /api/dashboard/overview` (role-scoped, optional UTC `from`/`to` range), `GET /api/analytics/customer|manager|admin`, legacy `GET /api/admin/overview`

Protected requests use an `Authorization: Bearer <JWT>` header attached by `authenticatedApiFetch` / `dashboardApiJson` / `paymentApiJson`. The API supports `PATCH /api/admin/users/:userId/role` (only `CUSTOMER`, `MANAGER`, `ADMIN`) and `PATCH /api/admin/users/:userId/status` (protects the acting administrator and last active administrator). Logout revokes the underlying session, and changed roles or disabled accounts are enforced on the next protected API request. `POST /api/admin/users` creates an authorized Manager account with server-validated name, email, phone, address, and temporary password.

## Booking workflow

Customers request catering from a package detail page or review requests at `/dashboard/customer/bookings`. Booking requests require a future start and end time, event title and type, location, guest count, and contact phone. The API derives the customer identity from the authenticated session, reads the current package price and minimum guest count from MongoDB, and assigns the manager already configured on that package. A booking is rejected if its package is unavailable or its assigned account is not an active `MANAGER`. Client-supplied financial or ownership fields such as `totalAmount`, `pricePerPerson`, `customerId`, `managerId`, and `status` are rejected.

Managers review only bookings assigned to them at `/dashboard/manager/bookings` and advance confirmed event progress at `/dashboard/manager/events`. They can accept or decline a pending request, then advance confirmed event progress one step at a time (preparation, in progress, completed). Managers can never mark a booking as paid; payment status is recorded only by verified gateway settlement. Customers can cancel pending requests only; confirmed bookings require contacting the assigned catering manager. Administrators can search, filter, and inspect all bookings at `/dashboard/admin/bookings`, including customer contact details, assigned-manager information, and issue/fraud review notes.

Booking state changes use conditional single-document MongoDB updates, so concurrent manager decisions or progress changes cannot both succeed from the same prior state. Booking activity history is stored with the booking. Booking workflow tests cover validation, price calculation, role/ownership rules, progress and cancellation rules, issue review schema validation, and unauthenticated API access without connecting to a database.

## Dashboards and management

The role-specific dashboard entry point at `/dashboard` directs authenticated users to the dashboard for their server-confirmed role. Each dashboard loads its own analytics from `GET /api/dashboard/overview`; optional `from` and `to` query parameters select an inclusive UTC date range (up to 366 days). Booking counts and status summaries are scoped to the signed-in customer, assigned manager, or administrator. Revenue includes only provider-verified successful payments; pending amounts are reported separately. These values are calculated from database records and are not accepted from the browser.

The customer overview explicitly requests today's UTC range by default. The manager overview also defaults to today with a Today quick preset. Administrator overview at `/dashboard/admin` defaults to today's UTC date range and shows total registered customers, total catering managers, total catering packages, total bookings, total completed events, and total revenue received, alongside payment health, monthly revenue, booking trends, status distribution, popular packages, bookings per manager, completed events awaiting payment, and recent bookings/transactions. It supports UTC date-range presets (Today first), custom ranges, refresh, and CSV export; clearing custom dates and applying returns to today. The legacy all-time `GET /api/admin/overview` endpoint remains available for administrators.

Administrators manage managers at `/dashboard/admin/managers`, customers at `/dashboard/admin/customers`, all accounts at `/dashboard/admin/users`, categories at `/dashboard/admin/categories`, packages at `/dashboard/admin/packages`, bookings at `/dashboard/admin/bookings`, and transactions at `/dashboard/admin/transactions`. Account listings return only profile and role/status fields, not credential records. Category removal deactivates the category to preserve existing package references. Package removal archives the package so historical booking snapshots remain intact. Destructive actions (archive package, deactivate category, disable account, discard unsaved package edits, cancel booking, complete event) use an accessible confirmation dialog.

Managers manage only packages assigned to their authenticated account at `/dashboard/manager/packages`, review booking requests at `/dashboard/manager/bookings`, update confirmed event progress at `/dashboard/manager/events`, review assigned payments at `/dashboard/manager/payments`, and edit their business and personal profile at `/dashboard/manager/profile`. Customers explore packages from `/dashboard/customer/packages`, manage bookings at `/dashboard/customer/bookings`, and edit profile at `/dashboard/customer/profile`.

Package management has dedicated list, create, and edit pages:

- Administrators: `/dashboard/admin/packages`, `/dashboard/admin/packages/create`, and `/dashboard/admin/packages/:id/edit`.
- Managers: `/dashboard/manager/packages`, `/dashboard/manager/packages/create`, and `/dashboard/manager/packages/:id/edit`.

The list pages use server-side search, category/status filters, sorting, and pagination. Package updates remain scoped to the authenticated role; managers can only load or modify packages they own, while administrators can manage all packages. New package slugs are generated by the API, and editing does not change the stored slug.

Menu items can have an optional dish image, in addition to their existing name, description, and food category. Dish image URLs must be valid HTTP(S) URLs; missing images remain supported with a neutral visual fallback. Images for packages, categories, profiles, and manager businesses upload through the authenticated API to ImgBB (keys stay server-side; 5 MB limit; signature validation). Without `IMGBB_API_KEY`, uploads return a clear configuration error while the rest of the app works; users can also enter image URLs. Live ImgBB uploads have not been tested.

The public site, customer dashboard pages, and management panels use separate Next.js route-group layouts; route groups do not change the URLs. `/unauthorized` provides role-aware unauthorized handling, `/not-found` and root `not-found.tsx` provide custom 404 pages, and `error.tsx`/`global-error.tsx` provide friendly error boundaries with a "Return to Homepage" action.

## Profiles, reviews, notifications, and contact

Authenticated users can edit their own name, profile image, phone, and address at `/dashboard/<role>/profile`; managers can also store a business name, business description, business image, contact number, and business address. Email and role remain read-only. Registration requires phone and address (validated client-side and in the Better Auth sign-up hook); a phone/address requirement does not apply to optional Google OAuth accounts unless supplied. Profile data is returned only to its owner through `GET`/`PATCH /api/profile`.

Customers can submit one review per booking only after the booking and event are completed and the linked SSLCommerz payment record is successful, validated, and denominated in BDT. `POST /api/reviews` accepts a booking ID, 1–5 rating, and short comment. Public `GET /api/reviews` returns only rating, comment, and date; customer names, email addresses, booking identifiers, and payment details are not exposed. The home page testimonials section displays live reviews and shows a graceful empty state if none exist.

`GET /api/notifications` returns the authenticated user's latest notifications and unread count. `PATCH /api/notifications/:notificationId/read` and `PATCH /api/notifications/read-all` update only that user's records. Notifications are emitted for booking requests, booking status/progress changes, and validated successful payments. The notification center shows loading/empty/error states and confirms mark-read operations with toasts.

`POST /api/contact` validates name, email, phone, subject, and message and stores the submission in MongoDB. The Contact page shows a success notice and toast; it does not claim email delivery because no email provider is configured.

## SSLCommerz payments

Payments are optional and use server-side SSLCommerz hosted checkout. To enable them, configure both `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` in `apps/api/.env`; leave them empty to keep payments disabled. `SSLCOMMERZ_IS_SANDBOX` defaults to `true`. Use credentials issued by your SSLCommerz merchant account; do not put them in the web environment or source files. Missing or partial payment credentials do not prevent the API, authentication, catalog, or booking features from starting.

Set `SSLCOMMERZ_IS_SANDBOX=true` with sandbox merchant credentials for development. For live transactions, set it to `false` and use HTTPS for both `BETTER_AUTH_URL` and `WEB_ORIGIN`. The API constructs the success, failure, cancellation, and IPN callback URLs from `BETTER_AUTH_URL`; the web return link uses the first origin in `WEB_ORIGIN`. The API must be publicly reachable by SSLCommerz for callbacks. Configure the merchant account and review the current [SSLCommerz integration documentation](https://developer.sslcommerz.com/doc/v4/) and provider-maintained [PHP integration examples](https://github.com/sslcommerz/SSLCommerz-PHP).

Customers can pay only after a booking is `COMPLETED`. The API takes the amount, customer identity, booking ownership, currency, and transaction ID from database records; client-supplied financial or status fields are rejected. The supported amount range is BDT 10.00–500,000.00. Billing address, city, postcode, and country are collected at checkout because they are not part of the booking form; they are sent to SSLCommerz for that checkout and are not saved by Feastora. Feastora never collects or stores card details.

Every success or IPN success callback is checked against SSLCommerz's server-side transaction validation API, with exact transaction ID, amount, and currency comparisons before the booking becomes paid. A callback redirect alone is never treated as proof of payment. Failure and cancellation callbacks change transaction state only when the provider signature is present and valid; unsigned failure callbacks remain pending rather than changing the booking. Duplicate callbacks are idempotent. Payment initiation and settlement update payment and booking records in MongoDB transactions, so use a replica set or `mongos`; standalone MongoDB deployments receive a clear payment-service error while other application features remain available.

Payment records use the states `INITIATED`, `PENDING`, `SUCCESS`, `FAILED`, and `CANCELLED`; only `SUCCESS` records count toward verified revenue, and cancelled attempts are not treated as refunds. The related booking separately tracks `UNPAID`, `PENDING`, `PAID`, `FAILED`, and `REFUNDED` payment states. No refund route exists. Pending, failed, and cancelled attempts remain visible in administrator and manager payment views for auditing, and completed events without a verified payment are listed as awaiting payment.

Payment API tests mock SSLCommerz requests and cover checkout URLs, transaction validation, signature checks, exact amount/currency matching, eligibility, and route authentication. No real merchant credentials or live/sandbox gateway transaction is used by the automated tests. No payment database integration test is run against `MONGODB_URI`.

## Gemini customer assistant

The floating assistant is available only to signed-in customer accounts. It uses `GEMINI_API_KEY` from `apps/api/.env` and the API's Gemini integration; no Gemini key belongs in the web environment or client bundle. Without a key, the API reports that the optional assistant is unavailable while unrelated application features continue to work. Requests are rate-limited and bounded in size.

Package recommendations, menus, and prices come from currently visible, available MongoDB catalog records. Gemini selects an intent and catalog package IDs; the API validates those IDs, formats factual responses, and calculates any guest-count estimate from the stored per-person price. Estimates are not quotes, and the catalog does not establish availability for a particular event date. The assistant cannot create bookings, initiate payments, or look up private booking/payment records. Common email, phone-number, and token patterns are redacted before conversation and catalog text is sent to Gemini. Provider-side conversation storage is disabled. A valid API key is required to exercise the live provider integration; automated tests mock the Gemini response and do not claim a live Gemini call was verified.
