import { Module } from '@nestjs/common';
import { EMAIL_SENDER } from './email-sender';
import { MockEmailService } from './mock-email.service';
import { NotificationDispatcher } from './notification-dispatcher';
import { NOTIFICATION_STORE, PrismaNotificationStore } from './notification-store';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationDispatcher,
    { provide: EMAIL_SENDER, useClass: MockEmailService },
    { provide: NOTIFICATION_STORE, useClass: PrismaNotificationStore },
  ],
  exports: [NotificationsService, NotificationDispatcher, EMAIL_SENDER],
})
export class NotificationsModule {}
