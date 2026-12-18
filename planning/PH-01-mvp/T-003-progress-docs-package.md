---
id: T-003
title: History, statistics, README and submission package
status: pending
kind: feature
requirements: ["R-09","R-10","R-13"]
depends_on: ["T-002"]
reads: ["src/attempts","src/auth","src/common"]
writes: ["src/progress","src/app.module.ts","test","README.md","scripts","package.json"]
resources: []
owner: null
attempt: 0
budget: 3
base: null
---
# T-003 — History, statistics, README and submission package

## Outcome
`GET /users/me/attempts` (filters, newest first) and `GET /users/me/stats` (SQL aggregates over the caller's completed attempts). A full-journey e2e test. README with quick start, endpoint table, design choices and trade-offs, what was left out, and the acceptance-criteria map. `npm run package` builds a zip without `node_modules`, `dist`, `coverage`, `.env`, `*.db`, `.git`, including `.chat-history/log.md`.

```mermaid
flowchart TD
  R["GET /users/me/attempts or /stats"] --> T{"Valid JWT?"}
  T -->|"no"| U["401"]
  T -->|"yes"| Q["Query WHERE userId = caller only"]
  Q --> O["Own attempts and aggregates; zeros when none"]
```

## Why it waits
- T-002: history and stats read the `Attempt` table and stored scores T-002 creates.

## Acceptance
- [ ] AC-01 R-09 Two completed attempts on one quiz (retake) → history lists both, newest first, scores unchanged; first attempt detail still returns its original result. Check: `npm run test:e2e -- journey` (planned)
- [ ] AC-02 R-10 Stats after 60 % and 100 % plus one in progress → `totalAttempts 2`, `averagePercentage 80`, `bestPercentage 100`, `inProgressAttempts 1`. Check: `npm run test:e2e -- journey` (planned)
- [ ] AC-03 R-09 R-10 (negative) Another user's history and stats exclude these attempts; new user gets zeros and `null` average. Check: `npm run test:e2e -- journey` (planned)
- [ ] AC-04 R-13 (negative) `npm run package` produces a zip whose listing contains `.chat-history/log.md` and no `node_modules/`, `dist/`, `.env` or `.db` entries. Check: `npm run package` (planned)

## Recovery
Revert the merge; read-only endpoints and docs.

## Evidence
