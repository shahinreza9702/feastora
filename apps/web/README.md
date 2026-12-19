# CaterPro Web

The public-facing CaterPro application is built with Next.js App Router, React, TypeScript, Tailwind CSS, and Lucide.

Run commands from the repository root:

```powershell
npm run dev:web
npm run lint:web
npm run typecheck:web
npm run build:web
```

Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` in `apps/web/.env.local` to the API and web base URLs. Production values must use public HTTPS URLs; localhost is only for local development. Email and Google sign-in use the configured web origin for callbacks, preserve safe internal `returnTo` paths, and reject external redirect destinations. Sign-in and registration are served at `/login` and `/register`; role-protected account shells are served at `/dashboard/customer`, `/dashboard/manager`, and `/dashboard/admin`.

The shared session check reports verification errors and times out instead of leaving protected routes loading indefinitely. A failed check offers retry or sign-in recovery; the dashboard entry point routes verified users to their role dashboard.

The Better Auth client uses the API's session cookie for web sign-in and obtains short-lived JWTs for protected API requests. Use `authenticatedApiFetch` from `src/lib/authenticated-api.ts` for those requests. See the [root README](../../README.md) for provider, role, and environment setup.
