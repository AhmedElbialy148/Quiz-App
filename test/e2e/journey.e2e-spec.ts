import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { SEED_QUIZZES } from '../../src/seed/seed-data';
import { DEMO_LEARNER } from '../../src/seed/seed';
import { API, createTestApp, signIn, signUp } from '../support/app';
import { findAnswerKeyLeaks } from '../support/leaks';
import { answerKey, LLM_QUIZ, waitFor } from '../support/quiz-helpers';

/** PH-01 exit scenario: the brief's illustrative flow end to end, plus history, retake and stats. */
describe('Learner journey (R-03..R-10)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => (app = await createTestApp()));
  afterAll(() => app.close());

  it('lists, attempts, resumes, submits, gets emailed, retakes and sees history and stats', async () => {
    const { token } = await signUp(app, 'Journey User');
    const auth = { Authorization: `Bearer ${token}` };
    const key = await answerKey(LLM_QUIZ.id);

    const list = await http().get(`${API}/quizzes`).set(auth).expect(200);
    expect(list.body.items.map((q: { id: string }) => q.id)).toEqual(expect.arrayContaining(SEED_QUIZZES.map((q) => q.id)));
    expect(findAnswerKeyLeaks(list.body)).toEqual([]);

    // Attempt 1: save 3 answers, "log out", resume, finish with 3/5 = 60%.
    const a1 = (await http().post(`${API}/attempts`).set(auth).send({ quizId: LLM_QUIZ.id }).expect(201)).body;
    for (const k of key.slice(0, 3)) await http().put(`${API}/attempts/${a1.id}/answers/${k.questionId}`).set(auth).send({ optionId: k.correct }).expect(200);
    const resumed = await http().post(`${API}/attempts`).set(auth).send({ quizId: LLM_QUIZ.id }).expect(200);
    expect(resumed.body).toMatchObject({ id: a1.id, answeredCount: 3 });
    for (const k of key.slice(3)) await http().put(`${API}/attempts/${a1.id}/answers/${k.questionId}`).set(auth).send({ optionId: k.wrong }).expect(200);
    const r1 = await http().post(`${API}/attempts/${a1.id}/submit`).set(auth).expect(200);
    expect(r1.body.score).toEqual({ correct: 3, total: 5, percentage: 60 });
    await waitFor(async () => (await http().get(`${API}/attempts/${a1.id}/notification`).set(auth)).body.status, (s) => s === 'SENT');

    // Retake: a new attempt; the first one is preserved.
    const a2 = (await http().post(`${API}/attempts`).set(auth).send({ quizId: LLM_QUIZ.id }).expect(201)).body;
    expect(a2.id).not.toBe(a1.id);
    for (const k of key) await http().put(`${API}/attempts/${a2.id}/answers/${k.questionId}`).set(auth).send({ optionId: k.correct }).expect(200);
    const r2 = await http().post(`${API}/attempts/${a2.id}/submit`).set(auth).expect(200);
    expect(r2.body).toMatchObject({ score: { correct: 5, total: 5, percentage: 100 }, performanceMessage: expect.stringMatching(/^Perfect score!/) });

    // A third attempt on the other quiz, left in progress.
    await http().post(`${API}/attempts`).set(auth).send({ quizId: SEED_QUIZZES[1].id }).expect(201);

    const history = await http().get(`${API}/users/me/attempts`).set(auth).expect(200);
    expect(history.body.total).toBe(3);
    expect(history.body.items[1]).toMatchObject({ id: a2.id, status: 'COMPLETED', score: { percentage: 100 } });
    expect(history.body.items[2]).toMatchObject({ id: a1.id, status: 'COMPLETED', score: { percentage: 60 } });
    const filtered = await http().get(`${API}/users/me/attempts?status=COMPLETED&quizId=${LLM_QUIZ.id}`).set(auth).expect(200);
    expect(filtered.body.total).toBe(2);

    const old = await http().get(`${API}/attempts/${a1.id}`).set(auth).expect(200);
    expect(old.body.score).toEqual(r1.body.score);
    expect(old.body.breakdown).toEqual(r1.body.breakdown);

    const stats = await http().get(`${API}/users/me/stats`).set(auth).expect(200);
    expect(stats.body).toMatchObject({
      totalAttempts: 2,
      inProgressAttempts: 1,
      averagePercentage: 80,
      bestPercentage: 100,
      totalCorrect: 8,
      totalQuestionsAnswered: 10,
    });
    expect(stats.body.byQuiz).toEqual([expect.objectContaining({ quizId: LLM_QUIZ.id, attempts: 2, averagePercentage: 80, bestPercentage: 100 })]);
  });

  it('keeps history and stats private and returns zeros for a new user', async () => {
    const fresh = await signUp(app);
    const auth = { Authorization: `Bearer ${fresh.token}` };
    const history = await http().get(`${API}/users/me/attempts`).set(auth).expect(200);
    expect(history.body).toMatchObject({ items: [], total: 0 });
    const stats = await http().get(`${API}/users/me/stats`).set(auth).expect(200);
    expect(stats.body).toMatchObject({ totalAttempts: 0, inProgressAttempts: 0, averagePercentage: null, bestPercentage: null, byQuiz: [] });
    await http().get(`${API}/users/me/attempts?limit=500`).set(auth).expect(400);
    await http().get(`${API}/users/me/stats`).expect(401);
  });

  it('lets the seeded demo learner sign in', async () => {
    await signIn(app, DEMO_LEARNER.email, DEMO_LEARNER.password);
  });
});
