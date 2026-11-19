import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  aiDecisionResultOutput,
  aiJobListOutput,
  aiJobOutput,
  createAiJobInput,
  decideAiJobInput,
  listAiJobsQuery,
} from '../ai.dto';
import { AiService } from '../application/ai.service';

@ApiTags('AI assistant')
@ApiCookieAuth()
@Controller('ai-jobs')
export class AiController {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  @Post()
  @Idempotent()
  @ApiInput(createAiJobInput)
  @ApiOutput(aiJobOutput, 201)
  @ApiOutput(aiJobOutput, 200)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.ai.createJob(actorFrom(req), parse(createAiJobInput, body), key);
    response.status(result.status);
    return result.body;
  }

  @Get()
  @ApiQueryInput(listAiJobsQuery)
  @ApiOutput(aiJobListOutput)
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.ai.listJobs(actorFrom(req), parse(listAiJobsQuery, query));
  }

  @Get(':id')
  @ApiOutput(aiJobOutput)
  get(@Req() req: AuthRequest, @Param('id') jobId: string) {
    return this.ai.getJob(actorFrom(req), parse(id, jobId));
  }

  @Post(':id/decisions')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(decideAiJobInput)
  @ApiOutput(aiDecisionResultOutput)
  async decide(
    @Req() req: AuthRequest,
    @Param('id') jobId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.ai.decideJob(
      actorFrom(req),
      parse(id, jobId),
      parse(decideAiJobInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
