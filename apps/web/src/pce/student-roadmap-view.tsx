import { useEffect, useId, useState } from 'react';
import { IconExternalLink, IconRefresh } from '@tabler/icons-react';
import { useLoad } from '../api';
import { errorMessage } from '../copy';
import type { AiProfileSummary } from '../first-conversation-data';
import { Button } from '../components/ui/button';
import { PceCompetencyVisualizer } from './pce-competency-radar';
import {
  CEFR_TARGET_SCORE,
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  extractLessonPlan,
  extractOutlineGapScore,
  formatPceSkill,
  generateStudentPceRoadmap,
  isAudioAssetMime,
  isPdfAssetMime,
  loadStudentPceRoadmap,
  normalizeFrameworkStatusBadge,
  normalizeProvenanceBadge,
  resolvePackageItemLicense,
  resolvePackageItemMime,
  resolvePackageItemStreamUrl,
  resolvePackageItemTitle,
  stripModulePrefix,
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
  const provenanceBadge = normalizeProvenanceBadge(pkg.provenance);
  const items = pkg.items;
  if (items.length === 0) return null;

  return (
    <div className="pce-section">
      <div className="pce-module-top">
        <h4>{pkg.title}</h4>
        {provenanceBadge && (
          <span className="pce-badge" data-tone={provenanceBadge.tone}>
            {provenanceBadge.label}
          </span>
        )}
      </div>
      <ul className="pce-asset-list">
        {items.map((item) => (
          <PackageItemRow key={item.id} item={item} newTabHintId={newTabHintId} />
        ))}
      </ul>
    </div>
  );
}

export function StudentRoadmapContent({
  roadmap,
  variant = 'workspace',
  regenerating = false,
  regenerateError = '',
  onRegenerate,
}: {
  roadmap: PceRoadmapResponse;
  aiProfileSummary?: AiProfileSummary | null | undefined;
  variant?: 'proposal' | 'workspace' | undefined;
  regenerating?: boolean | undefined;
  regenerateError?: string | undefined;
  onRegenerate?: (() => void) | undefined;
}) {
  const newTabHintId = useId();
  const framework = roadmap.framework;
  if (!framework) return null;

  const profile = extractFrameworkProfile(framework);
  const plan = extractFrameworkRoadmap(framework);
  const statusBadge = normalizeFrameworkStatusBadge(framework.status);
  const isFallback = framework.provenance === 'deterministic_fallback';
  const fallbackBadge = isFallback ? normalizeProvenanceBadge('deterministic_fallback') : null;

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

  const footerNotice =
    framework.status === 'draft_preview' ? (roadmap.notice ?? plan?.disclaimer) : null;

  return (
    <section
      className="pce-roadmap"
      data-variant={variant}
      data-testid="pce-student-roadmap"
      aria-label="Lộ trình cá nhân"
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      <div className="pce-roadmap-topbar">
        <div className="pce-badge-row">
          <span className="pce-cefr-badge">
            {framework.entry_cefr} → {framework.target_cefr}
          </span>
          {plan?.total_weeks ? <span className="pce-badge">{plan.total_weeks} tuần</span> : null}
          {plan?.weekly_cadence?.sessions_per_week ? (
            <span className="pce-badge">{plan.weekly_cadence.sessions_per_week} buổi/tuần</span>
          ) : null}
        </div>
        <div className="pce-badge-row">
          <span className="pce-badge" data-tone={statusBadge.tone}>
            {statusBadge.label}
          </span>
          {fallbackBadge && (
            <span className="pce-badge" data-tone={fallbackBadge.tone}>
              {fallbackBadge.label}
            </span>
          )}
          {isFallback &&
            onRegenerate &&
            (variant === 'proposal' ? (
              <button
                type="button"
                className="link-button"
                disabled={regenerating}
                onClick={onRegenerate}
              >
                {regenerating ? 'Đang tạo…' : 'Tạo lại'}
              </button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={regenerating}
                onClick={onRegenerate}
              >
                <IconRefresh data-icon="inline-start" aria-hidden="true" />
                <span>{regenerating ? 'Đang tạo…' : 'Tạo lại'}</span>
              </Button>
            ))}
        </div>
      </div>

      {plan?.title && <h2 className="pce-roadmap-heading">{plan.title}</h2>}

      {regenerateError && (
        <p className="pce-disclaimer" role="alert">
          {regenerateError}
        </p>
      )}

      <PceCompetencyVisualizer
        profile={profile}
        entryCefr={framework.entry_cefr}
        targetCefr={framework.target_cefr}
      />

      {approvedModules.length > 0 && (
        <div className="pce-section">
          <h3>Module đã duyệt</h3>
          <ol className="pce-module-list">
            {approvedModules.map((mod) => {
              const modBadge = normalizeFrameworkStatusBadge(mod.status);
              const objectives = mod.learning_objectives.slice(0, 3);
              const modPackages = releasedPackages.filter((pkg) => pkg.module_id === mod.id);
              const lessons = mod.lessons;
              const cleanTitle = stripModulePrefix(mod.title);
              return (
                <li key={mod.id} className="pce-module-card">
                  <div className="pce-module-top">
                    <div className="pce-module-heading">
                      <span className="pce-module-code">M{mod.module_index}</span>
                      <h4 className="pce-module-name">{cleanTitle}</h4>
                    </div>
                    <div className="pce-badge-row">
                      <span className="pce-badge">{mod.target_cefr}</span>
                      <span className="pce-badge" data-tone={modBadge.tone}>
                        {modBadge.label}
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
                        return (
                          <li key={lesson.id} className="pce-lesson-row">
                            <span className="font-medium text-foreground">
                              Buổi {lesson.lesson_index}: {lesson.title}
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
      )}

      {orphanPackages.length > 0 && (
        <div className="pce-section">
          <h3>Học liệu</h3>
          {orphanPackages.map((pkg) => (
            <ApprovedPackageBlock key={pkg.id} pkg={pkg} newTabHintId={newTabHintId} />
          ))}
        </div>
      )}

      {outlinedModules.length > 0 && (
        <ol className="pce-module-grid" aria-label="Khung module">
          {outlinedModules.map((outline) => {
            const cleanTitle = stripModulePrefix(outline.title);
            const objectives = outline.learning_objectives ?? [];
            const resourceLine =
              objectives.find((line) => line.startsWith('Học liệu:')) ?? objectives[0] ?? null;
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
            return (
              <li key={outline.module_index} className="pce-module-card">
                <div className="pce-module-top">
                  <div className="pce-module-heading">
                    <span className="pce-module-code">M{outline.module_index}</span>
                    <span className="pce-module-name">{cleanTitle}</span>
                  </div>
                  <span className="pce-badge">
                    {outline.target_cefr}
                    {outline.estimated_lessons ? ` · ${outline.estimated_lessons} buổi` : ''}
                  </span>
                </div>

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

                <div className="pce-module-foot">
                  <div className="pce-badge-row">
                    {(outline.focus_skills ?? []).slice(0, 2).map((skill) => (
                      <span key={skill} className="pce-badge">
                        {formatPceSkill(skill)}
                      </span>
                    ))}
                  </div>
                  {resourceLine && <span className="pce-module-cue">{resourceLine}</span>}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {footerNotice && <p className="pce-disclaimer">{footerNotice}</p>}
    </section>
  );
}

export function StudentRoadmapView({
  scopeKey,
  aiProfileSummary,
  variant = 'workspace',
  onFrameworkChange,
}: {
  scopeKey: string;
  aiProfileSummary?: AiProfileSummary | null | undefined;
  variant?: 'proposal' | 'workspace' | undefined;
  onFrameworkChange?: ((hasFramework: boolean) => void) | undefined;
}) {
  const { result, reload } = useLoad(
    'student-pce-roadmap:' + scopeKey,
    (signal) => loadStudentPceRoadmap(signal),
    { retainOnReload: true },
  );
  const [regenerating, setRegenerating] = useState(false);
  const [regenerateError, setRegenerateError] = useState('');

  const hasFramework = Boolean(result.state === 'ready' && result.data && result.data.framework);
  useEffect(() => {
    if (result.state === 'ready') {
      onFrameworkChange?.(hasFramework);
    }
  }, [result.state, hasFramework, onFrameworkChange]);

  if (!hasFramework || result.state !== 'ready' || !result.data) {
    return null;
  }

  async function handleRegenerate() {
    if (regenerating) return;
    setRegenerateError('');
    setRegenerating(true);
    try {
      await generateStudentPceRoadmap();
      reload();
    } catch (caught) {
      setRegenerateError(errorMessage(caught));
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <StudentRoadmapContent
      roadmap={result.data}
      aiProfileSummary={aiProfileSummary}
      variant={variant}
      regenerating={regenerating}
      regenerateError={regenerateError}
      onRegenerate={() => void handleRegenerate()}
    />
  );
}
