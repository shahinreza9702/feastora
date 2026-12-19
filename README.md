# CaterPro

CaterPro is a catering discovery and service-management platform. The repository is organized as a Next.js web application and an Express API.

## Current implementation

- Responsive public landing page and catering package browser.
- Featured package loading, search, price filtering, sorting, and server-side pagination.
- Package detail pages backed by the package API.
- MongoDB/Mongoose category and catering package models.
- API health endpoint, security headers, CORS allow-list, request rate limiting, and JSON error responses.
- API and web environment examples. Real environment files are ignored by Git.

Authentication, role-specific dashboards, bookings, SSLCommerz, Gemini, and administrator CRUD workflows remain to be implemented; they are not represented as working features yet.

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

Set `MONGODB_URI` in `apps/api/.env`, and set the API URL in `apps/web/.env.local` if it differs from `http://localhost:5000/api`. Never commit `.env` or `.env.local` files.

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

## Environment configuration

- API: `apps/api/.env.example`
- Web: `apps/web/.env.example`

Production deployment still requires configuring MongoDB, production web/API origins, authentication providers, payment gateway credentials, and the Gemini API key as those integrations are implemented.
