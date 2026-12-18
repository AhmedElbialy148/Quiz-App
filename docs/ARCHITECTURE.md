# Architecture — AI-development Quiz API

Requirements: [PRD.md](PRD.md). Discovery: [DISCOVERY.md](DISCOVERY.md). Condensed on the owner's request (30-minute delivery): data model, API contract and decision records live in this one file.

## Workload and constraints

| Input | Value | Source |
|---|---|---|
| Users / load | one reviewer or a handful of users; one process | A-01 |
| Data | small, strongly relational: user → attempt → answer; quiz → question → option | F-11 |
| Stack | NestJS, TypeScript, SQLite (local file), Prisma 6 | F-01, D-02, D-15 |
| Hard invariants | no answer key before completion; one grade per attempt; one open attempt per user per quiz; email never breaks submission | R-06, R-07, R-08, D-07 |

## Options compared for the completion email (D-05, R-08)

| Criterion | A: DB notification table + in-app poller (chosen) | B: BullMQ + Redis | C: Nest event emitter after commit |
|---|---|---|---|
| Crash after commit, before send | row stays `PENDING`, sent after restart | job lost unless an outbox is added anyway | email lost |
| Status tracking | the table itself | copy job state into the DB | hand-written |
| Infrastructure | none | Redis | none |
| Retries / backoff | `attempts`, `nextAttemptAt` columns | built in | in memory only |

Decision: A. Reversal: several job types, priorities, or multiple app instances → keep the table as the durable source and relay rows into BullMQ.

## ORM (D-15)

Prisma 6: typed client, migrations, interactive transactions on SQLite. Prisma 6 is pinned (not 7) to avoid the driver-adapter/ESM changes in a time-boxed build. The partial unique index (one open attempt per user per quiz) is added by a hand-edited SQL migration because Prisma's schema cannot express it. Alternative TypeORM: can express the partial index in decorators, weaker typing; switch if Prisma cannot run the raw migration on SQLite.

## Modules and ownership

| Module | Owns | Exposes | Must not |
|---|---|---|---|
| `auth` | `User` | sign-up/sign-in, `JwtAuthGuard`, `RolesGuard`, `@CurrentUser()` | return `passwordHash` |
| `quizzes` | `Quiz`, `Question`, `Option` | create (admin), list, detail via `toPublicQuiz()` allowlist mapper | expose `isCorrect`/`explanation` outside the admin create response |
| `attempts` | `Attempt`, `AttemptAnswer` | start/resume, save answer, submit, detail; pure `scoring.ts` | send email |
| `notifications` | `Notification` | `enqueueCompletion(tx, …)`, dispatcher, `EmailSender` port + `MockEmailService`, status route | be called outside the submit transaction for enqueueing |
| `progress` | — (reads attempts) | history, stats | recompute scores |
| `common` | — | error filter, request id, config validation, health | — |

## Trust boundaries

1. Client → API: untrusted. Global `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`; identity only from the verified JWT (HS256, secret ≥ 32 chars), never from the body.
2. API → mock email: may throw at any time; only a successful return marks a row `SENT`.

## Data model

```mermaid
erDiagram
  USER ||--o{ ATTEMPT : takes
  QUIZ ||--|{ QUESTION : contains
  QUESTION ||--|{ OPTION : offers
  QUIZ ||--o{ ATTEMPT : "attempted in"
  ATTEMPT ||--o{ ATTEMPT_ANSWER : records
  QUESTION ||--o{ ATTEMPT_ANSWER : "answered in"
  ATTEMPT ||--o| NOTIFICATION : "triggers one"
  USER { string id PK
    string email UK "lowercased"
    string name
    string passwordHash
    string role "USER | ADMIN" }
  QUIZ { string id PK
    string title
    string description }
  QUESTION { string id PK
    string quizId FK
    int position "UK with quizId"
    string text
    string explanation "sensitive until completed" }
  OPTION { string id PK
    string questionId FK
    int position
    string text
    boolean isCorrect "sensitive until completed" }
  ATTEMPT { string id PK
    string userId FK
    string quizId FK
    string status "IN_PROGRESS | COMPLETED"
    int correctCount
    int totalCount
    float percentage
    string performanceMessage
    datetime startedAt
    datetime completedAt }
  ATTEMPT_ANSWER { string attemptId PK
    string questionId PK
    string selectedOptionId "nullable"
    boolean isCorrect "set at submit" }
  NOTIFICATION { string id PK
    string attemptId UK
    string status "PENDING | PROCESSING | SENT | FAILED"
    string payload "JSON email content"
    int attempts
    datetime nextAttemptAt
    datetime lockedUntil
    string lastError
    datetime sentAt }
```

Key takeaway: answers live on their own rows keyed by (attempt, question), so saving is an upsert and grading writes correctness onto the same rows; the notification is keyed by attempt, so one completion can never enqueue two emails.

### Invariants

| ID | Invariant | Enforcement | Losing request sees |
|---|---|---|---|
| I-1 | One grade per attempt (R-06) | inside the submit transaction: `UPDATE attempt SET status='COMPLETED' … WHERE id=? AND status='IN_PROGRESS'`; row count 0 → abort | `409 ATTEMPT_ALREADY_COMPLETED` |
| I-2 | One open attempt per user per quiz (D-07) | partial unique index `attempt(userId, quizId) WHERE status='IN_PROGRESS'`; on `P2002` re-read and return the existing attempt | `200` with the existing attempt |
| I-3 | One answer per question per attempt (R-05) | primary key `(attemptId, questionId)`; upsert | — |
| I-4 | Option belongs to the question, question to the attempt's quiz (R-05) | service check before upsert | `422 INVALID_ANSWER` |
| I-5 | No answer change after completion (R-05) | upsert only after reading status `IN_PROGRESS` inside one transaction; SQLite serializes writers | `409` |
| I-6 | One notification per completed attempt (R-08) | unique `notification.attemptId`, inserted in the submit transaction | — |
| I-7 | Exactly one correct option per question (D-04) | DTO validation at create | `400` |

SQLite serializes write transactions, so the conditional update in I-1 is atomic: of two concurrent submits, the second sees `status='COMPLETED'` and changes 0 rows. Prisma is given a single SQLite connection (`connection_limit=1`, set in `PrismaService`), so interactive transactions queue instead of racing for the write lock and failing with `SQLITE_BUSY`; `busy_timeout` is a second safety net.

### Submission (critical write)

```mermaid
sequenceDiagram
  participant C as Client
  participant A as AttemptsService
  participant D as SQLite
  participant P as Dispatcher
  participant M as MockEmail
  C->>A: POST /attempts/:id/submit
  A->>D: BEGIN; load attempt (owner?) 
  alt not owner / unknown
    A-->>C: 404
  else already COMPLETED (conditional update = 0 rows)
    A->>D: ROLLBACK
    A-->>C: 409 + resultUrl
  else
    A->>D: grade saved answers; write isCorrect rows; score; INSERT notification PENDING; COMMIT
    A-->>C: 200 results (no wait for email)
  end
  loop every POLL_INTERVAL_MS
    P->>D: claim due PENDING rows (conditional update to PROCESSING, lease 60 s)
    P->>M: send(payload)
    alt ok
      P->>D: SENT, sentAt
    else throws
      P->>D: attempts+1, lastError, nextAttemptAt = now + base·2^attempts; FAILED after 5
    end
  end
```

Key takeaway: the result and the notification row become durable in the same commit; everything after it can fail and be retried without touching the result.

## API contract

Base path `/api/v1`. Bearer JWT on all routes except `auth/*`, `health`, `/docs`. Errors: `{ statusCode, code, message, details?, requestId, timestamp }`. Foreign attempts return `404 NOT_FOUND`, identical to unknown ids.

| Method and path | Who | Success | Main errors | R-ID |
|---|---|---|---|---|
| `POST /auth/signup` | anyone | 201 `{user, accessToken}` | 400, 409 `EMAIL_TAKEN` | R-01 |
| `POST /auth/signin` | anyone | 200 `{accessToken, user}` | 401 `INVALID_CREDENTIALS` | R-01 |
| `GET /users/me` | user | 200 profile | 401 | R-01 |
| `GET /quizzes?limit&offset` | user | 200 `{items, total, limit, offset}` | 400 | R-03 |
| `GET /quizzes/:id` | user | 200 public quiz | 404 | R-03, R-07 |
| `POST /quizzes` | admin | 201 admin quiz | 400, 403 | R-02 |
| `POST /attempts` `{quizId}` | user | 201 new / 200 resumed | 404 | R-04 |
| `GET /attempts/:id` | owner | 200 in-progress view or result | 404 | R-05, R-09 |
| `PUT /attempts/:id/answers/:questionId` `{optionId}` | owner | 200 saved answer | 404, 409, 422 | R-05 |
| `POST /attempts/:id/submit` | owner | 200 result | 404, 409 | R-06 |
| `GET /attempts/:id/notification` | owner | 200 status | 404 | R-08 |
| `GET /users/me/attempts?quizId&status&limit&offset` | user | 200 history | 400 | R-09 |
| `GET /users/me/stats` | user | 200 stats | — | R-10 |
| `GET /health` | anyone | 200 / 503 | — | R-12 |

Result shape (completed attempt):

```json
{
  "id": "att_…", "quizId": "…", "quizTitle": "LLM Fundamentals", "status": "COMPLETED",
  "startedAt": "2026-12-18T10:00:00.000Z", "completedAt": "2026-12-18T10:05:00.000Z",
  "score": { "correct": 4, "total": 5, "percentage": 80 },
  "performanceMessage": "Excellent work! You have a strong grasp of this topic.",
  "breakdown": [
    { "questionId": "…", "questionText": "…", "selectedOptionId": "…", "correctOptionId": "…", "isCorrect": true, "explanation": "…" }
  ]
}
```

## Failure modes

| Failure | Detection | User sees | Recovery |
|---|---|---|---|
| Mock email throws | caught in dispatcher | nothing; result already returned | backoff retry, `FAILED` after 5, warn log |
| Crash after commit, before send | row `PENDING` / `PROCESSING` with expired lease | nothing | reclaimed on next poll |
| Crash after send, before `SENT` | lease expires | possibly a duplicate email | accepted (at-least-once, R-08) |
| Concurrent submits | conditional update returns 0 rows | `409` with `resultUrl` | none needed |
| Concurrent starts | `P2002` on partial unique index | `200` existing attempt | re-read |
| SQLite busy | `busy_timeout` 5 s | slower response | — |
| Bad config | startup validation | process exits naming variable | fix `.env` |

## Operations

Single process. `npm run setup` = install-time migrate + seed. Health at `/api/v1/health`. Logs carry `requestId`. Dispatcher stops claiming on shutdown (`enableShutdownHooks`). Deliberately left out: Docker, rate limiting beyond sign-in throttle, refresh tokens, metrics backend.
