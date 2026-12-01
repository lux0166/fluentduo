import { Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { emailOutboxOutput, pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { EmailOutboxService } from './email-outbox.service';

const emailOutboxQuery = pageInput
  .extend({
    status: z.enum(['pending', 'sending', 'sent', 'failed', 'dead_letter']).optional(),
  })
  .strict();

const emailOutboxList = pageOf(emailOutboxOutput);

@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('admin/email-outbox')
export class AdminEmailOutboxController {
  constructor(@Inject(EmailOutboxService) private readonly outbox: EmailOutboxService) {}

  @ApiQueryInput(emailOutboxQuery)
  @ApiOutput(emailOutboxList)
  @Get()
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    const input = parse(emailOutboxQuery, query);
    return this.outbox.listAdmin(actorFrom(req), input);
  }

  @ApiOutput(emailOutboxOutput)
  @Post(':id/retry')
  @HttpCode(200)
  retry(@Req() req: AuthRequest, @Param('id') outboxId: string) {
    return this.outbox.retryAdmin(actorFrom(req), parse(id, outboxId));
  }
}
