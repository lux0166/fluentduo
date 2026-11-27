import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { TeacherSnippetsService } from '../application/teacher-snippets.service';
import {
  feedbackSnippetCreateInput,
  feedbackSnippetDeleteInput,
  feedbackSnippetListOutput,
  feedbackSnippetOutput,
  feedbackSnippetPatchInput,
} from './teacher-dashboard.contract';

@ApiCookieAuth()
@ApiTags('Teacher feedback snippets')
@Controller('teacher/feedback-snippets')
export class TeacherSnippetsController {
  constructor(@Inject(TeacherSnippetsService) private readonly snippets: TeacherSnippetsService) {}

  @Get()
  @ApiOperation({
    description: 'List feedback snippets owned by the authenticated teacher, most recent first.',
  })
  @ApiOutput(feedbackSnippetListOutput)
  list(@Req() req: AuthRequest) {
    return this.snippets.list(actorFrom(req));
  }

  @Post()
  @ApiOperation({
    description: 'Create a feedback snippet owned by the authenticated teacher (max 50).',
  })
  @ApiInput(feedbackSnippetCreateInput)
  @ApiOutput(feedbackSnippetOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.snippets.create(actorFrom(req), parse(feedbackSnippetCreateInput, body));
  }

  @Patch(':id')
  @ApiOperation({
    description: 'Update an owned feedback snippet with optimistic version check.',
  })
  @ApiInput(feedbackSnippetPatchInput)
  @ApiOutput(feedbackSnippetOutput)
  patch(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.snippets.patch(
      actorFrom(req),
      parse(id, rawId),
      parse(feedbackSnippetPatchInput, body),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    description: 'Delete an owned feedback snippet with optimistic version check.',
  })
  @ApiInput(feedbackSnippetDeleteInput)
  @ApiResponse({ status: 204, description: 'Feedback snippet deleted' })
  async remove(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    await this.snippets.remove(
      actorFrom(req),
      parse(id, rawId),
      parse(feedbackSnippetDeleteInput, body).version,
    );
  }
}
