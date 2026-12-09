import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  adminEnrollmentChangeQuery,
  createEnrollmentChangeRequestInput,
  createHandoffNoteInput,
  enrollmentChangeRequestOutput,
  handoffNoteOutput,
  reviewEnrollmentChangeRequestInput,
  withdrawEnrollmentChangeRequestInput,
} from './enrollment-changes.dto';
import { EnrollmentChangesService } from './enrollment-changes.service';

const idParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Academics')
@ApiCookieAuth()
@Controller()
export class EnrollmentChangesController {
  constructor(
    @Inject(EnrollmentChangesService) private readonly service: EnrollmentChangesService,
  ) {}

  @Post('enrollments/:id/change-requests')
  @Idempotent()
  @ApiParam(idParam)
  @ApiInput(createEnrollmentChangeRequestInput)
  @ApiOutput(enrollmentChangeRequestOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.create(
      actorFrom(req),
      parse(id, rawId),
      parse(createEnrollmentChangeRequestInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Get('enrollments/:id/change-requests')
  @ApiParam(idParam)
  @ApiQueryInput(pageInput)
  @ApiOutput(pageOf(enrollmentChangeRequestOutput))
  listForEnrollment(@Req() req: AuthRequest, @Param('id') rawId: string, @Query() query: unknown) {
    return this.service.listForEnrollment(
      actorFrom(req),
      parse(id, rawId),
      parse(pageInput, query),
    );
  }

  @Get('admin/enrollment-change-requests')
  @ApiQueryInput(adminEnrollmentChangeQuery)
  @ApiOutput(pageOf(enrollmentChangeRequestOutput))
  listAdmin(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.listAdmin(actorFrom(req), parse(adminEnrollmentChangeQuery, query));
  }

  @Post('admin/enrollment-change-requests/:id/review')
  @Idempotent()
  @HttpCode(200)
  @ApiParam(idParam)
  @ApiInput(reviewEnrollmentChangeRequestInput)
  @ApiOutput(enrollmentChangeRequestOutput)
  async review(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.review(
        actorFrom(req),
        parse(id, rawId),
        parse(reviewEnrollmentChangeRequestInput, body),
        key,
      )
    ).body;
  }

  @Post('enrollment-change-requests/:id/withdraw')
  @Idempotent()
  @HttpCode(200)
  @ApiParam(idParam)
  @ApiInput(withdrawEnrollmentChangeRequestInput)
  @ApiOutput(enrollmentChangeRequestOutput)
  async withdraw(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.withdraw(
        actorFrom(req),
        parse(id, rawId),
        parse(withdrawEnrollmentChangeRequestInput, body),
        key,
      )
    ).body;
  }

  @Get('enrollments/:id/handoff-notes')
  @ApiParam(idParam)
  @ApiQueryInput(pageInput)
  @ApiOutput(pageOf(handoffNoteOutput))
  listHandoffNotes(@Req() req: AuthRequest, @Param('id') rawId: string, @Query() query: unknown) {
    return this.service.listHandoffNotes(actorFrom(req), parse(id, rawId), parse(pageInput, query));
  }

  @Post('enrollments/:id/handoff-notes')
  @Idempotent()
  @ApiParam(idParam)
  @ApiInput(createHandoffNoteInput)
  @ApiOutput(handoffNoteOutput, 201)
  async createHandoffNote(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.createHandoffNote(
      actorFrom(req),
      parse(id, rawId),
      parse(createHandoffNoteInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }
}
