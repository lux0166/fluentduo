import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, parse } from '../../../bootstrap/input';
import {
  mfaChallengeOutput,
  mfaSetupOutput,
  mfaStatusOutput,
  mfaVerifyOutput,
} from '../../../bootstrap/output-schemas';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { MfaFlow, PasswordFlow } from '../../../shared/authorization/route-metadata';
import { MfaService } from '../application/mfa.service';
import { mfaCodeInput } from './identity.inputs';
import { z } from 'zod';

const mfaDisableOutput = z.object({ enabled: z.boolean() }).strict();

@ApiTags('identity')
@ApiCookieAuth()
@Controller('auth/mfa')
export class MfaController {
  constructor(@Inject(MfaService) private readonly mfa: MfaService) {}

  @Get('status')
  @ApiOperation({ description: 'Get current TOTP 2FA status for the authenticated user.' })
  @ApiOutput(mfaStatusOutput)
  status(@Req() req: AuthRequest) {
    return this.mfa.status(actorFrom(req));
  }

  @Post('setup')
  @ApiOperation({ description: 'Generate a new TOTP secret, otpauth URI, and recovery codes.' })
  @ApiOutput(mfaSetupOutput, 201)
  setup(@Req() req: AuthRequest) {
    return this.mfa.setup(actorFrom(req));
  }

  @Post('verify-enable')
  @HttpCode(200)
  @ApiOperation({
    description: 'Verify a 6-digit TOTP code to activate 2FA and revoke older sessions.',
  })
  @ApiInput(mfaCodeInput)
  @ApiOutput(mfaVerifyOutput)
  verifyEnable(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = parse(mfaCodeInput, body);
    return this.mfa.verifyEnable(actorFrom(req), input.code);
  }

  @MfaFlow()
  @PasswordFlow()
  @Post('challenge')
  @HttpCode(200)
  @ApiOperation({ description: 'Verify TOTP or single-use recovery code to complete MFA login.' })
  @ApiInput(mfaCodeInput)
  @ApiOutput(mfaChallengeOutput)
  challenge(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = parse(mfaCodeInput, body);
    return this.mfa.challenge(actorFrom(req), input.code);
  }

  @Post('disable')
  @HttpCode(200)
  @ApiOperation({
    description: 'Disable TOTP 2FA after verifying a current TOTP or recovery code.',
  })
  @ApiInput(mfaCodeInput)
  @ApiOutput(mfaDisableOutput)
  disable(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = parse(mfaCodeInput, body);
    return this.mfa.disable(actorFrom(req), input.code);
  }
}
