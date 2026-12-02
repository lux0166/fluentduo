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
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  adminTeacherProfileOutput,
  pageOf,
  courseOutput,
  enrollmentOutput,
  enrollmentReadOutput,
  studentOutput,
  teacherOutput,
  teacherPayoutAccountOutput,
  teacherProfileOutput,
} from '../../bootstrap/output-schemas';
import { AcademicsService } from './academics.service';
import {
  adminTeacherProfilePatch,
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
  teacherPayoutAccountPatch,
  teacherProfilePatch,
  teacherQuery,
} from './academics.dto';

const enrollmentIdParameter = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Academics')
@ApiCookieAuth()
@Controller()
export class AcademicsController {
  constructor(@Inject(AcademicsService) private readonly service: AcademicsService) {}
  @Post('courses') @ApiInput(courseInput) @ApiOutput(courseOutput, 201) createCourse(
    @Req() r: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.service.createCourse(actorFrom(r), parse(courseInput, body));
  }
  @Patch('courses/:id') @ApiInput(coursePatch) @ApiOutput(courseOutput) patchCourse(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
  ) {
    return this.service.patchCourse(actorFrom(r), parse(id, raw), parse(coursePatch, body));
  }
  @Get('courses') @ApiQueryInput(courseQuery) @ApiOutput(pageOf(courseOutput)) courses(
    @Req() r: AuthRequest,
    @Query() q: unknown,
  ) {
    return this.service.courses(actorFrom(r), parse(courseQuery, q));
  }
  @Post('enrollments')
  @Idempotent()
  @ApiInput(enrollmentInput)
  @ApiOutput(enrollmentOutput, 201)
  async createEnrollment(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.createEnrollmentIdempotent(
      actorFrom(r),
      parse(enrollmentInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Get('enrollments')
  @ApiQueryInput(enrollmentQuery)
  @ApiOutput(pageOf(enrollmentReadOutput))
  enrollments(@Req() r: AuthRequest, @Query() q: unknown) {
    return this.service.enrollments(actorFrom(r), parse(enrollmentQuery, q));
  }
  @Get('enrollments/:id')
  @ApiParam(enrollmentIdParameter)
  @ApiOutput(enrollmentReadOutput)
  enrollment(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.enrollment(actorFrom(r), parse(id, raw));
  }
  @Patch('enrollments/:id')
  @ApiParam(enrollmentIdParameter)
  @ApiInput(enrollmentPatch)
  @ApiOutput(enrollmentReadOutput)
  patchEnrollment(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.service.patchEnrollment(actorFrom(r), parse(id, raw), parse(enrollmentPatch, b));
  }
  @Get('students/:id') @ApiOutput(studentOutput) student(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
  ) {
    return this.service.student(actorFrom(r), parse(id, raw));
  }
  @Patch('students/:id') @ApiInput(studentPatch) @ApiOutput(studentOutput) patchStudent(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
  ) {
    return this.service.patchStudent(actorFrom(r), parse(id, raw), parse(studentPatch, b));
  }
  @Get('teachers/me/profile')
  @ApiOutput(teacherProfileOutput)
  teacherProfile(@Req() r: AuthRequest) {
    return this.service.teacherProfile(actorFrom(r));
  }
  @Patch('teachers/me/profile')
  @ApiInput(teacherProfilePatch)
  @ApiOutput(teacherProfileOutput)
  patchTeacherProfile(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.service.patchTeacherProfile(actorFrom(r), parse(teacherProfilePatch, b));
  }
  @Get('teachers/me/payout-account')
  @ApiOutput(teacherPayoutAccountOutput)
  teacherPayoutAccount(@Req() r: AuthRequest) {
    return this.service.teacherPayoutAccount(actorFrom(r));
  }
  @Patch('teachers/me/payout-account')
  @ApiInput(teacherPayoutAccountPatch)
  @ApiOutput(teacherPayoutAccountOutput)
  patchTeacherPayoutAccount(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.service.patchTeacherPayoutAccount(
      actorFrom(r),
      parse(teacherPayoutAccountPatch, b),
    );
  }
  @Get('teachers') @ApiQueryInput(teacherQuery) @ApiOutput(pageOf(teacherOutput)) teachers(
    @Query() q: unknown,
  ) {
    return this.service.teachers(parse(teacherQuery, q));
  }
  @Get('admin/teachers/:id/profile')
  @ApiOutput(adminTeacherProfileOutput)
  adminTeacherProfile(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.adminTeacherProfile(actorFrom(r), parse(id, raw));
  }
  @Patch('admin/teachers/:id/profile')
  @ApiInput(adminTeacherProfilePatch)
  @ApiOutput(adminTeacherProfileOutput)
  patchAdminTeacherProfile(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.service.patchAdminTeacherProfile(
      actorFrom(r),
      parse(id, raw),
      parse(adminTeacherProfilePatch, b),
    );
  }
}
