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
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse, version } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PracticeService } from './practice.service';
import {
  attemptInput,
  attemptOutput,
  errorCreated,
  errorEdit,
  errorInput,
  errorPage,
  errorQuery,
  practiceItemOutput,
  todayOutput,
  todayQuery,
} from './practice.contract';
@ApiCookieAuth()
@ApiTags('Personal practice')
@Controller()
export class PracticeController {
  constructor(@Inject(PracticeService) private readonly practice: PracticeService) {}
  @Get('enrollments/:id/learning-errors')
  @ApiQueryInput(errorQuery)
  @ApiOutput(errorPage)
  errors(@Req() req: AuthRequest, @Param('id') raw: string, @Query() query: unknown) {
    return this.practice.errors(actorFrom(req), parse(id, raw), parse(errorQuery, query));
  }
  @Post('enrollments/:id/learning-errors')
  @ApiInput(errorInput)
  @ApiOutput(errorCreated, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async create(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.practice.createError(
      actorFrom(req),
      parse(id, raw),
      parse(errorInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Patch('learning-errors/:id')
  @ApiInput(errorEdit)
  @ApiOutput(z.object({ id, status: z.literal('archived'), version }).strict())
  archive(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.practice.archive(actorFrom(req), parse(id, raw), parse(errorEdit, body));
  }
  @Get('practice-items/:id')
  @ApiOutput(practiceItemOutput)
  item(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.practice.item(actorFrom(req), parse(id, raw));
  }
  @Post('practice-items/:id/attempts')
  @ApiInput(attemptInput)
  @ApiOutput(attemptOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async attempt(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.practice.attempt(
      actorFrom(req),
      parse(id, raw),
      parse(attemptInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Get('enrollments/:id/today-study-plan')
  @ApiQueryInput(todayQuery)
  @ApiOutput(todayOutput)
  today(@Req() req: AuthRequest, @Param('id') raw: string, @Query() query: unknown) {
    return this.practice.today(
      actorFrom(req),
      parse(id, raw),
      parse(todayQuery, query).budget_minutes,
    );
  }
}
