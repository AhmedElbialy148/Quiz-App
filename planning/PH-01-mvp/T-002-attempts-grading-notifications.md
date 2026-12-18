---
id: T-002
title: Attempts, grading and asynchronous completion email
status: pending
kind: feature
requirements: ["R-04","R-05","R-06","R-07","R-08"]
depends_on: ["T-001"]
reads: ["src/auth","src/quizzes","src/common","src/prisma"]
writes: ["src/attempts","src/notifications","src/app.module.ts","prisma","test"]
resources: ["db-migrations"]
owner: null
attempt: 0
budget: 3
base: null
---
# T-002 — Attempts, grading and asynchronous completion email

## Outcome
Start-or-resume (`POST /attempts`, partial unique index), save-as-you-go (`PUT /attempts/:id/answers/:questionId`), in-progress and completed detail (`GET /attempts/:id`), and submit (`POST /attempts/:id/submit`) that in one transaction claims the attempt with a conditional update, grades with pure `calculateScore()`, stores `getPerformanceMessage()`, writes per-answer correctness and inserts a `PENDING` notification. A dispatcher polls, sends through `EmailSender` (mock with configurable failure rate), and marks `SENT`, or retries with exponential backoff to `FAILED` after 5 tries. `GET /attempts/:id/notification` shows status. Foreign attempts are `404`.

```mermaid
flowchart TD
  S["POST submit"] --> O{"Owner?"}
  O -->|"no"| N["404"]
  O -->|"yes"| C{"Conditional update IN_PROGRESS→COMPLETED changes 1 row?"}
  C -->|"no"| X["409 + resultUrl, nothing changes"]
  C -->|"yes"| G["Grade, store, insert notification PENDING, commit"]
  G --> R["200 result"]
  G -.-> D["Dispatcher: SENT, or retry, then FAILED; result untouched"]
```

## Why it waits
- T-001: needs the Prisma setup, `User`/`Quiz`/`Question`/`Option` models, JWT guard and the public quiz mapper.

## Acceptance
- [ ] AC-01 R-06 Unit: `calculateScore` (all right, none, partial, unanswered, rounding 2/3 → 66.67) and `getPerformanceMessage` band boundaries (100, 80, 79.99, 60, 40, 39.99, 0). Check: `npm test -- scoring` (planned)
- [ ] AC-02 R-04 R-05 Start → `201`; save 3 answers; start again → `200` same id with 3 saved answers and no correctness keys. Check: `npm run test:e2e -- attempts` (planned)
- [ ] AC-03 R-04 R-05 (negative) Start on an unknown quiz → `404`, no attempt created. Option from another question → `422 INVALID_ANSWER`, nothing stored; save after completion → `409`; other user → `404`. Check: `npm run test:e2e -- attempts` (planned)
- [ ] AC-04 R-06 Submit 4/5 → `200`, `percentage: 80`, Excellent message, 5 breakdown items with explanations and correct option ids. Check: `npm run test:e2e -- attempts` (planned)
- [ ] AC-05 R-06 (negative) Two concurrent submits → one `200`, one `409`; one notification row; stored score unchanged. Check: `npm run test:e2e -- attempts` (planned)
- [ ] AC-06 R-08 Unit: dispatcher with fake sender — success → `SENT`; failure → `attempts+1`, `nextAttemptAt` later, `lastError`; 5th failure → `FAILED`; expired `PROCESSING` lease is reclaimed. Check: `npm test -- notification` (planned)
- [ ] AC-07 R-08 (negative) With the email sender always throwing, submit still returns `200` and the attempt is `COMPLETED`; the notification row exists `PENDING`/`FAILED`. Check: `npm test -- attempts.service` (planned)
- [ ] AC-08 R-07 (negative) Leak walker over start, resume, save and in-progress detail bodies finds 0 forbidden keys. Check: `npm run test:e2e -- attempts` (planned)

## Recovery
Revert the merge; tables are additive; delete the SQLite file and rerun setup.

## Evidence
