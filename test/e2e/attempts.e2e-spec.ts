import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { EMAIL_SENDER } from '../../src/notifications/email-sender';
import { MockEmailService } from '../../src/notifications/mock-email.service';
import { API, createTestApp, signUp } from '../support/app';
import { findAnswerKeyLeaks } from '../support/leaks';
import { answerKey, LLM_QUIZ, waitFor } from '../support/quiz-helpers';

describe('Attempts, grading and completion email (R-04..R-08)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let key: Awaited<ReturnType<typeof answerKey>>;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = new PrismaClient();
    key = await answerKey(LLM_QUIZ.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const start = (token: string) => http().post(`${API}/attempts`).set('Authorization', `Bearer ${token}`).send({ quizId: LLM_QUIZ.id });
  const save = (token: string, attemptId: string, questionId: string, optionId: string) =>
    http().put(`${API}/attempts/${attemptId}/answers/${questionId}`).set('Authorization', `Bearer ${token}`).send({ optionId });
  const submit = (token: string, attemptId: string) => http().post(`${API}/attempts/${attemptId}/submit`).set('Authorization', `Bearer ${token}`);

  it('starts an attempt, saves answers, and resumes the same attempt with saved answers (no answer key)', async () => {
    const { token } = await signUp(app);
    const first = await start(token).expect(201);
    expect(first.body.status).toBe('IN_PROGRESS');
    for (const k of key.slice(0, 3)) {
      const saved = await save(token, first.body.id, k.questionId, k.correct).expect(200);
      // Saving a (correct) answer gives no feedback about correctness.
      expect(findAnswerKeyLeaks(saved.body)).toEqual([]);
    }
    const history = await http().get(`${API}/users/me/attempts`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(history.body.items[0]).toMatchObject({ status: 'IN_PROGRESS', score: null });
    expect(findAnswerKeyLeaks(history.body)).toEqual([]);
    const notification = await http().get(`${API}/attempts/${first.body.id}/notification`).set('Authorization', `Bearer ${token}`).expect(404);
    expect(findAnswerKeyLeaks(notification.body)).toEqual([]);

    const resumed = await start(token).expect(200);
    expect(resumed.body.id).toBe(first.body.id);
    expect(resumed.body.answeredCount).toBe(3);
    expect(resumed.body.questions[0].selectedOptionId).toBe(key[0].correct);
    for (const body of [first.body, resumed.body, (await http().get(`${API}/attempts/${first.body.id}`).set('Authorization', `Bearer ${token}`)).body]) {
      expect(findAnswerKeyLeaks(body)).toEqual([]);
    }
  });

  it('replaces an earlier answer when the same question is saved again', async () => {
    const { token } = await signUp(app);
    const a = (await start(token).expect(201)).body;
    await save(token, a.id, key[0].questionId, key[0].wrong).expect(200);
    await save(token, a.id, key[0].questionId, key[0].correct).expect(200);
    expect(await prisma.attemptAnswer.count({ where: { attemptId: a.id } })).toBe(1);
  });

  it('refuses invalid answers, unknown quizzes and other users without changing anything', async () => {
    const { token } = await signUp(app);
    const other = await signUp(app);
    const a = (await start(token).expect(201)).body;

    const invalid = await save(token, a.id, key[0].questionId, key[1].correct).expect(422);
    expect(invalid.body.code).toBe('INVALID_ANSWER');
    expect(await prisma.attemptAnswer.count({ where: { attemptId: a.id } })).toBe(0);

    await http().post(`${API}/attempts`).set('Authorization', `Bearer ${token}`).send({ quizId: 'nope' }).expect(404);

    const foreign = await http().get(`${API}/attempts/${a.id}`).set('Authorization', `Bearer ${other.token}`).expect(404);
    const unknown = await http().get(`${API}/attempts/does-not-exist`).set('Authorization', `Bearer ${other.token}`).expect(404);
    expect(foreign.body.message).toBe(unknown.body.message);
    await save(other.token, a.id, key[0].questionId, key[0].correct).expect(404);
    await submit(other.token, a.id).expect(404);
    expect((await prisma.attempt.findUnique({ where: { id: a.id } }))!.status).toBe('IN_PROGRESS');
  });

  it('grades 4/5 as 80% with explanations, then refuses a second submit and later saves with 409', async () => {
    const { token } = await signUp(app, 'Grace');
    const a = (await start(token).expect(201)).body;
    for (const [i, k] of key.entries()) await save(token, a.id, k.questionId, i < 4 ? k.correct : k.wrong).expect(200);

    const res = await submit(token, a.id).expect(200);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.score).toEqual({ correct: 4, total: 5, percentage: 80 });
    expect(res.body.performanceMessage).toMatch(/^Excellent work!/);
    expect(res.body.breakdown).toHaveLength(5);
    expect(res.body.breakdown[4]).toMatchObject({ isCorrect: false, selectedOptionId: key[4].wrong, correctOptionId: key[4].correct });
    expect(res.body.breakdown.every((b: { explanation: string }) => b.explanation.length > 0)).toBe(true);

    const again = await submit(token, a.id).expect(409);
    expect(again.body.code).toBe('ATTEMPT_ALREADY_COMPLETED');
    expect(again.body.details.resultUrl).toBe(`/api/v1/attempts/${a.id}`);
    await save(token, a.id, key[4].questionId, key[4].correct).expect(409);

    const stored = await http().get(`${API}/attempts/${a.id}`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(stored.body.score).toEqual(res.body.score);
  });

  it('counts unanswered questions as wrong', async () => {
    const { token } = await signUp(app);
    const a = (await start(token).expect(201)).body;
    await save(token, a.id, key[0].questionId, key[0].correct).expect(200);
    const res = await submit(token, a.id).expect(200);
    expect(res.body.score).toEqual({ correct: 1, total: 5, percentage: 20 });
    expect(res.body.breakdown[1]).toMatchObject({ selectedOptionId: null, isCorrect: false });
  });

  it('grades exactly once under concurrent submits', async () => {
    for (let i = 0; i < 10; i++) {
      const { token } = await signUp(app);
      const a = (await start(token).expect(201)).body;
      const results = await Promise.all([submit(token, a.id), submit(token, a.id), submit(token, a.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      expect(await prisma.notification.count({ where: { attemptId: a.id } })).toBe(1);
    }
  });

  it('creates one open attempt under concurrent starts', async () => {
    const { token, userId } = await signUp(app);
    const results = await Promise.all([start(token), start(token), start(token)]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await prisma.attempt.count({ where: { userId, status: 'IN_PROGRESS' } })).toBe(1);
  });

  it('sends the completion email asynchronously and tracks it as SENT', async () => {
    const { token } = await signUp(app, 'Ada');
    const a = (await start(token).expect(201)).body;
    await submit(token, a.id).expect(200);
    const status = await waitFor(
      async () => (await http().get(`${API}/attempts/${a.id}/notification`).set('Authorization', `Bearer ${token}`)).body,
      (b) => b.status === 'SENT',
    );
    expect(status).toMatchObject({ status: 'SENT', attempts: 1 });
    const mock = app.get<MockEmailService>(EMAIL_SENDER);
    const mail = mock.sent.find((m) => m.text.includes('Ada'))!;
    expect(mail.subject).toContain(LLM_QUIZ.title);
    expect(mail.text).toMatch(/Score: 0\/5 \(0%\)/);
  });
});

describe('Submission when the email service always fails (R-08)', () => {
  let app: INestApplication;
  const failing = { send: jest.fn().mockRejectedValue(new Error('provider down')) };

  beforeAll(async () => {
    app = await createTestApp((b) => b.overrideProvider(EMAIL_SENDER).useValue(failing));
  });
  afterAll(() => app.close());

  it('still returns the graded result and ends the notification as FAILED after retries', async () => {
    const http = () => request(app.getHttpServer());
    const { token } = await signUp(app);
    const a = (await http().post(`${API}/attempts`).set('Authorization', `Bearer ${token}`).send({ quizId: LLM_QUIZ.id }).expect(201)).body;
    const res = await http().post(`${API}/attempts/${a.id}/submit`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(res.body.status).toBe('COMPLETED');

    const status = await waitFor(
      async () => (await http().get(`${API}/attempts/${a.id}/notification`).set('Authorization', `Bearer ${token}`)).body,
      (b) => b.status === 'FAILED',
      10000,
    );
    expect(status).toMatchObject({ status: 'FAILED', attempts: 5, lastError: 'provider down' });
    const stored = await http().get(`${API}/attempts/${a.id}`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(stored.body.status).toBe('COMPLETED');
  });
});
