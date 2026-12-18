import { PrismaClient } from '@prisma/client';
import { loadEnvFile } from '../src/config/env.validation';
import { seedDatabase } from '../src/seed/seed';

loadEnvFile();
const prisma = new PrismaClient();

seedDatabase(prisma, process.env)
  .then(({ quizzesCreated }) => console.log(`Seed complete: ${quizzesCreated} quiz(zes) created.`))
  .catch((e: Error) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
