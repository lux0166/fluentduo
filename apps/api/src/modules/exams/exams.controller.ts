import { createRequire } from 'node:module';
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
import type { Request, Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import type { UploadedFileInput } from '../learning/application/attachments.service';
import {
  assignExamPaperInput,
  checkPracticeQuestionInput,
  checkPracticeQuestionOutputSchema,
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
  saveAttemptAnswersInput,
  startExamAttemptInput,
  studentExamHubOutputSchema,
  studentExamHubQuery,
  submitExamAttemptInput,
  teacherAttemptsOutputSchema,
  teacherAttemptsQuery,
  teacherGradeAttemptInput,
  teacherPapersOutputSchema,
  updateTeacherPaperInput,
} from './exams.dto';
import { ExamsService } from './exams.service';

interface MulterOptions {
  storage?: unknown;
  limits?: {
    fileSize?: number;
    files?: number;
    fields?: number;
    fieldSize?: number;
  };
}

interface MulterInstance {
  single(
    fieldName: string,
  ): (req: Request, res: Response, callback: (error?: unknown) => void) => void;
}

interface MulterFactory {
  (options?: MulterOptions): MulterInstance;
  memoryStorage(): unknown;
}

const localRequire = createRequire(__filename);
const multer = localRequire('multer') as MulterFactory;

async function parseMultipartExamAttachment(
  req: Request,
  res: Response,
  maxBytes: number,
): Promise<UploadedFileInput> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 4,
      fieldSize: 32 * 1024,
    },
  }).single('file');

  await new Promise<void>((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === 'LIMIT_FILE_SIZE'
      ) {
        reject(new AppError(413, 'ATTACHMENT_TOO_LARGE'));
        return;
      }
      reject(new AppError(400, 'VALIDATION_FAILED'));
    });
  });

  const file = Reflect.get(req, 'file') as
    | {
        originalname?: string;
        mimetype?: string;
        buffer?: Buffer;
      }
    | undefined;

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new AppError(400, 'VALIDATION_FAILED');
  }

  return {
    originalName: file.originalname || 'attachment',
    reportedMimeType: file.mimetype,
    buffer: file.buffer,
  };
}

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
    const file = await parseMultipartExamAttachment(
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
    response.setHeader('Content-Type', result.mimeType);
    response.setHeader('Content-Length', String(result.sizeBytes));
    response.setHeader('Content-Disposition', result.contentDisposition);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=300');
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
  @ApiOutput(checkPracticeQuestionOutputSchema)
  checkQuestion(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.checkPracticeQuestion(
      actorFrom(req),
      parse(id, rawId),
      parse(checkPracticeQuestionInput, body),
    );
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
}
