import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.dto';

export class StartAttemptDto {
  @ApiProperty({ example: 'seed-quiz-llm-fundamentals' })
  @IsString()
  @IsNotEmpty()
  quizId: string;
}

export class SaveAnswerDto {
  @ApiProperty({ description: 'Id of the chosen option; must belong to the question' })
  @IsString()
  @IsNotEmpty()
  optionId: string;
}

export class HistoryQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  quizId?: string;

  @IsOptional()
  @IsIn(['IN_PROGRESS', 'COMPLETED'])
  status?: 'IN_PROGRESS' | 'COMPLETED';
}
