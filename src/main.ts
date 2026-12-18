import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadEnvFile, validateConfig } from './config/env.validation';

async function bootstrap(): Promise<void> {
  loadEnvFile();
  const config = validateConfig(process.env); // fail fast, naming the bad variable
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(config.port);
  Logger.log(`Quiz API on http://localhost:${config.port}/api/v1 — docs at /docs`, 'Bootstrap');
}

bootstrap().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
