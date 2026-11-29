import { Body, Controller, Get, Header, HttpCode, Inject, Patch, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, parse } from '../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { firstConversationInput, firstConversationOutput } from './first-conversation.schemas';
import { FirstConversationService } from './first-conversation.service';

@ApiTags('first-conversation')
@ApiCookieAuth()
@Controller('student/first-conversation')
export class FirstConversationController {
  constructor(
    @Inject(FirstConversationService) private readonly sessions: FirstConversationService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOutput(firstConversationOutput)
  get(@Req() request: AuthRequest) {
    return this.sessions.get(actorFrom(request));
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  @Idempotent()
  @ApiInput(firstConversationInput)
  @ApiNoContentResponse({ description: 'Onboarding session updated' })
  update(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.sessions.update(
      actorFrom(request),
      parse(firstConversationInput, body),
      request.get('idempotency-key'),
    );
  }
}
