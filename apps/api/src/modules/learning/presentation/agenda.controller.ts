import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { agendaOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { LessonAgendaService } from '../application/lesson-agenda.service';
import { agendaInput } from './learning-input';

@ApiTags('Learning agendas')
@ApiCookieAuth()
@Controller('lessons/:id/agenda')
export class AgendaController {
  constructor(@Inject(LessonAgendaService) private readonly agendas: LessonAgendaService) {}

  @ApiOutput(agendaOutput)
  @Get()
  get(@Req() req: AuthRequest, @Param('id') lessonId: string) {
    return this.agendas.get(actorFrom(req), parse(id, lessonId));
  }

  @Put()
  @ApiInput(agendaInput)
  @ApiOutput(agendaOutput)
  put(@Req() req: AuthRequest, @Param('id') lessonId: string, @Body() body: unknown) {
    return this.agendas.put(actorFrom(req), parse(id, lessonId), parse(agendaInput, body));
  }
}
