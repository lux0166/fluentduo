import { createRequire } from 'node:module';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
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
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom, requireRole } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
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
  adminTeacherProfileApprovalInput,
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

interface MulterFactory {
  (options?: {
    storage?: unknown;
    limits?: { fileSize?: number; files?: number; fields?: number; fieldSize?: number };
  }): {
    single(
      fieldName: string,
    ): (req: Request, res: Response, callback: (error?: unknown) => void) => void;
  };
  memoryStorage(): unknown;
}

const localRequire = createRequire(__filename);
const multer = localRequire('multer') as MulterFactory;

async function parseAvatarUpload(req: Request, res: Response, maxBytes: number) {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 2,
      fieldSize: 16 * 1024,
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
    { originalname?: string; mimetype?: string; buffer?: Buffer } | undefined;
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new AppError(400, 'VALIDATION_FAILED');
  }
  return {
    originalName: file.originalname || 'avatar',
    reportedMimeType: file.mimetype,
    buffer: file.buffer,
  };
}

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
  @Post('teachers/me/avatar')
  @HttpCode(200)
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
  @ApiOutput(teacherProfileOutput)
  async uploadTeacherAvatar(@Req() r: AuthRequest, @Res({ passthrough: true }) res: Response) {
    const actor = actorFrom(r);
    requireRole(actor, 'teacher');
    const file = await parseAvatarUpload(r, res, this.service.maxAvatarUploadBytes());
    return this.service.uploadTeacherAvatar(actor, file);
  }
  @Get('teachers/me/avatar')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp', 'image/gif')
  @ApiResponse({
    status: 200,
    description: 'Teacher avatar bytes',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async myTeacherAvatar(@Req() r: AuthRequest, @Res() res: Response) {
    const obj = await this.service.myTeacherAvatar(actorFrom(r));
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Length', String(obj.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(obj.body);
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
    @Req() r: AuthRequest,
    @Query() q: unknown,
  ) {
    return this.service.teachers(actorFrom(r), parse(teacherQuery, q));
  }
  @Get('admin/teachers/:id/profile')
  @ApiOutput(adminTeacherProfileOutput)
  adminTeacherProfile(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.adminTeacherProfile(actorFrom(r), parse(id, raw));
  }
  @Get('admin/teachers/:id/avatar')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp', 'image/gif')
  @ApiResponse({
    status: 200,
    description: 'Teacher avatar bytes for admin review',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async adminTeacherAvatar(@Req() r: AuthRequest, @Param('id') raw: string, @Res() res: Response) {
    const obj = await this.service.adminTeacherAvatar(actorFrom(r), parse(id, raw));
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Length', String(obj.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(obj.body);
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
  @Post('admin/teachers/:id/profile-approval')
  @HttpCode(200)
  @ApiInput(adminTeacherProfileApprovalInput)
  @ApiOutput(adminTeacherProfileOutput)
  approveTeacherProfile(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.service.approveOrRejectTeacherProfile(
      actorFrom(r),
      parse(id, raw),
      parse(adminTeacherProfileApprovalInput, b),
    );
  }
}
