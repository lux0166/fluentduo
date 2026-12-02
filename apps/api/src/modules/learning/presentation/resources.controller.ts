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
import { assignmentOutput, pageOf } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { ResourcesService } from '../application/resources.service';
import {
  cloneTemplateInput,
  teachingResourceEditInput,
  teachingResourceInput,
  teachingResourceOutput,
  teachingResourceQuery,
} from './resources.contract';

@ApiTags('Teaching Resources')
@ApiCookieAuth()
@Controller()
export class ResourcesController {
  constructor(@Inject(ResourcesService) private readonly resources: ResourcesService) {}

  @Get('teaching-resources')
  @ApiQueryInput(teachingResourceQuery)
  @ApiOutput(pageOf(teachingResourceOutput))
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.resources.list(actorFrom(req), parse(teachingResourceQuery, query));
  }

  @Get('teaching-resources/:id')
  @ApiOutput(teachingResourceOutput)
  get(@Req() req: AuthRequest, @Param('id') resourceId: string) {
    return this.resources.get(actorFrom(req), parse(id, resourceId));
  }

  @Post('teaching-resources')
  @ApiInput(teachingResourceInput)
  @ApiOutput(teachingResourceOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.resources.create(actorFrom(req), parse(teachingResourceInput, body));
  }

  @Patch('teaching-resources/:id')
  @ApiInput(teachingResourceEditInput)
  @ApiOutput(teachingResourceOutput)
  update(@Req() req: AuthRequest, @Param('id') resourceId: string, @Body() body: unknown) {
    return this.resources.update(
      actorFrom(req),
      parse(id, resourceId),
      parse(teachingResourceEditInput, body),
    );
  }

  @Delete('teaching-resources/:id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  remove(@Req() req: AuthRequest, @Param('id') resourceId: string) {
    return this.resources.remove(actorFrom(req), parse(id, resourceId));
  }

  @Post('assignments/from-template/:templateId')
  @ApiInput(cloneTemplateInput)
  @ApiOutput(assignmentOutput, 201)
  cloneToAssignment(
    @Req() req: AuthRequest,
    @Param('templateId') templateId: string,
    @Body() body: unknown,
  ) {
    return this.resources.cloneToAssignment(
      actorFrom(req),
      parse(id, templateId),
      parse(cloneTemplateInput, body),
    );
  }
}
