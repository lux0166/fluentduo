import { Controller, Get, Inject, Param, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { TeachingContextService } from '../application/teaching-context.service';
import { teachingContextOutput } from './teaching-context.contract';

@ApiTags('Teaching context')
@ApiCookieAuth()
@Controller('enrollments/:id/teaching-context')
export class TeachingContextController {
  constructor(@Inject(TeachingContextService) private readonly context: TeachingContextService) {}
  @Get()
  @ApiOutput(teachingContextOutput)
  get(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.context.get(actorFrom(req), parse(id, enrollmentId));
  }
}
