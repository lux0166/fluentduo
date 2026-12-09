import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PublicRoute } from '../shared/authorization/route-metadata';
import { Database } from '../shared/database/database';
import { AppError } from '../shared/errors/app-error';
import { z } from 'zod';
import { ApiOutput } from './input';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @PublicRoute() @Get() @ApiOutput(z.object({ status: z.literal('ok') })) root() {
    return { status: 'ok' };
  }
  @PublicRoute() @Get('live') @ApiOutput(z.object({ status: z.literal('ok') })) live() {
    return { status: 'ok' };
  }
  @PublicRoute() @Get('ready') @ApiOutput(z.object({ status: z.literal('ok') })) async ready() {
    try {
      await this.db.query('SELECT id FROM users LIMIT 0');
      return { status: 'ok' };
    } catch {
      throw new AppError(503, 'DATABASE_UNAVAILABLE');
    }
  }
}
