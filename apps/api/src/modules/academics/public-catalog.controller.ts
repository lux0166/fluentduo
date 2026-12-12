import { Controller, Get, Inject, Optional, Param, Query, Res } from '@nestjs/common';
import { ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf, publicCourseOutput, publicTeacherOutput } from '../../bootstrap/output-schemas';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import { AppConfig } from '../../shared/config/app-config';
import {
  DEFAULT_PLATFORM_SETTINGS,
  PlatformSettingsService,
} from '../admin/platform-settings.service';
import { resolveReferralRewardPolicy } from '../billing/vouchers.service';
import { publicCourseQuery, publicTeacherQuery } from './academics.dto';
import { AcademicsService } from './academics.service';

export const publicPolicyOutput = z
  .object({
    min_advance_booking_hours: z.number().int().min(0),
    max_booking_days: z.number().int().min(1),
    refund_notice_hours: z.number().int().min(0),
    reschedule_notice_hours: z.number().int().min(0),
    max_student_reschedules: z.number().int().min(0),
    noshow_grace_minutes: z.number().int().min(0),
    allowed_meeting_hosts: z.array(z.string().min(1)),
    standard_lesson_duration_minutes: z.number().int().positive(),
    referral_reward_vnd: z.number().int().min(0),
    referral_min_order_vnd: z.number().int().min(0),
    referral_valid_days: z.number().int().positive(),
  })
  .strict();

@ApiTags('PublicCatalog')
@Controller('public')
export class PublicCatalogController {
  constructor(
    @Inject(AcademicsService) private readonly service: AcademicsService,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
  ) {}

  @PublicRoute()
  @Get('policy')
  @ApiOutput(publicPolicyOutput)
  async policy() {
    const cfg = this.platformSettings
      ? await this.platformSettings.getEffective()
      : DEFAULT_PLATFORM_SETTINGS;
    const referral = resolveReferralRewardPolicy(this.config);
    return {
      min_advance_booking_hours: cfg.min_advance_booking_hours,
      max_booking_days: cfg.max_booking_days,
      refund_notice_hours: cfg.refund_notice_hours,
      reschedule_notice_hours: cfg.reschedule_notice_hours,
      max_student_reschedules: cfg.max_student_reschedules,
      noshow_grace_minutes: cfg.noshow_grace_minutes,
      allowed_meeting_hosts: cfg.allowed_meeting_hosts,
      standard_lesson_duration_minutes: 60,
      referral_reward_vnd: referral.discount_vnd,
      referral_min_order_vnd: referral.min_order_vnd,
      referral_valid_days: referral.valid_days,
    };
  }

  @PublicRoute()
  @Get('courses')
  @ApiQueryInput(publicCourseQuery)
  @ApiOutput(pageOf(publicCourseOutput))
  courses(@Query() query: unknown) {
    return this.service.publicCourses(parse(publicCourseQuery, query));
  }

  @PublicRoute()
  @Get('courses/:id')
  @ApiOutput(publicCourseOutput)
  course(@Param('id') rawId: string) {
    return this.service.publicCourse(parse(id, rawId));
  }

  @PublicRoute()
  @Get('teachers')
  @ApiQueryInput(publicTeacherQuery)
  @ApiOutput(pageOf(publicTeacherOutput))
  teachers(@Query() query: unknown) {
    return this.service.publicTeachers(parse(publicTeacherQuery, query));
  }

  @PublicRoute()
  @Get('teachers/:id')
  @ApiOutput(publicTeacherOutput)
  teacher(@Param('id') rawId: string) {
    return this.service.publicTeacher(parse(id, rawId));
  }

  @PublicRoute()
  @Get('teachers/:id/avatar')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp', 'image/gif')
  @ApiResponse({
    status: 200,
    description: 'Public teacher avatar image',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async teacherAvatar(@Param('id') rawId: string, @Res() res: Response) {
    const obj = await this.service.publicTeacherAvatar(parse(id, rawId));
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Length', String(obj.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(obj.body);
  }
}
