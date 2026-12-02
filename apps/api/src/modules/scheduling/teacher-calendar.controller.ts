import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiInput, ApiOutput, ApiQueryInput, instant, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import { AppConfig } from '../../shared/config/app-config';
import { TeacherCalendarService } from './teacher-calendar.service';

export const teacherCalendarStatusOutput = z
  .object({
    connected: z.boolean(),
    provider: z.literal('google'),
    calendar_email: z.string().nullable(),
    calendar_id: z.string(),
    sync_two_way: z.boolean(),
    last_synced_at: instant.nullable(),
    sync_error_code: z.string().nullable(),
    busy_blocks_count: z.number().int().nonnegative(),
  })
  .strict();

export const teacherCalendarConnectOutput = z
  .object({
    auth_url: z.string(),
    state: z.string(),
    mode: z.enum(['live', 'sandbox']),
  })
  .strict();

export const teacherCalendarCallbackQuery = z
  .object({
    code: z.string().trim().min(1).max(1024).optional(),
    state: z.string().trim().min(1).max(2048),
    error: z.string().trim().min(1).max(255).optional(),
    calendar_email: z.string().trim().min(3).max(254).optional(),
    format: z.enum(['json', 'redirect']).optional(),
  })
  .strict();

export const teacherCalendarSyncInput = z
  .object({
    busy_blocks: z
      .array(
        z
          .object({
            external_event_id: z.string().trim().min(1).max(255),
            starts_at: instant,
            ends_at: instant,
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();

@ApiTags('Scheduling')
@Controller()
export class TeacherCalendarController {
  constructor(
    @Inject(TeacherCalendarService) private readonly calendar: TeacherCalendarService,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  @Get('teacher/integrations/google-calendar')
  @ApiCookieAuth()
  @ApiOutput(teacherCalendarStatusOutput)
  status(@Req() req: AuthRequest) {
    return this.calendar.getStatus(actorFrom(req));
  }

  @Get('teacher/integrations/google-calendar/connect')
  @ApiCookieAuth()
  @ApiOutput(teacherCalendarConnectOutput)
  connect(@Req() req: AuthRequest) {
    return this.calendar.connectUrl(actorFrom(req));
  }

  @Get('integrations/google-calendar/callback')
  @PublicRoute()
  @ApiQueryInput(teacherCalendarCallbackQuery)
  @ApiOutput(teacherCalendarStatusOutput)
  async callback(
    @Req() req: AuthRequest,
    @Query() query: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = parse(teacherCalendarCallbackQuery, query);
    const status = await this.calendar.handleCallback(parsed);
    const accept = String(req.headers.accept ?? '').toLowerCase();
    const wantsHtmlRedirect =
      parsed.format === 'redirect' ||
      (parsed.format !== 'json' &&
        accept.includes('text/html') &&
        !accept.includes('application/json'));
    if (wantsHtmlRedirect) {
      res.redirect(302, `${this.config.env.APP_ORIGIN}/teacher/thong-tin?gcal=connected`);
      return;
    }
    return status;
  }

  @Post('teacher/integrations/google-calendar/sync')
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiInput(teacherCalendarSyncInput)
  @ApiOutput(teacherCalendarStatusOutput)
  sync(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = parse(teacherCalendarSyncInput, body ?? {});
    return this.calendar.syncForTeacher(actorFrom(req), parsed);
  }

  @Delete('teacher/integrations/google-calendar')
  @ApiCookieAuth()
  @HttpCode(204)
  @ApiNoContentResponse()
  disconnect(@Req() req: AuthRequest) {
    return this.calendar.disconnect(actorFrom(req));
  }
}
