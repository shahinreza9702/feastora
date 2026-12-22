---
agent: code
description: Inspect existing implementation and Git changes, then implement only the requested scope following AGENTS.md.
---

# /implement

Implement a requested feature or fix within the Feastora monorepo.

## Purpose

Inspect the existing implementation and current Git changes, then implement only the user's requested scope while following AGENTS.md instructions. Preserve existing architecture and user changes. Never commit or push automatically.

## Behavior

1. **Inspect the existing implementation.** Read relevant files in `apps/web/src/` and `apps/api/src/`. Follow existing architecture, naming conventions, and library choices.
2. **Inspect current Git changes.** Review `git status` and `git diff` to understand uncommitted work before adding new changes.
3. **Implement only the requested scope.** Do not add unrelated features or refactor working modules without a clear reason.
4. **Follow AGENTS.md.**
   - Use TypeScript strictly.
   - Avoid unnecessary dependencies.
   - Prefer reusable, maintainable components; avoid duplicate code.
   - Keep business logic in service layers; validate all incoming requests.
   - Never trust client-provided roles, ownership, prices, or payment amounts.
   - Apply authentication, authorization, and ownership checks.
   - Preserve Better Auth configuration and role boundaries (CUSTOMER, MANAGER, ADMIN).
   - Never allow public signup to assign privileged roles.
   - Calculate booking totals on the server; payments only after booking completion.
   - Inspect Mongoose schemas before modifying; avoid destructive database operations.
5. **Preserve existing architecture and user changes.** Do not overwrite or discard existing modified/untracked files.
6. **Ask for approval** before destructive operations, database migrations, or major architectural changes.
7. **Never commit or push automatically.**

## Constraints

- Do not commit or push.
- Do not run destructive Git commands (`git reset --hard`, `git clean -fd`, etc.).
- Do not overwrite `.env` or `.env.local`.
- Do not print secrets.
- Preserve all existing modified and untracked files.

## Output

Return:
- Summary of changes made
- Files created/modified
- Any approvals requested
- Verification steps performed (if any)

---
