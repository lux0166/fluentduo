import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiInput, ApiOutput, id, instant, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PublicRoute } from '../../../shared/authorization/route-metadata';
import { CertificatesService } from '../application/certificates.service';
import { CEFR_LEVELS } from '../domain/rubrics';

const cefrLevelSchema = z.enum(CEFR_LEVELS);

export const certificateIssueInput = z
  .object({
    cefr_achieved: cefrLevelSchema.nullable().optional(),
  })
  .strict();

export const certificateOutput = z
  .object({
    id,
    certificate_code: z.string(),
    enrollment_id: id,
    student_id: id,
    student_name_snapshot: z.string(),
    course_title_snapshot: z.string(),
    cefr_achieved: cefrLevelSchema.nullable(),
    issued_at: instant,
    r2_pdf_key: z.string().nullable(),
    revoked_at: instant.nullable(),
  })
  .strict();

export const certificateEligibilityOutput = z
  .object({
    eligible: z.boolean(),
    stages_completed: z.number().int().nonnegative(),
    stages_total: z.number().int().nonnegative(),
    has_completed_reassessment: z.boolean(),
    achieved_cefr: cefrLevelSchema.nullable(),
    target_cefr: cefrLevelSchema.nullable(),
    reasons: z.array(z.string()),
  })
  .strict();

export const enrollmentCertificateStatusOutput = z
  .object({
    certificate: certificateOutput.nullable(),
    eligibility: certificateEligibilityOutput,
  })
  .strict();

export const publicCertificateOutput = z
  .object({
    id,
    certificate_code: z.string(),
    student_name_snapshot: z.string(),
    course_title_snapshot: z.string(),
    cefr_achieved: cefrLevelSchema.nullable(),
    issued_at: instant,
    revoked_at: instant.nullable(),
    valid: z.boolean(),
  })
  .strict();

const uuidParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

const codeParam = {
  name: 'code',
  required: true,
  schema: { type: 'string' },
} as const;

@ApiTags('Learning')
@Controller()
export class CertificatesController {
  constructor(@Inject(CertificatesService) private readonly certificates: CertificatesService) {}

  @Get('enrollments/:id/certificates')
  @ApiCookieAuth()
  @ApiParam(uuidParam)
  @ApiOutput(enrollmentCertificateStatusOutput)
  getForEnrollment(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.certificates.getForEnrollment(actorFrom(req), parse(id, rawId));
  }

  @Post('enrollments/:id/certificates')
  @ApiCookieAuth()
  @ApiParam(uuidParam)
  @ApiInput(certificateIssueInput)
  @ApiOutput(certificateOutput, 201)
  async issueForEnrollment(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = parse(certificateIssueInput, body ?? {});
    const out = await this.certificates.issueForEnrollment(
      actorFrom(req),
      parse(id, rawId),
      parsed,
    );
    res.status(out.created ? 201 : 200);
    return out.certificate;
  }

  @Get('public/certificates/:code')
  @PublicRoute()
  @ApiParam(codeParam)
  @ApiOutput(publicCertificateOutput)
  verifyPublic(@Param('code') code: string) {
    return this.certificates.verifyPublicByCode(parse(z.string().trim().min(1).max(64), code));
  }

  @Get('certificates/:id/download.pdf')
  @ApiCookieAuth()
  @ApiParam(uuidParam)
  @ApiProduces('application/pdf')
  @ApiResponse({
    status: 200,
    description: 'Course completion certificate PDF',
    content: {
      'application/pdf': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async downloadPdf(@Req() req: AuthRequest, @Param('id') rawId: string, @Res() res: Response) {
    const out = await this.certificates.downloadPdf(actorFrom(req), parse(id, rawId));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.setHeader('Content-Length', String(out.pdfBuffer.byteLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(out.pdfBuffer);
  }
}
