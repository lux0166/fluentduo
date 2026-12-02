import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiInput, ApiOutput, id, instant, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PrivacyService } from '../application/privacy.service';

export const privacyRequestOutput = z
  .object({
    id,
    user_id: id,
    kind: z.enum(['export', 'anonymize_delete']),
    status: z.enum(['pending', 'processing', 'completed', 'rejected']),
    export_r2_key: z.string().nullable(),
    expires_at: instant.nullable(),
    completed_at: instant.nullable(),
    created_at: instant,
  })
  .strict();

export const privacyRequestListOutput = z
  .object({
    items: z.array(privacyRequestOutput),
  })
  .strict();

export const privacyExportInput = z.object({}).strict();

export const privacyDeletionInput = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const requestIdParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Privacy')
@ApiCookieAuth()
@Controller('privacy')
export class PrivacyController {
  constructor(@Inject(PrivacyService) private readonly privacy: PrivacyService) {}

  @Get('requests')
  @ApiOutput(privacyRequestListOutput)
  list(@Req() req: AuthRequest) {
    return this.privacy.listRequests(actorFrom(req));
  }

  @Post('exports')
  @ApiInput(privacyExportInput)
  @ApiOutput(privacyRequestOutput, 201)
  createExport(@Req() req: AuthRequest, @Body() body: unknown) {
    parse(privacyExportInput, body ?? {});
    return this.privacy.createExport(actorFrom(req));
  }

  @Get('exports/:id/download')
  @ApiParam(requestIdParam)
  @ApiProduces('application/json')
  @ApiResponse({
    status: 200,
    description: 'User personal data export JSON',
    content: {
      'application/json': {
        schema: { type: 'object', additionalProperties: true },
      },
    },
  })
  async downloadExport(@Req() req: AuthRequest, @Param('id') rawId: string, @Res() res: Response) {
    const out = await this.privacy.downloadExport(actorFrom(req), parse(id, rawId));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.setHeader('Content-Length', String(out.body.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(out.body);
  }

  @Post('deletion-requests')
  @ApiInput(privacyDeletionInput)
  @ApiOutput(privacyRequestOutput, 201)
  requestDeletion(@Req() req: AuthRequest, @Body() body: unknown) {
    parse(privacyDeletionInput, body ?? {});
    return this.privacy.requestAnonymizeDelete(actorFrom(req));
  }
}
