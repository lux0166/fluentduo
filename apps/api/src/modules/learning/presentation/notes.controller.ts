import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { noteOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { LessonNotesService } from '../application/lesson-notes.service';
import { noteInput } from './learning-input';

@ApiTags('Learning notes')
@ApiCookieAuth()
@Controller('lessons/:id/notes')
export class NotesController {
  constructor(@Inject(LessonNotesService) private readonly notes: LessonNotesService) {}
  @ApiOutput(noteOutput)
  @Get()
  get(@Req() req: AuthRequest, @Param('id') lessonId: string) {
    return this.notes.get(actorFrom(req), parse(id, lessonId));
  }
  @Put()
  @ApiInput(noteInput)
  @ApiOutput(noteOutput)
  put(@Req() req: AuthRequest, @Param('id') lessonId: string, @Body() body: unknown) {
    return this.notes.put(actorFrom(req), parse(id, lessonId), parse(noteInput, body));
  }
}
