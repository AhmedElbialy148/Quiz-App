import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AttemptsController } from './attempts.controller';
import { AttemptsService } from './attempts.service';

@Module({ imports: [NotificationsModule], controllers: [AttemptsController], providers: [AttemptsService], exports: [AttemptsService] })
export class AttemptsModule {}
