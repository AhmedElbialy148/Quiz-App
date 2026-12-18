import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HistoryQueryDto } from '../attempts/dto/attempt.dto';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { ProgressService } from './progress.service';

@ApiTags('progress')
@ApiBearerAuth()
@Controller('users/me')
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('attempts')
  history(@CurrentUser() user: AuthUser, @Query() query: HistoryQueryDto) {
    return this.progress.history(user.id, query);
  }

  @Get('stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.progress.stats(user.id);
  }
}
