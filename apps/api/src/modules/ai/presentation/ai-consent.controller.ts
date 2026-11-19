import { Body, Controller, Get, Headers, Inject, Param, Put, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import { aiConsentInput, aiConsentOutput } from '../ai.dto';
import { AiService } from '../application/ai.service';

@ApiTags('AI assistant')
@ApiCookieAuth()
@Controller('enrollments/:id/ai-consent')
export class AiConsentController {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  @Get()
  @ApiOutput(aiConsentOutput)
  get(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.ai.getConsent(actorFrom(req), parse(id, enrollmentId));
  }

  @Put()
  @Idempotent()
  @ApiInput(aiConsentInput)
  @ApiOutput(aiConsentOutput)
  async update(
    @Req() req: AuthRequest,
    @Param('id') enrollmentId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.ai.setConsent(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(aiConsentInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
