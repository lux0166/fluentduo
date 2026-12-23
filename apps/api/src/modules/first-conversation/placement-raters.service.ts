import { fallbackEnabled, withRaterFallback } from './placement-fallback';
import { publicPlacement, rosterAllows } from '../../shared/config/placement-canary';
import { PlacementQaRelay } from './placement-qa-relay';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type SqlClient } from '../../shared/database/database';
import { AiProviderException, LiveOpenAiCompatibleAdapter } from '../ai/infrastructure/ai-provider';
import type { AiObjectiveScoringSummary } from './ai-assessment.policy';
import { readingEvidence, readingCondition, type Slot } from './placement-simulators';
import { workerEnabled } from './placement-queue';
import { combineRatings, type PlacementRating } from './placement-prediction.policy';

const rubric = 'office-schedule-v1';
const promptVersion = 'blind-office-v4';
type Skill = 'reading' | 'speaking';
type Phase = 'before' | 'after';
const output = z.strictObject({
  skill: z.enum(['reading', 'speaking']),
  prediction: z.enum(['pass', 'fail', 'insufficient']),
  priority: z.enum(['reading', 'speaking']).nullable(),
  evidence_ids: z.array(z.string()).min(1).max(16),
  next_task_id: z.enum(['verify-office-reading', 'verify-office-speaking']),
  reason_vi: z.string().trim().min(5).max(400),
});
// Quiz references cannot substitute for either independently checked fact.
function evidencePair(skill: Skill) {
  return [skill + '-day', skill + '-time'] as const;
}
function ratingSchema(phase: Phase, required: readonly string[], qaQuizIds?: readonly string[]) {
  if (phase === 'before' && qaQuizIds?.length) {
    // NVIDIA rejects uniqueItems. Enforce uniqueness on receipt, as for other ratings.
    const ids = z.array(z.enum(qaQuizIds)).min(1).max(Math.min(16, qaQuizIds.length));
    return z.toJSONSchema(
      output.extend({
        skill: z.literal('reading'),
        priority: z.literal('reading').nullable(),
        next_task_id: z.literal('verify-office-reading'),
        evidence_ids: ids,
      }),
      { target: 'draft-7' },
    );
  }
  const contract =
    phase === 'before'
      ? output
      : output.extend({
          evidence_ids: z.array(z.enum(required)).length(required.length),
        });
  return z.toJSONSchema(contract, { target: 'draft-7' });
}
class InvalidEvidence extends Error {}
function failureCode(error: unknown) {
  if (error instanceof InvalidEvidence) return 'RATING_EVIDENCE_INVALID';
  if (error instanceof z.ZodError) return 'RATING_OUTPUT_INVALID';
  if (error instanceof AiProviderException) {
    if (error.code === 'AI_PROVIDER_TIMEOUT') return 'RATING_TIMEOUT';
    if (error.code === 'AI_INVALID_OUTPUT') return 'RATING_OUTPUT_INVALID';
    return 'RATING_PROVIDER_ERROR';
  }
  return 'RATING_UNAVAILABLE';
}
const task = (skill: Skill) => 'verify-office-' + skill;
const kind = (phase: Phase, skill: Skill) => 'rate_' + skill + '_' + phase;
const condition = (phase: Phase, skill: Skill) =>
  phase === 'before' ? readingCondition : 'independent:' + skill;
type Snapshot = {
  required: readonly string[];
  version: string;
  inputRev: number;
  hash: string;
  payload: string;
  describe: (ids: string[]) => string;
  ids: string[];
  enrollment: string;
};
type Verdict = z.infer<typeof output>;
interface RatingRow {
  slot: Slot;
  model: string;
  prediction: Verdict['prediction'];
  priority: Skill | null;
  reason_vi: string;
  evidenceHash: string;
  revision: number;
}

class StaleRating extends Error {}
@Injectable()
export class PlacementRatersService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(PlacementQaRelay) private readonly relay?: PlacementQaRelay,
  ) {}
  enabled() {
    const e = this.config.env;
    if (this.relay) return this.relay.active(e);
    return (
      workerEnabled(this.config) &&
      e.PLACEMENT_PILOT_ENABLED &&
      e.PLACEMENT_EVIDENCE_ENABLED &&
      e.PLACEMENT_RATERS_LIVE &&
      e.AI_ENABLED &&
      e.AI_EXECUTION_MODE === 'live'
    );
  }
  private channels() {
    if (this.relay) return [this.relay.channel('A'), this.relay.channel('B')];
    const e = this.config.env;
    const a = e.PLACEMENT_RATER_A_MODEL,
      b = e.PLACEMENT_RATER_B_MODEL;
    // Reject obvious aliases, including identical model names behind different gateways.
    const identity = (v: string) => v.toLowerCase().split('/').at(-1)?.split(':')[0];
    if (a && b && identity(a) === identity(b)) return [];
    return (['A', 'B'] as const).flatMap((slot) => {
      const url = e[`PLACEMENT_RATER_${slot}_URL`],
        key = e[`PLACEMENT_RATER_${slot}_KEY`],
        model = e[`PLACEMENT_RATER_${slot}_MODEL`];
      if (!url || !key || !model) return [];
      return [
        {
          slot,
          model,
          adapter: new LiveOpenAiCompatibleAdapter(url, key, model, 15000, fetch, undefined, {
            maxRetries: 0,
            requireExactModel: true,
          }),
        },
      ];
    });
  }
  // All model inputs are built from an allowlist. No teacher prose, student text,
  // keys, assisted trials, transfer outcomes or rater decisions enter a prompt.
  private async snapshot(
    sql: SqlClient,
    id: string,
    phase: Phase,
    skill: Skill,
    lock = false,
  ): Promise<Snapshot | null> {
    if (!this.enabled() || (phase === 'before' && skill !== 'reading')) return null;
    const p = (
      await sql.query<{ revision: number; source: string; student_id: string; state: string }>(
        `SELECT revision,source,student_id,state FROM placement_attempts WHERE id=$1 AND state<>'closed' ${lock ? 'FOR SHARE' : ''}`,
        [id],
      )
    ).rows[0];
    if (!p || !rosterAllows(this.config.env, p.student_id)) return null;
    if (
      (
        await sql.query(
          "SELECT 1 FROM placement_decisions WHERE attempt_id=$1 AND status='confirmed'",
          [id],
        )
      ).rowCount
    )
      return null;
    const active = (
      await sql.query<{ active_attempt_id: string }>(
        'SELECT active_attempt_id FROM first_conversation_assessments WHERE student_id=$1',
        [p.student_id],
      )
    ).rows[0]?.active_attempt_id;
    if (p.source === 'direct' ? !!active : active !== id || p.state !== 'submitted') return null;
    const sub = (
      await sql.query<{ objective_result: AiObjectiveScoringSummary; input_revision: number }>(
        'SELECT objective_result,input_revision FROM placement_submissions WHERE attempt_id=$1',
        [id],
      )
    ).rows[0];
    const quiz = skill === 'reading' && sub ? readingEvidence(sub.objective_result).fields : [];
    let independent = null;
    let inputRev = p.revision;
    let enrollment: string | undefined;
    const fields: { id: string; correct: boolean; answered: boolean | null; section: string }[] = [
      ...quiz,
    ];
    if (phase === 'before') {
      if (!sub || p.revision !== sub.input_revision + 1) return null;
      inputRev = sub.input_revision;
      const enrollments = await sql.query<{ id: string }>(
        "SELECT id FROM enrollments WHERE student_id=$1 AND status='active' LIMIT 2",
        [p.student_id],
      );
      if (enrollments.rows.length !== 1) return null;
      enrollment = enrollments.rows[0]?.id;
    } else {
      const obs = await sql.query<{
        revision: number;
        enrollment_id: string;
        skill: Skill;
        completed: boolean | null;
        correct: number | null;
        total: number;
        missed: string[];
      }>(
        `SELECT o.revision,l.enrollment_id,o.skill,(o.result->>'completed')::boolean completed,(o.result->>'correct')::int correct,
 (o.result->>'total')::int total,o.result->'missedRequired' missed
 FROM placement_observations o JOIN lessons l ON l.id=o.lesson_id
 WHERE o.attempt_id=$1 AND o.phase='independent' AND o.skill IN ('reading','speaking') AND o.revision<=$2 AND l.status IN ('scheduled','completed')
 AND NOT EXISTS(SELECT 1 FROM placement_observations c WHERE c.replaces_id=o.id)
 ORDER BY o.revision ${lock ? 'FOR SHARE OF l' : ''}`,
        [id, p.revision],
      );
      // Assisted or transfer observations do not change either blind input.
      const latest = obs.rows.at(-1);
      if (!latest) return null;
      inputRev = latest.revision;
      const row = obs.rows.filter((o) => o.skill === skill).at(-1);
      const other = obs.rows.filter((o) => o.skill !== skill).at(-1);
      if (other?.completed == null || other.correct == null) return null;
      if (!row || row.completed === null || row.correct === null) return null;
      enrollment = row.enrollment_id;
      independent = {
        required: ['day', 'time'],
        required_correct: 2 - row.missed.length,
        correct: row.correct,
        total: row.total,
        completed: row.completed,
      };
      for (const name of ['day', 'time'])
        fields.push({
          id: skill + '-' + name,
          // A miss can be an omission or a wrong value. No transcript is available.
          answered: row.missed.includes(name) ? null : true,
          correct: !row.missed.includes(name),
          section: 'independent',
        });
    }
    if (!enrollment || !fields.length) return null;
    const consent = await sql.query(
      `SELECT 1 FROM ai_consents c JOIN enrollments e ON c.enrollment_id=e.id
 WHERE e.id=$1 AND e.student_id=$2 AND c.student_id=e.student_id AND e.status='active' AND c.allowed AND c.updated_by=c.student_id
 ${lock ? 'FOR SHARE OF c,e' : ''}`,
      [enrollment, p.student_id],
    );
    if (!consent.rowCount) return null;
    const revision =
      phase === 'after' && skill === 'reading' ? this.relay?.revisionFor(id) : undefined;
    const required: string[] = [...evidencePair(skill)];
    if (revision) {
      for (const field of ['day', 'time'] as const) {
        const name = 'revision-' + field;
        required.push(name);
        fields.push({
          id: name,
          section: 'second_update',
          answered: revision[field] ? true : null,
          correct: revision[field],
        });
      }
    }
    const version = revision ? 'qa-office-revision-v1' : promptVersion;
    const evidence = {
      goal: 'Confirm the changed meeting day and time without help',
      skill,
      phase,
      rubric,
      quiz: quiz.length
        ? {
            total: quiz.length,
            answered: quiz.filter((q) => q.answered).length,
            correct: quiz.filter((q) => q.correct).length,
          }
        : null,
      independent,
      fields,
      next_task_id: task(skill),
    };
    const payload = JSON.stringify(evidence);
    const hash = createHash('sha256')
      .update(JSON.stringify([id, inputRev, phase, skill, rubric, version, payload]))
      .digest('hex');
    return {
      required,
      version,
      payload,
      // The model predicts transfer. Only the verified snapshot can report past facts.
      describe(ids) {
        const facts: string[] = [];
        if (evidence.independent) {
          const { correct, total } = evidence.independent;
          const mark = (key: string) =>
            fields.find((f) => f.id === skill + '-' + key)?.correct ? 'đúng' : 'chưa đúng';
          facts.push(
            `Tự làm đúng ${correct}/${total} chi tiết, ngày ${mark('day')}, giờ ${mark('time')}.`,
          );
        }
        if (revision)
          facts.push(
            'Cập nhật lần hai đúng ' +
              (Number(revision.day) + Number(revision.time)) +
              '/2 chi tiết.',
          );
        if (evidence.quiz) {
          const cited = quiz.filter((q) => ids.includes(q.id));
          facts.push(`Trắc nghiệm Đọc đúng ${evidence.quiz.correct}/${evidence.quiz.total} câu.`);
          if (cited.length) {
            facts.push(
              `Trong ${cited.length} câu AI viện dẫn, có ${cited.filter((q) => q.correct).length} câu đúng.`,
            );
          }
        }
        facts.push(
          phase === 'before'
            ? 'Chưa quan sát học viên tự làm.'
            : 'Dự đoán dành cho một lịch họp mới.',
        );
        return facts.join(' ');
      },
      hash,
      inputRev,
      ids: fields.map((f) => f.id),
      enrollment,
    };
  }

  async run(id: string, phase: Phase, skill: Skill) {
    if (!this.enabled()) return;
    const channels = this.channels();
    if (!channels.length) return;
    const snapshot = await this.snapshot(this.db, id, phase, skill);
    if (!snapshot) return;
    const operation = kind(phase, skill);
    await Promise.all(
      channels.map(async ({ slot, model: requested, adapter }) => {
        const key = [id, operation, snapshot.inputRev, slot];
        const lease = (
          await this.db.query<{ lease_token: string }>(
            `
 INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot,state,tries,lease_token,lease_until)
 VALUES($1,$2,$3,$4,'running',1,gen_random_uuid(),now()+interval '45 seconds')
 ON CONFLICT(attempt_id,kind,input_revision,rater_slot) DO UPDATE SET state='running',
 tries=placement_jobs.tries+1,lease_token=gen_random_uuid(),lease_until=now()+interval '45 seconds'
 WHERE placement_jobs.tries<4 AND ((placement_jobs.state IN ('pending','retryable') AND placement_jobs.run_after<=now())
 OR (placement_jobs.state='running' AND placement_jobs.lease_until<=now())) RETURNING lease_token`,
            key,
          )
        ).rows[0];
        if (!lease) return;
        const token = [...key, lease.lease_token];
        const started = Date.now();
        try {
          const latest = await this.snapshot(this.db, id, phase, skill);
          if (latest?.hash !== snapshot.hash || latest.enrollment !== snapshot.enrollment)
            throw new StaleRating();
          const { model, value: response } = await withRaterFallback(
            requested,
            !this.relay && fallbackEnabled(this.config.env),
            (name) => {
              const env = this.config.env;
              let target = adapter;
              if (name !== requested) {
                const { PLACEMENT_RATER_B_URL: url, PLACEMENT_RATER_B_KEY: key } = env;
                if (!url || !key) throw new StaleRating();
                target = new LiveOpenAiCompatibleAdapter(url, key, name, 15000, fetch, undefined, {
                  maxRetries: 0,
                  requireExactModel: true,
                });
              }
              return target.generateStructuredJson({
                system: [
                  'Predict success without help on a DIFFERENT workplace schedule change, using only the supplied evidence for the requested skill. Do not certify proficiency or infer CEFR.',
                  'Success requires BOTH day and time. Room and preparation are optional. An independent observation records the teacher checking each required fact against a hidden answer key. correct=true means demonstrated. A miss may be wrong or omitted. No raw answers are needed.',
                  'For speaking, judge only accurate delivery of facts understood by a listener. Do not assess pronunciation or fluency. For reading, quiz fields are indirect recognition evidence and may involve help. Never infer speaking from a quiz.',
                  'Prioritize independent performance over quiz totals. A complete required pair supports pass. A missed required fact supports fail. Weigh uncertainty on a NEW task. Use insufficient if evidence is missing, indirect only without adequate support, or inconclusive.',
                  phase === 'after' && snapshot.required.length === 4
                    ? 'There are two independent observations. The second_update fields check whether the learner can apply a second change while retaining one detail from an earlier update. Predict success on a new conditional schedule. Consider both observations. Cite each of these four IDs exactly once in evidence_ids: ' +
                      JSON.stringify(snapshot.required)
                    : phase === 'after'
                      ? 'Cite exactly these two observed field IDs once each in evidence_ids: ' +
                        JSON.stringify(snapshot.required) +
                        '. Use the independent day and time even when incorrect. Never replace either with quiz IDs. Quiz answers cannot override direct observations.'
                      : 'Cite only quiz field IDs. No direct observation is available. If the quiz alone cannot demonstrate independent performance, choose insufficient, not fail.',
                  'Keep skill and next_task_id unchanged. Set priority to that skill if practice is needed, otherwise null. Write one concise sentence in Vietnamese explaining the supporting facts or uncertainty.',
                ].join('\n'),
                user: snapshot.payload,
                schemaName: 'placement_rating',
                jsonSchema: ratingSchema(
                  phase,
                  snapshot.required,
                  this.relay?.active(this.config.env) && skill === 'reading'
                    ? snapshot.ids
                    : undefined,
                ),
                temperature: 0,
                maxTokens: 450,
              });
            },
            async () => {
              const checked = await this.snapshot(this.db, id, phase, skill);
              return checked?.hash === snapshot.hash && checked.enrollment === snapshot.enrollment;
            },
            this.config.env,
          );
          const result = output.parse(response.parsedContent);
          if (
            response.model !== model ||
            result.skill !== skill ||
            (result.priority !== null && result.priority !== skill) ||
            result.next_task_id !== task(skill) ||
            result.evidence_ids.some((v) => !snapshot.ids.includes(v)) ||
            (phase === 'after' &&
              (result.evidence_ids.length !== snapshot.required.length ||
                snapshot.required.some((id) => !result.evidence_ids.includes(id)))) ||
            new Set(result.evidence_ids).size !== result.evidence_ids.length
          )
            throw new InvalidEvidence();
          await this.db.transaction(async (tx) => {
            const now = await this.snapshot(tx, id, phase, skill, true);
            const stale = now?.hash !== snapshot.hash || now.enrollment !== snapshot.enrollment;
            const saved = await tx.query(
              `UPDATE placement_jobs SET state=$6,last_error_code=$7,lease_token=NULL,lease_until=NULL
 WHERE attempt_id=$1 AND kind=$2 AND input_revision=$3 AND rater_slot=$4 AND lease_token=$5
 AND state='running' AND lease_until>clock_timestamp()`,
              [...token, stale ? 'superseded' : 'done', stale ? 'STALE' : null],
            );
            if (stale || !saved.rowCount) return;
            await tx.query(
              `INSERT INTO placement_ratings(attempt_id,input_revision,phase,condition_id,rater_slot,
 model_version,rubric_version,evidence_hash,prediction,priority,reason_vi,latency_ms,status,evidence_ids,next_task_id,prompt_version)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT DO NOTHING`,
              [
                id,
                snapshot.inputRev,
                phase,
                condition(phase, skill),
                slot,
                model,
                rubric,
                snapshot.hash,
                result.prediction,
                result.priority,
                snapshot.describe(result.evidence_ids),
                Math.max(0, Date.now() - started),
                result.prediction === 'insufficient' ? 'insufficient' : 'scored',
                result.evidence_ids,
                result.next_task_id,
                snapshot.version,
              ],
            );
          });
        } catch (error) {
          await this.db.query(
            `UPDATE placement_jobs SET state=CASE WHEN $6='STALE' THEN 'superseded' WHEN tries>=4 THEN 'failed' ELSE 'retryable' END,
 last_error_code=$6,run_after=now()+CASE tries WHEN 1 THEN interval '1 minute' WHEN 2 THEN interval '5 minutes' ELSE interval '15 minutes' END,lease_token=NULL,lease_until=NULL
 WHERE attempt_id=$1 AND kind=$2 AND input_revision=$3 AND rater_slot=$4 AND lease_token=$5 AND state='running'`,
            [...token, error instanceof StaleRating ? 'STALE' : failureCode(error)],
          );
        }
      }),
    );
  }

  async drain() {
    if (this.relay || !this.enabled()) return;
    // A crashed last claim cannot be reclaimed. Release it even if the slot is no longer configured.
    await this.db.query(`WITH expired AS (
      SELECT attempt_id,kind,input_revision,rater_slot FROM placement_jobs
      WHERE kind IN ('rate_reading_before','rate_reading_after','rate_speaking_after')
        AND state='running' AND lease_until<=now() AND tries>=4
      ORDER BY lease_until LIMIT 50 FOR UPDATE SKIP LOCKED
    )
    UPDATE placement_jobs j SET state='failed',last_error_code='TIMEOUT',lease_token=NULL,lease_until=NULL
    FROM expired e WHERE (j.attempt_id,j.kind,j.input_revision,j.rater_slot)
      =(e.attempt_id,e.kind,e.input_revision,e.rater_slot)`);
    const slots = this.channels().map((c) => c.slot);
    if (!slots.length) return;
    const jobs = await this.db.query<{
      attempt_id: string;
      kind: string;
    }>(
      `SELECT j.attempt_id,j.kind FROM placement_jobs j
 JOIN placement_attempts p ON p.id=j.attempt_id
 WHERE j.kind IN ('rate_reading_before','rate_reading_after','rate_speaking_after')
 AND ($2::uuid[] IS NULL OR p.student_id=ANY($2)) AND j.rater_slot=ANY($1::text[])
 AND EXISTS(SELECT 1 FROM ai_consents c JOIN enrollments e ON c.enrollment_id=e.id
    WHERE c.student_id=p.student_id AND e.student_id=p.student_id AND e.status='active' AND c.allowed AND c.updated_by=c.student_id
      AND ((j.kind='rate_reading_before' AND NOT EXISTS(
          SELECT 1 FROM enrollments other WHERE other.student_id=p.student_id AND other.status='active' AND other.id<>e.id))
        OR (j.kind<>'rate_reading_before' AND EXISTS(SELECT 1 FROM placement_observations o
           JOIN lessons l ON l.id=o.lesson_id WHERE o.attempt_id=p.id AND l.enrollment_id=e.id
             AND l.status IN ('scheduled','completed') AND o.phase='independent' AND o.skill=split_part(j.kind,'_',2)
             AND o.result->>'completed' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM placement_observations c2 WHERE c2.replaces_id=o.id)))))
 AND (p.source='direct' OR EXISTS(SELECT 1 FROM first_conversation_assessments a WHERE a.active_attempt_id=p.id))
 AND p.state<>'closed'
 AND ((j.kind='rate_reading_before' AND p.revision=j.input_revision+1)
   OR (j.kind<>'rate_reading_before' AND j.input_revision=(
     SELECT MAX(o.revision) FROM placement_observations o JOIN lessons l ON l.id=o.lesson_id
     WHERE o.attempt_id=p.id AND o.phase='independent' AND o.skill IN ('reading','speaking') AND l.status IN ('scheduled','completed')
       AND NOT EXISTS(SELECT 1 FROM placement_observations c WHERE c.replaces_id=o.id))))
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')
 AND j.tries<4 AND ((j.state IN ('pending','retryable') AND j.run_after<=now()) OR (j.state='running' AND j.lease_until<=now()))
 GROUP BY j.attempt_id,j.kind ORDER BY min(j.run_after) LIMIT 8`,
      [slots, publicPlacement(this.config.env) ? null : this.config.env.PLACEMENT_STUDENT_IDS],
    );
    // Only pair the two post-observation skills of one learner. Each slot still
    // has its own lease, consent check and final snapshot check.
    const pending = new Set(jobs.rows);
    for (const job of pending) {
      const before = job.kind.endsWith('before');
      if (before) {
        await this.run(job.attempt_id, 'before', 'reading');
        continue;
      }
      const pair = [...pending].filter(
        (j) => j.attempt_id === job.attempt_id && !j.kind.endsWith('before'),
      );
      for (const sibling of pair) pending.delete(sibling);
      const results = await Promise.allSettled(
        pair.map((j) =>
          this.run(j.attempt_id, 'after', j.kind.includes('speaking') ? 'speaking' : 'reading'),
        ),
      );
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    }
  }

  async review(sql: SqlClient, id: string, revision: number) {
    const summaries = [];
    for (const skill of ['reading', 'speaking'] as const) {
      const rows = (
        await sql.query<RatingRow>(
          `SELECT rater_slot AS slot,model_version AS model,prediction,priority,reason_vi,
 evidence_hash AS "evidenceHash", input_revision AS revision FROM placement_ratings
 WHERE attempt_id=$1 AND input_revision=$2 AND phase='after' AND condition_id=$3 AND rubric_version=$4
 ORDER BY rater_slot`,
          [id, revision, condition('after', skill), rubric],
        )
      ).rows;
      if (!rows.length) continue;
      const get = (slot: Slot): PlacementRating | null => {
        const row = rows.find((r) => r.slot === slot);
        return row
          ? {
              ...row,
              skill,
              evidenceKind: skill === 'reading' ? 'reading_task' : 'spoken_transfer',
            }
          : null;
      };
      const comparison = combineRatings(get('A'), get('B'));
      summaries.push({
        skill,
        status: comparison.status,
        ratings: rows.map(({ slot, model, prediction, reason_vi }) => ({
          slot,
          model,
          prediction,
          reason_vi,
        })),
      });
    }
    return summaries;
  }
}
export const liveRubric = rubric;
