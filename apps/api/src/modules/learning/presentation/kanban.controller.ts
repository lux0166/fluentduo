import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import { KanbanService } from '../application/kanban.service';
import {
  createKanbanCardInput,
  createKanbanSubtaskInput,
  kanbanBoardOutput,
  kanbanBoardQuery,
  kanbanCardOutput,
  kanbanCardVersionOptionalInput,
  kanbanSubtaskOutput,
  moveKanbanCardInput,
  moveKanbanCardOutput,
  updateKanbanCardInput,
  updateKanbanSubtaskInput,
} from './kanban.contract';

@ApiTags('Learning Kanban')
@ApiCookieAuth()
@Controller()
export class KanbanController {
  constructor(@Inject(KanbanService) private readonly kanban: KanbanService) {}

  @Get('enrollments/:id/kanban')
  @ApiQueryInput(kanbanBoardQuery)
  @ApiOutput(kanbanBoardOutput)
  getBoard(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Query() query: unknown) {
    const parsedQuery = parse(kanbanBoardQuery, query);
    return this.kanban.getBoard(
      actorFrom(req),
      parse(id, enrollmentId),
      parsedQuery.include_archived ?? false,
    );
  }

  @Post('enrollments/:id/kanban/cards')
  @ApiInput(createKanbanCardInput)
  @ApiOutput(kanbanCardOutput, 201)
  @Idempotent()
  async createCard(
    @Req() req: AuthRequest,
    @Param('id') enrollmentId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.kanban.createCard(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(createKanbanCardInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post('enrollments/:id/kanban/sync-ai')
  @HttpCode(200)
  @ApiOutput(kanbanBoardOutput)
  syncAi(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.kanban.syncAi(actorFrom(req), parse(id, enrollmentId));
  }

  @Patch('kanban/cards/:cardId')
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(updateKanbanCardInput)
  @ApiOutput(kanbanCardOutput)
  updateCard(@Req() req: AuthRequest, @Param('cardId') cardId: string, @Body() body: unknown) {
    return this.kanban.updateCard(
      actorFrom(req),
      parse(id, cardId),
      parse(updateKanbanCardInput, body),
    );
  }

  @Post('kanban/cards/:cardId/move')
  @HttpCode(200)
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(moveKanbanCardInput)
  @ApiOutput(moveKanbanCardOutput)
  moveCard(@Req() req: AuthRequest, @Param('cardId') cardId: string, @Body() body: unknown) {
    return this.kanban.moveCard(
      actorFrom(req),
      parse(id, cardId),
      parse(moveKanbanCardInput, body),
    );
  }

  @Post('kanban/cards/:cardId/archive')
  @HttpCode(200)
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(kanbanCardVersionOptionalInput)
  @ApiOutput(kanbanCardOutput)
  archiveCard(@Req() req: AuthRequest, @Param('cardId') cardId: string, @Body() body: unknown) {
    const parsed = parse(kanbanCardVersionOptionalInput, body ?? {});
    return this.kanban.archiveCard(actorFrom(req), parse(id, cardId), parsed.version);
  }

  @Post('kanban/cards/:cardId/restore')
  @HttpCode(200)
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(kanbanCardVersionOptionalInput)
  @ApiOutput(kanbanCardOutput)
  restoreCard(@Req() req: AuthRequest, @Param('cardId') cardId: string, @Body() body: unknown) {
    const parsed = parse(kanbanCardVersionOptionalInput, body ?? {});
    return this.kanban.restoreCard(actorFrom(req), parse(id, cardId), parsed.version);
  }

  @Delete('kanban/cards/:cardId')
  @HttpCode(204)
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiNoContentResponse({ description: 'Deleted' })
  deleteCard(@Req() req: AuthRequest, @Param('cardId') cardId: string) {
    return this.kanban.deleteCard(actorFrom(req), parse(id, cardId));
  }

  @Post('kanban/cards/:cardId/subtasks')
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(createKanbanSubtaskInput)
  @ApiOutput(kanbanSubtaskOutput, 201)
  createSubtask(@Req() req: AuthRequest, @Param('cardId') cardId: string, @Body() body: unknown) {
    return this.kanban.createSubtask(
      actorFrom(req),
      parse(id, cardId),
      parse(createKanbanSubtaskInput, body),
    );
  }

  @Patch('kanban/cards/:cardId/subtasks/:subtaskId')
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'subtaskId', schema: { type: 'string', format: 'uuid' } })
  @ApiInput(updateKanbanSubtaskInput)
  @ApiOutput(kanbanSubtaskOutput)
  updateSubtask(
    @Req() req: AuthRequest,
    @Param('cardId') cardId: string,
    @Param('subtaskId') subtaskId: string,
    @Body() body: unknown,
  ) {
    return this.kanban.updateSubtask(
      actorFrom(req),
      parse(id, cardId),
      parse(id, subtaskId),
      parse(updateKanbanSubtaskInput, body),
    );
  }

  @Delete('kanban/cards/:cardId/subtasks/:subtaskId')
  @HttpCode(204)
  @ApiParam({ name: 'cardId', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'subtaskId', schema: { type: 'string', format: 'uuid' } })
  @ApiNoContentResponse({ description: 'Deleted' })
  deleteSubtask(
    @Req() req: AuthRequest,
    @Param('cardId') cardId: string,
    @Param('subtaskId') subtaskId: string,
  ) {
    return this.kanban.deleteSubtask(actorFrom(req), parse(id, cardId), parse(id, subtaskId));
  }
}
