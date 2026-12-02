import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { RubricsService } from '../application/rubrics.service';
import {
  createRubricInput,
  rubricOutput,
  rubricQuery,
  rubricsListOutput,
  rubricVersionParam,
  updateRubricInput,
} from './rubric.contract';

@ApiTags('Rubrics')
@ApiCookieAuth()
@Controller('rubrics')
export class RubricsController {
  constructor(@Inject(RubricsService) private readonly rubrics: RubricsService) {}

  @Get()
  @ApiQueryInput(rubricQuery)
  @ApiOutput(rubricsListOutput)
  list(@Query() query: unknown) {
    return this.rubrics.list(parse(rubricQuery, query).include_inactive);
  }

  @Post(':version/approve')
  @HttpCode(200)
  @ApiOperation({
    description:
      'Approve a pending_specialist_review rubric version after specialist verification.',
  })
  @ApiOutput(rubricOutput)
  approve(@Req() req: AuthRequest, @Param('version') version: string) {
    return this.rubrics.approve(actorFrom(req), version);
  }
}

@ApiTags('Admin rubrics')
@ApiCookieAuth()
@Controller('admin/rubrics')
export class AdminRubricsController {
  constructor(@Inject(RubricsService) private readonly rubrics: RubricsService) {}

  @Post()
  @ApiOperation({
    description: 'Create or clone a rubric definition and criteria (requires academics.manage).',
  })
  @ApiInput(createRubricInput)
  @ApiOutput(rubricOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.rubrics.create(actorFrom(req), parse(createRubricInput, body));
  }

  @Patch(':version')
  @ApiOperation({
    description:
      'Edit rubric definition or criteria when no published assessment references the rubric version.',
  })
  @ApiInput(updateRubricInput)
  @ApiOutput(rubricOutput)
  update(@Req() req: AuthRequest, @Param('version') version: string, @Body() body: unknown) {
    return this.rubrics.update(
      actorFrom(req),
      parse(rubricVersionParam, version),
      parse(updateRubricInput, body),
    );
  }

  @Post(':version/archive')
  @HttpCode(200)
  @ApiOperation({
    description: 'Archive an active rubric version so it cannot be selected for new assessments.',
  })
  @ApiOutput(rubricOutput)
  archive(@Req() req: AuthRequest, @Param('version') version: string) {
    return this.rubrics.archive(actorFrom(req), parse(rubricVersionParam, version));
  }
}
