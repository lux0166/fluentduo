import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { progressOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { ProgressService } from '../application/progress.service';
import { progressQuery } from './learning-input';

@ApiTags('Progress')
@ApiCookieAuth()
@Controller('enrollments/:id/progress')
export class ProgressController {
  constructor(@Inject(ProgressService) private readonly progress: ProgressService) {}
  @ApiQueryInput(progressQuery)
  @ApiOutput(progressOutput)
  @Get()
  get(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Query() query: unknown) {
    return this.progress.get(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(progressQuery, query).rubric_version,
    );
  }
}
