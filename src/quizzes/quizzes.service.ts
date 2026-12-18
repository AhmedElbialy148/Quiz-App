import { Injectable } from '@nestjs/common';
import { notFound, validationFailed } from '../common/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { CreateQuizDto } from './dto/create-quiz.dto';
import { toAdminQuiz, toPublicQuiz } from './quiz.mapper';

const withQuestions = { questions: { include: { options: true } } } as const;

@Injectable()
export class QuizzesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateQuizDto) {
    // D-04: exactly one correct option per question.
    const invalid = dto.questions
      .map((q, i) => ({ i, correct: q.options.filter((o) => o.isCorrect).length }))
      .filter((x) => x.correct !== 1)
      .map((x) => `questions[${x.i}].options must contain exactly one correct option (found ${x.correct})`);
    if (invalid.length > 0) throw validationFailed('Request validation failed', invalid);

    // Nested create runs in one transaction: the quiz is stored completely or not at all.
    const quiz = await this.prisma.quiz.create({
      data: {
        title: dto.title,
        description: dto.description ?? '',
        questions: {
          create: dto.questions.map((q, qi) => ({
            position: qi + 1,
            text: q.text,
            explanation: q.explanation,
            options: { create: q.options.map((o, oi) => ({ position: oi + 1, text: o.text, isCorrect: o.isCorrect })) },
          })),
        },
      },
      include: withQuestions,
    });
    return toAdminQuiz(quiz);
  }

  async list(limit: number, offset: number) {
    const [items, total] = await Promise.all([
      this.prisma.quiz.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
        include: { _count: { select: { questions: true } } },
      }),
      this.prisma.quiz.count(),
    ]);
    return {
      items: items.map((q) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        questionCount: q._count.questions,
        createdAt: q.createdAt,
      })),
      total,
      limit,
      offset,
    };
  }

  async getPublic(id: string) {
    const quiz = await this.prisma.quiz.findUnique({ where: { id }, include: withQuestions });
    if (!quiz) throw notFound('Quiz');
    return toPublicQuiz(quiz);
  }
}
