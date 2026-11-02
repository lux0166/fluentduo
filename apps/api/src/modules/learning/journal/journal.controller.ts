import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { JournalService } from './journal.service';
import {
  agendaInput,
  agendaOutput,
  followUpCancellationInput,
  followUpCompletionInput,
  followUpInput,
  followUpOutput,
  journalOutput,
  journalRevisionQuery,
  journalRevisionsOutput,
  journalSourcePage,
  preparationInput,
  preparationOutput,
  sourceQuery,
} from './journal.contract';

@ApiTags('Lesson journals')
@ApiCookieAuth()
@Controller('lessons/:id')
export class JournalController {
  constructor(@Inject(JournalService) private readonly service: JournalService) {}
  @Get('journal')
  @ApiOutput(journalOutput)
  get(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.get(actorFrom(r), parse(id, raw));
  }
  @Get('journal-revisions')
  @ApiQueryInput(journalRevisionQuery)
  @ApiOutput(journalRevisionsOutput)
  revisions(@Req() r: AuthRequest, @Param('id') raw: string, @Query() q: unknown) {
    return this.service.revisions(actorFrom(r), parse(id, raw), parse(journalRevisionQuery, q));
  }
  @Get('agenda-sources')
  @ApiQueryInput(sourceQuery)
  @ApiOutput(journalSourcePage)
  sources(@Req() r: AuthRequest, @Param('id') raw: string, @Query() q: unknown) {
    return this.service.candidates(actorFrom(r), parse(id, raw), parse(sourceQuery, q));
  }
  @Put('preparation')
  @ApiInput(preparationInput)
  @ApiOutput(preparationOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async prepare(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.prepare(actorFrom(r), parse(id, raw), parse(preparationInput, body), key)
    ).body;
  }
  @Put('agenda')
  @ApiInput(agendaInput)
  @ApiOutput(agendaOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async agenda(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (await this.service.agenda(actorFrom(r), parse(id, raw), parse(agendaInput, body), key))
      .body;
  }
  @Post('follow-up-actions')
  @ApiInput(followUpInput)
  @ApiOutput(followUpOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async action(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.createAction(actorFrom(r), parse(id, raw), parse(followUpInput, body), key)
    ).body;
  }
  @Post('follow-up-actions/:actionId/completions')
  @HttpCode(200)
  @ApiInput(followUpCompletionInput)
  @ApiOutput(followUpOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async complete(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Param('actionId') rawAction: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.completeAction(
        actorFrom(r),
        parse(id, raw),
        parse(id, rawAction),
        parse(followUpCompletionInput, body),
        key,
      )
    ).body;
  }
  @Post('follow-up-actions/:actionId/cancellations')
  @HttpCode(200)
  @ApiInput(followUpCancellationInput)
  @ApiOutput(followUpOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async cancel(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Param('actionId') rawAction: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.cancelAction(
        actorFrom(r),
        parse(id, raw),
        parse(id, rawAction),
        parse(followUpCancellationInput, body),
        key,
      )
    ).body;
  }
}
