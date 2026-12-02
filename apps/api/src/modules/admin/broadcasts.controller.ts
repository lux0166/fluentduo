import { Body, Controller, Get, Headers, Inject, Post, Query, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  broadcastListOutput,
  broadcastListQuery,
  broadcastOutput,
  createBroadcastInput,
} from './broadcasts.contract';
import { BroadcastsService } from './broadcasts.service';

@ApiTags('Admin broadcasts')
@ApiCookieAuth()
@Controller('admin/broadcasts')
export class BroadcastsController {
  constructor(@Inject(BroadcastsService) private readonly broadcasts: BroadcastsService) {}

  @Get()
  @ApiOperation({
    description: 'List previously sent admin broadcasts (requires notifications.broadcast).',
  })
  @ApiQueryInput(broadcastListQuery)
  @ApiOutput(broadcastListOutput)
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.broadcasts.list(actorFrom(req), parse(broadcastListQuery, query));
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    description:
      'Send an announcement broadcast to all/students/teachers and optionally enqueue emails.',
  })
  @ApiInput(createBroadcastInput)
  @ApiOutput(broadcastOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.broadcasts.create(
      actorFrom(req),
      parse(createBroadcastInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
