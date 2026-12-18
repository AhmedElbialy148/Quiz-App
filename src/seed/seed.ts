import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { BCRYPT_COST } from '../auth/auth.service';
import { SEED_QUIZZES } from './seed-data';

export const DEMO_LEARNER = { email: 'learner@quiz.local', password: 'Learner123!', name: 'Demo Learner' };

/**
 * Idempotent seed (R-11): admin from env, a demo learner, and the preloaded quizzes.
 * Quizzes are immutable, so existing seeded quizzes are left untouched.
 */
export async function seedDatabase(prisma: PrismaClient, env: NodeJS.ProcessEnv): Promise<{ quizzesCreated: number }> {
  const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = env.ADMIN_PASSWORD;
  if (!adminEmail) throw new Error('Seed failed: ADMIN_EMAIL must be set');
  if (!adminPassword || adminPassword.length < 8) throw new Error('Seed failed: ADMIN_PASSWORD must be set (min 8 characters)');

  const adminHash = await bcrypt.hash(adminPassword, BCRYPT_COST);
  const learnerHash = await bcrypt.hash(DEMO_LEARNER.password, BCRYPT_COST);

  let quizzesCreated = 0;
  await prisma.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { email: adminEmail },
      update: { role: 'ADMIN' },
      create: { email: adminEmail, name: env.ADMIN_NAME?.trim() || 'Quiz Admin', passwordHash: adminHash, role: 'ADMIN' },
    });
    await tx.user.upsert({
      where: { email: DEMO_LEARNER.email },
      update: {},
      create: { email: DEMO_LEARNER.email, name: DEMO_LEARNER.name, passwordHash: learnerHash, role: 'USER' },
    });
    for (const quiz of SEED_QUIZZES) {
      const exists = await tx.quiz.findUnique({ where: { id: quiz.id } });
      if (exists) continue;
      await tx.quiz.create({
        data: {
          id: quiz.id,
          title: quiz.title,
          description: quiz.description,
          questions: {
            create: quiz.questions.map((q, qi) => ({
              position: qi + 1,
              text: q.text,
              explanation: q.explanation,
              options: { create: q.options.map((text, oi) => ({ position: oi + 1, text, isCorrect: oi === q.correctIndex })) },
            })),
          },
        },
      });
      quizzesCreated++;
    }
  });
  return { quizzesCreated };
}
