import { AppConfig } from '../config/env.validation';
import { CompletionEmailPayload, EmailMessage, EmailSender } from './email-sender';
import { backoffDelayMs, LEASE_MS, NotificationDispatcher } from './notification-dispatcher';
import { NotificationRecord, NotificationStore } from './notification-store';

/** In-memory store with the same due/claim semantics as the Prisma implementation. */
class InMemoryStore implements NotificationStore {
  rows = new Map<string, NotificationRecord & { lastError?: string; sentAt?: Date }>();
  private isDue = (r: NotificationRecord, now: Date) =>
    (r.status === 'PENDING' && r.nextAttemptAt <= now) || (r.status === 'PROCESSING' && !!r.lockedUntil && r.lockedUntil < now);
  async findDue(now: Date) {
    return [...this.rows.values()].filter((r) => this.isDue(r, now)).map((r) => ({ ...r }));
  }
  async claim(id: string, now: Date, leaseUntil: Date) {
    const r = this.rows.get(id)!;
    if (!this.isDue(r, now)) return false;
    Object.assign(r, { status: 'PROCESSING', lockedUntil: leaseUntil });
    return true;
  }
  async markSent(id: string, attempts: number, now: Date) {
    Object.assign(this.rows.get(id)!, { status: 'SENT', attempts, sentAt: now, lockedUntil: null });
  }
  async markFailure(id: string, u: { status: 'PENDING' | 'FAILED'; attempts: number; nextAttemptAt: Date; lastError: string }) {
    Object.assign(this.rows.get(id)!, u, { lockedUntil: null });
  }
}

class FakeSender implements EmailSender {
  sent: EmailMessage[] = [];
  constructor(private failuresLeft = 0) {}
  async send(m: EmailMessage) {
    if (this.failuresLeft-- > 0) throw new Error('smtp down');
    this.sent.push(m);
  }
}

const payload: CompletionEmailPayload = {
  attemptId: 'a1', userName: 'Ada', userEmail: 'ada@example.com', quizTitle: 'LLM Fundamentals',
  correct: 4, total: 5, percentage: 80, performanceMessage: 'Excellent work!', completedAt: '2026-12-19T10:00:00.000Z',
};
const config = { notificationMaxAttempts: 5, notificationBackoffBaseMs: 1000, notificationDispatcherEnabled: false } as AppConfig;
const T0 = new Date('2026-12-19T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

function setup(failures: number) {
  const store = new InMemoryStore();
  store.rows.set('n1', { id: 'n1', status: 'PENDING', payload: JSON.stringify(payload), attempts: 0, nextAttemptAt: T0, lockedUntil: null });
  const sender = new FakeSender(failures);
  return { store, sender, dispatcher: new NotificationDispatcher(store, sender, config) };
}

describe('NotificationDispatcher (async workflow, R-08)', () => {
  it('sends a due notification with the full results summary and marks it SENT', async () => {
    const { store, sender, dispatcher } = setup(0);
    expect(await dispatcher.tick(T0)).toBe(1);
    expect(store.rows.get('n1')).toMatchObject({ status: 'SENT', attempts: 1 });
    const [mail] = sender.sent;
    expect(mail.to).toBe('ada@example.com');
    for (const part of ['Ada', 'ada@example.com', 'LLM Fundamentals', '4/5', '80%', 'Excellent work!', '2026-12-19T10:00:00.000Z']) {
      expect(mail.subject + mail.text).toContain(part);
    }
  });

  it('on failure keeps the row PENDING, records the error and schedules a backoff retry', async () => {
    const { store, dispatcher } = setup(1);
    await dispatcher.tick(T0);
    expect(store.rows.get('n1')).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'smtp down', nextAttemptAt: at(1000) });
    expect(await dispatcher.tick(at(999))).toBe(0); // not due yet
    expect(await dispatcher.tick(at(1000))).toBe(1);
    expect(store.rows.get('n1')).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('marks the row FAILED after the maximum number of attempts and stops retrying', async () => {
    const { store, sender, dispatcher } = setup(Infinity);
    let now = T0;
    for (let i = 1; i <= 5; i++) {
      await dispatcher.tick(now);
      now = store.rows.get('n1')!.nextAttemptAt;
    }
    expect(store.rows.get('n1')).toMatchObject({ status: 'FAILED', attempts: 5 });
    expect(await dispatcher.tick(at(10 * 60_000))).toBe(0);
    expect(sender.sent).toHaveLength(0);
  });

  it('reclaims a PROCESSING row whose lease expired (crash recovery)', async () => {
    const { store, sender, dispatcher } = setup(0);
    Object.assign(store.rows.get('n1')!, { status: 'PROCESSING', lockedUntil: at(LEASE_MS) });
    expect(await dispatcher.tick(at(LEASE_MS - 1))).toBe(0);
    expect(await dispatcher.tick(at(LEASE_MS + 1))).toBe(1);
    expect(sender.sent).toHaveLength(1);
  });

  it('survives a store failure without throwing', async () => {
    const { store, dispatcher } = setup(0);
    store.findDue = () => Promise.reject(new Error('db down'));
    await expect(dispatcher.tick(T0)).resolves.toBe(0);
  });

  it('uses exponential backoff', () => {
    expect([1, 2, 3, 4].map((n) => backoffDelayMs(n, 1000))).toEqual([1000, 2000, 4000, 8000]);
  });
});
