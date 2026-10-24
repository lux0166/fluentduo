import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiOutput, ApiQueryInput, id, instant, pageInput, parse } from '../../bootstrap/input';
import { auditOutput, pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { AuditService } from './audit.service';

const auditQuery = pageInput
  .extend({
    entity_type: z
      .string()
      .regex(/^[a-z_]{1,64}$/)
      .optional(),
    entity_id: id.optional(),
    from: instant.optional(),
    to: instant.optional(),
  })
  .strict();
@ApiTags('Audit')
@ApiCookieAuth()
@Controller('audit-events')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}
  @ApiQueryInput(auditQuery)
  @ApiOutput(pageOf(auditOutput))
  @Get()
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.audit.list(actorFrom(req), parse(auditQuery, query));
  }
}
