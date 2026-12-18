import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../../src/seed/seed';
import { applyTestEnv } from './test-env';

/** Fresh database per run: delete the file, apply migrations, seed. */
export default async function globalSetup(): Promise<void> {
  applyTestEnv();
  const dbFile = process.env.DATABASE_URL!.replace(/^file:/, '');
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  for (const suffix of ['', '-journal', '-wal', '-shm']) fs.rmSync(dbFile + suffix, { force: true });
  execSync('npx prisma migrate deploy', { env: process.env, stdio: 'ignore' });
  const prisma = new PrismaClient();
  await seedDatabase(prisma, process.env);
  await prisma.$disconnect();
}
