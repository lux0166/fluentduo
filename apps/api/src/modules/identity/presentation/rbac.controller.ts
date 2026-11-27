import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { RbacService } from '../application/rbac.service';
import {
  adminPermissionsListOutput,
  adminRoleOutput,
  adminRolesListOutput,
  createAdminRoleInput,
  deleteAdminRoleQuery,
  updateAdminRoleInput,
} from './rbac.inputs';

@ApiTags('admin-rbac')
@ApiCookieAuth()
@Controller('admin')
export class RbacController {
  constructor(@Inject(RbacService) private readonly rbac: RbacService) {}

  @Get('permissions')
  @ApiOutput(adminPermissionsListOutput)
  listPermissions(@Req() request: AuthRequest) {
    return this.rbac.listPermissions(actorFrom(request));
  }

  @Get('roles')
  @ApiOutput(adminRolesListOutput)
  listRoles(@Req() request: AuthRequest) {
    return this.rbac.listRoles(actorFrom(request));
  }

  @Post('roles')
  @ApiInput(createAdminRoleInput)
  @ApiOutput(adminRoleOutput, 201)
  createRole(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.rbac.createRole(actorFrom(request), parse(createAdminRoleInput, body));
  }

  @Patch('roles/:id')
  @ApiInput(updateAdminRoleInput)
  @ApiOutput(adminRoleOutput)
  updateRole(@Req() request: AuthRequest, @Param('id') roleId: unknown, @Body() body: unknown) {
    return this.rbac.updateRole(
      actorFrom(request),
      parse(id, roleId),
      parse(updateAdminRoleInput, body),
    );
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @ApiQueryInput(deleteAdminRoleQuery)
  @ApiNoContentResponse()
  async deleteRole(
    @Req() request: AuthRequest,
    @Param('id') roleId: unknown,
    @Query() query: unknown,
    @Body() body: unknown,
  ): Promise<void> {
    const versionSource =
      query &&
      typeof query === 'object' &&
      'version' in query &&
      Reflect.get(query, 'version') !== undefined
        ? query
        : body &&
            typeof body === 'object' &&
            'version' in body &&
            Reflect.get(body, 'version') !== undefined
          ? body
          : query;
    const parsedQuery = parse(deleteAdminRoleQuery, versionSource);
    await this.rbac.deleteRole(actorFrom(request), parse(id, roleId), parsedQuery.version);
  }
}
