import { PlacementVerificationPanel } from '../placement-verification-panel';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { IconCheck, IconExternalLink, IconPlus, IconRefresh, IconX } from '@tabler/icons-react';
import { ApiError, useLoad } from '../api';
import { errorMessage } from '../copy';
import { Button } from '../components/ui/button';
import { Notice } from '../ui';
import {
  computeStage3Timeline,
  extractStage3Plan,
  extractStage4Remedial,
  extractValidationAxes,
  formatDrillKind,
  formatErrorCategory,
  formatPceSkill,
  generateTeacherStage3Package,
  generateTeacherStage4Package,
  isAudioAssetMime,
  isPdfAssetMime,
  isStudentVisiblePackage,
  loadLessonPcePackages,
  placementUiEnabled,
  normalizeFrameworkStatusBadge,
  normalizeProvenanceBadge,
  normalizeStudentProvenanceBadge,
  resolvePackageItemLicense,
  resolvePackageItemMime,
  resolvePackageItemStreamUrl,
  resolvePackageItemTitle,
  reviewTeacherPcePackage,
  updateEnrollmentRemedialPolicy,
  type PceCitationView,
  type PceLearningPackageView,
  type PceLessonPackagesResponse,
  type PcePackageItemView,
} from './pce-data';

export interface PceDisplayAsset {
  key: string;
  title: string;
  cefrLevel: string | null;
  license: string;
  mimeType: string;
  streamUrl: string | null;
}

export function isDisplayablePackageAsset(entry: PcePackageItemView): boolean {
  return Boolean(
    entry.content_index_id || resolvePackageItemStreamUrl(entry) || resolvePackageItemMime(entry),
  );
}

export function collectPackageAssets(
  items: readonly PcePackageItemView[],
  citations: readonly PceCitationView[] = [],
): PceDisplayAsset[] {
  const seen = new Set<string>();
  const collected: PceDisplayAsset[] = [];

  for (const citation of citations) {
    seen.add(citation.content_index_id);
    collected.push({
      key: citation.content_index_id,
      title: citation.title,
      cefrLevel: citation.cefr_level,
      license: citation.license,
      mimeType: citation.mime_type,
      streamUrl: resolvePackageItemStreamUrl({
        content_index_id: citation.content_index_id,
        stream_url: citation.stream_url,
      }),
    });
  }

  for (const entry of items) {
    if (!isDisplayablePackageAsset(entry)) continue;
    const key = entry.content_index_id ?? entry.id;
    if (seen.has(key)) continue;
    seen.add(key);
    collected.push({
      key,
      title: resolvePackageItemTitle(entry),
      cefrLevel: entry.cefr_level,
      license: resolvePackageItemLicense(entry),
      mimeType: resolvePackageItemMime(entry),
      streamUrl: resolvePackageItemStreamUrl(entry),
    });
  }

  return collected;
}

export function PceValidationStrip({
  report,
  showIssues = true,
}: {
  report: PceLearningPackageView['validation_report'] | null | undefined;
  showIssues?: boolean | undefined;
}) {
  if (!report) return null;
  const axes = extractValidationAxes(report);
  const issues = Array.isArray(report.issues) ? report.issues : [];

  return (
    <>
      <div className="pce-axis-strip" aria-label="Kiểm định 4 trục">
        {axes.map((axis) => (
          <span
            key={axis.key}
            className="pce-axis-pill"
            data-passed={axis.passed ? 'true' : 'false'}
            aria-label={`${axis.label}: ${axis.passed ? 'Đạt' : 'Cần rà soát'}`}
          >
            {axis.passed ? (
              <IconCheck size={13} stroke={2.2} aria-hidden="true" />
            ) : (
              <IconX size={13} stroke={2.2} aria-hidden="true" />
            )}
            <span>{axis.label}</span>
          </span>
        ))}
      </div>
      {showIssues && issues.length > 0 && (
        <ul className="pce-plain-list">
          {issues.slice(0, 4).map((issue, idx) => (
            <li key={idx}>{issue.message}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export function PcePackageAssetList({
  assets,
  newTabHintId,
  heading = 'Học liệu bài học',
}: {
  assets: readonly PceDisplayAsset[];
  newTabHintId: string;
  heading?: string | undefined;
}) {
  if (assets.length === 0) return null;

  return (
    <div className="pce-section">
      <h4>{heading}</h4>
      <ul className="pce-asset-list">
        {assets.map((entry) => {
          const isAudio = isAudioAssetMime(entry.mimeType);
          const isPdf = isPdfAssetMime(entry.mimeType);
          return (
            <li key={entry.key} className="pce-asset-row">
              <div className="pce-asset-meta">
                <span className="pce-item-title">{entry.title}</span>
                <div className="pce-badge-row">
                  {entry.cefrLevel && <span className="pce-badge">{entry.cefrLevel}</span>}
                  {entry.license && <span className="pce-badge">{entry.license}</span>}
                  {entry.streamUrl && !isAudio && (
                    <a
                      href={entry.streamUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                      className="inline-flex min-h-11 items-center gap-1 text-xs font-medium underline underline-offset-4"
                    >
                      <span>{isPdf ? 'Mở PDF' : 'Xem nguồn'}</span>
                      <IconExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
              {entry.streamUrl && isAudio && (
                <audio
                  className="pce-asset-audio"
                  controls
                  preload="none"
                  src={entry.streamUrl}
                  aria-label={entry.title}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Stage3PlanPreview({
  pkg,
  role,
  newTabHintId,
  citations = [],
}: {
  pkg: PceLearningPackageView;
  role: 'teacher' | 'student';
  newTabHintId: string;
  citations?: readonly PceCitationView[] | undefined;
}) {
  const plan = extractStage3Plan(pkg);
  const timeline = computeStage3Timeline(plan);
  const assets = collectPackageAssets(pkg.items, citations);

  if (!plan && assets.length === 0) return null;

  return (
    <div className="pce-stage-body" data-testid="pce-stage3-preview">
      {plan && timeline.length > 0 && (
        <div className="pce-timeline-block">
          <div className="pce-timeline-bar" role="list" aria-label="Phân bổ thời lượng buổi học">
            {timeline.map((seg) => (
              <div
                key={seg.key}
                role="listitem"
                className="pce-timeline-seg"
                data-phase={seg.key}
                style={{ flexGrow: seg.minutes }}
                aria-label={`${seg.label} ${seg.minutes} phút`}
              >
                <span className="pce-timeline-label">{seg.label}</span>
                <span className="pce-timeline-mins">{seg.minutes}p</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {plan && plan.objectives.length > 0 && (
        <div className="pce-section">
          <h4>Mục tiêu</h4>
          <ul className="pce-plain-list">
            {plan.objectives.map((objective, idx) => (
              <li key={idx}>{objective}</li>
            ))}
          </ul>
        </div>
      )}

      {plan && (plan.warm_up || plan.core_tasks.length > 0 || plan.wrap_up) && (
        <div className="pce-section">
          <h4>Hoạt động chính</h4>
          <ol className="pce-task-list">
            {plan.warm_up && (
              <li className="pce-task-card" data-phase="warm_up">
                <div className="pce-task-head">
                  <span className="pce-item-title">
                    {plan.warm_up.focus ? `Khởi động: ${plan.warm_up.focus}` : 'Khởi động'}
                  </span>
                  {plan.warm_up.minutes > 0 && (
                    <span className="pce-badge">{plan.warm_up.minutes} phút</span>
                  )}
                </div>
                {plan.warm_up.prompt && <p className="pce-task-text">{plan.warm_up.prompt}</p>}
              </li>
            )}

            {plan.core_tasks.map((task, idx) => (
              <li key={idx} className="pce-task-card" data-phase="core">
                <div className="pce-task-head">
                  <span className="pce-item-title">{task.title}</span>
                  {task.minutes > 0 && <span className="pce-badge">{task.minutes} phút</span>}
                </div>
                {role === 'teacher' && task.teacher_cue && (
                  <p className="pce-task-cue">
                    <span className="pce-cue-tag">GV</span>
                    <span>{task.teacher_cue}</span>
                  </p>
                )}
                {task.student_task && (
                  <p className="pce-task-cue">
                    <span className="pce-cue-tag" data-role="student">
                      HV
                    </span>
                    <span>{task.student_task}</span>
                  </p>
                )}
              </li>
            ))}

            {plan.wrap_up && (
              <li className="pce-task-card" data-phase="wrap_up">
                <div className="pce-task-head">
                  <span className="pce-item-title">Tổng kết</span>
                  {plan.wrap_up.minutes > 0 && (
                    <span className="pce-badge">{plan.wrap_up.minutes} phút</span>
                  )}
                </div>
                <p className="pce-task-text">{plan.wrap_up.takeaway_check}</p>
              </li>
            )}
          </ol>
        </div>
      )}

      {plan?.student_prep && (
        <div className="pce-prep-note">
          <span className="pce-cue-tag" data-role="student">
            Chuẩn bị
          </span>
          <span>{plan.student_prep}</span>
        </div>
      )}

      {plan && plan.practice_drills.length > 0 && (
        <div className="pce-section">
          <h4>Bài luyện</h4>
          <ol className="pce-drill-list">
            {plan.practice_drills.map((drill, idx) => (
              <li key={idx} className="pce-drill-card">
                <div className="pce-drill-head">
                  <span className="pce-item-title">{drill.title}</span>
                  <div className="pce-badge-row">
                    {drill.skill && (
                      <span className="pce-badge">{formatPceSkill(drill.skill)}</span>
                    )}
                    {drill.cefr_level && <span className="pce-badge">{drill.cefr_level}</span>}
                    {drill.estimated_minutes && (
                      <span className="pce-badge">{drill.estimated_minutes} phút</span>
                    )}
                  </div>
                </div>
                {drill.instructions && <p className="pce-task-text">{drill.instructions}</p>}
                <p className="pce-drill-prompt">{drill.prompt}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <PcePackageAssetList
        assets={assets}
        newTabHintId={newTabHintId}
        heading={role === 'student' ? 'Học liệu bài học' : 'Học liệu đính kèm'}
      />
    </div>
  );
}

export function Stage4RemedialPreview({
  pkg,
  role = 'teacher',
  newTabHintId,
  citations = [],
}: {
  pkg: PceLearningPackageView;
  role?: 'teacher' | 'student' | undefined;
  newTabHintId: string;
  citations?: readonly PceCitationView[] | undefined;
}) {
  const remedial = extractStage4Remedial(pkg);
  const assets = collectPackageAssets(pkg.items, citations);

  if (!remedial && assets.length === 0) return null;

  return (
    <div className="pce-stage-body" data-testid="pce-stage4-preview">
      {remedial?.summary && <p className="pce-task-text">{remedial.summary}</p>}

      {remedial && remedial.error_focus.length > 0 && (
        <div className="pce-chip-row" role="list" aria-label="Lỗi cần sửa">
          <span className="pce-chip-label">Lỗi trọng tâm</span>
          {remedial.error_focus.map((err, idx) => (
            <span key={idx} role="listitem" className="pce-chip" data-chip="priority">
              {formatErrorCategory(err.category)}: {err.pattern}
            </span>
          ))}
        </div>
      )}

      {remedial && remedial.drills.length > 0 && (
        <div className="pce-section">
          <h4>Bài luyện củng cố</h4>
          <ol className="pce-drill-list">
            {remedial.drills.map((drill, idx) => (
              <li key={idx} className="pce-drill-card" data-testid="pce-remedial-drill">
                <div className="pce-drill-head">
                  <span className="pce-item-title">{drill.title}</span>
                  <div className="pce-badge-row">
                    <span className="pce-badge" data-tone="info">
                      {formatDrillKind(drill.drill_kind)}
                    </span>
                    {drill.cefr_level && <span className="pce-badge">{drill.cefr_level}</span>}
                    {drill.estimated_minutes && (
                      <span className="pce-badge">{drill.estimated_minutes} phút</span>
                    )}
                  </div>
                </div>
                {drill.instructions && <p className="pce-task-text">{drill.instructions}</p>}
                <p className="pce-drill-prompt">{drill.prompt}</p>
                {drill.answer_hint && (
                  <details className="pce-drill-hint">
                    <summary>Gợi ý</summary>
                    <p>{drill.answer_hint}</p>
                  </details>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      <PcePackageAssetList
        assets={assets}
        newTabHintId={newTabHintId}
        heading={role === 'student' ? 'Học liệu bài học' : 'Học liệu đính kèm'}
      />
    </div>
  );
}

export function AutoReleaseSwitch({
  id,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean | undefined;
  onChange: (nextValue: boolean) => void;
}) {
  return (
    <label className="pce-switch" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="pce-switch-input"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="pce-switch-track" aria-hidden="true" />
      <span className="pce-switch-label">Tự phát hành sau buổi học</span>
    </label>
  );
}

function PackageMetaBadges({
  pkg,
  cefr,
  minutes,
  role,
  enrollmentId,
}: {
  pkg: PceLearningPackageView;
  cefr?: string | undefined;
  minutes?: number | undefined;
  role: 'teacher' | 'student';
  enrollmentId: string;
}) {
  const provenanceBadge =
    role === 'student'
      ? normalizeStudentProvenanceBadge(pkg.provenance)
      : normalizeProvenanceBadge(pkg.provenance);
  const statusBadge = normalizeFrameworkStatusBadge(pkg.review_status);
  const syncedId = pkg.synced_assignment_id;
  const syncedHref = syncedId
    ? role === 'student'
      ? '/student/bai-tap/' + encodeURIComponent(syncedId)
      : '/teacher/hoc-vien/bai-tap/' +
        encodeURIComponent(syncedId) +
        '?ho-so=' +
        encodeURIComponent(enrollmentId)
    : null;

  return (
    <div className="pce-badge-row">
      {cefr && <span className="pce-badge">{cefr}</span>}
      {minutes && <span className="pce-badge">{minutes} phút</span>}
      {provenanceBadge && (
        <span className="pce-badge" data-tone={provenanceBadge.tone}>
          {provenanceBadge.label}
        </span>
      )}
      <span className="pce-badge" data-tone={statusBadge.tone}>
        {statusBadge.label}
      </span>
      {syncedHref && (
        <Link className="pce-badge pce-badge-link" data-tone="success" to={syncedHref}>
          Đã đồng bộ bài tập
        </Link>
      )}
    </div>
  );
}

export function LessonPcePanelContent({
  data,
  role,
  canManage = false,
  busyKey = null,
  policyBusy = false,
  notice = '',
  error = '',
  conflict = false,
  onReload,
  onGenerateStage3,
  onGenerateStage4,
  onReviewPackage,
  onToggleAutoRelease,
}: {
  data: PceLessonPackagesResponse;
  role: 'teacher' | 'student';
  canManage?: boolean | undefined;
  busyKey?: string | null | undefined;
  policyBusy?: boolean | undefined;
  notice?: string | undefined;
  error?: string | undefined;
  conflict?: boolean | undefined;
  onReload?: (() => void) | undefined;
  onGenerateStage3?: (() => void) | undefined;
  onGenerateStage4?: (() => void) | undefined;
  onReviewPackage?:
    ((pkg: PceLearningPackageView, action: 'approve' | 'regenerate') => void) | undefined;
  onToggleAutoRelease?: ((nextValue: boolean) => void) | undefined;
}) {
  const newTabHintId = useId();
  const autoReleaseSwitchId = useId();

  const stage3 =
    role === 'student'
      ? isStudentVisiblePackage(data.stage3_package)
        ? data.stage3_package
        : null
      : data.stage3_package;
  const stage4 =
    role === 'student'
      ? isStudentVisiblePackage(data.stage4_package)
        ? data.stage4_package
        : null
      : data.stage4_package;

  if (role === 'student' && !stage3 && !stage4) {
    return null;
  }

  if (role === 'teacher' && !canManage && !stage3 && !stage4) {
    return null;
  }

  const stage3Plan = extractStage3Plan(stage3);
  const stage4Remedial = extractStage4Remedial(stage4);
  const showStage3Card = role === 'teacher' ? canManage || Boolean(stage3) : Boolean(stage3);
  const showStage4Card = role === 'teacher' ? canManage || Boolean(stage4) : Boolean(stage4);

  return (
    <section
      className="pce-lesson-panel"
      data-testid="pce-lesson-panel"
      aria-label="Giáo án và bài tập buổi học"
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      {notice && <Notice>{notice}</Notice>}
      {error && (
        <Notice error>
          {error}
          {conflict && onReload ? (
            <>
              {' '}
              <button type="button" className="link-button" onClick={onReload}>
                Tải lại
              </button>
            </>
          ) : null}
        </Notice>
      )}

      {showStage3Card && (
        <article className="pce-stage-card" data-testid="pce-stage3-section">
          <div className="pce-stage-header">
            <div className="pce-stage-heading">
              <h3>Giáo án trước buổi</h3>
              {stage3?.title && <p className="pce-review-submeta">{stage3.title}</p>}
            </div>
            {stage3 && (
              <PackageMetaBadges
                pkg={stage3}
                cefr={stage3Plan?.target_cefr}
                minutes={stage3Plan?.duration_minutes}
                role={role}
                enrollmentId={data.enrollment_id}
              />
            )}
          </div>

          {stage3 ? (
            <>
              {role === 'teacher' && <PceValidationStrip report={stage3.validation_report} />}
              <Stage3PlanPreview pkg={stage3} role={role} newTabHintId={newTabHintId} />
              {role === 'teacher' && canManage && onReviewPackage && (
                <div className="pce-review-actions">
                  {(stage3.review_status === 'pending_review' ||
                    stage3.review_status === 'rejected') && (
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={Boolean(busyKey)}
                      onClick={() => onReviewPackage(stage3, 'approve')}
                    >
                      <IconCheck data-icon="inline-start" aria-hidden="true" />
                      <span>
                        {busyKey === `approve:${stage3.id}`
                          ? 'Đang phát hành…'
                          : 'Duyệt & phát hành'}
                      </span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={Boolean(busyKey)}
                    onClick={() => onReviewPackage(stage3, 'regenerate')}
                  >
                    <IconRefresh data-icon="inline-start" aria-hidden="true" />
                    <span>
                      {busyKey === `regenerate:${stage3.id}` ? 'Đang tạo lại…' : 'Tạo lại'}
                    </span>
                  </Button>
                </div>
              )}
            </>
          ) : (
            role === 'teacher' &&
            canManage &&
            onGenerateStage3 && (
              <div className="pce-stage-empty">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(busyKey)}
                  onClick={onGenerateStage3}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  <span>{busyKey === 'generate:stage3' ? 'Đang tạo…' : 'Tạo giáo án'}</span>
                </Button>
              </div>
            )
          )}
        </article>
      )}

      {showStage4Card && (
        <article className="pce-stage-card" data-testid="pce-stage4-section">
          <div className="pce-stage-header">
            <div className="pce-stage-heading">
              <h3>Bài tập củng cố</h3>
              {stage4?.title && <p className="pce-review-submeta">{stage4.title}</p>}
            </div>
            {stage4 && (
              <PackageMetaBadges
                pkg={stage4}
                cefr={stage4Remedial?.target_cefr}
                minutes={stage4Remedial?.estimated_total_minutes}
                role={role}
                enrollmentId={data.enrollment_id}
              />
            )}
          </div>

          {role === 'teacher' && canManage && onToggleAutoRelease && (
            <div className="pce-policy-row">
              <AutoReleaseSwitch
                id={autoReleaseSwitchId}
                checked={data.auto_release_remedial}
                disabled={policyBusy}
                onChange={onToggleAutoRelease}
              />
            </div>
          )}

          {stage4 ? (
            <>
              {role === 'teacher' && <PceValidationStrip report={stage4.validation_report} />}
              <Stage4RemedialPreview pkg={stage4} role={role} newTabHintId={newTabHintId} />
              {role === 'teacher' && canManage && onReviewPackage && (
                <div className="pce-review-actions">
                  {(stage4.review_status === 'pending_review' ||
                    stage4.review_status === 'rejected') && (
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={Boolean(busyKey)}
                      onClick={() => onReviewPackage(stage4, 'approve')}
                    >
                      <IconCheck data-icon="inline-start" aria-hidden="true" />
                      <span>
                        {busyKey === `approve:${stage4.id}` ? 'Đang phát hành…' : 'Phát hành'}
                      </span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={Boolean(busyKey)}
                    onClick={() => onReviewPackage(stage4, 'regenerate')}
                  >
                    <IconRefresh data-icon="inline-start" aria-hidden="true" />
                    <span>
                      {busyKey === `regenerate:${stage4.id}` ? 'Đang tạo lại…' : 'Tạo lại'}
                    </span>
                  </Button>
                </div>
              )}
            </>
          ) : (
            role === 'teacher' &&
            canManage &&
            onGenerateStage4 && (
              <div className="pce-stage-empty">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={Boolean(busyKey)}
                  onClick={onGenerateStage4}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  <span>{busyKey === 'generate:stage4' ? 'Đang tạo…' : 'Tạo bài củng cố'}</span>
                </Button>
              </div>
            )
          )}
        </article>
      )}
    </section>
  );
}

export function LessonPcePanel({
  verificationOpen,
  verificationEnrollment,
  ...props
}: Parameters<typeof LessonMaterials>[0] & {
  verificationOpen?: boolean;
  verificationEnrollment?: string;
}) {
  return (
    <>
      {placementUiEnabled && (props.role === 'student' || props.canManage) && (
        <PlacementVerificationPanel
          key={props.role + ':' + props.lessonId}
          role={props.role}
          {...(verificationEnrollment ? { enrollment: verificationEnrollment } : {})}
          verificationOpen={verificationOpen === true}
          lessonId={props.lessonId}
        />
      )}
      <LessonMaterials
        {...props}
        verificationEnrollment={verificationEnrollment}
        verificationOpen={verificationOpen}
      />
    </>
  );
}
function LessonMaterials({
  verificationEnrollment,
  verificationOpen,
  lessonId,
  role,
  canManage = false,
  onChanged,
}: {
  verificationEnrollment?: string | undefined;
  verificationOpen?: boolean | undefined;
  lessonId: string;
  role: 'teacher' | 'student';
  canManage?: boolean | undefined;
  onChanged?: (() => void) | undefined;
}) {
  const { result, reload } = useLoad(
    `lesson-pce-packages:${role}:${lessonId}`,
    (signal) => loadLessonPcePackages(lessonId, signal),
    { retainOnReload: true },
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [autoReleaseOverride, setAutoReleaseOverride] = useState<boolean | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);

  if (result.state !== 'ready' || !result.data) {
    return null;
  }

  const data: PceLessonPackagesResponse =
    autoReleaseOverride === null
      ? result.data
      : { ...result.data, auto_release_remedial: autoReleaseOverride };

  async function handleGenerate(stage: 'stage3' | 'stage4') {
    if (busyKey) return;
    setBusyKey(`generate:${stage}`);
    setNotice('');
    setError('');
    setConflict(false);
    try {
      if (stage === 'stage3') {
        await generateTeacherStage3Package(lessonId, {}, crypto.randomUUID());
        setNotice('Đã tạo bản nháp giáo án trước buổi.');
      } else {
        const res = await generateTeacherStage4Package(lessonId, {}, crypto.randomUUID());
        setNotice(
          res.auto_released
            ? 'Đã tự phát hành và đồng bộ bài tập củng cố.'
            : 'Đã tạo bản nháp bài tập củng cố.',
        );
        if (res.synced_assignment_id) onChanged?.();
      }
      reload();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleReview(pkg: PceLearningPackageView, action: 'approve' | 'regenerate') {
    if (busyKey) return;
    setBusyKey(`${action}:${pkg.id}`);
    setNotice('');
    setError('');
    setConflict(false);
    try {
      const saved = await reviewTeacherPcePackage(
        pkg.id,
        { action, expected_version: pkg.version },
        crypto.randomUUID(),
      );
      if (action === 'approve') {
        setNotice(
          saved.synced_assignment_id
            ? 'Đã phát hành và đồng bộ bài tập.'
            : 'Đã duyệt và phát hành.',
        );
        if (saved.synced_assignment_id) onChanged?.();
      } else {
        setNotice('Đã tạo lại bản nháp mới.');
      }
      reload();
    } catch (caught) {
      const isConflict =
        caught instanceof ApiError && (caught.status === 409 || caught.code === 'VERSION_CONFLICT');
      setConflict(isConflict);
      setError(errorMessage(caught));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleAutoRelease(nextValue: boolean) {
    if (policyBusy) return;
    setPolicyBusy(true);
    setNotice('');
    setError('');
    setConflict(false);
    setAutoReleaseOverride(nextValue);
    try {
      const updated = await updateEnrollmentRemedialPolicy(data.enrollment_id, nextValue);
      setAutoReleaseOverride(updated.auto_release_remedial);
      setNotice(
        updated.auto_release_remedial
          ? 'Đã bật tự phát hành bài tập củng cố.'
          : 'Đã tắt tự phát hành bài tập củng cố.',
      );
      reload();
    } catch (caught) {
      setAutoReleaseOverride(null);
      setError(errorMessage(caught));
    } finally {
      setPolicyBusy(false);
    }
  }

  return (
    <>
      {!placementUiEnabled &&
        data.placement_enabled === true &&
        (role === 'student' || canManage) && (
          <PlacementVerificationPanel
            key={role + ':' + lessonId}
            role={role}
            enrollment={verificationEnrollment ?? data.enrollment_id}
            verificationOpen={verificationOpen === true}
            lessonId={lessonId}
          />
        )}
      <LessonPcePanelContent
        data={data}
        role={role}
        canManage={canManage}
        busyKey={busyKey}
        policyBusy={policyBusy}
        notice={notice}
        error={error}
        conflict={conflict}
        onReload={reload}
        onGenerateStage3={() => void handleGenerate('stage3')}
        onGenerateStage4={() => void handleGenerate('stage4')}
        onReviewPackage={(pkg, action) => void handleReview(pkg, action)}
        onToggleAutoRelease={(nextValue) => void handleToggleAutoRelease(nextValue)}
      />
    </>
  );
}
