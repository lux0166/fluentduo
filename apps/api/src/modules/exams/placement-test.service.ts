import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import type { Skill } from '../learning/learning.public';
import { ExamContentStore } from './exam-content.store';
import type { CefrLevel, ExamOption, ExamQuestionType, ExamTrack } from './exams.dto';
import type { ExamQuestionRecord } from './exams.policy';
import type { PlacementTrack } from './placement-test.dto';
import {
  gradePlacementSubmission,
  PLACEMENT_TRACK_META,
  selectPlacementQuestions,
  type PlacementPaperCandidate,
} from './placement-test.policy';

interface BankPaperRow {
  id: string;
  title: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  content_r2_key: string | null;
}

interface InlineQuestionRow {
  id: string;
  paper_id: string;
  order_index: number;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[] | unknown;
  correct_answer: string | null;
  explanation: string;
  points: number;
}

@Injectable()
export class PlacementTestService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(ExamContentStore) private readonly contentStore: ExamContentStore,
  ) {}

  private async loadCandidatePapers(): Promise<PlacementPaperCandidate[]> {
    const papers = (
      await this.db.query<BankPaperRow>(
        `SELECT id, title, exam_track, cefr_level, content_r2_key
         FROM exam_papers
         WHERE source_type = 'bank' AND status = 'published'
         ORDER BY (content_r2_key IS NOT NULL) DESC, cefr_level ASC, created_at ASC, id ASC
         LIMIT 24`,
      )
    ).rows;

    if (papers.length === 0) {
      return [];
    }

    const paperIds = papers.map((p) => p.id);
    const inlineRows = (
      await this.db.query<InlineQuestionRow>(
        `SELECT id, paper_id, order_index, skill, question_type, passage, prompt, options, correct_answer, explanation, points
         FROM exam_questions
         WHERE paper_id = ANY($1::uuid[])
         ORDER BY paper_id ASC, order_index ASC`,
        [paperIds],
      )
    ).rows;

    const inlineByPaper = new Map<string, ExamQuestionRecord[]>();
    for (const row of inlineRows) {
      const list = inlineByPaper.get(row.paper_id) ?? [];
      list.push({
        id: row.id,
        order_index: row.order_index,
        skill: row.skill,
        question_type: row.question_type,
        passage: row.passage,
        prompt: row.prompt,
        options: Array.isArray(row.options) ? (row.options as ExamOption[]) : [],
        correct_answer: row.correct_answer,
        explanation: row.explanation,
        points: row.points,
      });
      inlineByPaper.set(row.paper_id, list);
    }

    return Promise.all(
      papers.map(async (paper): Promise<PlacementPaperCandidate> => {
        const inline = inlineByPaper.get(paper.id) ?? [];
        const questions = await this.contentStore.readPaperQuestionsOrFallback(
          inline,
          paper.content_r2_key,
        );
        const loadedFromR2 =
          Boolean(paper.content_r2_key) &&
          this.contentStore.isActive &&
          questions.some((q) => q.prompt.trim() !== '[R2]');
        return {
          id: paper.id,
          title: paper.title,
          exam_track: paper.exam_track,
          cefr_level: paper.cefr_level,
          content_r2_key: paper.content_r2_key,
          loaded_from_r2: loadedFromR2,
          questions,
        };
      }),
    );
  }

  async getTest(track: PlacementTrack) {
    const candidates = await this.loadCandidatePapers();
    const selected = selectPlacementQuestions(candidates, track, 12);
    if (selected.length === 0) {
      throw new AppError(404, 'PLACEMENT_BANK_UNAVAILABLE');
    }

    const meta = PLACEMENT_TRACK_META[track];
    const usedPapersMap = new Map<
      string,
      { paper_id: string; title: string; cefr_level: CefrLevel; r2_key: string | null }
    >();
    let anyR2 = false;

    for (const q of selected) {
      if (q.loaded_from_r2) anyR2 = true;
      if (!usedPapersMap.has(q.paper_id)) {
        usedPapersMap.set(q.paper_id, {
          paper_id: q.paper_id,
          title: q.paper_title,
          cefr_level: q.cefr_level,
          r2_key: q.r2_key,
        });
      }
    }

    return {
      track,
      title: meta.title,
      subtitle: meta.subtitle,
      estimated_minutes: meta.estimatedMinutes,
      source: anyR2 ? ('r2' as const) : ('database' as const),
      r2_papers_used: [...usedPapersMap.values()],
      questions: selected.map((q) => ({
        id: q.id,
        paper_id: q.paper_id,
        order_index: q.order_index,
        cefr_level: q.cefr_level,
        skill: q.skill,
        question_type: q.question_type,
        passage: q.passage,
        prompt: q.prompt,
        options: q.options,
        points: q.points,
      })),
    };
  }

  async submitTest(
    actor: Actor,
    input: { track: PlacementTrack; answers: Record<string, string> },
  ) {
    const candidates = await this.loadCandidatePapers();
    const selected = selectPlacementQuestions(candidates, input.track, 12);
    if (selected.length === 0) {
      throw new AppError(404, 'PLACEMENT_BANK_UNAVAILABLE');
    }

    const graded = gradePlacementSubmission(selected, input.answers);
    const anyR2 = selected.some((q) => q.loaded_from_r2);

    if (actor.roles.includes('student')) {
      await this.db
        .query(
          `UPDATE student_profiles
           SET cefr_target = COALESCE(cefr_target, $2),
               version = version + 1
           WHERE user_id = $1 AND cefr_target IS NULL`,
          [actor.id, graded.recommended_target_level],
        )
        .catch(() => undefined);
    }

    return {
      track: input.track,
      source: anyR2 ? ('r2' as const) : ('database' as const),
      ...graded,
    };
  }
}
