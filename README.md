# CaterPro

CaterPro is a catering discovery and service-management platform. The repository is organized as a Next.js web application and an Express API.

## Current implementation

- Responsive public landing page and catering package browser.
- Featured package loading, search, price filtering, sorting, and server-side pagination.
- Package detail pages backed by the package API.
- MongoDB/Mongoose category and catering package models.
- API health endpoint, security headers, CORS allow-list, request rate limiting, and JSON error responses.
- Better Auth email/password and optional Google OAuth, backed by the existing MongoDB connection.
- Role-aware customer, manager, and administrator dashboards with protected routes.
- Separate public/customer site chrome and persistent administrator/manager panels with responsive navigation.
- Public About and Contact pages and profile pages for signed-in accounts.
- Role-scoped dashboard analytics, including booking trends, package popularity, and verified payment revenue.
- EdDSA JWT access tokens verified by the API through Better Auth's JWKS endpoint; API requests also check the live MongoDB session and current user role.
- Administrator user and category management, plus administrator/manager package management with server-enforced ownership.
- Server-generated package/category slugs and authenticated image uploads to optional ImgBB hosting.
- Optional menu-item dish images, displayed in responsive public package menu cards.
- Administrator-only role updates and a bootstrap command for assigning the first administrator.
- Customer-only Gemini assistant that selects recommendations from the live catalog and calculates estimates on the server.
- Customer booking requests and history, manager assignment/decision/progress workflows, and administrator booking search and detail views.
- Server-calculated booking totals, package and contact snapshots, atomic status transitions, and append-only booking activity history.
- SSLCommerz hosted checkout for completed bookings, verified server-side callbacks, customer payment history, and administrator transaction management.
- API and web environment examples. Real environment files are ignored by Git.

The Gemini assistant is optional and requires an API key; email delivery is not implemented. Payment state is controlled by the payment API and verified SSLCommerz callbacks; booking endpoints cannot set a booking to paid.

## Stack

- Web: Next.js App Router, React, TypeScript, Tailwind CSS, Lucide.
- API: Node.js, Express, TypeScript, Mongoose, MongoDB, Zod.

## Requirements

- Node.js 20.9 or later
- npm
- MongoDB instance for API operations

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

New email/password accounts are always assigned the `CUSTOMER` role. Passwords must be at least 12 characters and include uppercase and lowercase letters, a number, and a symbol. Email verification is not enabled because no outbound email provider is configured. The initial-admin command now fails closed unless the fixed bootstrap account has `emailVerified: true`; public email/password sign-up does not meet that requirement. Verify ownership and provision/verify the initial administrator through a trusted out-of-band process before running:

```powershell
$bootstrapEmail = Read-Host "Verified bootstrap account email"
npm run auth:promote-admin --prefix apps\api -- $bootstrapEmail
```

The command is intentionally restricted to the configured account and conditionally updates only a verified user record. It verifies the stored role and is safe to rerun. Do not promote an unverified public signup. Administrator role changes for subsequent accounts are restricted to `ADMIN`.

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
- **MongoDB:** use a production database with TLS, network access restricted to the API, monitoring, and tested backups. Verify the Mongoose model indexes exist before serving traffic; do not run destructive index synchronization as part of deployment. SSLCommerz payment workflows use MongoDB transactions and therefore require a replica set or `mongos`. Catalog, authentication, and booking features do not require payment credentials.
- **First administrator:** email verification is not currently implemented. Do not promote an ordinary unverified public signup. Verify ownership and provision/verify the configured bootstrap account through a trusted out-of-band operation before using the restricted promotion command.
- **SEO and access:** `robots.txt` and `sitemap.xml` expose the public site routes; signed-in dashboards, customer booking pages, and authentication pages are marked `noindex`. Package detail pages remain reachable through the public catalog.

After deployment, verify the web and API health endpoints, login and role-specific access, callback URLs, and logs using non-production test accounts. OAuth, email verification/delivery, live Gemini/ImgBB uploads, and real payment transactions have not been verified by this project validation; do not enable a live provider without its own configuration and end-to-end checks.

## Checks and builds

```powershell
npm run typecheck:api
npm run typecheck:web
npm run test:api
npm run lint:web
npm run build:api
npm run build:web
```

Package list queries are served by `GET /api/packages` with optional `search`, `category`, `minPrice`, `maxPrice`, `sort`, `page`, `pageSize`, and `featured` parameters. `GET /api/categories` returns active categories.

Auth routes are served by Better Auth under `/api/auth/*`. `GET /api/me` and the role-specific `/api/customer/me`, `/api/manager/me`, and `/api/admin/me` endpoints require an `Authorization: Bearer <JWT>` header. `PATCH /api/admin/users/:userId/role` is restricted to administrators and accepts only `CUSTOMER`, `MANAGER`, or `ADMIN`. Web clients should use `authenticatedApiFetch` to request and attach a short-lived access token. Logout revokes the underlying session, and a changed database role invalidates old role claims on the next protected API request.

## Dashboards and management

The role-specific dashboard entry point at `/dashboard` directs authenticated users to the dashboard for their server-confirmed role. Each dashboard loads its own analytics from `GET /api/dashboard/overview`; optional `from` and `to` query parameters select an inclusive UTC date range (up to 366 days). Booking counts and status summaries are scoped to the signed-in customer, assigned manager, or administrator. Revenue includes only provider-verified successful payments; pending amounts are reported separately. These values are calculated from database records and are not accepted from the browser.

Administrators can manage accounts at `/dashboard/admin/users`, categories at `/dashboard/admin/categories`, and packages at `/dashboard/admin/packages`. The corresponding API routes are `/api/admin/users`, `/api/admin/categories`, and `/api/admin/packages`; user-role changes use `PATCH /api/admin/users/:userId/role`. Account listings return only profile and role/status fields, not credential records. Category removal deactivates the category to preserve existing package references. Package removal archives the package so historical booking snapshots remain intact.

Managers can manage only packages assigned to their authenticated account at `/dashboard/manager/packages` and review payments associated with their bookings at `/dashboard/manager/payments`. The manager package API derives ownership from the live authenticated user and does not accept a client-supplied manager ID or featured status. Administrators can assign packages to active manager accounts. Package and category create/update requests validate referenced active records and report duplicate slugs as conflicts.

Package management has dedicated list, create, and edit pages:

- Administrators: `/dashboard/admin/packages`, `/dashboard/admin/packages/create`, and `/dashboard/admin/packages/:id/edit`.
- Managers: `/dashboard/manager/packages`, `/dashboard/manager/packages/create`, and `/dashboard/manager/packages/:id/edit`.

The list pages use server-side search, category/status filters, sorting, and pagination. Package updates remain scoped to the authenticated role; managers can only load or modify packages they own, while administrators can manage all packages. New package slugs are generated by the API, and editing does not change the stored slug.

Menu items can have an optional dish image, in addition to their existing name, description, and food category. Add or replace dish images in the package form using the same authenticated ImgBB upload endpoint as package/category images. Dish image URLs must be valid HTTP(S) URLs; missing images remain supported for existing and new menu items. Public package pages display responsive dish cards with a neutral visual fallback when no usable image URL is present. Existing menu item data is retained when editing unless the menu item itself is changed or removed.

The public site, customer booking pages, and management panels use separate Next.js route-group layouts; route groups do not change the URLs. Administrator and manager pages use their own role-checked sidebar and top bar, while customer pages retain public navigation. `/dashboard` dispatches users to the dashboard for their authenticated role. Public About and Contact pages are available at `/about` and `/contact`; customer, manager, and administrator profiles are available under their role's `/dashboard/<role>/profile` path.

Package and category slugs are generated by the API from their names, with numeric suffixes used to avoid collisions. Slugs are not accepted from clients and remain unchanged when names are edited, preserving existing links. Public package URLs use the saved slug; older MongoDB ObjectId URLs continue to resolve.

Package and category image selection uploads through the authenticated API to ImgBB. The API validates image signatures and limits files to 5 MB; only hosted image URLs are saved in package/category records. Uploading is optional and requires `IMGBB_API_KEY` in `apps/api/.env`. Without it, the rest of the application continues to work, but image uploads return a clear configuration error. Administrators can upload package and category images; managers can upload package images only for packages in their management scope. ImgBB behavior is covered with a mocked provider; no live ImgBB credentials or upload have been tested.

## Booking workflow

Customers can request catering from a package detail page or review requests at `/dashboard/customer/bookings`. Booking requests require a future start and end time, event title and type, location, guest count, and contact phone. The API derives the customer identity from the authenticated session, reads the current package price and minimum guest count from MongoDB, and assigns the manager already configured on that package. A booking is rejected if its package is unavailable or its assigned account is not an active `MANAGER`. Client-supplied financial or ownership fields such as `totalAmount`, `pricePerPerson`, `customerId`, `managerId`, and `status` are rejected.

Managers review only bookings assigned to them at `/dashboard/manager/bookings`. They can accept or decline a pending request, then advance confirmed event progress one step at a time (preparation, in progress, completed). Customers can cancel pending requests only; confirmed bookings require contacting the assigned catering manager. Administrators can search, filter, and inspect all bookings at `/dashboard/admin/bookings`, including customer contact details and current assigned-manager information. Customers, managers, and administrators can access a booking detail only within their authorized scope.

The booking API uses the existing bearer-token and live-session checks:

- `POST /api/bookings`, `GET /api/bookings/my`, `GET /api/bookings/:bookingId`, and `POST /api/bookings/:bookingId/cancel` — customers; the detail endpoint also permits the assigned manager or an administrator.
- `GET /api/manager/bookings`, `POST /api/manager/bookings/:bookingId/accept`, `POST /api/manager/bookings/:bookingId/reject`, and `PATCH /api/manager/bookings/:bookingId/progress` — managers.
- `GET /api/admin/bookings` and `GET /api/admin/bookings/:bookingId` — administrators.
- List endpoints support `page`, `pageSize`, `status`, `search`, `from`, `to`, and `sort` filters. Event date filters use UTC calendar dates; page size is capped at 50.

Booking state changes use conditional single-document MongoDB updates, so concurrent manager decisions or progress changes cannot both succeed from the same prior state. Booking activity history is stored with the booking. Booking workflow tests cover validation, price calculation, role/ownership rules, progress and cancellation rules, schema validation, and unauthenticated API access without connecting to a database.

Authentication integration tests require `AUTH_TEST_MONGODB_URI` to point to a dedicated test database (use a database name ending in `_test`). The suite never falls back to `MONGODB_URI`, so it will not write test records into the application database. Configure the isolated URI before running `npm run test:api`; if it is absent, only the auth integration test is skipped.

## SSLCommerz payments

Payments are optional and use server-side SSLCommerz hosted checkout. To enable them, configure both `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` in `apps/api/.env`; leave them empty to keep payments disabled. `SSLCOMMERZ_IS_SANDBOX` defaults to `true`. Use credentials issued by your SSLCommerz merchant account; do not put them in the web environment or source files. Missing or partial payment credentials do not prevent the API, authentication, catalog, or booking features from starting.

Set `SSLCOMMERZ_IS_SANDBOX=true` with sandbox merchant credentials for development. For live transactions, set it to `false` and use HTTPS for both `BETTER_AUTH_URL` and `WEB_ORIGIN`. The API constructs the success, failure, cancellation, and IPN callback URLs from `BETTER_AUTH_URL`; the web return link uses the first origin in `WEB_ORIGIN`. The API must be publicly reachable by SSLCommerz for callbacks. Configure the merchant account and review the current [SSLCommerz integration documentation](https://developer.sslcommerz.com/doc/v4/) and provider-maintained [PHP integration examples](https://github.com/sslcommerz/SSLCommerz-PHP).

Customers can pay only after a booking is `COMPLETED`. The API takes the amount, customer identity, booking ownership, currency, and transaction ID from database records; client-supplied financial or status fields are rejected. The supported amount range is BDT 10.00–500,000.00. Billing address, city, postcode, and country are collected at checkout because they are not part of the booking form; they are sent to SSLCommerz for that checkout and are not saved by CaterPro. CaterPro never collects or stores card details.

Every success or IPN success callback is checked against SSLCommerz's server-side transaction validation API, with exact transaction ID, amount, and currency comparisons before the booking becomes paid. A callback redirect alone is never treated as proof of payment. Failure and cancellation callbacks change transaction state only when the provider signature is present and valid; unsigned failure callbacks remain pending rather than changing the booking. Duplicate callbacks are idempotent. Payment initiation and settlement update payment and booking records in MongoDB transactions, so use a replica set or `mongos`; standalone MongoDB deployments receive a clear payment-service error while other application features remain available.

Payment endpoints:

- `POST /api/payments/initiate`, `GET /api/payments/my`, and `GET /api/payments/:paymentId` — authenticated customers.
- `POST /api/payments/callbacks/success`, `/fail`, `/cancel`, and `/ipn` — SSLCommerz callbacks; only verified outcomes update a booking.
- `GET /api/payments/admin` and `GET /api/payments/admin/:paymentId` — administrators can search transaction IDs, filter and inspect transaction records.
- `GET /api/payments/manager` and `GET /api/payments/:paymentId` — managers can inspect payments only for bookings assigned to them; the shared detail endpoint enforces customer ownership for customer requests.

Payment API tests mock SSLCommerz requests and cover checkout URLs, transaction validation, signature checks, exact amount/currency matching, eligibility, and route authentication. No real merchant credentials or live/sandbox gateway transaction is used by the automated tests. No payment database integration test is run against `MONGODB_URI`.

## Gemini customer assistant

The floating assistant is available only to signed-in customer accounts. It uses `GEMINI_API_KEY` from `apps/api/.env` and the API's Gemini integration; no Gemini key belongs in the web environment or client bundle. Without a key, the API reports that the optional assistant is unavailable while unrelated application features continue to work. Requests are rate-limited and bounded in size.

Package recommendations, menus, and prices come from currently visible, available MongoDB catalog records. Gemini selects an intent and catalog package IDs; the API validates those IDs, formats factual responses, and calculates any guest-count estimate from the stored per-person price. Estimates are not quotes, and the catalog does not establish availability for a particular event date. The assistant cannot create bookings, initiate payments, or look up private booking/payment records. Common email, phone-number, and token patterns are redacted before conversation and catalog text is sent to Gemini. Provider-side conversation storage is disabled. A valid API key is required to exercise the live provider integration; automated tests mock the Gemini response and do not claim a live Gemini call was verified.

## Environment configuration

- Root `.env`: not used; application variables belong in their app-specific files.
- API local secrets and server config: `apps/api/.env` (ignored by Git); template: `apps/api/.env.example`.
- Web public config: `apps/web/.env.local` (ignored by Git); template: `apps/web/.env.example`.

| Variable | File | Requirement |
| --- | --- | --- |
| `MONGODB_URI` | API | Required. Used by Mongoose and the Better Auth MongoDB adapter. |
| `BETTER_AUTH_SECRET` | API | Required. Use a randomly generated secret of at least 32 characters; never expose it to the web app. |
| `BETTER_AUTH_URL` | API | Required in production; exact HTTP(S) API origin. Development defaults to localhost. |
| `WEB_ORIGIN` | API | Required in production; comma-separated allowed web origins. Development defaults to localhost. |
| `PORT` | API | Optional; defaults to `5000`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | API | Optional pair. Google OAuth is disabled unless both are supplied. |
| `GEMINI_API_KEY` | API | Optional. Enables the customer assistant; keep private and never expose it to the web app. |
| `IMGBB_API_KEY` | API | Optional. Enables authenticated package/category image uploads; keep private and never expose it to the web app. |
| `AUTH_COOKIE_DOMAIN` | API | Optional; set only when web and API use subdomains sharing a parent domain. |
| `AUTH_TEST_MONGODB_URI` | API | Optional; only for auth integration tests, and must target a dedicated database ending in `_test`. Tests never fall back to `MONGODB_URI`. |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | API | Optional pair; both are required to enable SSLCommerz hosted checkout. Keep private. |
| `SSLCOMMERZ_IS_SANDBOX` | API | Optional; defaults to `true`. Set to `false` for live merchant credentials; live API and web origins must use HTTPS. |
| `NEXT_PUBLIC_API_URL` | Web | Required for production builds; public API base URL ending in `/api`. |
| `NEXT_PUBLIC_APP_URL` | Web | Required for production builds; public web origin. |

Development API startup validates MongoDB and Better Auth configuration; production also requires explicit public HTTPS `BETTER_AUTH_URL` and `WEB_ORIGIN` values. Loopback hosts such as `localhost` are rejected for production auth origins. Production Next.js builds require both public URL variables to use HTTPS and reject loopback hosts. Email login, registration, and Google OAuth callbacks resolve to the configured public web origin; validated internal `returnTo` paths are preserved, while external redirect destinations are rejected. Missing Google credentials do not prevent email/password or catalog functionality; a partial Google configuration produces a warning and leaves Google sign-in disabled.

**Google OAuth:** set both API variables and register `https://<api-host>/api/auth/callback/google` as the provider's authorized redirect URI. For local development, the callback is `http://localhost:5000/api/auth/callback/google`. OAuth was not externally tested because provider credentials are absent.

**JWT:** no separate `JWT_SECRET` is used. Better Auth's JWT plugin signs EdDSA tokens using keys stored in the MongoDB `jwks` collection; `BETTER_AUTH_URL` supplies the issuer/audience. The API verifies tokens via the Better Auth JWKS endpoint and checks the live session and role.

**Email:** there is no SMTP integration or email-sending code yet. Email/password sign-in works, but email verification is disabled. No SMTP host, port, username, password, or sender variables are currently read or required; do not add email credentials until an email provider is implemented. Email verification has not been tested.

**Gemini:** the customer assistant is an optional API-only integration. Set `GEMINI_API_KEY` in `apps/api/.env` to enable it. It is not required for API startup, catalog browsing, authentication, bookings, or payments. The live provider integration was not externally tested without a configured key.

**Payments:** SSLCommerz is an optional API-only integration. Configure the three `SSLCOMMERZ_*` variables above to enable sandbox or live checkout. No payment credential belongs in `apps/web/.env.local`, `NEXT_PUBLIC_*`, or browser code. Stripe is not implemented and has no environment variables; do not add its secrets until that integration is built.

The root and API ignore rules exclude `.env` and `.env.*` while allowing `.env.example`; the web app also ignores local `.env*` files. The tracked environment examples contain no live credentials. A MongoDB URI was previously exposed in an API environment example: rotate that database credential. Removing it from the current file does not erase it from Git history; no shared history was rewritten.
