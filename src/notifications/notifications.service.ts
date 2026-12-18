import { Injectable } from '@nestjs/common';
import { notFound } from '../common/app.exception';
import { PrismaService, PrismaTx } from '../prisma/prisma.service';
import { CompletionEmailPayload } from './email-sender';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Must be called with the submit transaction: the row commits or rolls back with the result. */
  async enqueueCompletion(tx: PrismaTx, payload: CompletionEmailPayload): Promise<void> {
    await tx.notification.create({ data: { attemptId: payload.attemptId, payload: JSON.stringify(payload), status: 'PENDING' } });
  }

  async getForAttempt(attemptId: string, userId: string) {
    const n = await this.prisma.notification.findUnique({ where: { attemptId }, include: { attempt: { select: { userId: true } } } });
    // Foreign attempts look exactly like unknown ones.
    if (!n || n.attempt.userId !== userId) throw notFound('Notification');
    return toNotificationView(n);
  }
}

export const toNotificationView = (n: { status: string; attempts: number; lastError: string | null; sentAt: Date | null; nextAttemptAt: Date; createdAt: Date }) => ({
  status: n.status,
  attempts: n.attempts,
  lastError: n.lastError,
  sentAt: n.sentAt,
  nextAttemptAt: n.status === 'PENDING' ? n.nextAttemptAt : null,
  createdAt: n.createdAt,
});
