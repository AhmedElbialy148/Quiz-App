import { Body, Controller, Get, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { AttemptsService } from './attempts.service';
import { SaveAnswerDto, StartAttemptDto } from './dto/attempt.dto';

@ApiTags('attempts')
@ApiBearerAuth()
@Controller('attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  /** 201 for a new attempt, 200 when resuming the open one (D-07). */
  @Post()
  async start(@Body() dto: StartAttemptDto, @CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    const { created, view } = await this.attempts.startOrResume(user.id, dto.quizId);
    res.status(created ? 201 : 200);
    return view;
  }

  @Get(':attemptId')
  get(@Param('attemptId') attemptId: string, @CurrentUser() user: AuthUser) {
    return this.attempts.get(attemptId, user.id);
  }

  @Put(':attemptId/answers/:questionId')
  saveAnswer(
    @Param('attemptId') attemptId: string,
    @Param('questionId') questionId: string,
    @Body() dto: SaveAnswerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attempts.saveAnswer(attemptId, user.id, questionId, dto.optionId);
  }

  @Post(':attemptId/submit')
  @HttpCode(200)
  submit(@Param('attemptId') attemptId: string, @CurrentUser() user: AuthUser) {
    return this.attempts.submit(attemptId, user.id);
  }
}
