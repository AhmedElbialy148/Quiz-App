import { PrismaClient } from '@prisma/client';
import { SEED_QUIZZES } from '../../src/seed/seed-data';

export const LLM_QUIZ = SEED_QUIZZES[0];

/** Reads the answer key straight from the database (tests only), in question order. */
export async function answerKey(quizId: string): Promise<{ questionId: string; correct: string; wrong: string }[]> {
  const prisma = new PrismaClient();
  try {
    const questions = await prisma.question.findMany({ where: { quizId }, include: { options: true }, orderBy: { position: 'asc' } });
    return questions.map((q) => ({
      questionId: q.id,
      correct: q.options.find((o) => o.isCorrect)!.id,
      wrong: q.options.find((o) => !o.isCorrect)!.id,
    }));
  } finally {
    await prisma.$disconnect();
  }
}

export async function waitFor<T>(fn: () => Promise<T>, done: (v: T) => boolean, timeoutMs = 5000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (done(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
}
