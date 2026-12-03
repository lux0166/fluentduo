import { Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import {
  AdminPracticeBankService,
  assertPracticeBankManager,
  bankImportOutput,
  bankListOutput,
  bankListQuery,
  bankPreviewOutput,
  bankPublishOutput,
  PRACTICE_BANK_FILE_LIMIT,
} from './admin-practice-bank.service';
import { parseExamFile } from './exam-upload';

const jsonFileBody: Parameters<typeof ApiBody>[0] = {
  schema: {
    type: 'object',
    required: ['file'],
    properties: { file: { type: 'string', format: 'binary' } },
  },
};

@ApiTags('Admin practice bank')
@ApiCookieAuth()
@Controller('admin/practice-bank')
export class AdminPracticeBankController {
  constructor(@Inject(AdminPracticeBankService) private readonly bank: AdminPracticeBankService) {}

  @Get()
  @ApiQueryInput(bankListQuery)
  @ApiOutput(bankListOutput)
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    assertPracticeBankManager(actorFrom(req));
    return this.bank.list(parse(bankListQuery, query));
  }

  @Post('preview')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody(jsonFileBody)
  @ApiOutput(bankPreviewOutput)
  async preview(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    assertPracticeBankManager(actorFrom(req));
    const file = await parseExamFile(req, res, PRACTICE_BANK_FILE_LIMIT);
    return this.bank.preview(file.buffer);
  }

  @Post('imports')
  @ApiConsumes('multipart/form-data')
  @ApiBody(jsonFileBody)
  @ApiOutput(bankImportOutput, 201)
  async importDrafts(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    const actor = actorFrom(req);
    assertPracticeBankManager(actor);
    const file = await parseExamFile(req, res, PRACTICE_BANK_FILE_LIMIT);
    return this.bank.importDrafts(actor, file.buffer);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @ApiOutput(bankPublishOutput)
  publish(@Req() req: AuthRequest, @Param('id') rawId: string) {
    const actor = actorFrom(req);
    assertPracticeBankManager(actor);
    return this.bank.publish(actor, parse(id, rawId));
  }
}
