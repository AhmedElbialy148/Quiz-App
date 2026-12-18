import { HttpStatus, Injectable } from '@nestjs/common';
import { Attempt, AttemptAnswer, Notification, Option, Prisma, Question, Quiz } from '@prisma/client';
import { API_PREFIX } from '../app.setup';
import { AppException, notFound } from '../common/app.exception';
import { NotificationsService, toNotificationView } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { sortQuestions, toPublicQuestion } from '../quizzes/quiz.mapper';
import { calculateScore, getPerformanceMessage } from './scoring';

type FullAttempt = Attempt & {
  quiz: Quiz & { questions: (Question & { options: Option[] })[] };
  answers: AttemptAnswer[];
  notification: Notification | null;
};

const fullInclude = {
  quiz: { include: { questions: { include: { options: true } } } },
  answers: true,
  notification: true,
} as const;

export const resultUrl = (attemptId: string) => `/${API_PREFIX}/attempts/${attemptId}`;

const alreadyCompleted = (attemptId: string) =>
  new AppException(HttpStatus.CONFLICT, 'ATTEMPT_ALREADY_COMPLETED', 'This attempt has already been submitted', {
    resultUrl: resultUrl(attemptId),
  });

@Injectable()
export class AttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Returns the open attempt for this quiz if one exists (resume, D-07), otherwise creates one. */
  async startOrResume(userId: string, quizId: string): Promise<{ created: boolean; view: ReturnType<AttemptsService['toView']> }> {
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true } });
    if (!quiz) throw notFound('Quiz');

    const existing = await this.findOpen(userId, quizId);
    if (existing) return { created: false, view: this.toView(existing) };
    try {
      const created = await this.prisma.attempt.create({ data: { userId, quizId, status: 'IN_PROGRESS' }, include: fullInclude });
      return { created: true, view: this.toView(created) };
    } catch (e) {
      // Concurrent start lost the race on the partial unique index: resume the winner's attempt.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const winner = await this.findOpen(userId, quizId);
        if (winner) return { created: false, view: this.toView(winner) };
      }
      throw e;
    }
  }

  async get(attemptId: string, userId: string) {
    return this.toView(await this.loadOwned(attemptId, userId));
  }

  /** Save-as-you-go (D-06): upserts one answer while the attempt is IN_PROGRESS. */
  async saveAnswer(attemptId: string, userId: string, questionId: string, optionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const attempt = await tx.attempt.findUnique({ where: { id: attemptId } });
      if (!attempt || attempt.userId !== userId) throw notFound('Attempt');
      if (attempt.status !== 'IN_PROGRESS') throw alreadyCompleted(attemptId);

      const option = await tx.option.findUnique({ where: { id: optionId }, include: { question: true } });
      if (!option || option.questionId !== questionId || option.question.quizId !== attempt.quizId) {
        throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_ANSWER', 'The option does not belong to this question of the quiz');
      }
      const saved = await tx.attemptAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId } },
        create: { attemptId, questionId, selectedOptionId: optionId },
        update: { selectedOptionId: optionId, answeredAt: new Date() },
      });
      return { attemptId, questionId: saved.questionId, selectedOptionId: saved.selectedOptionId, answeredAt: saved.answeredAt };
    });
  }

  /**
   * Grades the saved answers exactly once (R-06). In one transaction: claim the attempt with a conditional
   * update, store per-answer correctness and the score, and enqueue the completion email (R-08).
   * The email is sent later by the dispatcher, so its failure can never affect this result.
   */
  async submit(attemptId: string, userId: string) {
    const completed = await this.prisma.$transaction(async (tx) => {
      const completedAt = new Date();
      const { count } = await tx.attempt.updateMany({
        where: { id: attemptId, userId, status: 'IN_PROGRESS' },
        data: { status: 'COMPLETED', completedAt },
      });
      if (count === 0) {
        const attempt = await tx.attempt.findUnique({ where: { id: attemptId }, select: { userId: true } });
        if (!attempt || attempt.userId !== userId) throw notFound('Attempt');
        throw alreadyCompleted(attemptId);
      }

      const attempt = await tx.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { ...fullInclude, user: true } });
      const questions = sortQuestions(attempt.quiz.questions);
      const score = calculateScore(
        questions.map((q) => ({ id: q.id, correctOptionId: q.options.find((o) => o.isCorrect)!.id })),
        new Map(attempt.answers.map((a) => [a.questionId, a.selectedOptionId])),
      );
      const performanceMessage = getPerformanceMessage(score.percentage);

      for (const g of score.grades) {
        await tx.attemptAnswer.upsert({
          where: { attemptId_questionId: { attemptId, questionId: g.questionId } },
          create: { attemptId, questionId: g.questionId, selectedOptionId: null, isCorrect: false },
          update: { isCorrect: g.isCorrect },
        });
      }
      await tx.attempt.update({
        where: { id: attemptId },
        data: { correctCount: score.correct, totalCount: score.total, percentage: score.percentage, performanceMessage },
      });
      await this.notifications.enqueueCompletion(tx, {
        attemptId,
        userName: attempt.user.name,
        userEmail: attempt.user.email,
        quizTitle: attempt.quiz.title,
        correct: score.correct,
        total: score.total,
        percentage: score.percentage,
        performanceMessage,
        completedAt: completedAt.toISOString(),
      });
      return tx.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: fullInclude });
    });
    return this.toView(completed);
  }

  private findOpen(userId: string, quizId: string) {
    return this.prisma.attempt.findFirst({ where: { userId, quizId, status: 'IN_PROGRESS' }, include: fullInclude });
  }

  private async loadOwned(attemptId: string, userId: string): Promise<FullAttempt> {
    const attempt = await this.prisma.attempt.findUnique({ where: { id: attemptId }, include: fullInclude });
    // Another user's attempt is indistinguishable from a missing one.
    if (!attempt || attempt.userId !== userId) throw notFound('Attempt');
    return attempt;
  }

  /** In-progress: ungraded questions plus saved selections. Completed: the stored graded result. */
  toView(a: FullAttempt) {
    const questions = sortQuestions(a.quiz.questions);
    const answers = new Map(a.answers.map((x) => [x.questionId, x]));
    const base = { id: a.id, quizId: a.quizId, quizTitle: a.quiz.title, status: a.status, startedAt: a.startedAt };

    if (a.status !== 'COMPLETED') {
      return {
        ...base,
        answeredCount: a.answers.filter((x) => x.selectedOptionId).length,
        totalQuestions: questions.length,
        questions: questions.map((q) => ({ ...toPublicQuestion(q), selectedOptionId: answers.get(q.id)?.selectedOptionId ?? null })),
      };
    }
    return {
      ...base,
      completedAt: a.completedAt,
      score: { correct: a.correctCount, total: a.totalCount, percentage: a.percentage },
      performanceMessage: a.performanceMessage,
      breakdown: questions.map((q) => {
        const answer = answers.get(q.id);
        const correct = q.options.find((o) => o.isCorrect)!;
        return {
          questionId: q.id,
          questionText: q.text,
          options: sortQuestions(q.options).map((o) => ({ id: o.id, text: o.text })),
          selectedOptionId: answer?.selectedOptionId ?? null,
          correctOptionId: correct.id,
          isCorrect: answer?.isCorrect ?? false,
          explanation: q.explanation,
        };
      }),
      notification: a.notification ? toNotificationView(a.notification) : null,
    };
  }
}
