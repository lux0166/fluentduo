import { createHash, randomUUID } from 'node:crypto';
import type { AppConfig } from '../../shared/config/app-config';
import { AppError } from '../../shared/errors/app-error';
import { canonicalJson } from '../../shared/idempotency/idempotency';
import type { R2StorageService } from '../../shared/storage/r2-storage.service';
import { validateGeneratedAiExamV2 } from './ai-assessment.policy';
import { aiExamSnapshotV2Schema, type AiExamSnapshotV2 } from './ai-assessment.types';
import { workplacePilotForm } from './bank/approved-placement-v2';

// Apply only to new attempts. Resumes and submissions use the persisted attempt ID.
export function admitsPlacement(env: AppConfig['env'], studentId: string) {
  return (
    env.NODE_ENV !== 'production' &&
    env.PLACEMENT_PILOT_ENABLED &&
    env.PLACEMENT_STUDENT_IDS.includes(studentId)
  );
}

export function challengeEnabled(env: AppConfig['env'], studentId: string) {
  return admitsPlacement(env, studentId) && env.PLACEMENT_CHALLENGE_STUDENT_IDS.includes(studentId);
}

export interface ResolvedExam {
  snapshot: AiExamSnapshotV2;
  source: 'ai' | 'bank';
  form_version: string;
}

export function snapshotHash(snapshot: object) {
  return createHash('sha256').update(canonicalJson(snapshot)).digest('hex');
}

export async function readBank(
  env: Pick<AppConfig['env'], 'PLACEMENT_PILOT_ENABLED' | 'PLACEMENT_BANK_SHA256' | 'NODE_ENV'>,
  storage?: R2StorageService,
): Promise<ResolvedExam | null> {
  if (!env.PLACEMENT_PILOT_ENABLED) return null;
  const pin = env.PLACEMENT_BANK_SHA256;
  let raw: unknown;
  if (pin) {
    if (!storage?.isEnabled()) return null;
    try {
      const key = storage.buildKey('placement/approved/v2/' + pin + '.json');
      const { body } = await storage.getObject(key);
      if (body.length > 256 * 1024 || createHash('sha256').update(body).digest('hex') !== pin)
        return null;
      raw = JSON.parse(body.toString('utf8'));
    } catch (error) {
      if (
        error instanceof SyntaxError ||
        (error instanceof AppError &&
          (error.status === 404 ||
            error.code === 'R2_DOWNLOAD_FAILED' ||
            error.code === 'R2_REQUEST_ERROR'))
      )
        return null;
      throw error;
    }
  } else {
    if (env.NODE_ENV === 'production') return null;
    raw = workplacePilotForm;
  }
  const form_version = pin ? 'v2-' + pin : 'workplace-dev-v2.1';
  const parsed = validateGeneratedAiExamV2(raw, {
    generationId: randomUUID(),
    generatedAt: new Date().toISOString(),
    provenance: 'bank',
    provider: 'placement_bank',
    model: 'placement_v2',
    themeKey: form_version,
    targetGoal: 'work',
  });
  return parsed.ok ? { source: 'bank', snapshot: parsed.data, form_version } : null;
}

// Vietnamese syllables have one contiguous vowel group. Restrict this check
// to marked tokens so ordinary English names and technical terms pass through.
function brokenVietnamese(line: string) {
  if (line.includes('\uFFFD')) return true;
  const words = line.normalize('NFC').match(/\p{L}+/gu) ?? [];
  return words.some((token) => {
    if (!/[àáâãèéêìíòóôõùúýăĩũơưạ-ỹ]/iu.test(token)) return false;
    const plain = token.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    return /[aeiouy][^aeiouy]+[aeiouy]|[aeiouy][^aeiouy]{3,}$/.test(plain);
  });
}

function hasBrokenInstructions(snapshot: AiExamSnapshotV2) {
  return snapshot.writing_tasks.some((task) =>
    [task.title_vi, task.scenario_context_vi, task.instruction_vi, ...task.rubric_focus].some(
      brokenVietnamese,
    ),
  );
}

export async function resolveExam(context: {
  generate: () => Promise<AiExamSnapshotV2>;
  bank: () => Promise<ResolvedExam | null>;
}): Promise<ResolvedExam> {
  try {
    const generated = aiExamSnapshotV2Schema.safeParse(await context.generate());
    if (
      generated.success &&
      generated.data.provenance !== 'bank' &&
      !hasBrokenInstructions(generated.data)
    ) {
      return { snapshot: generated.data, source: 'ai', form_version: generated.data.version };
    }
  } catch (error) {
    if (!(
      error instanceof AppError &&
      ((error.status === 503 && error.code === 'AI_ASSESSMENT_UNAVAILABLE') ||
        (error.status === 504 && error.code === 'AI_TIMEOUT'))
    ))
      throw error;
  }
  const form = await context.bank();
  if (!form)
    throw new AppError(
      503,
      'AI_ASSESSMENT_UNAVAILABLE',
      'Chưa có đề phù hợp. Vui lòng thử lại sau.',
    );
  return form;
}
