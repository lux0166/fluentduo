import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { ContentService } from './content.service';
import {
  contentAction,
  contentEdit,
  contentInput,
  contentOutput,
  contentPage,
  contentQuery,
} from './content.contract';
@ApiCookieAuth()
@ApiTags('Learning content')
@Controller('learning-content')
export class ContentController {
  constructor(@Inject(ContentService) private readonly content: ContentService) {}
  @Get()
  @ApiQueryInput(contentQuery)
  @ApiOutput(contentPage)
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.content.list(actorFrom(req), parse(contentQuery, query));
  }
  @Get(':id')
  @ApiOutput(contentOutput)
  detail(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.content.detail(actorFrom(req), parse(id, raw));
  }
  @Post()
  @ApiInput(contentInput)
  @ApiOutput(contentOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.content.create(actorFrom(req), parse(contentInput, body));
  }
  @Patch(':id')
  @ApiInput(contentEdit)
  @ApiOutput(contentOutput)
  edit(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.content.edit(actorFrom(req), parse(id, raw), parse(contentEdit, body));
  }
  @Post(':id/publications')
  @ApiInput(contentAction)
  @ApiOutput(contentOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async publish(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.content.action(
      actorFrom(req),
      parse(id, raw),
      parse(contentAction, body),
      'published',
      key,
    );
    res.status(result.status);
    return result.body;
  }
  @Post(':id/retirements')
  @ApiInput(contentAction)
  @ApiOutput(contentOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async retire(
    @Req() req: AuthRequest,
    @Param('id') raw: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.content.action(
      actorFrom(req),
      parse(id, raw),
      parse(contentAction, body),
      'retired',
      key,
    );
    res.status(result.status);
    return result.body;
  }
}
