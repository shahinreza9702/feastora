---
agent: code
description: Inspect package scripts and test configuration, then run tests, typecheck, lint, and builds honestly.
---

# /test

Run relevant tests, TypeScript checks, lint, and builds.

## Purpose

Inspect package scripts and existing test configuration, then run relevant tests, TypeScript checks, lint, and builds where appropriate. Report executed commands, actual results, failures, and skipped checks honestly. Do not modify tests just to make them pass.

## Behavior

1. **Inspect package scripts.** Read `apps/web/package.json` and `apps/api/package.json` scripts (`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `auth:promote-admin`).
2. **Inspect root package.json.** Read root scripts (`dev:api`, `dev:web`, `build:api`, `build:web`, `lint:web`, `typecheck:api`, `typecheck:web`, `test:api`).
3. **Run relevant validation.** Execute tests, typecheck, lint, and/or builds as appropriate to the changed code.
   - API: `npm run typecheck --prefix apps/api`, `npm run test --prefix apps/api`, `npm run build --prefix apps/api`
   - Web: `npm run typecheck --prefix apps/web`, `npm run lint --prefix apps/web`, `npm run build --prefix apps/web`
4. **Do not modify tests to make them pass.** Report failures honestly.
5. **Report executed commands, actual results, failures, and skipped checks.** Never claim a test passed unless executed successfully.

## Constraints

- Do not modify tests just to make them pass.
- Preserve all existing modified and untracked files.
- Never commit or push.
- Follow AGENTS.md section 9 (Testing and Validation).

## Output

Return:
- Commands executed
- Actual results (pass/fail) for each
- Failures and errors encountered
- Skipped checks and reasons
- Recommendations

---
