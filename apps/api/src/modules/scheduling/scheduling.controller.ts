import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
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
import { ApiCookieAuth, ApiParam, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import { z } from 'zod';
import {
  pageOf,
  availabilityOutput,
  batchAvailabilityOutput,
  blockDayOutput,
  slotOutput,
  lessonOutput,
  lessonWithCreditsOutput,
  bulkMeetingLinkOutput,
} from '../../bootstrap/output-schemas';
import { Clock } from '../../shared/clock/clock';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  DEFAULT_PLATFORM_SETTINGS,
  PlatformSettingsService,
} from '../admin/platform-settings.service';
import { AvailabilityService } from './availability.service';
import { BookingService } from './booking.service';
import { LessonSeriesService } from './lesson-series.service';
import { LessonStateService } from './lesson-state.service';
import { LessonQueryService } from './lesson-query.service';
import { MIN_AVAILABILITY_MS, resolveSchedulingPolicyMs } from './scheduling.policy';
import { RecurringAvailabilityService } from './recurring-availability.service';
import { RescheduleService } from './reschedule.service';
import {
  availabilityDelete,
  availabilityQuery,
  availabilityInput,
  availabilityPatch,
  availabilityRuleCreateOutput,
  availabilityRuleInput,
  availabilityRuleListOutput,
  availabilityRuleQuery,
  batchAvailabilityInput,
  blockDayInput,
  materializeRulesInput,
  materializeRulesOutput,
  publicTeacherAvailabilityPreviewOutput,
  publicTeacherAvailabilityPreviewQuery,
  slotQuery,
  studentCalendarFeedTokenOutput,
  bookingInput,
  bookingOptionsQuery,
  bookingOptionsOutput,
  cancellationInput,
  completionInput,
  meetingInput,
  bulkMeetingLinkInput,
  lessonQuery,
  lessonDetailOutput,
  rescheduleInput,
  seriesPreviewInput,
  seriesPreviewDtoOutput,
  seriesBookInput,
  seriesDtoOutput,
  teacherIcsQuery,
} from './scheduling.dto';

@ApiTags('Scheduling')
@ApiCookieAuth()
@Controller()
export class SchedulingController {
  private readonly bookingRequests: Throttle;
  private readonly availabilityBatchRequests: Throttle;
  constructor(
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityService) private readonly availabilities: AvailabilityService,
    @Inject(BookingService) private readonly booking: BookingService,
    @Inject(RescheduleService) private readonly reschedules: RescheduleService,
    @Inject(LessonSeriesService) private readonly series: LessonSeriesService,
    @Inject(LessonStateService) private readonly state: LessonStateService,
    @Inject(LessonQueryService) private readonly lessons: LessonQueryService,
    @Optional()
    @Inject(RecurringAvailabilityService)
    private readonly recurring?: RecurringAvailabilityService,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {
    this.bookingRequests = new Throttle(store, 10, 60_000);
    this.availabilityBatchRequests = new Throttle(store, 15, 60_000);
  }
  @Get('scheduling/limits')
  @ApiOutput(
    z
      .object({
        min_availability_ms: z.number().int(),
        max_range_ms: z.number().int(),
        min_advance_booking_hours: z.number().int().min(0),
        max_booking_days: z.number().int().min(1),
        refund_notice_hours: z.number().int().min(0),
        reschedule_notice_hours: z.number().int().min(0),
        max_student_reschedules: z.number().int().min(0),
        noshow_grace_minutes: z.number().int().min(0),
        allowed_meeting_hosts: z.array(z.string().min(1)),
      })
      .strict(),
  )
  async limits() {
    const effective = (await this.platformSettings?.getEffective()) ?? DEFAULT_PLATFORM_SETTINGS;
    const policy = resolveSchedulingPolicyMs({
      minAdvanceBookingHours: effective.min_advance_booking_hours,
      maxBookingDays: effective.max_booking_days,
      refundNoticeHours: effective.refund_notice_hours,
      rescheduleNoticeHours: effective.reschedule_notice_hours,
      maxStudentReschedules: effective.max_student_reschedules,
      noshowGraceMinutes: effective.noshow_grace_minutes,
    });
    return {
      min_availability_ms: MIN_AVAILABILITY_MS,
      max_range_ms: policy.maxAdvanceMs,
      min_advance_booking_hours: effective.min_advance_booking_hours,
      max_booking_days: effective.max_booking_days,
      refund_notice_hours: effective.refund_notice_hours,
      reschedule_notice_hours: effective.reschedule_notice_hours,
      max_student_reschedules: effective.max_student_reschedules,
      noshow_grace_minutes: effective.noshow_grace_minutes,
      allowed_meeting_hosts: effective.allowed_meeting_hosts,
    };
  }
  @Get('teacher-availabilities')
  @ApiQueryInput(availabilityQuery)
  @ApiOutput(pageOf(availabilityOutput))
  availabilitiesList(@Req() r: AuthRequest, @Query() query: unknown) {
    return this.availabilities.list(actorFrom(r), parse(availabilityQuery, query));
  }
  @Get('teacher-availabilities/:id')
  @ApiOutput(availabilityOutput)
  availabilityDetail(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.availabilities.get(actorFrom(r), parse(id, raw));
  }
  @Post('teacher-availabilities')
  @ApiInput(availabilityInput)
  @ApiOutput(availabilityOutput, 201)
  create(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.availabilities.create(actorFrom(r), parse(availabilityInput, b));
  }
  @Post('teacher-availabilities/batch/preview')
  @HttpCode(200)
  @ApiInput(batchAvailabilityInput)
  @ApiOutput(batchAvailabilityOutput)
  batchPreview(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.availabilities.batchPreview(actorFrom(r), parse(batchAvailabilityInput, b));
  }
  @Post('teacher-availabilities/batch')
  @Idempotent()
  @ApiInput(batchAvailabilityInput)
  @ApiOutput(batchAvailabilityOutput, 201)
  async batch(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(r);
    await this.availabilityBatchRequests.hit(
      `availability-batch:user:${actor.id}`,
      this.clock.now().getTime(),
    );
    const out = await this.availabilities.batch(actor, parse(batchAvailabilityInput, b), key);
    res.status(out.status);
    return out.body;
  }
  @Post('teacher-availabilities/block-day')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(blockDayInput)
  @ApiOutput(blockDayOutput)
  async blockDay(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(r);
    await this.availabilityBatchRequests.hit(
      `availability-block-day:user:${actor.id}`,
      this.clock.now().getTime(),
    );
    const out = await this.availabilities.blockDay(actor, parse(blockDayInput, b), key);
    res.status(out.status);
    return out.body;
  }
  @Patch('teacher-availabilities/:id')
  @ApiInput(availabilityPatch)
  @ApiOutput(availabilityOutput)
  patch(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.availabilities.patch(actorFrom(r), parse(id, raw), parse(availabilityPatch, b));
  }
  @Delete('teacher-availabilities/:id') @HttpCode(204) @ApiInput(availabilityDelete) async remove(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
  ) {
    await this.availabilities.remove(
      actorFrom(r),
      parse(id, raw),
      parse(availabilityDelete, b).version,
    );
  }
  @Get('teacher-availability-rules')
  @ApiQueryInput(availabilityRuleQuery)
  @ApiOutput(availabilityRuleListOutput)
  listRules(@Req() r: AuthRequest, @Query() q: unknown) {
    if (!this.recurring) throw new Error('RecurringAvailabilityService is required');
    return this.recurring.list(actorFrom(r), parse(availabilityRuleQuery, q));
  }
  @Post('teacher-availability-rules')
  @ApiInput(availabilityRuleInput)
  @ApiOutput(availabilityRuleCreateOutput, 201)
  createRule(@Req() r: AuthRequest, @Body() b: unknown) {
    if (!this.recurring) throw new Error('RecurringAvailabilityService is required');
    return this.recurring.create(actorFrom(r), parse(availabilityRuleInput, b));
  }
  @Post('teacher-availability-rules/materialize')
  @HttpCode(200)
  @ApiInput(materializeRulesInput)
  @ApiOutput(materializeRulesOutput)
  materializeRules(@Req() r: AuthRequest, @Body() b: unknown) {
    if (!this.recurring) throw new Error('RecurringAvailabilityService is required');
    return this.recurring.materialize(actorFrom(r), parse(materializeRulesInput, b ?? {}));
  }
  @Delete('teacher-availability-rules/:id')
  @HttpCode(204)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  async deleteRule(@Req() r: AuthRequest, @Param('id') raw: string) {
    if (!this.recurring) throw new Error('RecurringAvailabilityService is required');
    await this.recurring.remove(actorFrom(r), parse(id, raw));
  }
  @Get('lesson-slots') @ApiQueryInput(slotQuery) @ApiOutput(z.array(slotOutput)) slots(
    @Req() r: AuthRequest,
    @Query() q: unknown,
  ) {
    return this.availabilities.slots(actorFrom(r), parse(slotQuery, q));
  }
  @Get('public/teachers/:id/availability-preview')
  @PublicRoute()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiQueryInput(publicTeacherAvailabilityPreviewQuery)
  @ApiOutput(publicTeacherAvailabilityPreviewOutput)
  publicTeacherAvailabilityPreview(@Param('id') raw: string, @Query() q: unknown) {
    return this.availabilities.publicPreview(
      parse(id, raw),
      parse(publicTeacherAvailabilityPreviewQuery, q),
    );
  }
  @Get('enrollments/:id/booking-options')
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiQueryInput(bookingOptionsQuery)
  @ApiOutput(bookingOptionsOutput)
  bookingOptions(@Req() r: AuthRequest, @Param('id') raw: string, @Query() query: unknown) {
    return this.booking.options(
      actorFrom(r),
      parse(id, raw),
      parse(bookingOptionsQuery, query).teacher_id,
    );
  }
  @Post('lessons')
  @Idempotent()
  @ApiInput(bookingInput)
  @ApiOutput(lessonWithCreditsOutput, 201)
  async book(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(r);
    const now = this.clock.now().getTime();
    await this.bookingRequests.hit(`booking:user:${actor.id}`, now);
    const out = await this.booking.book(actor, parse(bookingInput, b), key);
    res.status(out.status);
    return out.body;
  }
  @Get('lessons') @ApiQueryInput(lessonQuery) @ApiOutput(pageOf(lessonOutput)) list(
    @Req() r: AuthRequest,
    @Query() q: unknown,
  ) {
    return this.lessons.list(actorFrom(r), parse(lessonQuery, q));
  }
  @Get('teacher/schedule.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @ApiQueryInput(teacherIcsQuery)
  @ApiProduces('text/calendar')
  @ApiResponse({
    status: 200,
    description: 'iCalendar schedule export',
    content: { 'text/calendar': { schema: { type: 'string' } } },
  })
  async exportTeacherIcs(
    @Req() r: AuthRequest,
    @Query() q: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.lessons.exportTeacherIcs(actorFrom(r), parse(teacherIcsQuery, q));
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return exported.body;
  }
  @Get('student/schedule.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @ApiQueryInput(teacherIcsQuery)
  @ApiProduces('text/calendar')
  @ApiResponse({
    status: 200,
    description: 'Student iCalendar schedule export',
    content: { 'text/calendar': { schema: { type: 'string' } } },
  })
  async exportStudentIcs(
    @Req() r: AuthRequest,
    @Query() q: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.lessons.exportStudentIcs(actorFrom(r), parse(teacherIcsQuery, q));
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return exported.body;
  }
  @Get('student/calendar-feed-token')
  @ApiOutput(studentCalendarFeedTokenOutput)
  studentCalendarFeedToken(@Req() r: AuthRequest) {
    return this.lessons.getOrCreateStudentCalendarFeedToken(actorFrom(r));
  }
  @Post('student/calendar-feed-token/rotate')
  @HttpCode(200)
  @ApiOutput(studentCalendarFeedTokenOutput)
  rotateStudentCalendarFeedToken(@Req() r: AuthRequest) {
    return this.lessons.rotateStudentCalendarFeedToken(actorFrom(r));
  }
  @Get('public/calendar-feed/:tokenFile')
  @PublicRoute()
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('text/calendar')
  @ApiResponse({
    status: 200,
    description: 'Subscribable student RFC 5545 iCalendar feed',
    content: { 'text/calendar': { schema: { type: 'string' } } },
  })
  async publicStudentCalendarFeed(
    @Param('tokenFile') tokenFile: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.lessons.publicStudentCalendarFeedIcs(tokenFile);
    res.setHeader('Content-Disposition', `inline; filename="${exported.filename}"`);
    return exported.body;
  }
  @Get('lessons/:id')
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(lessonDetailOutput)
  detail(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.lessons.detail(actorFrom(r), parse(id, raw));
  }
  @Post('lessons/:id/cancellations')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(cancellationInput)
  @ApiOutput(lessonWithCreditsOutput)
  async cancel(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (await this.state.cancel(actorFrom(r), parse(id, raw), parse(cancellationInput, b), key))
      .body;
  }
  @Post('lessons/:id/completions')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(completionInput)
  @ApiOutput(lessonWithCreditsOutput)
  async complete(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (await this.state.complete(actorFrom(r), parse(id, raw), parse(completionInput, b), key))
      .body;
  }
  @Patch('lessons/:id/meeting-link')
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(meetingInput)
  @ApiOutput(lessonOutput)
  meeting(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.state.meeting(actorFrom(r), parse(id, raw), parse(meetingInput, b));
  }
  @Post('lessons/bulk-meeting-link')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(bulkMeetingLinkInput)
  @ApiOutput(bulkMeetingLinkOutput)
  async bulkMeetingLink(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    const actor = actorFrom(r);
    const now = this.clock.now().getTime();
    await this.bookingRequests.hit(`bulk-meeting:teacher:${actor.id}`, now);
    return (await this.state.bulkApplyMeetingLink(actor, parse(bulkMeetingLinkInput, b), key)).body;
  }
  @Post('lessons/:id/reschedules')
  @Idempotent()
  @ApiInput(rescheduleInput)
  @ApiOutput(lessonWithCreditsOutput, 201)
  async reschedule(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(r);
    const now = this.clock.now().getTime();
    await this.bookingRequests.hit(`booking:user:${actor.id}`, now);
    const out = await this.reschedules.reschedule(
      actor,
      parse(id, raw),
      parse(rescheduleInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Post('lesson-series/preview')
  @HttpCode(200)
  @ApiInput(seriesPreviewInput)
  @ApiOutput(seriesPreviewDtoOutput)
  previewSeries(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.series.preview(actorFrom(r), parse(seriesPreviewInput, b));
  }
  @Post('lesson-series')
  @Idempotent()
  @ApiInput(seriesBookInput)
  @ApiOutput(seriesDtoOutput, 201)
  async bookSeries(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(r);
    const now = this.clock.now().getTime();
    await this.bookingRequests.hit(`booking:user:${actor.id}`, now);
    const out = await this.series.book(actor, parse(seriesBookInput, b), key);
    res.status(out.status);
    return out.body;
  }
}
