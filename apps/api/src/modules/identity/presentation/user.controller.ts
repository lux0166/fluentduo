import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { pageOf, userOutput } from '../../../bootstrap/output-schemas';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { UserService } from '../application/user.service';
import {
  createUserInput,
  listUsersInput,
  patchUserInput,
  resetPasswordInput,
  updateUserRolesInput,
} from './identity.inputs';

@ApiTags('users')
@ApiCookieAuth()
@Controller('users')
export class UserController {
  constructor(@Inject(UserService) private readonly users: UserService) {}
  @ApiQueryInput(listUsersInput)
  @ApiOutput(pageOf(userOutput))
  @Get()
  list(@Req() request: AuthRequest, @Query() query: unknown) {
    return this.users.list(actorFrom(request), parse(listUsersInput, query));
  }
  @Get(':id')
  @ApiOutput(userOutput)
  detail(@Req() request: AuthRequest, @Param('id') userId: unknown) {
    return this.users.detail(actorFrom(request), parse(id, userId));
  }
  @Post()
  @ApiInput(createUserInput)
  @ApiOutput(userOutput, 201)
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.users.create(actorFrom(request), parse(createUserInput, body));
  }
  @Patch(':id')
  @ApiInput(patchUserInput)
  @ApiOutput(userOutput)
  patch(@Req() request: AuthRequest, @Param('id') userId: unknown, @Body() body: unknown) {
    return this.users.patch(actorFrom(request), parse(id, userId), parse(patchUserInput, body));
  }
  @Put(':id/roles')
  @ApiInput(updateUserRolesInput)
  @ApiOutput(userOutput)
  updateRoles(@Req() request: AuthRequest, @Param('id') userId: unknown, @Body() body: unknown) {
    return this.users.updateRoles(
      actorFrom(request),
      parse(id, userId),
      parse(updateUserRolesInput, body),
    );
  }
  @Post(':id/password-resets')
  @HttpCode(204)
  @ApiInput(resetPasswordInput)
  @ApiNoContentResponse()
  async reset(
    @Req() request: AuthRequest,
    @Param('id') userId: unknown,
    @Body() body: unknown,
  ): Promise<void> {
    const input = parse(resetPasswordInput, body);
    await this.users.resetPassword(
      actorFrom(request),
      parse(id, userId),
      input.temporary_password,
      input.version,
      input.reason,
    );
  }
}
