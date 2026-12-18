import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/roles.decorator';
import { PaginationQueryDto } from '../common/pagination.dto';
import { CreateQuizDto } from './dto/create-quiz.dto';
import { QuizzesService } from './quizzes.service';

@ApiTags('quizzes')
@ApiBearerAuth()
@Controller('quizzes')
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  @Get()
  list(@Query() query: PaginationQueryDto) {
    return this.quizzes.list(query.limit, query.offset);
  }

  /** Questions and options only: never correct flags or explanations (R-07). */
  @Get(':quizId')
  get(@Param('quizId') quizId: string) {
    return this.quizzes.getPublic(quizId);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body() dto: CreateQuizDto) {
    return this.quizzes.create(dto);
  }
}
