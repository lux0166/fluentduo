import {
  rosterAllows,
  publicPlacement,
  livePlacementEnabled,
} from '../../shared/config/placement-canary';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import type { AppConfig } from '../../shared/config/app-config';
import { AppError } from '../../shared/errors/app-error';
import { canonicalJson } from '../../shared/idempotency/idempotency';
import type { R2StorageService } from '../../shared/storage/r2-storage.service';
import { validateGeneratedAiExamV2 } from './ai-assessment.policy';
import { aiExamSnapshotV2Schema, type AiExamSnapshotV2 } from './ai-assessment.types';
import { workplacePilotForm } from './bank/approved-placement-v2';

type BankEnv = Pick<
  AppConfig['env'],
  'PLACEMENT_PILOT_ENABLED' | 'PLACEMENT_BANK_SHA256' | 'NODE_ENV'
> &
  Partial<AppConfig['env']>;

// Dedicated, network-isolated QA runtime. Ordinary production remains closed.
export function isolatedPlacementQa(env: BankEnv) {
  return (
    env.NODE_ENV === 'production' &&
    env.PLACEMENT_ISOLATED_QA === true &&
    env.APP_HOST === '127.0.0.1' &&
    env.APP_ORIGIN === 'https://127.0.0.1:59495' &&
    /^postgresql:\/\/qa(?::[a-f0-9]{64})?@127\.0\.0\.1:57915\/fd_placement_qa$/.test(
      env.DATABASE_URL ?? '',
    ) &&
    env.AI_ENABLED === false &&
    env.AI_EXECUTION_MODE === 'disabled' &&
    env.R2_STORAGE_MODE === 'disabled' &&
    env.BILLING_COLLECTION_ENABLED === false &&
    env.PLACEMENT_WORKER_ENABLED === false &&
    env.PLACEMENT_RATERS_LIVE === false &&
    env.PLACEMENT_WRITING_LIVE === false &&
    env.FIRST_CONVERSATION_ENABLED === true &&
    env.FIRST_CONVERSATION_ASSESSMENT_ENABLED === true &&
    env.PLACEMENT_PILOT_ENABLED &&
    /^[a-f0-9]{64}$/.test(env.PLACEMENT_BANK_SHA256 ?? '') &&
    env.PLACEMENT_STUDENT_IDS?.length === 1 &&
    env.PLACEMENT_CHALLENGE_STUDENT_IDS?.length === 1 &&
    env.PLACEMENT_STUDENT_IDS[0] === env.PLACEMENT_CHALLENGE_STUDENT_IDS[0]
  );
}

// Apply only to new attempts. Resumes and submissions use the persisted attempt ID.
export function admitsPlacement(env: AppConfig['env'], studentId: string) {
  return (
    (env.NODE_ENV !== 'production' || isolatedPlacementQa(env) || livePlacementEnabled(env)) &&
    env.PLACEMENT_PILOT_ENABLED &&
    rosterAllows(env, studentId)
  );
}

export function challengeEnabled(env: AppConfig['env'], studentId: string) {
  return (
    admitsPlacement(env, studentId) &&
    (publicPlacement(env) || env.PLACEMENT_CHALLENGE_STUDENT_IDS.includes(studentId))
  );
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
  env: BankEnv,
  storage?: R2StorageService,
  readPrivateCopy: (path: string) => Promise<Buffer> = readFile,
): Promise<ResolvedExam | null> {
  if (!env.PLACEMENT_PILOT_ENABLED) return null;
  const pin = env.PLACEMENT_BANK_SHA256;
  let raw: unknown;
  if (pin) {
    const qa = isolatedPlacementQa(env);
    if (env.PLACEMENT_ISOLATED_QA && !qa) return null;
    try {
      let body: Buffer;
      if (env.PLACEMENT_PUBLIC_ENABLED) {
        if (qa || env.NODE_ENV !== 'production' || !/^[a-f0-9]{64}$/.test(pin)) return null;
        body = await readPrivateCopy('placement-bank/' + pin + '.json');
      } else if (qa) {
        body = await readPrivateCopy('qa-bank/' + pin + '.json');
      } else {
        if (!storage?.isEnabled()) return null;
        const key = storage.buildKey('placement/approved/v2/' + pin + '.json');
        body = (await storage.getObject(key)).body;
      }
      if (body.length > 256 * 1024 || createHash('sha256').update(body).digest('hex') !== pin)
        return null;
      raw = JSON.parse(body.toString('utf8'));
      if (
        (env.PLACEMENT_INVITED_ENABLED || env.PLACEMENT_PUBLIC_ENABLED) &&
        canonicalJson(raw) === canonicalJson(workplacePilotForm)
      )
        return null;
    } catch (error) {
      if (
        qa ||
        env.PLACEMENT_PUBLIC_ENABLED ||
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
