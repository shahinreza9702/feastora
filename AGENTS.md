# Feastora — AI Coding Instructions

## 1. Project Overview

Feastora is a full-stack catering service management platform.

Monorepo structure:
- `apps/web`: Next.js frontend
- `apps/api`: Express.js backend
- MongoDB with Mongoose
- Better Auth authentication
- TypeScript across the application

Always inspect the existing implementation before making changes.

## 2. Core Development Rules

- Follow the existing project architecture and coding conventions.
- Use TypeScript strictly.
- Avoid unnecessary dependencies.
- Prefer reusable, maintainable components.
- Avoid duplicate code.
- Do not rewrite working modules without a clear reason.
- Do not introduce breaking changes without approval.

## 3. Frontend Rules

- Use the existing Next.js App Router architecture.
- Use existing UI components and styling conventions.
- Maintain responsive layouts.
- Preserve accessibility.
- Use existing API client utilities.
- Avoid duplicating authentication or API logic.

## 4. Backend Rules

- Keep business logic in appropriate service layers.
- Validate all incoming requests.
- Never trust client-provided roles, ownership, prices, or payment amounts.
- Use centralized error handling.
- Apply authentication, authorization, and ownership checks.
- Keep database operations consistent with existing patterns.

## 5. Authentication and Security

- Preserve Better Auth configuration.
- Maintain CUSTOMER, MANAGER, and ADMIN role boundaries.
- Never allow public signup to assign privileged roles.
- Verify active sessions and account status.
- Never expose secrets or sensitive information.
- Never weaken existing security controls to make tests pass.

## 6. Booking and Payment Rules

- Calculate booking totals on the server.
- Preserve the existing booking lifecycle.
- Customers can cancel pending bookings only.
- Payments are allowed only after booking completion.
- Validate payment gateway responses server-side.
- Prevent duplicate payment settlement.
- Never allow managers to manually mark payments as successful.

## 7. Database Rules

- Inspect existing Mongoose schemas before modifying them.
- Preserve existing data compatibility.
- Do not migrate embedded menu items into a separate collection.
- Avoid destructive database operations.
- Never drop production collections or databases.
- Use transactions where existing payment workflows require them.

## 8. AI Assistant Rules

- Keep Gemini credentials server-side.
- Ground recommendations in actual package data.
- Never invent package names, prices, or availability.
- Protect customer personal information.

## 9. Testing and Validation

After implementation, run relevant:
- Tests
- TypeScript checks
- Lint checks
- Production builds

Report actual results honestly.
Never claim a test passed unless it was executed successfully.

## 10. Git Safety

- Never run destructive Git commands without explicit approval.
- Never use `git reset --hard`, `git clean -fd`, or discard existing user changes.
- Preserve all existing modified and untracked files.
- Never commit or push without explicit approval.
- Review the diff before proposing a commit.

## 11. Environment and Secrets

- Never overwrite `.env` or `.env.local`.
- Never print secrets in terminal output.
- Never ask the user to paste credentials into chat.
- Use `.env.example` for documenting environment variable names only.

## 12. Working Procedure

For every significant task:

1. Inspect the existing implementation.
2. Explain the planned changes briefly.
3. Identify affected files.
4. Implement only the requested scope.
5. Run relevant validation.
6. Summarize modified files and test results.
7. Report unresolved risks honestly.

Do not make unrelated changes.