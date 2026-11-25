import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiOutput } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { TeacherDashboardService } from '../application/teacher-dashboard.service';
import { teacherDashboardOutput } from './teacher-dashboard.contract';

@ApiCookieAuth()
@ApiTags('Teacher dashboard')
@Controller('teacher/dashboard')
export class TeacherDashboardController {
  constructor(
    @Inject(TeacherDashboardService) private readonly dashboard: TeacherDashboardService,
  ) {}

  @Get()
  @ApiOperation({
    description:
      'Teacher-scoped daily action hub snapshot in a single REPEATABLE READ, READ ONLY transaction.',
  })
  @ApiOutput(teacherDashboardOutput)
  overview(@Req() req: AuthRequest) {
    return this.dashboard.overview(actorFrom(req));
  }
}
