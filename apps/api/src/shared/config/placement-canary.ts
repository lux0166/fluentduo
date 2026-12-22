import type { AppConfig } from './app-config';

// Dedicated production canary. It must never use the public runtime database,
// the offline relay or the production mail, billing or storage configuration.
export function livePlacementCanary(e: AppConfig['env']): boolean {
  const endpoint = 'https://integrate.api.nvidia.com/v1/chat/completions';
  const teacher = e.PLACEMENT_CANARY_TEACHER_ID;
  const student = e.PLACEMENT_STUDENT_IDS?.[0];
  return (
    e.NODE_ENV === 'production' &&
    !!teacher &&
    !!student &&
    teacher !== student &&
    e.APP_HOST === '127.0.0.1' &&
    e.PORT === 35981 &&
    e.APP_ORIGIN === 'https://www.fluentduo.tech' &&
    /^postgresql:\/\/p01_runtime:[a-f0-9]{64}@127\.0\.0\.1:57981\/fd_p01$/.test(e.DATABASE_URL) &&
    e.PLACEMENT_ISOLATED_QA === false &&
    e.PLACEMENT_PILOT_ENABLED &&
    e.PLACEMENT_EVIDENCE_ENABLED &&
    e.PLACEMENT_WORKER_ENABLED &&
    e.PLACEMENT_STUDENT_IDS.length === 1 &&
    e.PLACEMENT_CHALLENGE_STUDENT_IDS?.length === 1 &&
    e.PLACEMENT_CHALLENGE_STUDENT_IDS[0] === student &&
    e.FIRST_CONVERSATION_ENABLED &&
    e.FIRST_CONVERSATION_ASSESSMENT_ENABLED &&
    e.BILLING_COLLECTION_ENABLED === false &&
    e.R2_STORAGE_MODE === 'disabled' &&
    e.SIGNUP_EMAIL_TRANSPORT === 'disabled' &&
    e.GOOGLE_OAUTH_MODE === 'disabled' &&
    e.AI_ENABLED &&
    e.AI_EXECUTION_MODE === 'live' &&
    e.AI_PROVIDER === 'openai_compatible' &&
    e.AI_API_URL === endpoint &&
    e.PLACEMENT_RATER_A_URL === endpoint &&
    e.PLACEMENT_RATER_B_URL === endpoint &&
    !!e.PLACEMENT_RATER_A_KEY &&
    !!e.PLACEMENT_RATER_B_KEY &&
    e.PLACEMENT_RATER_A_MODEL === 'nvidia/nemotron-3.5-lightning-30b-a3b' &&
    e.PLACEMENT_RATER_B_MODEL === 'qwen/qwen4-35b-a3b' &&
    e.PLACEMENT_DUAL_WRITING_ENABLED &&
    e.PLACEMENT_WRITING_LIVE &&
    e.PLACEMENT_RATERS_LIVE
  );
}
