---
id: T-001
title: Project foundation, auth, quizzes and seed
status: pending
kind: bootstrap
requirements: ["R-01","R-02","R-03","R-07","R-11","R-12"]
depends_on: []
reads: ["docs"]
writes: ["package.json","package-lock.json","nest-cli.json","tsconfig.json","tsconfig.build.json",".prettierrc","eslint.config.mjs",".gitignore",".env.example","prisma","src","test"]
resources: ["lockfile","db-migrations"]
owner: null
attempt: 0
budget: 3
base: null
---
# T-001 — Project foundation, auth, quizzes and seed

## Outcome
From an empty directory: a NestJS 11 + Prisma 6 + SQLite service with config validation, request ids, one error envelope, `/api/v1` prefix, Swagger at `/docs`, `GET /health`; sign-up/sign-in with bcrypt and JWT; `ADMIN`-only quiz creation; quiz list and detail through an allowlist mapper that never copies `isCorrect` or `explanation`; an idempotent seed with 2 quizzes × 5 questions, an admin and a demo user. `npm test` and `npm run test:e2e` run against a per-run SQLite file. The existing `.gitignore` line is preserved.

```mermaid
flowchart TD
  R["Request"] --> T{"Valid JWT?"}
  T -->|"no"| U["401, nothing changes"]
  T -->|"yes"| A{"POST /quizzes and role ADMIN?"}
  A -->|"USER"| F["403, nothing stored"]
  A -->|"ADMIN, valid body"| C["201 quiz stored atomically"]
  T -->|"GET quiz"| P["toPublicQuiz: no isCorrect, no explanation"]
```

## Acceptance
- [ ] AC-01 R-12 `npm run setup` migrates and seeds; `GET /api/v1/health` → `200 {"status":"ok","db":"up"}`. Check: `npm run test:e2e` (planned)
- [ ] AC-02 R-12 (negative) `JWT_SECRET` shorter than 32 characters → config validation throws naming `JWT_SECRET`. Check: `npm test -- config` (planned)
- [ ] AC-03 R-01 Sign-up returns user and token without `passwordHash`; email lowercased; sign-in returns token; `GET /users/me` with it → `200`. Check: `npm run test:e2e -- auth` (planned)
- [ ] AC-04 R-01 (negative) Duplicate email (different case) → `409 EMAIL_TAKEN`; wrong password and unknown email → identical `401 INVALID_CREDENTIALS`; body with `role: "ADMIN"` → `400`; no token → `401`. Check: `npm run test:e2e -- auth` (planned)
- [ ] AC-05 R-02 Admin creates a 2-question quiz → `201` with correct flags; it appears in `GET /quizzes`. Check: `npm run test:e2e -- quizzes` (planned)
- [ ] AC-06 R-02 (negative) `USER` token → `403`; question with two correct options → `400`; quiz count unchanged after both. Check: `npm run test:e2e -- quizzes` (planned)
- [ ] AC-07 R-03 R-07 (negative) `GET /quizzes` and `GET /quizzes/:id` contain no `isCorrect`, `explanation` or `correct*` key at any depth; unknown id → `404`. Check: `npm run test:e2e -- quizzes` (planned)
- [ ] AC-08 R-11 (negative) Seed without `ADMIN_EMAIL` exits non-zero and writes nothing. Seed run twice → exactly 2 seeded quizzes, each ≥ 5 questions with one correct option and an explanation. Check: `npm run test:e2e -- seed` (planned)

## Recovery
Delete generated files and the SQLite file; nothing external is created.

## Evidence
