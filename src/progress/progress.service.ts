import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const round2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

@Injectable()
export class ProgressService {
  constructor(private readonly prisma: PrismaService) {}

  /** The caller's attempts only, newest first; every retake is its own entry (R-09). */
  async history(userId: string, q: { quizId?: string; status?: string; limit: number; offset: number }) {
    const where = { userId, ...(q.quizId ? { quizId: q.quizId } : {}), ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.attempt.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: q.limit,
        skip: q.offset,
        include: { quiz: { select: { title: true } }, notification: { select: { status: true } } },
      }),
      this.prisma.attempt.count({ where }),
    ]);
    return {
      items: rows.map((a) => ({
        id: a.id,
        quizId: a.quizId,
        quizTitle: a.quiz.title,
        status: a.status,
        startedAt: a.startedAt,
        completedAt: a.completedAt,
        score: a.status === 'COMPLETED' ? { correct: a.correctCount, total: a.totalCount, percentage: a.percentage } : null,
        performanceMessage: a.performanceMessage,
        notificationStatus: a.notification?.status ?? null,
      })),
      total,
      limit: q.limit,
      offset: q.offset,
    };
  }

  /** Aggregates over the caller's completed attempts, computed in SQL (R-10). */
  async stats(userId: string) {
    const completed = { userId, status: 'COMPLETED' };
    const [overall, inProgressAttempts, perQuiz] = await Promise.all([
      this.prisma.attempt.aggregate({
        where: completed,
        _count: { _all: true },
        _avg: { percentage: true },
        _max: { percentage: true },
        _sum: { correctCount: true, totalCount: true },
      }),
      this.prisma.attempt.count({ where: { userId, status: 'IN_PROGRESS' } }),
      this.prisma.attempt.groupBy({
        by: ['quizId'],
        where: completed,
        _count: { _all: true },
        _avg: { percentage: true },
        _max: { percentage: true, completedAt: true },
      }),
    ]);
    const titles = new Map(
      (await this.prisma.quiz.findMany({ where: { id: { in: perQuiz.map((p) => p.quizId) } }, select: { id: true, title: true } })).map((q) => [q.id, q.title]),
    );
    return {
      totalAttempts: overall._count._all,
      inProgressAttempts,
      averagePercentage: round2(overall._avg.percentage),
      bestPercentage: overall._max.percentage,
      totalCorrect: overall._sum.correctCount ?? 0,
      totalQuestionsAnswered: overall._sum.totalCount ?? 0,
      byQuiz: perQuiz
        .map((p) => ({
          quizId: p.quizId,
          quizTitle: titles.get(p.quizId) ?? null,
          attempts: p._count._all,
          averagePercentage: round2(p._avg.percentage),
          bestPercentage: p._max.percentage,
          lastCompletedAt: p._max.completedAt,
        }))
        .sort((a, b) => (b.lastCompletedAt?.getTime() ?? 0) - (a.lastCompletedAt?.getTime() ?? 0)),
    };
  }
}
