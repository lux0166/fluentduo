import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  assignExamPaperInput,
  checkPracticeQuestionInput,
  checkPracticeQuestionOutputSchema,
  createTeacherPaperInput,
  examAssignmentRecordOutputSchema,
  examAttemptOutputSchema,
  examAttemptRunnerOutputSchema,
  examPaperDetailOutputSchema,
  generateAiExamInput,
  saveAttemptAnswersInput,
  startExamAttemptInput,
  studentExamHubOutputSchema,
  studentExamHubQuery,
  submitExamAttemptInput,
  teacherAttemptsOutputSchema,
  teacherAttemptsQuery,
  teacherGradeAttemptInput,
  teacherPapersOutputSchema,
  updateTeacherPaperInput,
} from './exams.dto';
import { ExamsService } from './exams.service';

@ApiTags('Exams')
@ApiCookieAuth()
@Controller('exams')
export class ExamsController {
  constructor(@Inject(ExamsService) private readonly exams: ExamsService) {}

  @Get('student-hub')
  @ApiQueryInput(studentExamHubQuery)
  @ApiOutput(studentExamHubOutputSchema)
  studentHub(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = parse(studentExamHubQuery, query);
    return this.exams.listStudentHub(actorFrom(req), parsed.enrollment_id);
  }

  @Post('ai-generate')
  @ApiInput(generateAiExamInput)
  @ApiOutput(examPaperDetailOutputSchema, 201)
  generateAiExam(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.generateAiExam(actorFrom(req), parse(generateAiExamInput, body));
  }

  @Get('teacher/papers')
  @ApiOutput(teacherPapersOutputSchema)
  listTeacherPapers(@Req() req: AuthRequest) {
    return this.exams.listTeacherPapers(actorFrom(req));
  }

  @Post('teacher/papers')
  @ApiInput(createTeacherPaperInput)
  @ApiOutput(examPaperDetailOutputSchema, 201)
  createTeacherPaper(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.exams.createTeacherPaper(actorFrom(req), parse(createTeacherPaperInput, body));
  }

  @Patch('teacher/papers/:id')
  @ApiInput(updateTeacherPaperInput)
  @ApiOutput(examPaperDetailOutputSchema)
  updateTeacherPaper(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.updateTeacherPaper(
      actorFrom(req),
      parse(id, rawId),
      parse(updateTeacherPaperInput, body),
    );
  }

  @Post('teacher/papers/:id/assignments')
  @ApiInput(assignExamPaperInput)
  @ApiOutput(examAssignmentRecordOutputSchema, 201)
  assignPaper(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.assignPaper(
      actorFrom(req),
      parse(id, rawId),
      parse(assignExamPaperInput, body),
    );
  }

  @Get('teacher/attempts')
  @ApiQueryInput(teacherAttemptsQuery)
  @ApiOutput(teacherAttemptsOutputSchema)
  listTeacherAttempts(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.exams.listTeacherPendingAttempts(
      actorFrom(req),
      parse(teacherAttemptsQuery, query),
    );
  }

  @Post('teacher/attempts/:id/grade')
  @ApiInput(teacherGradeAttemptInput)
  @ApiOutput(examAttemptOutputSchema)
  gradeAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.gradeAttemptByTeacher(
      actorFrom(req),
      parse(id, rawId),
      parse(teacherGradeAttemptInput, body),
    );
  }

  @Get('papers/:id')
  @ApiOutput(examPaperDetailOutputSchema)
  getPaper(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.exams.getPaper(actorFrom(req), parse(id, rawId));
  }

  @Post('papers/:id/attempts')
  @ApiInput(startExamAttemptInput)
  @ApiOutput(examAttemptRunnerOutputSchema, 201)
  startAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.startAttempt(
      actorFrom(req),
      parse(id, rawId),
      parse(startExamAttemptInput, body),
    );
  }

  @Get('attempts/:id')
  @ApiOutput(examAttemptRunnerOutputSchema)
  getAttempt(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.exams.getAttempt(actorFrom(req), parse(id, rawId));
  }

  @Patch('attempts/:id/answers')
  @ApiInput(saveAttemptAnswersInput)
  @ApiOutput(examAttemptOutputSchema)
  saveAnswers(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.saveAttemptAnswers(
      actorFrom(req),
      parse(id, rawId),
      parse(saveAttemptAnswersInput, body),
    );
  }

  @Post('attempts/:id/check-question')
  @ApiInput(checkPracticeQuestionInput)
  @ApiOutput(checkPracticeQuestionOutputSchema)
  checkQuestion(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.checkPracticeQuestion(
      actorFrom(req),
      parse(id, rawId),
      parse(checkPracticeQuestionInput, body),
    );
  }

  @Post('attempts/:id/submit')
  @ApiInput(submitExamAttemptInput)
  @ApiOutput(examAttemptRunnerOutputSchema)
  submitAttempt(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.exams.submitAttempt(
      actorFrom(req),
      parse(id, rawId),
      parse(submitExamAttemptInput, body),
    );
  }
}
