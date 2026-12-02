import { Body, Controller, Get, Inject, Put, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  platformSettingsListOutput,
  updatePlatformSettingsInput,
} from './platform-settings.contract';
import { PlatformSettingsService } from './platform-settings.service';

@ApiTags('Admin platform settings')
@ApiCookieAuth()
@Controller('admin/platform-settings')
export class PlatformSettingsController {
  constructor(
    @Inject(PlatformSettingsService) private readonly settings: PlatformSettingsService,
  ) {}

  @Get()
  @ApiOperation({
    description: 'List dynamic platform operational policy settings (requires settings.manage).',
  })
  @ApiOutput(platformSettingsListOutput)
  list(@Req() req: AuthRequest) {
    return this.settings.listAdmin(actorFrom(req));
  }

  @Put()
  @ApiOperation({
    description:
      'Update dynamic platform policy settings with optimistic version checks and immediate cache invalidation.',
  })
  @ApiInput(updatePlatformSettingsInput)
  @ApiOutput(platformSettingsListOutput)
  update(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.settings.updateAdmin(actorFrom(req), parse(updatePlatformSettingsInput, body));
  }
}
