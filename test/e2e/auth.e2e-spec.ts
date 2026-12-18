import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { API, createTestApp, signUp } from '../support/app';

describe('Auth (R-01)', () => {
  let app: INestApplication;
  beforeAll(async () => (app = await createTestApp()));
  afterAll(() => app.close());

  it('signs up (email lowercased, no password hash), signs in and reads /users/me', async () => {
    const email = `Ada${Date.now()}@Example.com`;
    const up = await request(app.getHttpServer()).post(`${API}/auth/signup`).send({ name: 'Ada', email, password: 'Password123!' }).expect(201);
    expect(up.body.user).toMatchObject({ name: 'Ada', email: email.toLowerCase(), role: 'USER' });
    expect(JSON.stringify(up.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(up.body.accessToken).toBeDefined();

    const inRes = await request(app.getHttpServer()).post(`${API}/auth/signin`).send({ email, password: 'Password123!' }).expect(200);
    const me = await request(app.getHttpServer()).get(`${API}/users/me`).set('Authorization', `Bearer ${inRes.body.accessToken}`).expect(200);
    expect(me.body.email).toBe(email.toLowerCase());
    expect(me.body.passwordHash).toBeUndefined();
  });

  it('rejects a duplicate email in another case with 409 EMAIL_TAKEN', async () => {
    const { email } = await signUp(app);
    const res = await request(app.getHttpServer()).post(`${API}/auth/signup`).send({ name: 'X', email: email.toUpperCase(), password: 'Password123!' }).expect(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
    expect(res.body.requestId).toBeDefined();
  });

  it('returns identical 401 bodies for a wrong password and an unknown email', async () => {
    const { email } = await signUp(app);
    const wrong = await request(app.getHttpServer()).post(`${API}/auth/signin`).send({ email, password: 'nope-nope' }).expect(401);
    const unknown = await request(app.getHttpServer()).post(`${API}/auth/signin`).send({ email: `x${email}`, password: 'nope-nope' }).expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect({ ...wrong.body, requestId: 0, timestamp: 0 }).toEqual({ ...unknown.body, requestId: 0, timestamp: 0 });
  });

  it('rejects a client-supplied role and short passwords with 400', async () => {
    const res = await request(app.getHttpServer()).post(`${API}/auth/signup`).send({ name: 'Eve', email: `eve${Date.now()}@x.com`, password: 'Password123!', role: 'ADMIN' }).expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    await request(app.getHttpServer()).post(`${API}/auth/signup`).send({ name: 'Eve', email: `eve2${Date.now()}@x.com`, password: 'short' }).expect(400);
  });

  it('requires a valid token on protected routes', async () => {
    await request(app.getHttpServer()).get(`${API}/users/me`).expect(401);
    const res = await request(app.getHttpServer()).get(`${API}/quizzes`).set('Authorization', 'Bearer not.a.token').expect(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('reports health without a token', async () => {
    const res = await request(app.getHttpServer()).get(`${API}/health`).expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });
});
