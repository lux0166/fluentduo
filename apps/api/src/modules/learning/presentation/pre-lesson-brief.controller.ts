import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PreLessonBriefService } from '../application/pre-lesson-brief.service';
import {
  generatePreLessonBriefInput,
  preLessonBriefOutputSchema,
} from './pre-lesson-brief.contract';

@ApiTags('Learning pre-lesson brief')
@ApiCookieAuth()
@Controller('lessons/:id/pre-lesson-brief')
export class PreLessonBriefController {
  constructor(@Inject(PreLessonBriefService) private readonly preBriefs: PreLessonBriefService) {}

  @Get()
  @ApiOutput(preLessonBriefOutputSchema)
  get(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.preBriefs.getPreLessonBrief(actorFrom(req), parse(id, rawId));
  }

  @Post('generate')
  @ApiInput(generatePreLessonBriefInput)
  @ApiOutput(preLessonBriefOutputSchema)
  generate(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.preBriefs.generatePreLessonBrief(
      actorFrom(req),
      parse(id, rawId),
      parse(generatePreLessonBriefInput, body ?? {}),
    );
  }
}
