import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiInput, ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import {
  assignPhraseModuleInput,
  assignVideoDrillInput,
  listPhraseModulesQuery,
  listVideoDrillsQuery,
  phraseModuleItemOutput,
  phraseModulesListOutput,
  updatePhraseModuleProgressInput,
  updateVideoDrillProgressInput,
  videoDrillItemOutput,
  videoDrillModeProgressOutput,
  videoDrillsListOutput,
} from '../ai-practice.dto';
import { AiLearningStudioService } from '../application/ai-learning-studio.service';

const moduleKeySchema = z.string().trim().min(1).max(80);
const videoKeySchema = z.string().trim().min(1).max(120);

const moduleKeyParam = {
  name: 'moduleKey',
  required: true,
  schema: { type: 'string' },
} as const;

const videoKeyParam = {
  name: 'videoKey',
  required: true,
  schema: { type: 'string' },
} as const;

@ApiTags('AI self-practice')
@ApiCookieAuth()
@Controller('ai-practice')
export class AiLearningStudioController {
  constructor(@Inject(AiLearningStudioService) private readonly studio: AiLearningStudioService) {}

  @Get('phrase-modules')
  @ApiQueryInput(listPhraseModulesQuery)
  @ApiOutput(phraseModulesListOutput)
  listPhraseModules(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.studio.listPhraseModules(actorFrom(req), parse(listPhraseModulesQuery, query));
  }

  @Put('phrase-modules/:moduleKey/progress')
  @ApiParam(moduleKeyParam)
  @ApiInput(updatePhraseModuleProgressInput)
  @ApiOutput(phraseModuleItemOutput)
  updatePhraseModuleProgress(
    @Req() req: AuthRequest,
    @Param('moduleKey') moduleKey: string,
    @Body() body: unknown,
  ) {
    return this.studio.updatePhraseModuleProgress(
      actorFrom(req),
      parse(moduleKeySchema, moduleKey),
      parse(updatePhraseModuleProgressInput, body),
    );
  }

  @Post('phrase-modules/:moduleKey/assign')
  @HttpCode(200)
  @ApiParam(moduleKeyParam)
  @ApiInput(assignPhraseModuleInput)
  @ApiOutput(phraseModuleItemOutput, 200)
  assignPhraseModule(
    @Req() req: AuthRequest,
    @Param('moduleKey') moduleKey: string,
    @Body() body: unknown,
  ) {
    return this.studio.assignPhraseModule(
      actorFrom(req),
      parse(moduleKeySchema, moduleKey),
      parse(assignPhraseModuleInput, body),
    );
  }

  @Get('video-drills')
  @ApiQueryInput(listVideoDrillsQuery)
  @ApiOutput(videoDrillsListOutput)
  listVideoDrills(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.studio.listVideoDrills(actorFrom(req), parse(listVideoDrillsQuery, query));
  }

  @Put('video-drills/:videoKey/progress')
  @ApiParam(videoKeyParam)
  @ApiInput(updateVideoDrillProgressInput)
  @ApiOutput(videoDrillModeProgressOutput)
  updateVideoDrillProgress(
    @Req() req: AuthRequest,
    @Param('videoKey') videoKey: string,
    @Body() body: unknown,
  ) {
    return this.studio.updateVideoDrillProgress(
      actorFrom(req),
      parse(videoKeySchema, videoKey),
      parse(updateVideoDrillProgressInput, body),
    );
  }

  @Post('video-drills/assign')
  @HttpCode(201)
  @ApiInput(assignVideoDrillInput)
  @ApiOutput(videoDrillItemOutput, 201)
  assignVideoDrill(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.studio.assignVideoDrill(actorFrom(req), parse(assignVideoDrillInput, body));
  }
}
