import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiOutput, ApiQueryInput, id, instant, parse } from '../../../bootstrap/input';
import { progressOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { ProgressService } from '../application/progress.service';
import { CEFR_LEVELS } from '../domain/rubrics';
import { progressQuery } from './learning-input';

const timelineSkillScore = z.number().min(0).max(100).nullable();

export const progressTimelinePointOutput = z
  .object({
    id: z.string(),
    recorded_at: instant,
    source: z.enum(['placement', 'assessment', 'pce_stage5', 'exam', 'lesson_milestone']),
    label: z.string(),
    cefr_level: z.enum(CEFR_LEVELS).nullable(),
    overall_score: timelineSkillScore,
    skills: z
      .object({
        listening: timelineSkillScore,
        speaking: timelineSkillScore,
        reading: timelineSkillScore,
        writing: timelineSkillScore,
      })
      .strict(),
  })
  .strict();

export const progressTimelineOutput = z
  .object({
    enrollment_id: id,
    current_cefr: z.enum(CEFR_LEVELS).nullable(),
    target_cefr: z.enum(CEFR_LEVELS).nullable(),
    total_completed_lessons: z.number().int().nonnegative(),
    total_study_hours: z.number().nonnegative(),
    reassessment_due: z.boolean(),
    lessons_since_last_assessment: z.number().int().nonnegative(),
    recommended_cadence_lessons: z.number().int().positive(),
    next_milestone_label: z.string(),
    points: z.array(progressTimelinePointOutput),
  })
  .strict();

@ApiTags('Progress')
@ApiCookieAuth()
@Controller('enrollments/:id/progress')
export class ProgressController {
  constructor(@Inject(ProgressService) private readonly progress: ProgressService) {}

  @ApiQueryInput(progressQuery)
  @ApiOutput(progressOutput)
  @Get()
  get(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Query() query: unknown) {
    return this.progress.get(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(progressQuery, query).rubric_version,
    );
  }

  @ApiOutput(progressTimelineOutput)
  @Get('timeline')
  getTimeline(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.progress.getTimeline(actorFrom(req), parse(id, enrollmentId));
  }
}
