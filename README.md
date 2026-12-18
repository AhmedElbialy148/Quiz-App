# AI Development Quiz API

A RESTful API for taking quizzes on AI development concepts, tracking progress and receiving feedback.
Built with **NestJS 11**, **Prisma 6** and **SQLite**, with an asynchronous, fault-tolerant (mocked) completion email.

## Quick start

Requirements: Node.js 20.12+ (tested on 22). No Docker, Redis or external database needed.

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run setup               # migrate the SQLite DB, generate the client, seed 2 quizzes + users
npm run start:dev           # http://localhost:3000/api/v1  (Swagger UI at http://localhost:3000/docs)
```

Seeded accounts (from `.env`):

| Role | Email | Password |
|---|---|---|
| Admin (can create quizzes) | `admin@quiz.local` | `Admin123!` |
| Learner | `learner@quiz.local` | `Learner123!` |

Tests:

```bash
npm test             # unit: scoring, performance message, notification dispatcher (async workflow), config
npm run test:e2e     # HTTP: auth, quizzes, attempts, concurrency, email failure, full learner journey
npm run package      # builds dist-package/quiz-api.zip for submission (includes .chat-history/log.md)
```

## Walkthrough (curl)

```bash
API=http://localhost:3000/api/v1
TOKEN=$(curl -s -X POST $API/auth/signin -H 'Content-Type: application/json' \
  -d '{"email":"learner@quiz.local","password":"Learner123!"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
H="Authorization: Bearer $TOKEN"

curl -s $API/quizzes -H "$H"                                     # browse (no answer keys)
curl -s $API/quizzes/seed-quiz-llm-fundamentals -H "$H"          # questions + options only
curl -s -X POST $API/attempts -H "$H" -H 'Content-Type: application/json' \
  -d '{"quizId":"seed-quiz-llm-fundamentals"}'                    # 201 new, or 200 resumes the open attempt
curl -s -X PUT $API/attempts/<attemptId>/answers/<questionId> -H "$H" -H 'Content-Type: application/json' \
  -d '{"optionId":"<optionId>"}'                                  # save as you go
curl -s -X POST $API/attempts/<attemptId>/submit -H "$H"          # score, breakdown, explanations, message
curl -s $API/attempts/<attemptId>/notification -H "$H"            # PENDING / SENT / FAILED
curl -s $API/users/me/attempts -H "$H"                            # history
curl -s $API/users/me/stats -H "$H"                               # aggregate statistics
```

The mocked email is printed to the server log (`[MOCK EMAIL] …`). Set `MOCK_EMAIL_FAILURE_RATE=1` in `.env` to watch retries end in `FAILED` while submissions keep succeeding.

## API

Base path `/api/v1`. All routes need `Authorization: Bearer <JWT>` except sign-up, sign-in and health.

| Method and path | Who | Purpose |
|---|---|---|
| `POST /auth/signup` | anyone | Create a learner account `{name, email, password}` → user + token |
| `POST /auth/signin` | anyone | `{email, password}` → token (1 h) |
| `GET /users/me` | user | Own profile |
| `GET /quizzes?limit&offset` | user | List quizzes |
| `GET /quizzes/:quizId` | user | Questions and options, **never** correct flags or explanations |
| `POST /quizzes` | admin | Create a quiz with questions, options, the correct option and explanations |
| `POST /attempts` `{quizId}` | user | Start a new attempt (201) or resume the open one (200) |
| `GET /attempts/:attemptId` | owner | In progress: questions + saved answers. Completed: stored result |
| `PUT /attempts/:attemptId/answers/:questionId` `{optionId}` | owner | Save or change one answer while in progress |
| `POST /attempts/:attemptId/submit` | owner | Grade saved answers once; unanswered = wrong |
| `GET /attempts/:attemptId/notification` | owner | Completion email status, attempts, last error |
| `GET /users/me/attempts?quizId&status&limit&offset` | user | Attempt history, newest first |
| `GET /users/me/stats` | user | Totals, average, best, per-quiz breakdown |
| `GET /health` | anyone | Liveness + database reachability |

Errors share one envelope: `{ statusCode, code, message, details?, requestId, timestamp }`, with stable codes such as `VALIDATION_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `EMAIL_TAKEN`, `INVALID_CREDENTIALS`, `INVALID_ANSWER`, `ATTEMPT_ALREADY_COMPLETED` (with `details.resultUrl`).

## Design decisions and trade-offs

Full reasoning: [docs/DISCOVERY.md](docs/DISCOVERY.md) (decisions D-01…D-18), [docs/PRD.md](docs/PRD.md) (requirements R-01…R-13), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (data model, invariants, sequence diagrams), [planning/](planning/ROADMAP.md).

**Never leaking the answer key.** Learner-facing responses are built by allowlist mappers (`toPublicQuiz`, `toPublicQuestion`) that copy only `id`, `text`, `position`, never by deleting fields from a stored object, so a new sensitive column cannot leak by accident. Correct options and explanations appear only in the result of a *completed* attempt owned by the caller (and in the admin's create response). An e2e "leak walker" scans every ungraded response at every depth for forbidden keys and for any seeded explanation text.

**Asynchronous, fault-tolerant email: transactional outbox + polling dispatcher.** Submission writes the graded result *and* a `Notification` row (`PENDING`, with the frozen email content) in the same database transaction, then returns. A dispatcher inside the app polls due rows, claims each with a conditional update and a 60 s lease, sends through an `EmailSender` port (here `MockEmailService`), and marks `SENT`, or records the error and retries with exponential backoff until `FAILED` after 5 attempts.
- *Why not an in-process event emitter?* A crash between commit and handler silently loses the email, and status tracking would be hand-rolled anyway.
- *Why not BullMQ/Redis?* It adds infrastructure for one job type, and enqueueing after commit still has a "committed but never enqueued" gap unless you also add an outbox.
- *Guarantee:* at-least-once. If the process dies after the provider accepted but before the row is marked, the lease expires and the email can be sent twice. This is documented and accepted; exactly-once would need provider-side idempotency.
- *Reversal point:* with multiple instances or many job types, keep the table as the durable source and relay into a real queue.

**Correctness under concurrency.** One grade per attempt is guaranteed by `UPDATE … WHERE status = 'IN_PROGRESS'` inside the submit transaction (row count 0 → `409`), not by a check-then-write. At most one open attempt per user per quiz is a partial unique index (hand-written in the migration because Prisma's schema can't express it); a losing concurrent start resumes the winner. Both are tested with parallel requests. SQLite permits one writer, so Prisma is given a single connection: transactions queue instead of failing with `SQLITE_BUSY`.

**Save-as-you-go answering.** Answers are stored one at a time (`PUT`, idempotent), so a user who logs out mid-quiz loses nothing and resumes with `POST /attempts`. Submit grades whatever is saved. Results, per-answer correctness and the performance message are stored at submit and never recomputed, so retakes or later band changes never alter history.

**SQLite + Prisma.** The data is relational with real invariants (FKs, unique keys, transactions), and SQLite gives reviewers zero setup. Prisma 6 (not 7) was pinned to avoid the driver-adapter/ESM migration in a time-boxed build. Moving to PostgreSQL is a provider change plus `SELECT … FOR UPDATE SKIP LOCKED` in the dispatcher claim.

**Auth.** Email + password, bcrypt (cost 10), HS256 JWT (1 h) checked by a global guard; routes opt out with `@Public()`. Identity always comes from the token, never the body; sign-up can't set `role` (unknown fields are rejected). Wrong password and unknown email return identical `401`s. Another user's attempt returns `404`, indistinguishable from a missing one. Sign-up/sign-in are rate limited.

**Other production practices included:** startup config validation (fails fast naming the variable), request ids in logs and error bodies, a single error envelope with no stack traces or SQL, global DTO validation with whitelisting, OpenAPI docs, health check, graceful shutdown of the dispatcher, idempotent seed, isolated test database per run.

**Deliberately left out:** quiz editing/versioning (quizzes are immutable, so stored results always match what was asked); multi-select questions; refresh tokens, password reset and email verification; attempt time limits (unfinished attempts never expire); admin views of other users' results; Docker and deployment config; metrics/tracing backends; a real email provider (the `EmailSender` port is the seam for one).

## Acceptance criteria map

| Criterion | Where |
|---|---|
| Capabilities implemented | `src/quizzes`, `src/attempts`, `src/notifications`, `src/progress`, `src/auth` |
| Correct answers never exposed before submission | `quiz.mapper.ts`; leak walker in `test/e2e/quizzes`, `attempts`, `journey` |
| Attempts persisted and retrievable across retakes | `test/e2e/journey.e2e-spec.ts` |
| Async email (mocked) | `notification-dispatcher.ts`, `mock-email.service.ts` |
| Notification failures don't break submission | "Submission when the email service always fails" in `test/e2e/attempts.e2e-spec.ts` |
| Notification status tracked | `Notification` table; `GET /attempts/:id/notification` |
| 2 quizzes with 5+ questions preloaded | `src/seed/seed-data.ts` (seeded by `npm run setup`) |
| Unit tests: scoring, performance message, async workflow | `src/attempts/scoring.spec.ts`, `src/notifications/notification-dispatcher.spec.ts` |
| Zip with AI interaction log | `npm run package` → `dist-package/quiz-api.zip` (includes `.chat-history/log.md`) |

## Project layout

```text
src/
  auth/           sign-up/sign-in, JWT guard, roles
  quizzes/        create (admin), list, detail, public mapper
  attempts/       start/resume, save answer, submit, scoring.ts (pure)
  notifications/  outbox store, dispatcher, EmailSender port, mock email
  progress/       history and statistics
  common/         error filter, request id, health, pagination
  config/         env validation
  seed/           seed data and idempotent seeder
prisma/           schema, migrations, seed entry
test/             e2e specs and helpers
docs/, planning/  discovery, PRD, architecture, plan
.chat-history/    AI interaction log
```
