import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  pageOf,
  courseOutput,
  enrollmentOutput,
  enrollmentReadOutput,
  studentOutput,
  teacherOutput,
} from '../../bootstrap/output-schemas';
import { AcademicsService } from './academics.service';
import {
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
} from './academics.dto';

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
    @Query() q: unknown,
  ) {
    return this.service.courses(parse(courseQuery, q));
  }
  @Post('enrollments')
  @ApiInput(enrollmentInput)
  @ApiOutput(enrollmentOutput, 201)
  createEnrollment(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.service.createEnrollment(actorFrom(r), parse(enrollmentInput, b));
  }
  @Get('enrollments')
  @ApiQueryInput(enrollmentQuery)
  @ApiOutput(pageOf(enrollmentReadOutput))
  enrollments(@Req() r: AuthRequest, @Query() q: unknown) {
    return this.service.enrollments(actorFrom(r), parse(enrollmentQuery, q));
  }
  @Patch('enrollments/:id') @ApiInput(enrollmentPatch) @ApiOutput(enrollmentOutput) patchEnrollment(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
  ) {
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
  @Get('teachers') @ApiQueryInput(pageInput) @ApiOutput(pageOf(teacherOutput)) teachers(
    @Query() q: unknown,
  ) {
    return this.service.teachers(parse(pageInput, q));
  }
}
