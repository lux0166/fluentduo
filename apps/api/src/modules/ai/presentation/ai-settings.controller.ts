import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  aiSettingsOutput,
  resetAiSettingsInput,
  testAiSettingsInput,
  testAiSettingsOutput,
  updateAiSettingsInput,
} from '../ai-settings.dto';
import { AiSettingsService } from '../application/ai-settings.service';

@ApiTags('Admin AI settings')
@ApiCookieAuth()
@Controller('admin/ai-settings')
export class AiSettingsController {
  constructor(@Inject(AiSettingsService) private readonly settings: AiSettingsService) {}

  @Get()
  @ApiOutput(aiSettingsOutput)
  get(@Req() req: AuthRequest) {
    return this.settings.getAdminView(actorFrom(req));
  }

  @Put()
  @Idempotent()
  @ApiInput(updateAiSettingsInput)
  @ApiOutput(aiSettingsOutput)
  async update(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.settings.updateSettings(
      actorFrom(req),
      parse(updateAiSettingsInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post('reset')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(resetAiSettingsInput)
  @ApiOutput(aiSettingsOutput, 200)
  async reset(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.settings.resetSettings(
      actorFrom(req),
      parse(resetAiSettingsInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post('test')
  @HttpCode(200)
  @ApiInput(testAiSettingsInput)
  @ApiOutput(testAiSettingsOutput, 200)
  test(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.settings.testConnection(actorFrom(req), parse(testAiSettingsInput, body));
  }
}
