import { useEffect, useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  IconArrowRight,
  IconExternalLink,
  IconMessageChatbot,
  IconRefresh,
} from '@tabler/icons-react';
import { useLoad } from '../api';
import { AiTypewriterText } from '../components/ai-typewriter-text';
import {
  AI_TUTOR_LABEL,
  buildLiveAiEvaluationText,
  buildProposalAiSummary,
} from '../components/ai-typewriter-utils';
import { Button } from '../components/ui/button';
import { Separator } from '../components/ui/separator';
import type { AiProfileSummary, QuickCheckView } from '../first-conversation-data';
import { PceCompetencyVisualizer } from './pce-competency-radar';

export function sanitizeDisplayDashes(text: string): string {
  return text.replace(/\s+—\s+/g, ', ').replace(/—/g, ', ');
}
import {
  CEFR_TARGET_SCORE,
  compactChipLabel,
  extractFrameworkProfile,
  placementRoadmapStep,
  extractFrameworkRoadmap,
  extractLessonPlan,
  extractOutlineGapScore,
  extractRoadmapAiProfileSummary,
  formatPceSkill,
  hasSkillLevelSpread,
  isAudioAssetMime,
  isPdfAssetMime,
  loadStudentPceRoadmap,
  resolveEstimatedSkills,
  resolvePackageItemLicense,
  resolvePackageItemMime,
  resolvePackageItemStreamUrl,
  resolvePackageItemTitle,
  sanitizePceDisplayText,
  stripModulePrefix,
  studentFrameworkStatusLabel,
  type PceLearnerProfile,
  type PceLearningPackageView,
  type PcePackageItemView,
  type PceRoadmapResponse,
} from './pce-data';

function PackageItemRow({
  item,
  newTabHintId,
}: {
  item: PcePackageItemView;
  newTabHintId: string;
}) {
  const title = resolvePackageItemTitle(item);
  const mime = resolvePackageItemMime(item);
  const license = resolvePackageItemLicense(item);
  const streamUrl = resolvePackageItemStreamUrl(item);
  const isAudio = isAudioAssetMime(mime);
  const isPdf = isPdfAssetMime(mime);

  return (
    <li className="pce-asset-row">
      <div className="pce-asset-meta">
        <span className="font-medium text-foreground">{title}</span>
        <div className="pce-badge-row">
          {item.cefr_level && <span className="pce-badge">{item.cefr_level}</span>}
          {license && <span className="pce-badge">{license}</span>}
          {streamUrl && !isAudio && (
            <a
              href={streamUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={newTabHintId}
              className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4"
            >
              <span>{isPdf ? 'Mở PDF' : 'Mở tài liệu'}</span>
              <IconExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
      {streamUrl && isAudio && (
        <audio
          className="pce-asset-audio"
          controls
          preload="none"
          src={streamUrl}
          aria-label={title}
        />
      )}
    </li>
  );
}

function ApprovedPackageBlock({
  pkg,
  newTabHintId,
}: {
  pkg: PceLearningPackageView;
  newTabHintId: string;
}) {
  const items = pkg.items;
  if (items.length === 0) return null;

  return (
    <div className="pce-section">
      <div className="pce-module-top">
        <h4>{pkg.title}</h4>
      </div>
      <ul className="pce-asset-list">
        {items.map((item) => (
          <PackageItemRow key={item.id} item={item} newTabHintId={newTabHintId} />
        ))}
      </ul>
    </div>
  );
}

export function PceRadarModalContent({ roadmap }: { roadmap: PceRoadmapResponse }) {
  const framework = roadmap.framework;
  if (!framework) return null;

  const profile = extractFrameworkProfile(framework);
  const hasEstimatedSkills = resolveEstimatedSkills(profile).size > 0;
  const hasLevelSpread = hasSkillLevelSpread(profile, framework.entry_cefr);

  return (
    <div
      className="pce-roadmap flex flex-col gap-4! [&_.pce-radar-panel]:border-e-0! [&_.pce-radar-panel]:pe-0! [&_.pce-viz-stage]:grid-cols-1!"
      data-variant="bento"
      data-testid="pce-radar-modal-content"
    >
      <PceCompetencyVisualizer
        profile={profile}
        entryCefr={framework.entry_cefr}
        targetCefr={framework.target_cefr}
        compact
        hideFootnote
      />
      {(hasEstimatedSkills || hasLevelSpread) && (
        <div className="pce-diagnostic-notes">
          {hasEstimatedSkills && (
            <p className="pce-note-item">
              Kỹ năng chưa đo trực tiếp trong bài đánh giá đầu vào sẽ được giáo viên xác nhận ở buổi
              học thử 1–1.
            </p>
          )}
          {hasLevelSpread && (
            <p className="pce-note-item">
              Trình độ chung {framework.entry_cefr} tính trên toàn bài; từng kỹ năng có thể cao hoặc
              thấp hơn.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type AssessmentResult = NonNullable<NonNullable<QuickCheckView['session']>['ai_evaluation']>;

// Stage 1 may precede grading. Use the current submission only on its results
// page. Never mutate the shared roadmap or a teacher's approved curriculum.
function assessmentProfile(
  profile: PceLearnerProfile | null,
  writing: AssessmentResult['writing'],
): PceLearnerProfile {
  const estimated = new Set(resolveEstimatedSkills(profile));
  if (!profile?.skill_scores) {
    for (const skill of ['reading', 'listening', 'speaking'] as const) estimated.add(skill);
  }
  const scores = { ...profile?.skill_scores };
  const bands = { ...profile?.skill_cefr };
  delete bands.writing;
  if (writing.status === 'scored' && writing.score !== null) {
    scores.writing = writing.score;
    estimated.delete('writing');
    if (writing.cefr) bands.writing = writing.cefr;
  } else {
    delete scores.writing;
    estimated.add('writing');
  }
  return { ...profile, skill_scores: scores, skill_cefr: bands, estimated_skills: [...estimated] };
}

export function StudentRoadmapContent({
  assessmentResult,
  roadmap,
  aiProfileSummary,
  variant = 'workspace',
  mode = 'full',
  embedded = false,
  detailHref,
  leadSlot,
  footerSlot,
  pricingColumns,
  headerActions,
  showAiEvaluation = false,
  onRefreshRoadmap,
  refreshingRoadmap = false,
  refreshError = null,
}: {
  roadmap: PceRoadmapResponse;
  aiProfileSummary?: AiProfileSummary | null | undefined;
  assessmentResult?: AssessmentResult;
  variant?: 'proposal' | 'workspace' | 'bento' | 'assessment' | undefined;
  mode?: 'full' | 'lessons-only' | undefined;
  embedded?: boolean | undefined;
  detailHref?: string | undefined;
  leadSlot?: ReactNode | undefined;
  footerSlot?: ReactNode | undefined;
  pricingColumns?: 1 | 2 | undefined;
  headerActions?: ReactNode | undefined;
  showAiEvaluation?: boolean | undefined;
  onRefreshRoadmap?: (() => void) | undefined;
  refreshingRoadmap?: boolean | undefined;
  refreshError?: string | null | undefined;
}) {
  const newTabHintId = useId();
  const framework = roadmap.framework;
  if (!framework) return null;

  const result =
    variant === 'assessment' && framework.assessment_mode === 'ai_unique'
      ? assessmentResult
      : undefined;
  const savedProfile = extractFrameworkProfile(framework);
  const profile = result ? assessmentProfile(savedProfile, result.writing) : savedProfile;
  const plan = extractFrameworkRoadmap(framework);
  const step = placementRoadmapStep(roadmap);
  const placementNote = step && (
    <p className="m-0 text-sm leading-relaxed text-muted-foreground">
      <strong className="text-foreground">
        {step.provisional ? 'Lộ trình dự kiến.' : 'Trọng tâm đã duyệt.'}
      </strong>{' '}
      {step.reason}
    </p>
  );
  const statusBadge = studentFrameworkStatusLabel(
    framework.status,
    Boolean(framework.enrollment_id),
  );
  const resolvedAiSummary = extractRoadmapAiProfileSummary(roadmap, aiProfileSummary);
  const liveAiText =
    framework.provenance === 'ai_live' ? buildLiveAiEvaluationText(resolvedAiSummary, plan) : null;
  const isAiLive =
    framework.provenance === 'ai_live' && Boolean(liveAiText || plan?.summary?.trim());
  const isFallback = framework.provenance === 'deterministic_fallback';
  const milestoneByIndex = new Map((plan?.milestones ?? []).map((m) => [m.module_index, m]));
  const proposalSummary =
    variant === 'proposal'
      ? (liveAiText ??
        buildProposalAiSummary({
          entryCefr: framework.entry_cefr,
          targetCefr: framework.target_cefr,
          totalWeeks: plan?.total_weeks,
          sessionsPerWeek: plan?.weekly_cadence?.sessions_per_week,
          strengths: profile?.strengths ?? [],
          priorityGapLabels: (profile?.priority_gaps ?? [])
            .map((gap) => compactChipLabel(gap.label))
            .filter(Boolean),
          estimatedSkillLabels: Array.from(resolveEstimatedSkills(profile)).map(formatPceSkill),
        }))
      : null;

  const fallbackEvalParts: string[] = [];
  if (plan?.summary?.trim()) fallbackEvalParts.push(plan.summary.trim());
  const recFocus = resolvedAiSummary?.recommended_focus?.trim();
  if (
    recFocus &&
    !fallbackEvalParts.some((part) => part.toLowerCase().includes(recFocus.toLowerCase()))
  ) {
    fallbackEvalParts.push(recFocus);
  }
  const aiEvaluationText =
    liveAiText ??
    (fallbackEvalParts.length > 0
      ? fallbackEvalParts.join(' ')
      : `Lộ trình ${framework.entry_cefr} → ${framework.target_cefr} được xây dựng từ kết quả kiểm tra đầu vào và mục tiêu học của bạn.`);
  const evaluationGoals = isAiLive ? (resolvedAiSummary?.goals ?? []).slice(0, 2) : [];
  const evaluationBarriers = isAiLive ? (resolvedAiSummary?.barriers ?? []).slice(0, 2) : [];
  const showEvaluationCard =
    variant === 'bento' || (variant === 'workspace' && showAiEvaluation === true);

  const approvedModules = roadmap.modules.filter(
    (mod) => mod.status === 'approved' || mod.status === 'completed',
  );
  const approvedModuleIds = new Set(approvedModules.map((mod) => mod.id));
  const outlinedModules = plan?.module_outlines ?? [];

  const releasedPackages = roadmap.packages.filter(
    (pkg) => pkg.review_status === 'approved' || pkg.review_status === 'auto_released',
  );
  const orphanPackages = releasedPackages.filter(
    (pkg) => !pkg.module_id || !approvedModuleIds.has(pkg.module_id),
  );

  const rawFooterNotice =
    framework.status === 'draft_preview' ? (roadmap.notice ?? plan?.disclaimer) : null;
  const footerNotice = rawFooterNotice ? sanitizeDisplayDashes(rawFooterNotice) : null;
  const hasEstimatedSkills = resolveEstimatedSkills(profile).size > 0;
  const hasLevelSpread = hasSkillLevelSpread(profile, framework.entry_cefr);

  function renderEditorialAiEvaluation() {
    return (
      <div className="flex flex-col gap-2.5" data-testid="pce-ai-evaluation-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">{AI_TUTOR_LABEL}</span>
          {!step && isFallback && onRefreshRoadmap && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="font-medium"
              disabled={refreshingRoadmap}
              onClick={onRefreshRoadmap}
            >
              <IconRefresh data-icon="inline-start" stroke={1.85} aria-hidden="true" />
              <span>{refreshingRoadmap ? 'Đang phân tích lại…' : 'Phân tích lại bằng AI'}</span>
            </Button>
          )}
        </div>
        <p className="pce-ai-brief-body m-0 max-w-[58ch]">{aiEvaluationText}</p>
        {(evaluationGoals.length > 0 || evaluationBarriers.length > 0) && (
          <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {evaluationGoals.length > 0 && (
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">Mục tiêu:</dt>
                <dd className="m-0 font-medium text-foreground">{evaluationGoals.join(', ')}</dd>
              </div>
            )}
            {evaluationBarriers.length > 0 && (
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">Rào cản:</dt>
                <dd className="m-0 font-medium text-foreground">{evaluationBarriers.join(', ')}</dd>
              </div>
            )}
          </dl>
        )}
        {refreshError && (
          <p className="m-0 text-xs font-medium text-destructive" role="alert">
            {refreshError}
          </p>
        )}
      </div>
    );
  }

  function renderOutlineCard(outline: (typeof outlinedModules)[number]) {
    const cleanTitle = stripModulePrefix(outline.title);
    const objectives = outline.learning_objectives ?? [];
    const milestone = milestoneByIndex.get(outline.module_index);
    const cueLine =
      milestone?.key_outcome?.trim() ||
      objectives.find((line) => line.startsWith('Học liệu:')) ||
      objectives[0] ||
      null;
    const gapScore = extractOutlineGapScore(outline, profile);
    const targetPct = CEFR_TARGET_SCORE[outline.target_cefr] ?? 60;
    const gapState =
      gapScore === null
        ? 'in_progress'
        : gapScore >= targetPct
          ? 'mastered'
          : gapScore >= Math.round(targetPct * 0.65)
            ? 'in_progress'
            : 'weak';
    const skillSummary = (outline.focus_skills ?? []).slice(0, 2).map(formatPceSkill).join(', ');
    return (
      <li key={outline.module_index} className="pce-module-card">
        <div className="pce-module-top">
          <span className="pce-module-code">Chặng {outline.module_index}</span>
          <span className="pce-module-meta">
            {outline.target_cefr}
            {outline.estimated_lessons ? ` · ${outline.estimated_lessons} buổi` : ''}
          </span>
        </div>

        <span className="pce-module-name">{cleanTitle}</span>

        {gapScore !== null && (
          <div className="pce-module-meter" aria-label={`Mức hiện tại ${gapScore}%`}>
            <div className="pce-bar-track">
              <div
                className="pce-bar-fill"
                data-state={gapState}
                style={{ inlineSize: `${Math.max(4, gapScore)}%` }}
              />
              <span
                className="pce-bar-target"
                style={{ insetInlineStart: `${targetPct}%` }}
                aria-hidden="true"
              />
            </div>
            <span className="pce-module-meter-val" data-state={gapState}>
              {gapScore}% → {outline.target_cefr}
            </span>
          </div>
        )}

        {(skillSummary || cueLine) && (
          <div className="pce-module-foot">
            {skillSummary && <span className="pce-module-skills">{skillSummary}</span>}
            {cueLine && <span className="pce-module-cue">{cueLine}</span>}
          </div>
        )}
      </li>
    );
  }

  if (variant === 'bento') {
    const resolvedPricingCols = leadSlot ? String(pricingColumns ?? 1) : '0';
    const assessmentHref = detailHref ?? '/student/bat-dau/danh-gia';
    return (
      <section
        className="pce-roadmap"
        data-variant="bento"
        data-testid="pce-student-roadmap"
        aria-label="Lộ trình đề xuất"
      >
        <div className="pce-hairline-frame">
          <div className="pce-hairline-hero" data-pricing-cols={resolvedPricingCols}>
            <div className="pce-hairline-editorial flex min-w-0 flex-col gap-4 bg-card p-5 sm:p-6">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="m-0 text-xl font-semibold tracking-tight text-foreground sm:text-2xl sm:leading-tight">
                      {plan?.title ?? 'Lộ trình đề xuất cho bạn'}
                    </h1>
                    <span className="pce-cefr-badge">
                      {framework.entry_cefr} → {framework.target_cefr}
                    </span>
                    {plan?.total_weeks ? (
                      <span className="text-xs font-medium text-muted-foreground tabular-nums">
                        Dự kiến {plan.total_weeks} tuần
                      </span>
                    ) : null}
                    {plan?.weekly_cadence?.sessions_per_week ? (
                      <span className="text-xs font-medium text-muted-foreground tabular-nums">
                        · {plan.weekly_cadence.sessions_per_week} buổi/tuần
                      </span>
                    ) : null}
                  </div>
                  {placementNote}
                  {showEvaluationCard && renderEditorialAiEvaluation()}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-end">
                  {headerActions && (
                    <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
                  )}
                  <Link
                    to={assessmentHref}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-sm py-2 text-xs font-medium text-primary underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Xem hồ sơ năng lực &amp; các chặng học</span>
                    <IconArrowRight size={14} stroke={1.85} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>

            {leadSlot}
          </div>
          {footerSlot}
        </div>
      </section>
    );
  }

  if (variant === 'assessment') {
    return (
      <section
        className="pce-roadmap"
        data-variant="assessment"
        data-testid="pce-student-roadmap"
        aria-label="Hồ sơ năng lực và lộ trình dự kiến"
      >
        <div className="pce-assessment-sheet">
          {placementNote}
          <div className="pce-sheet-head">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="pce-sheet-title">Hồ sơ năng lực</h2>
              <span className="pce-cefr-badge">
                {framework.entry_cefr} → {framework.target_cefr}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[color:var(--aw-muted)] tabular-nums">
              {plan?.total_weeks ? <span>Dự kiến {plan.total_weeks} tuần</span> : null}
              {plan?.weekly_cadence?.sessions_per_week ? (
                <span>· {plan.weekly_cadence.sessions_per_week} buổi/tuần</span>
              ) : null}
            </div>
          </div>

          {result &&
            profile?.skill_scores?.reading !== undefined &&
            !resolveEstimatedSkills(profile).has('reading') && (
              <details className="text-sm leading-relaxed text-[color:var(--aw-muted)]">
                <summary className="cursor-pointer font-medium text-foreground">
                  Chỉ số Đọc tổng hợp
                </summary>
                <p className="mt-1">
                  Tỷ lệ câu đúng chỉ tính phần đọc hiểu. Chỉ số Đọc trong hồ sơ gồm{' '}
                  {result.skill_scores.cloze !== undefined &&
                  result.skill_scores.reading_single !== undefined &&
                  result.skill_scores.reading_double !== undefined
                    ? '35% đọc văn bản đơn, 25% đọc văn bản kép, 20% điền từ và 20% ngữ pháp, từ vựng.'
                    : '60% đọc hiểu và 40% ngữ pháp, từ vựng.'}
                </p>
              </details>
            )}
          <PceCompetencyVisualizer
            assessment={!!result}
            writingPending={result?.writing.status === 'pending_ai_retry'}
            profile={profile}
            entryCefr={framework.entry_cefr}
            targetCefr={framework.target_cefr}
            hideFootnote
          />

          {!step && (hasEstimatedSkills || hasLevelSpread) && (
            <div className="pce-diagnostic-notes">
              {hasEstimatedSkills && (
                <p className="pce-note-item">
                  Kỹ năng chưa đo trực tiếp trong bài đánh giá đầu vào sẽ được giáo viên xác nhận ở
                  buổi học thử 1–1.
                </p>
              )}
              {hasLevelSpread && (
                <p className="pce-note-item">
                  Trình độ chung {framework.entry_cefr} tính trên toàn bài; từng kỹ năng có thể cao
                  hoặc thấp hơn.
                </p>
              )}
            </div>
          )}
        </div>

        {outlinedModules.length > 0 && (
          <div className="pce-assessment-sheet">
            <div className="pce-sheet-head">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="pce-sheet-title">Lộ trình dự kiến theo chặng</h2>
                {plan?.title && <span className="pce-sheet-note">{plan.title}</span>}
              </div>
              {footerNotice && <span className="pce-sheet-note">{footerNotice}</span>}
            </div>

            <ol
              className="pce-module-grid"
              data-count={outlinedModules.length}
              aria-label="Các chặng của lộ trình"
            >
              {outlinedModules.map((outline) => renderOutlineCard(outline))}
            </ol>
          </div>
        )}

        {outlinedModules.length === 0 && footerNotice && (
          <p className="pce-disclaimer">{footerNotice}</p>
        )}
      </section>
    );
  }

  function renderApprovedModulesBlock(showHeading = true) {
    if (approvedModules.length === 0) return null;
    return (
      <div className="pce-plan-sheet">
        {showHeading && (
          <div className="pce-sheet-head">
            <h3 className="pce-sheet-title">Bài học đã sẵn sàng</h3>
          </div>
        )}
        <ol className="pce-module-list">
          {approvedModules.map((mod) => {
            const modBadge = studentFrameworkStatusLabel(mod.status);
            const moduleContexts = [...mod.learning_objectives, ...mod.topics];
            const objectives = mod.learning_objectives
              .slice(0, 3)
              .map((objective) => sanitizePceDisplayText(objective, moduleContexts))
              .filter(Boolean);
            const modPackages = releasedPackages.filter((pkg) => pkg.module_id === mod.id);
            const lessons = mod.lessons;
            const cleanTitle = stripModulePrefix(mod.title, moduleContexts);
            return (
              <li key={mod.id} className="pce-module-card">
                <div className="pce-module-top">
                  <div className="pce-module-heading">
                    <span className="pce-module-code">Chặng {mod.module_index}</span>
                    <h4 className="pce-module-name">{cleanTitle}</h4>
                  </div>
                  <div className="pce-badge-row">
                    <span className="pce-module-meta">{mod.target_cefr}</span>
                    <span className="pce-status-pill" data-tone={modBadge.tone}>
                      <span className="pce-status-dot" aria-hidden="true" />
                      <span>{modBadge.label}</span>
                    </span>
                    {mod.adapted_from_evaluation_id && (
                      <span className="pce-badge" data-tone="info">
                        Điều chỉnh theo đánh giá
                      </span>
                    )}
                  </div>
                </div>

                {objectives.length > 0 && (
                  <ul className="pce-plain-list">
                    {objectives.map((objective) => (
                      <li key={objective}>{objective}</li>
                    ))}
                  </ul>
                )}

                {lessons.length > 0 && (
                  <ol className="pce-lesson-list">
                    {lessons.map((lesson) => {
                      const lessonPlan = extractLessonPlan(lesson);
                      const cleanLessonTitle =
                        sanitizePceDisplayText(lesson.title, moduleContexts) || lesson.title;
                      return (
                        <li key={lesson.id} className="pce-lesson-row">
                          <span className="font-medium text-foreground">
                            Buổi {lesson.lesson_index}: {cleanLessonTitle}
                          </span>
                          {lessonPlan.duration_minutes ? (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {lessonPlan.duration_minutes} phút
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                )}

                {modPackages.map((pkg) => (
                  <ApprovedPackageBlock key={pkg.id} pkg={pkg} newTabHintId={newTabHintId} />
                ))}
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  function renderOrphanPackagesBlock() {
    if (orphanPackages.length === 0) return null;
    return (
      <div className="pce-plan-sheet">
        <div className="pce-sheet-head">
          <h3 className="pce-sheet-title">Học liệu</h3>
        </div>
        {orphanPackages.map((pkg) => (
          <ApprovedPackageBlock key={pkg.id} pkg={pkg} newTabHintId={newTabHintId} />
        ))}
      </div>
    );
  }

  if (mode === 'lessons-only') {
    const hasReadyMaterials = approvedModules.length > 0 || orphanPackages.length > 0;

    if (embedded) {
      if (!hasReadyMaterials) return null;
      return (
        <div
          className="pce-roadmap"
          data-variant={variant}
          data-mode="lessons-only"
          aria-label="Bài học và học liệu lộ trình"
        >
          <span id={newTabHintId} className="sr-only">
            Mở trong tab mới
          </span>
          {renderApprovedModulesBlock()}
          {renderOrphanPackagesBlock()}
        </div>
      );
    }

    return (
      <section
        className="pce-roadmap"
        data-variant={variant}
        data-mode="lessons-only"
        data-testid="pce-student-roadmap"
        aria-label="Bài học và học liệu lộ trình"
      >
        <span id={newTabHintId} className="sr-only">
          Mở trong tab mới
        </span>

        <div className="pce-roadmap-topbar">
          <div className="pce-roadmap-identity">
            <h3 className="pce-sheet-title">
              {approvedModules.length > 0 ? 'Bài học đã sẵn sàng' : 'Bài học theo lộ trình'}
            </h3>
            <div className="pce-meta-line">
              <span className="pce-cefr-badge">
                {framework.entry_cefr} → {framework.target_cefr}
              </span>
              {plan?.total_weeks ? (
                <span className="pce-meta-item">Dự kiến {plan.total_weeks} tuần</span>
              ) : null}
            </div>
          </div>
          <span className="pce-status-pill" data-tone={statusBadge.tone}>
            <span className="pce-status-dot" aria-hidden="true" />
            <span>{statusBadge.label}</span>
          </span>
        </div>

        {renderApprovedModulesBlock(false)}
        {renderOrphanPackagesBlock()}

        {!hasReadyMaterials && (
          <p className="m-0 text-sm text-muted-foreground">
            Giáo viên đang chuẩn bị bài học đầu tiên cho lộ trình của bạn.
          </p>
        )}

        {footerNotice && <p className="pce-disclaimer">{footerNotice}</p>}
      </section>
    );
  }

  return (
    <section
      className="pce-roadmap"
      data-variant={variant}
      data-testid="pce-student-roadmap"
      aria-label="Lộ trình học"
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      <div className="pce-hero-sheet">
        <div className="pce-roadmap-topbar">
          <div className="pce-roadmap-identity">
            {plan?.title && <h2 className="pce-roadmap-heading">{plan.title}</h2>}
            <div className="pce-meta-line">
              <span className="pce-cefr-badge">
                {framework.entry_cefr} → {framework.target_cefr}
              </span>
              {plan?.total_weeks ? (
                <span className="pce-meta-item">Dự kiến {plan.total_weeks} tuần</span>
              ) : null}
              {plan?.weekly_cadence?.sessions_per_week ? (
                <span className="pce-meta-item">
                  {plan.weekly_cadence.sessions_per_week} buổi/tuần
                </span>
              ) : null}
            </div>
          </div>
          <span className="pce-status-pill" data-tone={statusBadge.tone}>
            <span className="pce-status-dot" aria-hidden="true" />
            <span>{statusBadge.label}</span>
          </span>
        </div>

        {placementNote}
        {proposalSummary && (
          <div className="pce-ai-brief" data-testid="pce-ai-summary">
            <AiTypewriterText
              header={
                <span className="pce-ai-brief-head">
                  <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
                  <span>{AI_TUTOR_LABEL}</span>
                </span>
              }
              text={proposalSummary}
              storageKey={`proposal-summary:${framework.id}:${framework.version}:${framework.provenance}`}
              className="pce-ai-brief-body"
            />
          </div>
        )}

        {variant === 'workspace' && showEvaluationCard && (
          <div className="flex flex-col gap-3 pt-1">
            <Separator />
            {renderEditorialAiEvaluation()}
          </div>
        )}
      </div>

      <div className="pce-diagnostic-sheet">
        <div className="pce-sheet-head">
          <h3 className="pce-sheet-title">
            {variant === 'proposal' ? 'Phân tích năng lực đầu vào' : 'Hồ sơ năng lực'}
          </h3>
        </div>

        <PceCompetencyVisualizer
          profile={profile}
          entryCefr={framework.entry_cefr}
          targetCefr={framework.target_cefr}
          hideFootnote
        />

        {!step && (hasEstimatedSkills || hasLevelSpread) && (
          <div className="pce-diagnostic-notes">
            {hasEstimatedSkills && (
              <p className="pce-note-item">
                Kỹ năng chưa đo trực tiếp trong bài đánh giá đầu vào sẽ được giáo viên xác nhận ở
                buổi học thử 1–1.
              </p>
            )}
            {hasLevelSpread && (
              <p className="pce-note-item">
                Trình độ chung {framework.entry_cefr} tính trên toàn bài; từng kỹ năng có thể cao
                hoặc thấp hơn.
              </p>
            )}
          </div>
        )}
      </div>

      {renderApprovedModulesBlock()}
      {renderOrphanPackagesBlock()}

      {outlinedModules.length > 0 && (
        <div className="pce-plan-sheet">
          <div className="pce-sheet-head">
            <h3 className="pce-sheet-title">Lộ trình dự kiến theo chặng</h3>
            {footerNotice && <span className="pce-sheet-note">{footerNotice}</span>}
          </div>
          <ol
            className="pce-module-grid"
            data-count={outlinedModules.length}
            aria-label="Các chặng của lộ trình"
          >
            {outlinedModules.map((outline) => renderOutlineCard(outline))}
          </ol>
        </div>
      )}

      {outlinedModules.length === 0 && footerNotice && (
        <p className="pce-disclaimer">{footerNotice}</p>
      )}
    </section>
  );
}

export function StudentRoadmapView({
  scopeKey,
  enrollmentId,
  aiProfileSummary,
  variant = 'workspace',
  mode = 'full',
  embedded = false,
  onFrameworkChange,
  onRoadmapChange,
}: {
  scopeKey: string;
  enrollmentId?: string | undefined;
  aiProfileSummary?: AiProfileSummary | null | undefined;
  variant?: 'proposal' | 'workspace' | undefined;
  mode?: 'full' | 'lessons-only' | undefined;
  embedded?: boolean | undefined;
  onFrameworkChange?: ((hasFramework: boolean) => void) | undefined;
  onRoadmapChange?: ((roadmap: PceRoadmapResponse | null) => void) | undefined;
}) {
  const { result } = useLoad(
    'student-pce-roadmap:' + scopeKey + (enrollmentId ? ':' + enrollmentId : ''),
    (signal) => loadStudentPceRoadmap(signal, enrollmentId),
    { retainOnReload: true },
  );

  const hasFramework = Boolean(result.state === 'ready' && result.data && result.data.framework);
  const loadedRoadmap = result.state === 'ready' ? (result.data ?? null) : null;
  useEffect(() => {
    if (result.state === 'ready') {
      onFrameworkChange?.(hasFramework);
      onRoadmapChange?.(hasFramework ? loadedRoadmap : null);
    } else if (result.state === 'error') {
      onFrameworkChange?.(false);
      onRoadmapChange?.(null);
    }
  }, [
    scopeKey,
    enrollmentId,
    result.state,
    hasFramework,
    loadedRoadmap,
    onFrameworkChange,
    onRoadmapChange,
  ]);

  if (!hasFramework || result.state !== 'ready' || !result.data) {
    return null;
  }

  return (
    <StudentRoadmapContent
      roadmap={result.data}
      aiProfileSummary={aiProfileSummary}
      variant={variant}
      mode={mode}
      embedded={embedded}
    />
  );
}
