# Feastora — AI Build Prompt (Full-Stack Monorepo)

> **Instructions for the AI agent:** You are tasked with building **Feastora**, a complete, production-ready catering service management platform. Build it inside a monorepo with `apps/web` (Next.js App Router frontend) and `apps/api` (Express + MongoDB backend). Follow every requirement below precisely. Do not skip anything marked **MANDATORY**. Deliver working, deployed-quality code with a unique professional design, secure authentication, role-based authorization, backend-verified payments, MongoDB aggregation analytics, and a Gemini-powered AI assistant.

---

## 0. Global Build Constraints

- **Monorepo layout (mandatory):**
  ```
  feastora/
    apps/
      web/    # Next.js (App Router) + TypeScript + Tailwind + ShadCN/HeroUI + Motion
      api/    # Express.js + MongoDB (Mongoose) + BetterAuth + JWT
    packages/ # (optional) shared types / constants
    README.md
  ```
- **Tech stack (strict):**
  - Frontend: Next.js App Router, TypeScript, Tailwind CSS, ShadCN UI (or HeroUI/DaisyUI), Framer Motion / Motion.
  - Auth: **BetterAuth** with **MongoDB adapter** + **JWT plugin** (role in JWT claims).
  - Backend: Express.js, MongoDB (Mongoose), JWT verification compatible with BetterAuth.
  - Payments: **SSLCommerz** (or Stripe) — Pay-After-Service-Completion model only.
  - AI: **Gemini API** (key stored only on the backend).
- **Environment variables mandatory.** No secrets in source. `.env.example` committed for both apps; production uses real env vars.
- **Git history mandatory:** at least **20 meaningful commits** in `apps/web` and **12 meaningful commits** in `apps/api`, each with a descriptive message. Commit in logical increments (scaffold → auth → layout → features → polish → fix).
- **Production readiness:** no CORS errors, no 404/504 errors, SPA/Next route refresh must work, authenticated users must NOT be bounced to login on refresh, payment must work in deployed environment, health-check endpoint present.
- **README.md** at repo root containing: project name **Feastora**, purpose, live URL, key features, and npm packages used (both apps), plus setup/env/deployment instructions.

---

## 1. Domain & Workflow

Three stakeholders: **Admin**, **Catering Manager**, **Customer**.

Core workflow (implement exactly):
1. Customer explores packages → views fixed price per person, menu, details.
2. Customer submits booking request with event date, location, guest count, special requirements. **Backend** computes total (price per person × guests). Frontend cannot set or alter the amount.
3. Catering Manager accepts or rejects the request. Accepted → **Confirmed** (no payment yet).
4. Manager progresses the event: **Confirmed → Preparation → In Progress → Completed**.
5. Only after **Completed** may the customer pay the **full amount in one transaction** via the payment gateway.
6. Backend verifies the payment response → sets payment status **Paid**.
7. Customer may then submit a **review**.

**Hard rules:**
- No quotation negotiation, no partial/advance payments, no manager-set prices per booking.
- Managers can never mark a booking **Paid** manually.
- Payment can only be initiated for `status = Completed` bookings, server-enforced.
- Prevent duplicate successful payments for the same booking (idempotency + DB guard).

---

## 2. Data Model (MongoDB / Mongoose)

Design collections with proper indexes, validation, and referential integrity:

- **User** (BetterAuth-managed): `name`, `email` (unique), `emailVerified`, `image`, `createdAt`, `updatedAt`. Extended profile: `phone`, `address`, `role` (`customer` | `manager` | `admin`), `isActive`, plus **ManagerProfile** fields: `businessName`, `businessDescription`, `businessImage`, `contactNumber`, `businessAddress`.
- **Session / Account / Verification** (BetterAuth MongoDB adapter tables).
- **Category**: `name` (unique), `slug`, `description`, `image`, `icon`, `isActive`.
- **Package**: `managerId` (ref User), `name`, `description`, `categoryId` (ref Category), `image`, `gallery: string[]`, `pricePerPerson` (number, min 1), `minimumGuests` (number, min 1), `menuItems: [{ name, image?, description, foodCategory: 'Appetizer'|'Main Course'|'Dessert'|'Beverage'|'Other' }]`, `additionalInfo`, `isAvailable`, `isFeatured`, `isVisible`, `createdAt`, `updatedAt`. Menu items are embedded in the package — no separate menu collection/route.
- **Booking**: `customerId`, `managerId`, `packageId`, `eventType`, `eventDate` (valid future date), `location`, `guestCount` (validated), `specialInstructions`, `unitPrice` (snapshot from DB at creation), `totalAmount` (computed server-side = unitPrice × guestCount), `status: 'Pending'|'Confirmed'|'Rejected'|'Preparation'|'In Progress'|'Completed'|'Cancelled'`, `paymentStatus: 'Pending'|'Paid'|'Failed'|'Refunded'|'Awaiting Payment'`, `cancelledAt`, `timeline: [{ status, at, note }]`, timestamps.
  - Packages tied to existing bookings must not be hard-deleted in a way that breaks historical records — soft-delete/archive or denormalize snapshot data (`packageSnapshot`).
- **Transaction**: `bookingId` (unique per successful payment), `customerId`, `managerId`, `amount`, `currency` (BDT), `paymentMethod`, `gatewayTransactionId` (unique), `gatewaySessionKey`, `status: 'Pending'|'Paid'|'Failed'|'Refunded'`, `verificationPayload`, timestamps.
- **Review**: `bookingId`, `customerId`, `managerId`, `packageId`, `rating` (1–5), `comment`, createdAt.
- **Notification**: `userId`, `type`, `title`, `message`, `relatedBookingId`, `isRead`, createdAt.
- **Wishlist** (optional): `customerId`, `packageId` (unique pair).

Use **Mongo aggregation pipelines** for all dashboard statistics (see §9).

---

## 3. Authentication & Authorization (BetterAuth + JWT + RBAC)

### Registration
- Fields: name, email, password, profile/contact info. Validate all required fields server-side and client-side.
- Unique email; strong password validation (length, complexity); confirm password.
- **Google social sign-up/login** via BetterAuth social provider.
- New users always get **Customer** role. Users can NEVER self-assign Manager/Admin.
- Manager accounts are created/authorized only through Admin approval flow.
- Toast success/error messages.

### Login
- Email + password and Google social login.
- Meaningful invalid-credential errors.
- Sessions persist across reloads. Secure logout.
- Never redirect a logged-in user to `/login` when refreshing a private route.

### JWT & Middleware (Challenge 2)
- Use BetterAuth **JWT plugin**; sign role into JWT claims.
- Frontend sends token in `Authorization: Bearer <token>` on protected API calls (centralized fetch/axios client with auth interceptor).
- Backend middleware:
  - `verifyJWT` — verifies token with BetterAuth-compatible secret/algorithm; attaches `req.user`.
  - `requireRole(...roles)` — Admin / Manager / Customer guards.
  - Ownership guards: customers access only their own bookings/profiles; managers only their own packages/bookings/events; admin global.
- All protected routes/APIs reject unauthorized users with clear 401/403 JSON. Tampering with frontend routes or payloads must not grant access.

### Route protection (frontend)
- `middleware.ts` / layout guards for `/dashboard/**` (role-aware). Unauthorized → friendly **Unauthorized** page, not a blank screen or wrong redirect.

---

## 4. API Design (apps/api)

REST endpoints under `/api`. Use controllers/services/routes structure. Validate every request body/query with a schema library (e.g. Zod). Consistent `{ success, data, message }` responses and error middleware.

- **Auth**: BetterAuth handler (`/api/auth/*`), session/me, role helper.
- **Categories**: CRUD (admin), public list.
- **Packages**: public list with **server-side** search/filter/sort/pagination; public detail; manager CRUD (own only); admin list/update/visibility/delete.
  - `GET /api/packages?search=&category=&minPrice=&maxPrice=&sort=priceAsc|priceDesc&page=&limit=`
- **Bookings**: customer create (server computes amount), customer list/detail/cancel(pending only); manager list/detail/accept/reject/update-status/events; admin list/detail/filter/issues.
- **Payments**: `POST /api/payments/initiate` (server checks Completed + unpaid + ownership, creates unique transaction, returns gateway URL), gateway callback/IPN/verify (server-side signature/validation → mark Paid once, idempotent), customer & manager & admin transaction lists.
- **Reviews**: create (only after Paid), list by package.
- **AI**: `POST /api/ai/chat` — accepts conversation + context; backend queries real package data, calls Gemini with a constrained system prompt, returns grounded answer. Key never exposed to frontend.
- **Analytics**: `GET /api/analytics/customer|manager|admin` — aggregation pipelines (§9).
- **Notifications**: list, mark read.
- **Newsletter**: UI-only subscribe endpoint (optional stub).
- **Health**: `GET /api/health` → 200.
- Enable permissive-but-credentialed **CORS** for the deployed web domain; handle OPTIONS; avoid 404/504.
- Serve static/SPA fallback if hosting both apps together so route refresh works.

---

## 5. Layout & Global Components (apps/web)

### Navbar
- Feastora **logo + name** (consistent style with headings).
- Links: **Home, Catering Services, About Us, Contact**.
- Unauthenticated: **Login** and **Register** buttons.
- Authenticated: profile image + dropdown (Dashboard, Profile, Logout) and a **Dashboard** link.
- Fully responsive with mobile hamburger menu.

### Footer
- Logo + short description; quick-nav links; About/Contact/Services; contact info + **social links (use new X logo, not old Twitter bird)**; copyright; **newsletter subscription UI (UI only)**.

### Global UX
- Toast notifications (success/error/info) everywhere.
- Loading spinners / **skeleton loaders** during auth, data fetch, form submit, and payment processing — never blank pages.
- Custom **404 Not Found** page, **Unauthorized** page, friendly API-error messages, unexpected-error boundary with "Return to Homepage" button.
- Smooth scrolling, hover interactions, **Motion** animations used tastefully (no excessive gradients/animations).

### Design system (unique visual identity)
- Professional catering/food palette (e.g., warm saffron/terracotta + deep charcoal + cream neutrals) with **WCAG-compliant contrast**.
- Consistent typography scale, spacing, border radius, shadows, equal-height/width cards, equal image dimensions, reusable button styles, consistent grid layouts. High-quality catering/food/event imagery.

---

## 6. Pages (apps/web) — exact routes

| Route | Purpose |
|---|---|
| `/` | Home/landing (§7) |
| `/packages` | All catering packages + advanced search/filter/sort/pagination (§8) |
| `/packages/[id]` | Package details + menu + manager info + Book button |
| `/about` | About Us |
| `/contact` | Contact Us (form with validation) |
| `/login` | Login (email/password + Google) |
| `/register` | Register (role always customer + Google) |
| `/unauthorized` | Unauthorized access page |
| `/not-found` + `not-found.tsx` | 404 |
| `/dashboard/customer` | Customer overview |
| `/dashboard/customer/packages` | Explore packages |
| `/dashboard/customer/bookings` | My bookings + payment history |
| `/dashboard/customer/bookings/[id]` | Booking details + pay after completion + cancel pending + reviews |
| `/dashboard/customer/profile` | Customer profile update |
| `/dashboard/manager` | Manager overview |
| `/dashboard/manager/packages` | CRUD packages + embedded menu items (create/edit here only) |
| `/dashboard/manager/bookings` | Booking requests: accept/reject + view details |
| `/dashboard/manager/events` | Confirmed events + status workflow |
| `/dashboard/manager/payments` | Payment & revenue overview |
| `/dashboard/manager/profile` | Business + personal profile |
| `/dashboard/admin` | Admin overview |
| `/dashboard/admin/managers` | View/add/authorize managers, activate/deactivate, view packages & bookings |
| `/dashboard/admin/customers` | View/search customers, change role (customer→admin/manager) |
| `/dashboard/admin/packages` | All packages: search/filter/detail/edit/remove/visibility |
| `/dashboard/admin/categories` | Category CRUD |
| `/dashboard/admin/bookings` | All bookings: search by customer, filter by manager/date/payment/booking status, issues |
| `/dashboard/admin/transactions` | All transactions, statuses, revenue, identify awaiting-payment completed bookings |

Private pages: authenticated users with the correct role only.

---

## 7. Home Page (`/`)

- **Hero**: attractive catering/event banner, meaningful heading + description, primary CTA **Explore Catering Services**, secondary CTA **Become a Catering Partner**, appealing image layout.
- **Featured Catering Packages (dynamic)**: fetched from backend. Card = image, name, short description, price/person, min guests, category, View Details. Show **loading state**, **empty state**, and "View All Packages" button.
- **How Feastora Works**: 3–4 steps (Explore → Submit requirements → Confirm quotation → Enjoy the event) with icons/illustrations/animations.
- **Popular Categories**: Wedding, Corporate, Birthday Party, Outdoor Event, Family Gathering — consistent cards (dynamic if available).
- **Why Choose Feastora**: Verified Partners, Flexible Packages, Transparent Pricing, Easy Booking Management, Secure Online Payments.
- **Testimonials**: dynamic from reviews if available (graceful empty state).
- **CTA section** encouraging businesses to join.
- Motion animations, smooth scroll, consistent hover effects.

---

## 8. All Packages (`/packages`)

- Responsive equal-height card grid. Card: image, name, short description, category, price/person, min guests, View Details.
- **Backend-driven (Challenge 1):** search by name, filter by category, filter by price range, sort Low→High / High→Low, **pagination**. All via API query params — NOT client-only filtering.
- Display **total number of available packages**, current filters, and a **Clear Filters** button. Show loading/empty states.

---

## 9. Package Details (`/packages/[id]`)

- Name, description, image gallery, category, price/person, min guests.
- Full included **menu list** (name, description, food category, optional image).
- Additional info + **Catering Manager/business info**.
- **Book This Package** button → booking request flow (guests, date, location, special instructions). Total shown is computed by backend; frontend cannot manipulate it.

---

## 10. Dashboards

All dashboards: responsive **sidebar + header + profile section + full-width main content**, role-specific nav, consistent theme, cards/tables/charts, search & filter where applicable, proper empty/loading states, and **confirmation dialogs** for destructive actions (delete package, cancel booking). Include **charts/graphs** for data visualization.

### Customer
- **Overview**: Total Bookings, Pending Requests, Confirmed Bookings, Completed Events, Total Amount Paid + recent bookings with statuses.
- **Packages** (`/dashboard/customer/packages`): explore + details + book.
- **Bookings** (`/dashboard/customer/bookings`): package, event date, guests, total, payment status, booking status, detail link, cancel pending, track progress, pay after completion, payment history.
- **Booking Detail** (`/dashboard/customer/bookings/[id]`): package + menu, event date/location, guests, instructions, price/person, total, booking & payment status, timeline; cancel (pending), **pay only when Completed**, reviews.
- **Profile** (`/dashboard/customer/profile`): update name, image, contact info, basic account info.

### Manager
- **Overview**: Total Packages, Total Booking Requests, Confirmed, Completed, Total Revenue, Completed Awaiting Payment. Payment/Revenue overview: Total Revenue Received + Successful Transactions.
- **Packages** (`/dashboard/manager/packages`): full CRUD of own packages incl. embedded menu items (add/edit/remove items inside package create/edit; no separate menu page/route). Availability status + view full menu. Do not delete packages in a way that breaks historical bookings.
- **Bookings** (`/dashboard/manager/bookings`): requests with customer, event type/date/location, guests, selected package, total; detail view with fixed price + menu; accept/reject; cannot change price or send quotations.
- **Events** (`/dashboard/manager/events`): upcoming/ongoing/completed; customer, location, date, guests, package, total; update progress **Confirmed → Preparation → In Progress → Completed**; cannot mark Paid.
- **Payments** (`/dashboard/manager/payments`): records with customer, amount, method, status; total received + pending; completed awaiting payment; transaction detail.
- **Profile** (`/dashboard/manager/profile`): business name/description/contact/address/image + personal info.

### Admin
- **Overview**: Total Customers, Managers, Packages, Bookings, Completed Events, Total Revenue.
- **Managers** (`/dashboard/admin/managers`): view all, add/authorize, detail, activate/deactivate, view packages & bookings.
- **Customers** (`/dashboard/admin/customers`): view all, search by name/email, detail, change role to Admin/Manager.
- **Packages** (`/dashboard/admin/packages`): all packages, search/filter, detail incl. menu, edit, remove inappropriate, manage visibility.
- **Categories** (`/dashboard/admin/categories`): CRUD (name, description, image/icon), examples: Wedding, Corporate, Birthday, Outdoor, Family Event.
- **Bookings** (`/dashboard/admin/bookings`): all bookings, search by customer, filter by manager/date/payment/booking status, detail, handle reported issues/fraud.
- **Transactions** (`/dashboard/admin/transactions`): all transactions with customer/manager/amount/method/status, statuses (successful/pending/failed/refunded), platform revenue, detail, identify completed-awaiting-payment.

---

## 11. Payments (SSLCommerz or Stripe) — backend verified

- Full amount, single transaction, after **Completed** only.
- `initiate`: server re-fetches package price & booking, recomputes/validates total, enforces ownership + `Completed` + unpaid, creates unique transaction ID + gateway session, returns redirect URL.
- Gateway callback/IPN: verify signature/response **server-side**, idempotently mark transaction + booking as **Paid** exactly once; handle Failed/Refunded; store payload.
- Prevent duplicate payments (unique constraint on booking for successful transactions + status check).
- Payment history in customer, manager, admin dashboards; awaiting-payment bookings clearly identifiable.
- UI: clear processing feedback, success/failure toasts, redirect back to booking details.

---

## 12. AI Catering Assistant (MANDATORY)

- Backend endpoint calls **Gemini API** with key from env only (never shipped to client).
- Backend fetches **real current packages/menu/prices** from MongoDB and injects them into the system context; constrain the model to recommend **only** available packages, **never invent prices/availability**.
- Capabilities: understand event type, guest count, budget, food preferences; suggest suitable packages and menu combinations; explain package contents/pricing; answer FAQ about booking & payment procedures; describe platform services.
- Frontend: conversational chat interface (chat bubbles, input, send), **loading indicator while generating**, graceful error handling.
- Example to satisfy: "Birthday party, 80 guests, 40,000 BDT budget → recommend a suitable package from real data."

---

## 13. Analytics with MongoDB Aggregation (Challenge 3)

Implement backend aggregation pipelines (not frontend math) for:
- Total bookings per manager; monthly revenue; booking-status distribution; most popular packages; platform-wide Admin stats; completed bookings awaiting payment.
- Expose via analytics endpoints and render in dashboard charts/cards.

---

## 14. Validation, Notifications, Responsiveness

- **Validate all forms on client AND server** with meaningful messages: registration, login, package create/edit, menu items, booking (valid future date, sane guest count ≥ min), profile, category, contact.
- Prices/amounts never trust client input.
- **Toasts**: success/failure for all operations; notify customer on accept/reject, payment success, status updates (dashboard + notification center).
- **Responsive**: mobile/tablet/desktop; usable tables on small screens; adaptive forms/cards/charts/nav; confirmation dialogs for important actions.

---

## 15. Deployment & Checklist

- Deploy backend (e.g., Render/Railway/Vercel) with Mongo Atlas + env vars; deploy frontend (Vercel) with `NEXT_PUBLIC_API_URL` set; configure CORS to the live domain.
- Verify: landing page loads error-free; route refresh works (including private routes while logged in); auth + RBAC work in production; payments work in production; no 404/504/CORS errors; health endpoint green.
- Provide in final submission: **Admin Email, Admin Password, Live Site Link, GitHub Repo (Server), GitHub Repo (Client)**.
- Optional extras (implement if time): PDF quotation download, email notifications, wishlist, manager event calendar.

---

## 16. Build Order (suggested commit plan)

**apps/api (≥12 commits):** scaffold → env/config → Mongo models → BetterAuth+JWT → auth routes/middleware → RBAC guards → categories CRUD → packages API + advanced query → bookings API (server amount calc) → events/status workflow → payments (initiate/verify) → AI endpoint → analytics aggregations → notifications/reviews → CORS/health/deploy hardening.

**apps/web (≥20 commits):** scaffold + Tailwind/design tokens → env + API client/interceptor → navbar/footer/layout → toast/loading/404/unauthorized → home hero+sections → featured packages dynamic → all packages advanced filters → package details + booking flow → login/register + Google → auth guards/middleware → customer dashboard (overview/bookings/detail/pay/profile) → manager dashboard (overview/packages CRUD/menu/bookings/events/payments/profile) → admin dashboard (all sections) → AI chat UI → charts → responsive polish → animations/design consistency → README/deploy fixes.

---

### Final directive
Build the entire Feastora platform exactly as specified. Prioritize security (server-side amount calculation, JWT+RBAC, verified payments, hidden keys), a unique professional UI, and flawless production behavior. Use descriptive commits and provide all required submission details in the README.
