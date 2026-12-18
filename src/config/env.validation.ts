export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  authThrottleLimit: number;
  notificationPollIntervalMs: number;
  notificationMaxAttempts: number;
  notificationBackoffBaseMs: number;
  notificationDispatcherEnabled: boolean;
  mockEmailFailureRate: number;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

function int(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`Invalid configuration: ${key} must be an integer >= ${min} (got "${raw}")`);
  }
  return value;
}

/** Validates environment variables once at startup; throws with the offending variable name. */
export function validateConfig(env: NodeJS.ProcessEnv): AppConfig {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('Invalid configuration: JWT_SECRET must be set and at least 32 characters long');
  }
  if (!env.DATABASE_URL) {
    throw new Error('Invalid configuration: DATABASE_URL must be set');
  }
  const failureRate = env.MOCK_EMAIL_FAILURE_RATE === undefined || env.MOCK_EMAIL_FAILURE_RATE === '' ? 0 : Number(env.MOCK_EMAIL_FAILURE_RATE);
  if (Number.isNaN(failureRate) || failureRate < 0 || failureRate > 1) {
    throw new Error('Invalid configuration: MOCK_EMAIL_FAILURE_RATE must be a number between 0 and 1');
  }
  return {
    port: int(env, 'PORT', 3000, 1),
    databaseUrl: env.DATABASE_URL,
    jwtSecret,
    jwtExpiresInSeconds: int(env, 'JWT_EXPIRES_IN_SECONDS', 3600, 60),
    authThrottleLimit: int(env, 'AUTH_THROTTLE_LIMIT', 20, 1),
    notificationPollIntervalMs: int(env, 'NOTIFICATION_POLL_INTERVAL_MS', 2000, 10),
    notificationMaxAttempts: int(env, 'NOTIFICATION_MAX_ATTEMPTS', 5, 1),
    notificationBackoffBaseMs: int(env, 'NOTIFICATION_BACKOFF_BASE_MS', 5000, 0),
    notificationDispatcherEnabled: env.NOTIFICATION_DISPATCHER_ENABLED !== 'false',
    mockEmailFailureRate: failureRate,
  };
}

/** Loads .env into process.env when present (Node >= 20.12). Existing variables win. */
export function loadEnvFile(path = '.env'): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // No .env file: rely on the real environment.
  }
}
