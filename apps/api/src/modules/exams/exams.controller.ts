import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { parseHttpByteRange, R2StorageService } from '../../shared/storage/r2-storage.service';
import { parseExamFile } from './exam-upload';
import {
  assignExamPaperInput,
  checkPracticeQuestionInput,
  createTeacherPaperInput,
  examAssignmentRecordOutputSchema,
  examAttachmentContentQuery,
  examAttachmentListOutputSchema,
  examAttachmentOutputSchema,
  examAttachmentUploadQuery,
  examAttemptOutputSchema,
  examAttemptRunnerOutputSchema,
  examPaperDetailOutputSchema,
  generateAiExamInput,
  generateTeacherAiExamInput,
  publishAndAssignPaperInput,
  publishAndAssignPaperOutputSchema,
  saveAttemptAnswersInput,
  speakingAudioUploadOutputSchema,
  startAdaptiveAttemptInput,
  startExamAttemptInput,
  studentExamHubOutputSchema,
  studentExamHubQuery,
  submitAdaptiveAnswerInput,
  submitExamAttemptInput,
  teacherAttemptsOutputSchema,
  teacherAttemptsQuery,
  teacherGradeAttemptInput,
  teacherPapersOutputSchema,
  updateTeacherPaperInput,
} from './exams.dto';
import { ExamsService } from './exams.service';

@ApiTags('Exams')
@ApiCookieAuth()
@Controller('exams')
export class ExamsController {
  constructor(
    @Inject(ExamsService) private readonly exams: ExamsService,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  @Get('student-hub')
  @ApiQueryInput(studentExamHubQuery)
  @ApiOutput(studentExamHubOutputSchema)
  studentHub(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = parse(studentExamHubQuery, query);
    return this.exams.listStudentHub(actorFrom(req), parsed.enrollment_id);
  }

  @Post('ai-generate')
  @ApiInput(generateAiExamInput)
  @ApiOutput(examPaperDetailOutputSchema, 201)
  generateAiExam(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.generateAiExam(actorFrom(req), parse(generateAiExamInput, body));
  }

  @Get('teacher/papers')
  @ApiOutput(teacherPapersOutputSchema)
  listTeacherPapers(@Req() req: AuthRequest) {
    return this.exams.listTeacherPapers(actorFrom(req));
  }

  @Post('teacher/papers')
  @ApiInput(createTeacherPaperInput)
  @ApiOutput(examPaperDetailOutputSchema, 201)
  createTeacherPaper(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.createTeacherPaper(actorFrom(req), parse(createTeacherPaperInput, body));
  }

  @Post('teacher/ai-generate')
  @ApiInput(generateTeacherAiExamInput)
  @ApiOutput(examPaperDetailOutputSchema, 201)
  generateTeacherAiExam(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.generateTeacherAiExam(
      actorFrom(req),
      parse(generateTeacherAiExamInput, body),
    );
  }

  @Post('teacher/papers/:id/publish-and-assign')
  @ApiInput(publishAndAssignPaperInput)
  @ApiOutput(publishAndAssignPaperOutputSchema)
  publishAndAssignPaper(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
  ) {
    return this.exams.publishAndAssignPaper(
      actorFrom(req),
      parse(id, rawId),
      parse(publishAndAssignPaperInput, body),
    );
  }

  @Patch('teacher/papers/:id')
  @ApiInput(updateTeacherPaperInput)
  @ApiOutput(examPaperDetailOutputSchema)
  updateTeacherPaper(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.updateTeacherPaper(
      actorFrom(req),
      parse(id, rawId),
      parse(updateTeacherPaperInput, body),
    );
  }

  @Post('teacher/papers/:id/assignments')
  @ApiInput(assignExamPaperInput)
  @ApiOutput(examAssignmentRecordOutputSchema, 201)
  assignPaper(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.assignPaper(
      actorFrom(req),
      parse(id, rawId),
      parse(assignExamPaperInput, body),
    );
  }

  @Get('teacher/attempts')
  @ApiQueryInput(teacherAttemptsQuery)
  @ApiOutput(teacherAttemptsOutputSchema)
  listTeacherAttempts(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.exams.listTeacherPendingAttempts(
      actorFrom(req),
      parse(teacherAttemptsQuery, query),
    );
  }

  @Post('teacher/attempts/:id/grade')
  @ApiInput(teacherGradeAttemptInput)
  @ApiOutput(examAttemptOutputSchema)
  gradeAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.gradeAttemptByTeacher(
      actorFrom(req),
      parse(id, rawId),
      parse(teacherGradeAttemptInput, body),
    );
  }

  @Get('papers/:id')
  @ApiOutput(examPaperDetailOutputSchema)
  getPaper(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.exams.getPaper(actorFrom(req), parse(id, rawId));
  }

  @Get('papers/:id/attachments')
  @ApiOutput(examAttachmentListOutputSchema)
  listPaperAttachments(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.exams.listPaperAttachments(actorFrom(req), parse(id, rawId));
  }

  @Post('teacher/papers/:id/attachments')
  @ApiConsumes('multipart/form-data')
  @ApiQueryInput(examAttachmentUploadQuery)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOutput(examAttachmentOutputSchema, 201)
  async uploadPaperAttachment(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Query() query: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const paperId = parse(id, rawId);
    const parsedQuery = parse(examAttachmentUploadQuery, query);
    await this.exams.assertCanManagePaperAttachments(actor, paperId);
    const file = await parseExamFile(
      req,
      response,
      this.storage?.maxUploadBytes ?? 10 * 1024 * 1024,
    );
    const created = await this.exams.uploadPaperAttachment(
      actor,
      paperId,
      file,
      parsedQuery.question_id,
    );
    response.status(201);
    return created;
  }

  @Get('attachments/:id/content')
  @ApiQueryInput(examAttachmentContentQuery)
  @ApiProduces('application/octet-stream')
  @ApiResponse({
    status: 200,
    description: 'Exam attachment bytes from Cloudflare R2',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 206,
    description: 'Partial exam attachment byte range from Cloudflare R2',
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
  async downloadAttachmentContent(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Query() query: unknown,
    @Res() response: Response,
  ) {
    const parsedQuery = parse(examAttachmentContentQuery, query);
    const forceDownload = parsedQuery.download === '1' || parsedQuery.download === 'true';
    const result = await this.exams.downloadAttachmentContent(
      actorFrom(req),
      parse(id, rawId),
      forceDownload,
    );
    const totalBytes = result.body.length;
    const rawRange = Array.isArray(req.headers.range)
      ? req.headers.range.join(', ')
      : req.headers.range;

    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=300');

    if (rawRange !== undefined && rawRange.trim() !== '') {
      const parsedRange = parseHttpByteRange(rawRange, totalBytes);
      if (parsedRange === 'unsatisfiable') {
        response.setHeader('Content-Range', `bytes */${totalBytes}`);
        response.status(416).end();
        return;
      }
      if (parsedRange !== null) {
        const slice = result.body.subarray(parsedRange.start, parsedRange.end + 1);
        response.setHeader('Content-Type', result.mimeType);
        response.setHeader('Content-Length', String(slice.length));
        response.setHeader(
          'Content-Range',
          `bytes ${parsedRange.start}-${parsedRange.end}/${totalBytes}`,
        );
        response.setHeader('Content-Disposition', result.contentDisposition);
        response.status(206).send(slice);
        return;
      }
    }

    response.setHeader('Content-Type', result.mimeType);
    response.setHeader('Content-Length', String(totalBytes));
    response.setHeader('Content-Disposition', result.contentDisposition);
    response.status(200).send(result.body);
  }

  @Delete('teacher/papers/:id/attachments/:attachmentId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  deletePaperAttachment(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Param('attachmentId') rawAttachmentId: string,
  ) {
    return this.exams.deletePaperAttachment(
      actorFrom(req),
      parse(id, rawId),
      parse(id, rawAttachmentId),
    );
  }

  @Post('papers/:id/attempts')
  @ApiInput(startExamAttemptInput)
  @ApiOutput(examAttemptRunnerOutputSchema, 201)
  startAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.startAttempt(
      actorFrom(req),
      parse(id, rawId),
      parse(startExamAttemptInput, body),
    );
  }

  @Get('attempts/:id')
  @ApiOutput(examAttemptRunnerOutputSchema)
  getAttempt(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.exams.getAttempt(actorFrom(req), parse(id, rawId));
  }

  @Patch('attempts/:id/answers')
  @ApiInput(saveAttemptAnswersInput)
  @ApiOutput(examAttemptOutputSchema)
  saveAnswers(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.saveAttemptAnswers(
      actorFrom(req),
      parse(id, rawId),
      parse(saveAttemptAnswersInput, body),
    );
  }

  @Post('attempts/:id/check-question')
  @ApiInput(checkPracticeQuestionInput)
  @ApiResponse({
    status: 409,
    description: 'Solutions are available after submission',
    content: {
      'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
    },
  })
  checkQuestion(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    const attemptId = parse(id, rawId);
    parse(checkPracticeQuestionInput, body);
    return this.exams.checkPracticeQuestion(actorFrom(req), attemptId);
  }

  @Post('attempts/:id/speaking-audio/:questionId')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOutput(speakingAudioUploadOutputSchema, 201)
  async uploadAttemptSpeakingAudio(
    @Req() req: AuthRequest,
    @Param('id') rawAttemptId: string,
    @Param('questionId') rawQuestionId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const attemptId = parse(id, rawAttemptId);
    const questionId = parse(id, rawQuestionId);
    await this.exams.assertCanUploadAttemptSpeakingAudio(actor, attemptId, questionId);
    const file = await parseExamFile(
      req,
      response,
      Math.min(this.storage?.maxUploadBytes ?? 10 * 1024 * 1024, 10 * 1024 * 1024),
    );
    const uploaded = await this.exams.uploadAttemptSpeakingAudio(
      actor,
      attemptId,
      questionId,
      file,
    );
    response.status(201);
    return uploaded;
  }

  @Post('attempts/:id/submit')
  @ApiInput(submitExamAttemptInput)
  @ApiOutput(examAttemptRunnerOutputSchema)
  submitAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.submitAttempt(
      actorFrom(req),
      parse(id, rawId),
      parse(submitExamAttemptInput, body),
    );
  }

  @Post('adaptive/start')
  @ApiInput(startAdaptiveAttemptInput)
  @ApiOutput(examAttemptRunnerOutputSchema, 201)
  startAdaptiveAttempt(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.startAdaptiveAttempt(actorFrom(req), parse(startAdaptiveAttemptInput, body));
  }

  @Post('adaptive/:attemptId/answer')
  @ApiInput(submitAdaptiveAnswerInput)
  @ApiOutput(examAttemptRunnerOutputSchema)
  submitAdaptiveAnswer(
    @Req() req: AuthRequest,
    @Param('attemptId') rawAttemptId: string,
    @Body() body: unknown,
  ) {
    return this.exams.submitAdaptiveAnswer(
      actorFrom(req),
      parse(id, rawAttemptId),
      parse(submitAdaptiveAnswerInput, body),
    );
  }

  @Post('adaptive/:attemptId/finish')
  @ApiOutput(examAttemptRunnerOutputSchema)
  finishAdaptiveAttempt(@Req() req: AuthRequest, @Param('attemptId') rawAttemptId: string) {
    return this.exams.finishAdaptiveAttempt(actorFrom(req), parse(id, rawAttemptId));
  }
}
