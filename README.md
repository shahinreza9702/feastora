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

Set `MONGODB_URI`, `BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL` in `apps/api/.env`. Generate a secret locally with:

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url') + '\n')"
```

Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` in `apps/web/.env.local` if they differ from the example. Never commit `.env` or `.env.local` files.

Google sign-in is enabled only when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set in the API environment. Register `http://localhost:5000/api/auth/callback/google` as the local Google OAuth redirect URI (replace the host for deployment). Without these credentials, the email/password flow continues to work and the web app explains that Google sign-in is unavailable.

If the production web and API are on separate subdomains, set `AUTH_COOKIE_DOMAIN` to their common parent domain (for example, `example.com`) so the Next.js route guard can see the Better Auth session cookie. Leave it empty for localhost or deployments using one hostname.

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

- API: `apps/api/.env.example`
- Web: `apps/web/.env.example`

Production deployment still requires configuring MongoDB, a strong Better Auth secret, HTTPS web/API origins, Google OAuth credentials if desired, payment gateway credentials, and the Gemini API key as those integrations are implemented. The API must receive the exact public API origin in `BETTER_AUTH_URL`, and `WEB_ORIGIN` must list the allowed web origin(s).
