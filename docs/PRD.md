# AI-development Quiz API — Product requirements

Status: draft (2026-12-18), awaiting the owner's agreement.
Discovery: [DISCOVERY.md](DISCOVERY.md)

## Problem and outcome

People learning AI development want to test themselves on concepts, see exactly which answers were wrong and why, and track improvement across retakes. Baseline: none (new product, coding challenge). When the MVP ships, a signed-in user can take a quiz across sessions without losing work, gets a graded breakdown with explanations, receives a summary email without ever waiting for it, and can see their history and averages. Reviewers of the challenge can run it locally with Node.js only.

## Personas

| Persona | Starting state | Goal | Must never be able to |
|---|---|---|---|
| Learner (role `USER`) | Has signed up with name, email and password | Take quizzes, learn from explanations, track progress | See correct answers or explanations before completing an attempt; see or change another user's attempts; create quizzes |
| Admin (role `ADMIN`, seeded) | Seeded credentials from configuration | Create quizzes with correct answers and explanations | Change a quiz after creation (D-03) |
| Anonymous caller | No token | Sign up or sign in | Read quizzes, attempts or statistics (D-09) |
| Reviewer / operator | Clone of the repository, Node.js installed | Run, seed, test and inspect the service, see notification status | Lose a submission because the mocked email failed |

## Scope

```mermaid
flowchart TD
  P["Quiz API"] --> MVP["MVP"]
  P --> Later["Later, excluded"]
  MVP --> ID["Identity (R-01)"]
  MVP --> QZ["Quizzes: create, browse (R-02, R-03, R-07)"]
  MVP --> AT["Attempts: start/resume, save, submit (R-04, R-05, R-06)"]
  MVP --> NT["Completion email (R-08)"]
  MVP --> PR["Progress: history, detail, stats (R-09, R-10)"]
  MVP --> OP["Seed, baseline, package (R-11, R-12, R-13)"]
  Later --> X1["Quiz editing (D-03)"]
  Later --> X2["Multi-select questions (D-04)"]
  Later --> X3["Refresh tokens, password reset (D-10)"]
  Later --> X4["Time limits (D-12)"]
  Later --> X5["Real email provider (D-18)"]
```

Key takeaway: the MVP is everything the challenge asks for plus save-as-you-go answering; editing, multi-select and real email are deliberately out.

## Journeys

```mermaid
flowchart TD
  S["Learner signs in"] --> A{"Credentials valid?"}
  A -->|"no"| D1["401 INVALID_CREDENTIALS; same message for unknown email and wrong password"]
  A -->|"yes"| B["GET quiz: questions and options only"]
  B --> ST["POST /attempts: new or resumed attempt"]
  ST --> SV["PUT answers one at a time"]
  SV --> V{"Option belongs to question, attempt open?"}
  V -->|"no"| E["422 or 409; saved answers unchanged"] --> SV
  V -->|"yes"| SV2["Saved"]
  SV2 -.->|"token expires mid quiz"| RS["Sign in again, POST /attempts resumes with saved answers"] --> SV
  SV2 --> SUB["POST submit"]
  SUB --> OK["200: score, breakdown, message"]
  SUB -.->|"double click / retry"| C["409 ATTEMPT_ALREADY_COMPLETED with resultUrl"] --> R["GET result"]
  OK --> R
  OK -.-> EM["Email sent later, or retried then FAILED: result unchanged"]
```

Key takeaway: every refusal keeps the learner's saved work, and a duplicate submit leads to the stored result instead of a second grade.

## Requirements

### R-01 — Sign up and sign in with email and password

- Actor and starting state: anonymous caller.
- Trigger: `POST /auth/signup` with name, email, password; `POST /auth/signin` with email, password.
- Result the actor observes: sign-up creates a user with role `USER` and returns the user (id, name, email, role) and an access token; sign-in returns an access token (JWT, 1 hour, D-10). The token authorizes every other route except health and docs. `GET /users/me` returns the caller's profile.
- Denial or failure and what stays unchanged: email already registered (case-insensitive) → `409 EMAIL_TAKEN`, no second user. Invalid email, password under 8 characters, empty name or unknown fields (including `role`) → `400 VALIDATION_FAILED`, no user. Wrong password or unknown email → `401 INVALID_CREDENTIALS` with identical body. Missing, expired, tampered or `alg: none` token on a protected route → `401`. Password hash never appears in any response or log.
- Example: sign up `Ada@Example.com` → stored and returned as `ada@example.com`; second sign-up with `ADA@example.com` → `409`.
- Depends on decisions: D-01, D-08, D-09, D-10, D-11.
- Not included: refresh tokens, password reset, email verification, sign-out lists.

### R-02 — Admin creates a quiz with its answer key

- Actor and starting state: signed-in admin.
- Trigger: `POST /quizzes` with title, description, and questions; each question has text, explanation and 2–6 options, exactly one marked correct.
- Result: `201` with the created quiz in the admin projection (including correct flags and explanations); question and option order is preserved as sent.
- Denial or failure: a `USER` token → `403 FORBIDDEN`, nothing stored. Zero or two correct options in any question, fewer than 1 or more than 50 questions, fewer than 2 or more than 6 options, blank text → `400 VALIDATION_FAILED` naming the path, nothing stored (all-or-nothing). There is no update or delete route (D-03).
- Example: question with options A (correct), B (correct) → `400` with path `questions[0].options`.
- Depends on decisions: D-03, D-04, D-08.
- Not included: drafts, editing, deleting, images.

### R-03 — Browse quizzes and view a quiz without the answer key

- Actor: any signed-in user.
- Trigger: `GET /quizzes`, `GET /quizzes/:quizId`.
- Result: list of quizzes (id, title, description, question count, created time), newest first, `limit` default 20 max 50 with `offset`; detail returns questions in order with option ids and texts only.
- Denial or failure: unknown quiz id → `404 NOT_FOUND`; no token → `401`; `limit` over 50 → `400`. Neither response contains a correctness flag or explanation (R-07).
- Example: the seeded "LLM Fundamentals" quiz shows 5 questions with 4 options each, no `isCorrect`, no `explanation`.
- Depends on decisions: D-03, D-09.

### R-04 — Start or resume an attempt

- Actor: signed-in user.
- Trigger: `POST /attempts` with `quizId`.
- Result: if the user has no `IN_PROGRESS` attempt for that quiz, `201` with a new attempt; if one exists, `200` with that same attempt (D-07). Both return the questions (ungraded projection) and the answers saved so far. A user with a completed attempt gets a new attempt (retake), and the completed one is unchanged. `GET /users/me/attempts?status=IN_PROGRESS` lists attempts to resume.
- Denial or failure: unknown quiz → `404`, no attempt. Two simultaneous starts for the same user and quiz → both return the same attempt id; the database holds one in-progress attempt (partial unique index, D-07).
- Example: start → `201 a1`; start again → `200 a1`; submit a1; start again → `201 a2`; a1 is still `COMPLETED` with its score.
- Depends on decisions: D-06, D-07, D-12.

### R-05 — Save answers while the attempt is in progress

- Actor: owner of an `IN_PROGRESS` attempt.
- Trigger: `PUT /attempts/:attemptId/answers/:questionId` with `optionId`.
- Result: `200`; the answer is stored, replacing an earlier choice for that question. Repeating the same request has the same effect. `GET /attempts/:attemptId` returns the questions and saved selections, without correctness.
- Denial or failure: attempt `COMPLETED` → `409 ATTEMPT_ALREADY_COMPLETED`, stored answers unchanged. Question not in the attempt's quiz, or option not under that question → `422 INVALID_ANSWER`, nothing stored. Another user's attempt → `404`, identical to an unknown id.
- Example: save q1→o2, then q1→o3 → one stored answer for q1, `o3`.
- Depends on decisions: D-04, D-06.

### R-06 — Submit an attempt and receive graded results

- Actor: owner of an `IN_PROGRESS` attempt.
- Trigger: `POST /attempts/:attemptId/submit`.
- Result: `200` with score (`correct`, `total`, `percentage` rounded to 2 decimals), a performance message from the bands in D-14, and a per-question breakdown in quiz order: question text, selected option (or null), correct option, `isCorrect`, explanation. Unanswered questions count as wrong. Result, per-answer correctness and message are stored and never recomputed; the attempt becomes `COMPLETED` with `completedAt`.
- Denial or failure: second submit, including two concurrent submits → exactly one `200`; the other gets `409 ATTEMPT_ALREADY_COMPLETED` with `resultUrl`, and the stored score is unchanged. Another user's attempt → `404`. If anything inside the submit transaction fails, nothing is stored and the attempt stays `IN_PROGRESS`.
- Example: 5 questions, 4 right → `{correct: 4, total: 5, percentage: 80}`, "Excellent work! …".
- Depends on decisions: D-04, D-06, D-14.

### R-07 — The answer key is never exposed before completion

- Actor: any non-admin caller.
- Trigger: any response from quiz list, quiz detail, attempt start/resume, save answer, in-progress attempt detail, history.
- Result: none of these responses contains a correctness flag, correct option id or explanation, at any depth; they appear only in the results of a `COMPLETED` attempt owned by the caller and in the admin's create response.
- Denial or failure: a contract test walks every such JSON body and fails on a forbidden key (`isCorrect`, `correctOptionId`, `explanation`, any key starting with `correct`) or any string equal to a seeded explanation.
- Example: `GET /quizzes/:id` for the seeded quiz → walker finds 0 forbidden keys or values.
- Depends on decisions: D-03, D-08.

### R-08 — Asynchronous, fault-tolerant completion email with tracked status

- Actor: system, after R-06 succeeds.
- Trigger: the submit transaction commits.
- Result: one notification row per completed attempt is committed in the same transaction as the result, status `PENDING`, holding the email content: user's name and email, quiz title, score `correct/total`, percentage, performance message, completion timestamp. A background dispatcher sends it through the mock email service and marks it `SENT` with `sentAt`. Status, attempt count and last error are visible to the attempt owner through `GET /attempts/:attemptId/notification`.
- Denial or failure: mock email throws → the row gets `attempts + 1`, `lastError`, and `nextAttemptAt` by exponential backoff; after 5 failed attempts → `FAILED`, logged as a warning. The submission response and stored result are never affected, and the HTTP response never waits for the email. A process crash before sending leaves the row `PENDING` (or `PROCESSING` with an expired lease) and it is sent after restart. Delivery is at-least-once: if the process dies after the mock accepted but before the row is marked, the email may be sent twice; this is accepted and documented.
- Example: mock fails twice then succeeds → row ends `SENT` with `attempts: 3`; submission returned `200` before the first try.
- Depends on decisions: D-05, D-16, D-18.
- Not included: real email delivery, user-facing resend.

### R-09 — Attempt history and attempt detail, retakes preserved

- Actor: signed-in user.
- Trigger: `GET /users/me/attempts` (optional `quizId`, `status`, `limit`, `offset`); `GET /attempts/:attemptId`.
- Result: history lists only the caller's attempts, newest first, with quiz title, status, started and completed times, and score for completed ones. Detail of a completed attempt returns the stored graded result exactly as at submission; detail of an in-progress one returns the ungraded view with saved answers. Every retake appears as its own entry.
- Denial or failure: another user's attempt id → `404` with the same body as a random id; history never includes other users' attempts.
- Example: user takes quiz Q twice (60 %, then 100 %) → history shows two entries, newest first, both scores unchanged.
- Depends on decisions: D-07, D-13.

### R-10 — Aggregate statistics

- Actor: signed-in user.
- Trigger: `GET /users/me/stats`.
- Result: `totalAttempts` (completed), `inProgressAttempts`, `averagePercentage`, `bestPercentage`, `totalCorrect`, `totalQuestionsAnswered`, and per quiz: attempts, average, best, last attempted time. Computed with SQL aggregates over completed attempts.
- Denial or failure: a user with no completed attempts gets zeros and `null` averages, not an error; another user's attempts never count.
- Example: two completed attempts 60 % and 100 % plus one in progress → `totalAttempts: 2`, `averagePercentage: 80`, `bestPercentage: 100`, `inProgressAttempts: 1`.
- Depends on decisions: D-13.

### R-11 — Preloaded content and admin account

- Actor: reviewer.
- Trigger: `npm run db:seed` (also run by the setup command).
- Result: at least 2 quizzes on AI development concepts with at least 5 questions each, every question with an explanation and exactly one correct option; one admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; one demo learner. Running the seed twice creates no duplicates.
- Denial or failure: missing admin credentials in the environment → seed exits non-zero naming the variable, nothing written.
- Example: after seeding twice, `GET /quizzes` returns exactly the 2 seeded quizzes.
- Depends on decisions: D-08.

### R-12 — Runnable, observable service baseline

- Actor: reviewer or developer.
- Trigger: clone, `npm install`, `npm run setup`, `npm run start:dev`, `npm test`, `npm run test:e2e`.
- Result: the service starts with a migrated, seeded SQLite database; `GET /health` reports database reachability; OpenAPI docs are served at `/docs`; every request has a request id in logs and error bodies; errors use one documented envelope; configuration is validated at startup.
- Denial or failure: missing or invalid `JWT_SECRET` (under 32 characters) → the process exits at startup with a message naming the variable. Unhandled errors return `500 INTERNAL_ERROR` with the request id and no stack trace or SQL.
- Example: `GET /health` → `200 {"status":"ok","db":"up"}`.
- Depends on decisions: D-02.

### R-13 — Submission package

- Actor: the owner submitting the challenge.
- Trigger: `npm run package`.
- Result: a zip in `dist-package/` containing source, tests, `docs/`, `planning/`, `README.md`, `.chat-history/log.md` (the AI interaction log), `package.json` and lockfile; the README explains setup, design choices, trade-offs and what was left out.
- Denial or failure: the zip never contains `node_modules`, `dist`, `coverage`, `.env`, SQLite database files or `.git`; the packaging script fails if `.chat-history/log.md` is missing.
- Depends on decisions: none.

## Quality attributes

| ID | Attribute | Measurable target | Measurement context | Owner if not yet decided |
|---|---|---|---|---|
| QA-01 | Security: answer key | 0 forbidden keys or explanation values in ungraded responses | contract test over every ungraded endpoint (T-002) | — |
| QA-02 | Security: object authorization | Every attempt route returns `404` for a foreign attempt, same body as a random id | e2e ownership tests (T-002, T-003) | — |
| QA-03 | Integrity | Exactly one stored result per attempt under 2 concurrent submits, repeated 20 times | e2e concurrency test (T-002) | — |
| QA-04 | Reliability: email | Submission `200` with mock email failing 100 %; rows end `FAILED` after 5 tries; `PENDING` rows survive restart | unit and e2e tests (T-002) | — |
| QA-05 | Latency | Submit p95 < 200 ms for a 50-question quiz on a developer laptop; never waits for email | manual timing in the PH-01 exit check | — |
| QA-06 | Privacy | Password hashes and tokens never logged or returned | log assertion in auth tests (T-001) | — |
| QA-07 | Operability | Request id in every log line and error body; health endpoint; startup config validation | T-001 tests | — |

## Measurable outcomes

| Outcome | Baseline (source) | Target | When and how measured |
|---|---|---|---|
| Challenge acceptance criteria met | 0 of 9 (empty repository) | 9 of 9 | PH-02 exit check, mapped in README |
| A reviewer runs it from a clean clone | unknown | ≤ 3 commands, no Docker | T-003 clean-clone check |
| Required unit tests exist and pass | none | scoring, message, async workflow suites green | `npm test` in T-003 |

## Exclusions

- Quiz editing and deletion — D-03.
- Multi-select questions and partial credit — D-04.
- Refresh tokens, password reset, email verification — D-10.
- Time-limited attempts — D-12.
- Admin access to other users' results — D-13.
- Real email delivery — D-18.
- Exactly-once email — not possible without provider idempotency; at-least-once is promised (R-08).
- UI, leaderboards, Docker deployment — outside the brief.

## Open decisions

| ID | Question | Options | Blocks | Owner |
|---|---|---|---|---|
| D-15 | ORM | Prisma (proposed) / TypeORM | nothing once accepted; overriding after T-002 costs a rewrite of persistence | product owner |
| D-17 | Retention | keep / delete after N days | nothing in MVP; any real deployment | product owner |

## Decision history

| Date | ID | Decision | Alternatives rejected | Decided by |
|---|---|---|---|---|
| 2026-12-18 | D-01 | Email + password sign-up/sign-in, JWT | no auth with `userId`; external identity provider | owner |
| 2026-12-18 | D-02 | SQLite | PostgreSQL (assistant's first suggestion) | owner |
| 2026-12-18 | D-03 | Quizzes immutable | editing with versions | owner |
| 2026-12-18 | D-04 | One correct option per question | multi-select | owner |
| 2026-12-18 | D-05 | DB notification table + in-app poller | BullMQ/Redis; in-process event emitter | owner |
| 2026-12-18 | D-06 | Save answers as you go, then submit | one submit with all answers; client-side storage | owner |
| 2026-12-18 | D-07 | Resume the open attempt | abandon and restart; parallel open attempts | owner |
| 2026-12-18 | D-08 | Admin-only quiz creation | any signed-in user | owner |
| 2026-12-18 | D-09…D-13 | Defaults stated in round 2 (token required, 1 h token, bcrypt, no expiry, owner-only) | — | default, not objected to |
| 2026-12-18 | D-14…D-16 | Message bands, Prisma, mock failure rate | — | default during planning, to be confirmed |

## Retired requirements

None.
