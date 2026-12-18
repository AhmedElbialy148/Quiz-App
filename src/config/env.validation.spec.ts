import { validateConfig } from './env.validation';

const base = { JWT_SECRET: 'x'.repeat(32), DATABASE_URL: 'file:./test.db' };

describe('validateConfig', () => {
  it('accepts a minimal valid environment and applies defaults', () => {
    const config = validateConfig(base);
    expect(config.port).toBe(3000);
    expect(config.notificationMaxAttempts).toBe(5);
    expect(config.mockEmailFailureRate).toBe(0);
  });

  it('rejects a short JWT_SECRET, naming the variable', () => {
    expect(() => validateConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateConfig({ JWT_SECRET: base.JWT_SECRET })).toThrow(/DATABASE_URL/);
  });

  it('rejects an out-of-range failure rate', () => {
    expect(() => validateConfig({ ...base, MOCK_EMAIL_FAILURE_RATE: '2' })).toThrow(/MOCK_EMAIL_FAILURE_RATE/);
  });
});
