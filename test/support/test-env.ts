import * as path from 'path';

/** Environment for e2e tests: an isolated SQLite file and a fast notification dispatcher. */
export function applyTestEnv(): void {
  const dbFile = path.resolve(__dirname, '..', 'tmp', `e2e-${process.env.WORKER_ID ?? 'local'}.db`).replace(/\\/g, '/');
  Object.assign(process.env, {
    DATABASE_URL: `file:${dbFile}`,
    JWT_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    JWT_EXPIRES_IN_SECONDS: '3600',
    ADMIN_EMAIL: 'admin@quiz.local',
    ADMIN_PASSWORD: 'Admin123!',
    ADMIN_NAME: 'Quiz Admin',
    AUTH_THROTTLE_LIMIT: '10000',
    NOTIFICATION_POLL_INTERVAL_MS: '50',
    NOTIFICATION_BACKOFF_BASE_MS: '10',
    NOTIFICATION_MAX_ATTEMPTS: '5',
    MOCK_EMAIL_FAILURE_RATE: '0',
  });
}

applyTestEnv();
