import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import {
  pageOf,
  supportTicketDetailOutput,
  supportTicketMessageOutput,
  supportTicketSummaryOutput,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  createSupportTicketInput,
  createSupportTicketMessageInput,
  patchSupportTicketInput,
  supportTicketQuery,
} from './messaging.dto';
import { TicketsService } from './tickets.service';

const ticketIdParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('SupportTickets')
@ApiCookieAuth()
@Controller('support-tickets')
export class TicketsController {
  constructor(@Inject(TicketsService) private readonly tickets: TicketsService) {}

  @Post()
  @Idempotent()
  @ApiInput(createSupportTicketInput)
  @ApiOutput(supportTicketDetailOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.tickets.create(
      actorFrom(req),
      parse(createSupportTicketInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Get()
  @ApiQueryInput(supportTicketQuery)
  @ApiOutput(pageOf(supportTicketSummaryOutput))
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.tickets.list(actorFrom(req), parse(supportTicketQuery, query));
  }

  @Get(':id')
  @ApiParam(ticketIdParam)
  @ApiOutput(supportTicketDetailOutput)
  detail(@Req() req: AuthRequest, @Param('id') ticketId: string) {
    return this.tickets.detail(actorFrom(req), parse(id, ticketId));
  }

  @Post(':id/messages')
  @ApiParam(ticketIdParam)
  @ApiInput(createSupportTicketMessageInput)
  @ApiOutput(supportTicketMessageOutput, 201)
  addMessage(@Req() req: AuthRequest, @Param('id') ticketId: string, @Body() body: unknown) {
    return this.tickets.addMessage(
      actorFrom(req),
      parse(id, ticketId),
      parse(createSupportTicketMessageInput, body),
    );
  }

  @Patch(':id')
  @ApiParam(ticketIdParam)
  @ApiInput(patchSupportTicketInput)
  @ApiOutput(supportTicketDetailOutput)
  patch(@Req() req: AuthRequest, @Param('id') ticketId: string, @Body() body: unknown) {
    return this.tickets.patch(
      actorFrom(req),
      parse(id, ticketId),
      parse(patchSupportTicketInput, body),
    );
  }
}
