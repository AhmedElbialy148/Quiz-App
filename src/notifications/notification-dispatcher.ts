import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/env.validation';
import { buildCompletionEmail, CompletionEmailPayload, EMAIL_SENDER, EmailSender } from './email-sender';
import { NOTIFICATION_STORE, NotificationStore } from './notification-store';

export const LEASE_MS = 60_000;
const BATCH_SIZE = 20;

/** Exponential backoff: base, 2·base, 4·base … after the 1st, 2nd, 3rd failure. */
export const backoffDelayMs = (failedAttempts: number, baseMs: number) => baseMs * 2 ** Math.max(0, failedAttempts - 1);

/**
 * Polls the notification table (transactional outbox) and sends due emails.
 * Delivery is at-least-once; the submission that created the row is never affected by what happens here.
 */
@Injectable()
export class NotificationDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('NotificationDispatcher');
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: NotificationStore,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.notificationDispatcherEnabled) return;
    this.timer = setInterval(() => void this.tick(), this.config.notificationPollIntervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  /** One polling cycle. Overlapping cycles are skipped. Returns how many rows were processed. */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running || this.stopped) return 0;
    this.running = true;
    let processed = 0;
    try {
      const due = await this.store.findDue(now, BATCH_SIZE);
      for (const row of due) {
        if (this.stopped) break;
        if (!(await this.store.claim(row.id, now, new Date(now.getTime() + LEASE_MS)))) continue;
        await this.deliver(row.id, row.payload, row.attempts, now);
        processed++;
      }
    } catch (e) {
      this.logger.error(`Dispatcher cycle failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async deliver(id: string, payloadJson: string, previousAttempts: number, now: Date): Promise<void> {
    const attempts = previousAttempts + 1;
    try {
      const payload = JSON.parse(payloadJson) as CompletionEmailPayload;
      await this.sender.send(buildCompletionEmail(payload));
      await this.store.markSent(id, attempts, new Date());
    } catch (e) {
      const lastError = ((e as Error).message ?? String(e)).slice(0, 500);
      const exhausted = attempts >= this.config.notificationMaxAttempts;
      await this.store.markFailure(id, {
        status: exhausted ? 'FAILED' : 'PENDING',
        attempts,
        nextAttemptAt: new Date(now.getTime() + backoffDelayMs(attempts, this.config.notificationBackoffBaseMs)),
        lastError,
      });
      if (exhausted) this.logger.warn(`Notification ${id} FAILED after ${attempts} attempts: ${lastError}`);
      else this.logger.warn(`Notification ${id} attempt ${attempts} failed, will retry: ${lastError}`);
    }
  }
}
