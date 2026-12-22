import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  observationInput,
  observationOutput,
  decisionInput,
  decisionOutput,
  verificationOutput,
} from './placement-verification.schemas';
import { PlacementVerificationService } from './placement-verification.service';

@ApiTags('first-conversation')
@ApiCookieAuth()
@Controller('lessons/:id')
export class PlacementVerificationController {
  constructor(
    @Inject(PlacementVerificationService) private readonly service: PlacementVerificationService,
  ) {}
  @Get('placement-verification')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(verificationOutput)
  get(@Req() req: AuthRequest, @Param('id') lesson: string) {
    return this.service.get(actorFrom(req), parse(id, lesson));
  }
  @Post('placement-observations')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Idempotent()
  @ApiInput(observationInput)
  @ApiOutput(observationOutput)
  recordObservation(@Req() req: AuthRequest, @Param('id') lesson: string, @Body() body: unknown) {
    return this.service.recordObservation(
      actorFrom(req),
      parse(id, lesson),
      parse(observationInput, body),
      req.get('idempotency-key'),
    );
  }
  @Post('placement-decision')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Idempotent()
  @ApiInput(decisionInput)
  @ApiOutput(decisionOutput)
  reviewPlacement(@Req() req: AuthRequest, @Param('id') lesson: string, @Body() body: unknown) {
    return this.service.reviewPlacement(
      actorFrom(req),
      parse(id, lesson),
      parse(decisionInput, body),
      req.get('idempotency-key'),
    );
  }
}
