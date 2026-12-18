import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type NotificationStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';

export interface NotificationRecord {
  id: string;
  status: NotificationStatus;
  payload: string;
  attempts: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
}

/** Persistence the dispatcher needs. Abstracted so the retry logic is unit-testable without a database. */
export interface NotificationStore {
  /** PENDING rows due now, plus PROCESSING rows whose lease expired (crash recovery). */
  findDue(now: Date, limit: number): Promise<NotificationRecord[]>;
  /** Atomically moves a due row to PROCESSING with a lease; false if another worker got it first. */
  claim(id: string, now: Date, leaseUntil: Date): Promise<boolean>;
  markSent(id: string, attempts: number, now: Date): Promise<void>;
  markFailure(id: string, update: { status: 'PENDING' | 'FAILED'; attempts: number; nextAttemptAt: Date; lastError: string }): Promise<void>;
}

const dueWhere = (now: Date) => ({
  OR: [
    { status: 'PENDING', nextAttemptAt: { lte: now } },
    { status: 'PROCESSING', lockedUntil: { lt: now } },
  ],
});

@Injectable()
export class PrismaNotificationStore implements NotificationStore {
  constructor(private readonly prisma: PrismaService) {}

  async findDue(now: Date, limit: number): Promise<NotificationRecord[]> {
    const rows = await this.prisma.notification.findMany({ where: dueWhere(now), orderBy: { nextAttemptAt: 'asc' }, take: limit });
    return rows.map((r) => ({ ...r, status: r.status as NotificationStatus }));
  }

  async claim(id: string, now: Date, leaseUntil: Date): Promise<boolean> {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, ...dueWhere(now) },
      data: { status: 'PROCESSING', lockedUntil: leaseUntil },
    });
    return count === 1;
  }

  async markSent(id: string, attempts: number, now: Date): Promise<void> {
    await this.prisma.notification.update({ where: { id }, data: { status: 'SENT', attempts, sentAt: now, lockedUntil: null, lastError: null } });
  }

  async markFailure(id: string, u: { status: 'PENDING' | 'FAILED'; attempts: number; nextAttemptAt: Date; lastError: string }): Promise<void> {
    await this.prisma.notification.update({ where: { id }, data: { ...u, lockedUntil: null } });
  }
}

export const NOTIFICATION_STORE = Symbol('NOTIFICATION_STORE');
