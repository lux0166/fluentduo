import { Controller, Get, Inject, Param, Query, Res } from '@nestjs/common';
import { ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf, publicCourseOutput, publicTeacherOutput } from '../../bootstrap/output-schemas';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import { publicCourseQuery, publicTeacherQuery } from './academics.dto';
import { AcademicsService } from './academics.service';

@ApiTags('PublicCatalog')
@Controller('public')
export class PublicCatalogController {
  constructor(@Inject(AcademicsService) private readonly service: AcademicsService) {}

  @PublicRoute()
  @Get('courses')
  @ApiQueryInput(publicCourseQuery)
  @ApiOutput(pageOf(publicCourseOutput))
  courses(@Query() query: unknown) {
    return this.service.publicCourses(parse(publicCourseQuery, query));
  }

  @PublicRoute()
  @Get('courses/:id')
  @ApiOutput(publicCourseOutput)
  course(@Param('id') rawId: string) {
    return this.service.publicCourse(parse(id, rawId));
  }

  @PublicRoute()
  @Get('teachers')
  @ApiQueryInput(publicTeacherQuery)
  @ApiOutput(pageOf(publicTeacherOutput))
  teachers(@Query() query: unknown) {
    return this.service.publicTeachers(parse(publicTeacherQuery, query));
  }

  @PublicRoute()
  @Get('teachers/:id')
  @ApiOutput(publicTeacherOutput)
  teacher(@Param('id') rawId: string) {
    return this.service.publicTeacher(parse(id, rawId));
  }

  @PublicRoute()
  @Get('teachers/:id/avatar')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp', 'image/gif')
  @ApiResponse({
    status: 200,
    description: 'Public teacher avatar image',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async teacherAvatar(@Param('id') rawId: string, @Res() res: Response) {
    const obj = await this.service.publicTeacherAvatar(parse(id, rawId));
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Length', String(obj.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(obj.body);
  }
}
