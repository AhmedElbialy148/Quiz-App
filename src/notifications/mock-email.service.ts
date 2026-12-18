import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/env.validation';
import { EmailMessage, EmailSender } from './email-sender';

/** Mock email service: logs and records messages; fails randomly at MOCK_EMAIL_FAILURE_RATE. */
@Injectable()
export class MockEmailService implements EmailSender {
  private readonly logger = new Logger('MockEmailService');
  readonly sent: EmailMessage[] = [];

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async send(message: EmailMessage): Promise<void> {
    if (Math.random() < this.config.mockEmailFailureRate) {
      throw new Error('Mock email provider unavailable (simulated failure)');
    }
    this.sent.push(message);
    this.logger.log(`[MOCK EMAIL] to=${message.to} subject="${message.subject}"\n${message.text}`);
  }
}
