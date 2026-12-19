# CaterPro

CaterPro is a catering discovery and service-management platform. The repository is organized as a Next.js web application and an Express API.

## Current implementation

- Responsive public landing page and catering package browser.
- Featured package loading, search, price filtering, sorting, and server-side pagination.
- Package detail pages backed by the package API.
- MongoDB/Mongoose category and catering package models.
- API health endpoint, security headers, CORS allow-list, request rate limiting, and JSON error responses.
- Better Auth email/password and optional Google OAuth, backed by the existing MongoDB connection.
- Role-aware customer, manager, and administrator account shells and protected dashboard routes.
- EdDSA JWT access tokens verified by the API through Better Auth's JWKS endpoint; API requests also check the live MongoDB session and current user role.
- Administrator-only role updates and a bootstrap command for assigning the first administrator.
- API and web environment examples. Real environment files are ignored by Git.

Bookings, payments, Gemini, and operational dashboard workflows remain to be implemented; the current role dashboards are protected account shells, not booking or management tools.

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

Set the public web URLs in `apps/web/.env.local`; the checked-in example contains local defaults. Never commit `.env` or `.env.local` files.

New email/password accounts are always assigned the `CUSTOMER` role. Passwords must be at least 12 characters and include uppercase and lowercase letters, a number, and a symbol. Email verification is not enabled because no outbound email provider is configured. To bootstrap the first administrator, register the account first, then run:

```powershell
npm run auth:promote-admin --prefix apps\api -- user@example.com
```

The command updates only the matching account in the configured API database. Administrator role changes for subsequent accounts are restricted to `ADMIN`.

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

Authentication integration tests require `AUTH_TEST_MONGODB_URI` to point to a dedicated test database (use a database name ending in `_test`). The suite never falls back to `MONGODB_URI`, so it will not write test records into the application database. Configure the isolated URI before running `npm run test:api`; if it is absent, only the auth integration test is skipped.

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
| `AUTH_COOKIE_DOMAIN` | API | Optional; set only when web and API use subdomains sharing a parent domain. |
| `AUTH_TEST_MONGODB_URI` | API | Optional; only for auth integration tests, and must target a dedicated database ending in `_test`. Tests never fall back to `MONGODB_URI`. |
| `NEXT_PUBLIC_API_URL` | Web | Required for production builds; public API base URL ending in `/api`. |
| `NEXT_PUBLIC_APP_URL` | Web | Required for production builds; public web origin. |

Development API startup validates MongoDB and Better Auth configuration; production also requires explicit `BETTER_AUTH_URL` and `WEB_ORIGIN`. Production Next.js builds validate both public URL variables. Missing Google credentials do not prevent email/password or catalog functionality; a partial Google configuration produces a warning and leaves Google sign-in disabled.

**Google OAuth:** set both API variables and register `https://<api-host>/api/auth/callback/google` as the provider's authorized redirect URI. For local development, the callback is `http://localhost:5000/api/auth/callback/google`. OAuth was not externally tested because provider credentials are absent.

**JWT:** no separate `JWT_SECRET` is used. Better Auth's JWT plugin signs EdDSA tokens using keys stored in the MongoDB `jwks` collection; `BETTER_AUTH_URL` supplies the issuer/audience. The API verifies tokens via the Better Auth JWKS endpoint and checks the live session and role.

**Email:** there is no SMTP integration or email-sending code yet. Email/password sign-in works, but email verification is disabled. No SMTP host, port, username, password, or sender variables are currently read or required; do not add email credentials until an email provider is implemented. Email verification has not been tested.

**Payments and Gemini:** SSLCommerz/Stripe and Gemini are not implemented and have no environment variables in the codebase. They are not required now; add provider-specific secrets only with those integrations in a later phase.

The root and API ignore rules exclude `.env` and `.env.*` while allowing `.env.example`; the web app also ignores local `.env*` files. The tracked environment examples contain no live credentials. A MongoDB URI was previously exposed in an API environment example: rotate that database credential. Removing it from the current file does not erase it from Git history; no shared history was rewritten.
