import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, validateConfig } from './env.validation';

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => validateConfig(process.env) }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
