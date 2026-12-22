---
agent: explore
description: Review requested code or current changes for security, auth, authorization, validation, error handling, database consistency, and frontend accessibility.
---

# /review

Review requested code or current changes.

## Purpose

Review code changes for security, authentication, authorization, validation, error handling, database consistency, and frontend accessibility. Identify bugs and risks with file paths and line references where possible. Do not modify files unless explicitly requested.

## Behavior

1. **Review the requested code or current changes.** Inspect `git diff`, `git status`, and relevant source files in `apps/web/src/` and `apps/api/src/`.
2. **Check security.** Verify secrets are server-side, no credentials in source, CORS allow-list, rate limiting, and auth enforcement.
3. **Check authentication and authorization.** Verify Better Auth JWT verification, session revalidation, role guards (`requireRole`), ownership guards, disabled-account enforcement, and role-change enforcement.
4. **Check validation.** Verify Zod schemas on client and server, especially booking totals, prices, roles, ownership, and payment amounts.
5. **Check error handling.** Verify centralized error handling, consistent JSON error responses, and graceful 404/401/403 handling.
6. **Check database consistency.** Verify Mongoose schema compatibility, indexes, transactions for payment workflows, and no destructive operations.
7. **Check frontend accessibility.** Verify WCAG contrast, keyboard navigation, ARIA attributes, reduced-motion preferences, and error states.
8. **Identify bugs and risks.** Report each with file path and line reference where possible.

## Constraints

- Do not modify files unless explicitly requested.
- Preserve all existing modified and untracked files.
- Never commit or push.
- Follow AGENTS.md sections 5 (Authentication and Security), 6 (Booking and Payment Rules), 7 (Database Rules).

## Output

Return:
- Summary of review scope
- Issues found (with file:line references)
- Security/auth/validation concerns
- Accessibility concerns
- Recommendations

---
