import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * SQLite allows one writer at a time. One pooled connection makes Prisma queue transactions instead of
 * racing for the write lock (SQLITE_BUSY), so conditional updates inside transactions are strictly serialized.
 */
export function withSingleConnection(url: string): string {
  if (!url.startsWith('file:') || /[?&]connection_limit=/.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 'connection_limit=1';
}

export type PrismaTx = Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'>;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ datasources: { db: { url: withSingleConnection(process.env.DATABASE_URL ?? '') } } });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // Wait for the write lock instead of failing with SQLITE_BUSY; WAL lets reads run during writes.
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
    await this.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
    await this.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
