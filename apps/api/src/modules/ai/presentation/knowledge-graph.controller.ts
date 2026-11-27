import { Controller, Get, Inject, Param, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { KnowledgeGraphService } from '../application/knowledge-graph.service';
import { knowledgeGraphOutput } from '../knowledge-graph.dto';

@ApiTags('AI assistant')
@ApiCookieAuth()
@Controller('enrollments/:id/knowledge-graph')
export class KnowledgeGraphController {
  constructor(
    @Inject(KnowledgeGraphService) private readonly knowledgeGraph: KnowledgeGraphService,
  ) {}

  @Get()
  @ApiOutput(knowledgeGraphOutput)
  get(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.knowledgeGraph.getGraph(actorFrom(req), parse(id, enrollmentId));
  }
}
