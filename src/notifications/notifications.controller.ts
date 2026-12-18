import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { NotificationsService } from './notifications.service';

@ApiTags('attempts')
@ApiBearerAuth()
@Controller('attempts')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Completion email status for one of the caller's attempts (R-08). */
  @Get(':attemptId/notification')
  get(@Param('attemptId') attemptId: string, @CurrentUser() user: AuthUser) {
    return this.notifications.getForAttempt(attemptId, user.id);
  }
}
