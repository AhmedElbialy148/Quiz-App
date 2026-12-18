import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

export const API = '/api/v1';

/** The only way tests build the app: same global prefix, pipes and filters as production. */
export async function createTestApp(customize?: (b: TestingModuleBuilder) => TestingModuleBuilder): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

let counter = 0;
export async function signUp(app: INestApplication, name = 'Test User'): Promise<{ token: string; userId: string; email: string }> {
  const email = `user${Date.now()}-${counter++}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const res = await request(app.getHttpServer()).post(`${API}/auth/signup`).send({ name, email, password: 'Password123!' }).expect(201);
  return { token: res.body.accessToken, userId: res.body.user.id, email };
}

export async function signIn(app: INestApplication, email: string, password: string): Promise<string> {
  const res = await request(app.getHttpServer()).post(`${API}/auth/signin`).send({ email, password }).expect(200);
  return res.body.accessToken;
}

export const adminToken = (app: INestApplication) => signIn(app, 'admin@quiz.local', 'Admin123!');
