import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../../shared/authorization/actor';
import {
  R2RangeNotSatisfiableError,
  R2StorageService,
} from '../../../shared/storage/r2-storage.service';
import { PceApprovalService } from '../application/pce-approval.service';
import {
  competencyReportQuerySchema,
  generateLessonPceInputSchema,
  generateStage1RoadmapOutputSchema,
  generateStage3PackageOutputSchema,
  generateStage4PackageOutputSchema,
  generateStage5EvalOutputSchema,
  generateStage6ReportOutputSchema,
  gradeModuleEvaluationInputSchema,
  gradeModuleEvaluationOutputSchema,
  lessonPcePackagesOutputSchema,
  regeneratePceModuleInputSchema,
  reviewPceModuleInputSchema,
  reviewPceModuleOutputSchema,
  reviewPcePackageInputSchema,
  reviewPcePackageOutputSchema,
  startContinuationInputSchema,
  startContinuationOutputSchema,
  studentCompetencyReportOutputSchema,
  studentPceRoadmapOutputSchema,
  studentPceRoadmapQuerySchema,
  submitModuleEvaluationInputSchema,
  submitModuleEvaluationOutputSchema,
  teacherEnrollmentEvaluationsOutputSchema,
  teacherReviewQueueOutputSchema,
  updateRemedialPolicyInputSchema,
  updateRemedialPolicyOutputSchema,
} from './pce.dto';

@ApiTags('PCE')
@ApiCookieAuth()
@Controller()
export class PceController {
  constructor(
    @Inject(PceApprovalService) private readonly approval: PceApprovalService,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
  ) {}

  @Get('student/pce/roadmap')
  @Header('Cache-Control', 'no-store')
  @ApiQueryInput(studentPceRoadmapQuerySchema)
  @ApiOutput(studentPceRoadmapOutputSchema)
  getStudentRoadmap(@Req() req: AuthRequest, @Query() rawQuery: unknown) {
    return this.approval.getStudentRoadmap(
      actorFrom(req),
      parse(studentPceRoadmapQuerySchema, rawQuery ?? {}),
    );
  }

  @Post('student/pce/roadmap/generate')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(generateStage1RoadmapOutputSchema, 201)
  generateStudentRoadmap(@Req() req: AuthRequest) {
    return this.approval.generateStudentRoadmap(actorFrom(req));
  }

  @Get('teacher/pce/review-queue')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(teacherReviewQueueOutputSchema)
  listTeacherReviewQueue(@Req() req: AuthRequest) {
    return this.approval.listTeacherReviewQueue(actorFrom(req));
  }

  @Patch('teacher/pce/modules/:moduleId/review')
  @Header('Cache-Control', 'no-store')
  @ApiInput(reviewPceModuleInputSchema)
  @ApiOutput(reviewPceModuleOutputSchema)
  reviewModule(
    @Req() req: AuthRequest,
    @Param('moduleId') rawModuleId: string,
    @Body() body: unknown,
  ) {
    return this.approval.reviewModule(
      actorFrom(req),
      parse(id, rawModuleId),
      parse(reviewPceModuleInputSchema, body),
    );
  }

  @Post('teacher/pce/modules/:moduleId/regenerate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiInput(regeneratePceModuleInputSchema)
  @ApiOutput(reviewPceModuleOutputSchema, 200)
  regenerateModule(
    @Req() req: AuthRequest,
    @Param('moduleId') rawModuleId: string,
    @Body() body: unknown,
  ) {
    const parsed = parse(regeneratePceModuleInputSchema, body);
    return this.approval.reviewModule(actorFrom(req), parse(id, rawModuleId), {
      action: 'regenerate',
      version: parsed.version,
      ...(parsed.review_note !== undefined ? { review_note: parsed.review_note } : {}),
    });
  }

  @Get('lessons/:lessonId/pce-packages')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(lessonPcePackagesOutputSchema)
  getLessonPcePackages(@Req() req: AuthRequest, @Param('lessonId') rawLessonId: string) {
    return this.approval.getLessonPcePackages(actorFrom(req), parse(id, rawLessonId));
  }

  @Post('teacher/pce/lessons/:lessonId/stage3/generate')
  @Header('Cache-Control', 'no-store')
  @ApiInput(generateLessonPceInputSchema)
  @ApiOutput(generateStage3PackageOutputSchema, 201)
  generateStage3ForLesson(
    @Req() req: AuthRequest,
    @Param('lessonId') rawLessonId: string,
    @Body() body: unknown,
  ) {
    const parsedBody =
      body === undefined || body === null ? {} : parse(generateLessonPceInputSchema, body);
    return this.approval.generateStage3PackageForLesson(
      actorFrom(req),
      parse(id, rawLessonId),
      parsedBody,
    );
  }

  @Post('teacher/pce/lessons/:lessonId/stage4/generate')
  @Header('Cache-Control', 'no-store')
  @ApiInput(generateLessonPceInputSchema)
  @ApiOutput(generateStage4PackageOutputSchema, 201)
  generateStage4ForLesson(
    @Req() req: AuthRequest,
    @Param('lessonId') rawLessonId: string,
    @Body() body: unknown,
  ) {
    const parsedBody =
      body === undefined || body === null ? {} : parse(generateLessonPceInputSchema, body);
    return this.approval.generateStage4PackageForLesson(
      actorFrom(req),
      parse(id, rawLessonId),
      parsedBody,
    );
  }

  @Patch('teacher/pce/packages/:packageId/review')
  @Header('Cache-Control', 'no-store')
  @ApiInput(reviewPcePackageInputSchema)
  @ApiOutput(reviewPcePackageOutputSchema)
  reviewPackage(
    @Req() req: AuthRequest,
    @Param('packageId') rawPackageId: string,
    @Body() body: unknown,
  ) {
    return this.approval.reviewPackage(
      actorFrom(req),
      parse(id, rawPackageId),
      parse(reviewPcePackageInputSchema, body),
    );
  }

  @Patch('teacher/pce/enrollments/:enrollmentId/remedial-policy')
  @Header('Cache-Control', 'no-store')
  @ApiInput(updateRemedialPolicyInputSchema)
  @ApiOutput(updateRemedialPolicyOutputSchema)
  updateRemedialPolicy(
    @Req() req: AuthRequest,
    @Param('enrollmentId') rawEnrollmentId: string,
    @Body() body: unknown,
  ) {
    return this.approval.updateEnrollmentRemedialPolicy(
      actorFrom(req),
      parse(id, rawEnrollmentId),
      parse(updateRemedialPolicyInputSchema, body),
    );
  }

  @Post('teacher/pce/modules/:moduleId/stage5/generate')
  @Header('Cache-Control', 'no-store')
  @ApiInput(generateLessonPceInputSchema)
  @ApiOutput(generateStage5EvalOutputSchema, 201)
  generateStage5ForModule(
    @Req() req: AuthRequest,
    @Param('moduleId') rawModuleId: string,
    @Body() body: unknown,
  ) {
    const parsedBody =
      body === undefined || body === null ? {} : parse(generateLessonPceInputSchema, body);
    return this.approval.generateStage5EvalForModule(
      actorFrom(req),
      parse(id, rawModuleId),
      parsedBody,
    );
  }

  @Post('student/pce/evaluations/:evaluationId/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiInput(submitModuleEvaluationInputSchema)
  @ApiOutput(submitModuleEvaluationOutputSchema, 200)
  submitStudentEvaluation(
    @Req() req: AuthRequest,
    @Param('evaluationId') rawEvaluationId: string,
    @Body() body: unknown,
  ) {
    return this.approval.submitStudentModuleEvaluation(
      actorFrom(req),
      parse(id, rawEvaluationId),
      parse(submitModuleEvaluationInputSchema, body),
    );
  }

  @Post('teacher/pce/evaluations/:evaluationId/grade')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiInput(gradeModuleEvaluationInputSchema)
  @ApiOutput(gradeModuleEvaluationOutputSchema, 200)
  gradeModuleEvaluation(
    @Req() req: AuthRequest,
    @Param('evaluationId') rawEvaluationId: string,
    @Body() body: unknown,
  ) {
    return this.approval.gradeTeacherModuleEvaluation(
      actorFrom(req),
      parse(id, rawEvaluationId),
      parse(gradeModuleEvaluationInputSchema, body),
    );
  }

  @Post('teacher/pce/enrollments/:enrollmentId/stage6/generate')
  @Header('Cache-Control', 'no-store')
  @ApiInput(generateLessonPceInputSchema)
  @ApiOutput(generateStage6ReportOutputSchema, 201)
  generateStage6ForEnrollment(
    @Req() req: AuthRequest,
    @Param('enrollmentId') rawEnrollmentId: string,
    @Body() body: unknown,
  ) {
    const parsedBody =
      body === undefined || body === null ? {} : parse(generateLessonPceInputSchema, body);
    return this.approval.generateStage6ReportForEnrollment(
      actorFrom(req),
      parse(id, rawEnrollmentId),
      parsedBody,
    );
  }

  @Get('student/pce/competency-report')
  @Header('Cache-Control', 'no-store')
  @ApiQueryInput(competencyReportQuerySchema)
  @ApiOutput(studentCompetencyReportOutputSchema)
  getCompetencyReport(@Req() req: AuthRequest, @Query() rawQuery: unknown) {
    return this.approval.getCompetencyReportView(
      actorFrom(req),
      parse(competencyReportQuerySchema, rawQuery ?? {}),
    );
  }

  @Post('student/pce/competency-report/start-continuation')
  @Header('Cache-Control', 'no-store')
  @ApiInput(startContinuationInputSchema)
  @ApiOutput(startContinuationOutputSchema, 201)
  startContinuation(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsedBody =
      body === undefined || body === null ? {} : parse(startContinuationInputSchema, body);
    return this.approval.startStudentContinuation(actorFrom(req), parsedBody);
  }

  @Get('teacher/pce/enrollments/:enrollmentId/evaluations')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(teacherEnrollmentEvaluationsOutputSchema)
  listTeacherEnrollmentEvaluations(
    @Req() req: AuthRequest,
    @Param('enrollmentId') rawEnrollmentId: string,
  ) {
    return this.approval.listTeacherEnrollmentEvaluations(
      actorFrom(req),
      parse(id, rawEnrollmentId),
    );
  }

  @Get('pce/content-assets/:contentId/stream')
  @ApiProduces('application/octet-stream')
  @ApiResponse({
    status: 200,
    description: 'Verified PCE learning content asset bytes from Cloudflare R2',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 206,
    description: 'Partial byte range of PCE learning content asset',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 416,
    description: 'Requested byte range is not satisfiable',
  })
  async streamContentAsset(
    @Req() req: AuthRequest,
    @Param('contentId') rawContentId: string,
    @Res() response: Response,
  ) {
    const entry = await this.approval.resolveStreamableContent(
      actorFrom(req),
      parse(id, rawContentId),
    );

    const rawRange = Array.isArray(req.headers.range)
      ? req.headers.range.join(', ')
      : req.headers.range;

    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=300');

    try {
      const rangeObj = await this.storage.getObjectRange(entry.r2_key, rawRange);
      const mimeType = entry.mime_type || rangeObj.contentType || 'application/octet-stream';
      response.setHeader('Content-Type', mimeType);
      response.setHeader('Content-Length', String(rangeObj.body.length));
      if (rangeObj.etag) {
        response.setHeader('ETag', rangeObj.etag);
      }
      if (rangeObj.status === 206) {
        response.setHeader(
          'Content-Range',
          `bytes ${rangeObj.start}-${rangeObj.end}/${rangeObj.totalBytes}`,
        );
        response.status(206).send(rangeObj.body);
        return;
      }
      response.status(200).send(rangeObj.body);
    } catch (error) {
      if (error instanceof R2RangeNotSatisfiableError) {
        response.setHeader('Content-Range', `bytes */${error.totalBytes}`);
        response.status(416).end();
        return;
      }
      throw error;
    }
  }
}
