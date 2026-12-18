import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { seedDatabase } from '../../src/seed/seed';
import { SEED_QUIZZES } from '../../src/seed/seed-data';
import { adminToken, API, createTestApp, signUp } from '../support/app';
import { findAnswerKeyLeaks } from '../support/leaks';

const quizBody = (overrides: Record<string, unknown> = {}) => ({
  title: `Test quiz ${Date.now()}`,
  description: 'test',
  questions: [
    { text: 'Q1?', explanation: 'secret explanation one', options: [{ text: 'a', isCorrect: true }, { text: 'b', isCorrect: false }] },
    { text: 'Q2?', explanation: 'secret explanation two', options: [{ text: 'c', isCorrect: false }, { text: 'd', isCorrect: true }] },
  ],
  ...overrides,
});

describe('Quizzes (R-02, R-03, R-07, R-11)', () => {
  let app: INestApplication;
  let admin: string;
  let user: string;
  beforeAll(async () => {
    app = await createTestApp();
    admin = await adminToken(app);
    user = (await signUp(app)).token;
  });
  afterAll(() => app.close());

  it('lets an admin create a quiz that then appears in the list', async () => {
    const res = await request(app.getHttpServer()).post(`${API}/quizzes`).set('Authorization', `Bearer ${admin}`).send(quizBody()).expect(201);
    expect(res.body.questions[0].options[0].isCorrect).toBe(true);
    const list = await request(app.getHttpServer()).get(`${API}/quizzes?limit=50`).set('Authorization', `Bearer ${user}`).expect(200);
    expect(list.body.items.map((q: { id: string }) => q.id)).toContain(res.body.id);
  });

  it('refuses non-admins (403) and invalid answer keys (400) without storing anything', async () => {
    const before = (await request(app.getHttpServer()).get(`${API}/quizzes`).set('Authorization', `Bearer ${user}`)).body.total;
    const forbidden = await request(app.getHttpServer()).post(`${API}/quizzes`).set('Authorization', `Bearer ${user}`).send(quizBody()).expect(403);
    expect(forbidden.body.code).toBe('FORBIDDEN');
    const twoCorrect = quizBody({
      questions: [{ text: 'Q?', explanation: 'e', options: [{ text: 'a', isCorrect: true }, { text: 'b', isCorrect: true }] }],
    });
    const bad = await request(app.getHttpServer()).post(`${API}/quizzes`).set('Authorization', `Bearer ${admin}`).send(twoCorrect).expect(400);
    expect(bad.body.details[0]).toMatch(/questions\[0\]\.options/);
    const after = (await request(app.getHttpServer()).get(`${API}/quizzes`).set('Authorization', `Bearer ${user}`)).body.total;
    expect(after).toBe(before);
  });

  it('never exposes the answer key in list or detail', async () => {
    const created = await request(app.getHttpServer()).post(`${API}/quizzes`).set('Authorization', `Bearer ${admin}`).send(quizBody()).expect(201);
    const list = await request(app.getHttpServer()).get(`${API}/quizzes`).set('Authorization', `Bearer ${user}`).expect(200);
    expect(findAnswerKeyLeaks(list.body)).toEqual([]);
    for (const id of [created.body.id, ...SEED_QUIZZES.map((q) => q.id)]) {
      const detail = await request(app.getHttpServer()).get(`${API}/quizzes/${id}`).set('Authorization', `Bearer ${user}`).expect(200);
      expect(detail.body.questions.length).toBeGreaterThan(0);
      expect(findAnswerKeyLeaks(detail.body, ['secret explanation one', 'secret explanation two'])).toEqual([]);
    }
    await request(app.getHttpServer()).get(`${API}/quizzes/does-not-exist`).set('Authorization', `Bearer ${user}`).expect(404);
  });

  it('seed is idempotent and preloads 2 quizzes with 5+ questions, one correct option each', async () => {
    const prisma = new PrismaClient();
    try {
      await seedDatabase(prisma, process.env);
      await seedDatabase(prisma, process.env);
      const seeded = await prisma.quiz.findMany({
        where: { id: { in: SEED_QUIZZES.map((q) => q.id) } },
        include: { questions: { include: { options: true } } },
      });
      expect(seeded).toHaveLength(2);
      for (const quiz of seeded) {
        expect(quiz.questions.length).toBeGreaterThanOrEqual(5);
        for (const q of quiz.questions) {
          expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
          expect(q.explanation.length).toBeGreaterThan(0);
        }
      }
      await expect(seedDatabase(prisma, { ...process.env, ADMIN_EMAIL: '' })).rejects.toThrow(/ADMIN_EMAIL/);
    } finally {
      await prisma.$disconnect();
    }
  });
});
