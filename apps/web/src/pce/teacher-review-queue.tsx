import { useId, useState } from 'react';
import { Link } from 'react-router';
import { IconCheck, IconExternalLink, IconRefresh, IconX } from '@tabler/icons-react';
import { ApiError, useLoad, type User } from '../api';
import { errorMessage } from '../copy';
import { fullDay } from '../dates';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Empty, Field, Heading, LoadState, Notice } from '../ui';
import {
  AutoReleaseSwitch,
  collectPackageAssets,
  isDisplayablePackageAsset,
  PcePackageAssetList,
  PceValidationStrip,
  Stage3PlanPreview,
  Stage4RemedialPreview,
} from './lesson-pce-panel';
import { Stage5EvalSummaryPreview } from './module-eval-panel';
import { PceEntryExitSpider } from './pce-competency-radar';
import {
  extractLessonPlan,
  extractStage3Plan,
  extractStage4Remedial,
  extractStage5Eval,
  extractStage6Report,
  formatPackageStageLabel,
  isAudioAssetMime,
  isPdfAssetMime,
  loadTeacherPceReviewQueue,
  placementTopic,
  normalizeFrameworkStatusBadge,
  normalizeProvenanceBadge,
  parseObjectivesText,
  parseTopicsText,
  resolvePackageItemLicense,
  resolvePackageItemMime,
  resolvePackageItemStreamUrl,
  resolvePackageItemTitle,
  reviewTeacherPceModule,
  reviewTeacherPcePackage,
  stripModulePrefix,
  updateEnrollmentRemedialPolicy,
  type PceReviewModuleInput,
  type PceReviewPackageInput,
  type PceReviewQueueItem,
  type PceReviewQueuePackageItem,
} from './pce-data';

type ReviewQueueFilter = 'all' | 'module' | 'stage_3_pre_lesson' | 'stage_4_remedial' | 'stage_5_6';

interface DisplayCitation {
  key: string;
  title: string;
  cefrLevel: string | null;
  license: string;
  mimeType: string;
  streamUrl: string | null;
}

function collectCitations(item: PceReviewQueueItem): DisplayCitation[] {
  const seen = new Set<string>();
  const collected: DisplayCitation[] = [];

  for (const citation of item.retrieved_citations) {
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

  for (const pkg of item.packages) {
    for (const entry of pkg.items) {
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
  }

  return collected;
}

export function TeacherReviewCard({
  item,
  busy,
  error,
  conflict,
  onReload,
  onReview,
}: {
  item: PceReviewQueueItem;
  busy: boolean;
  error?: string | undefined;
  conflict?: boolean | undefined;
  onReload?: (() => void) | undefined;
  onReview: (moduleId: string, body: PceReviewModuleInput) => void;
}) {
  const newTabHintId = useId();
  const mod = item.module;
  const moduleId = mod.id;

  const [title, setTitle] = useState(stripModulePrefix(mod.title));
  const [objectivesText, setObjectivesText] = useState(mod.learning_objectives.join('\n'));
  const task = mod.module_index === 1 ? placementTopic(mod.topics) : undefined;
  const [topicsText, setTopicsText] = useState(
    mod.topics.filter((topic) => !task || !placementTopic([topic])).join(', '),
  );
  const [reviewNote, setReviewNote] = useState('');
  const [localError, setLocalError] = useState('');

  const provenanceBadge = normalizeProvenanceBadge(item.provenance);
  const isRejected = item.review_status === 'rejected' || mod.status === 'outlined';
  const rejectionNote =
    item.review_note ?? item.packages.find((pkg) => Boolean(pkg.review_note))?.review_note ?? null;
  const statusBadge = isRejected
    ? { label: 'Đã từ chối · Cần tạo lại', tone: 'warning' as const }
    : normalizeFrameworkStatusBadge(mod.status);
  const citations = collectCitations(item);
  const lessons = mod.lessons;
  const hasAside = lessons.length > 0 || citations.length > 0;

  function submitAction(action: 'approve' | 'reject' | 'regenerate') {
    setLocalError('');
    const trimmedTitle = title.trim();
    const parsedObjectives = parseObjectivesText(objectivesText);
    const parsedTopics = parseTopicsText(topicsText);
    if (task) parsedTopics.unshift(task);
    const trimmedNote = reviewNote.trim();

    if (action === 'approve') {
      if (trimmedTitle.length < 2) {
        setLocalError('Nhập tên chặng học tối thiểu 2 ký tự.');
        return;
      }
      if (parsedObjectives.length === 0) {
        setLocalError('Cần ít nhất một mục tiêu.');
        return;
      }
    }

    if (action === 'reject' && trimmedNote.length < 4) {
      setLocalError('Nhập ghi chú tối thiểu 4 ký tự.');
      return;
    }

    onReview(moduleId, {
      action,
      version: mod.version,
      ...(action === 'approve'
        ? {
            title: trimmedTitle,
            learning_objectives: parsedObjectives,
            ...(parsedTopics.length > 0 ? { topics: parsedTopics } : {}),
          }
        : {}),
      ...(trimmedNote ? { review_note: trimmedNote } : {}),
    });
  }

  return (
    <article
      className="pce-review-card"
      data-testid={'pce-review-card-' + moduleId}
      aria-label={'Kiểm duyệt ' + stripModulePrefix(mod.title)}
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      <div className="pce-review-header">
        <div className="pce-review-student">
          <h2>{item.student_name.trim()}</h2>
          {item.course_title && <p className="pce-review-submeta">{item.course_title}</p>}
        </div>
        <div className="pce-badge-row">
          <span className="pce-badge">M{mod.module_index}</span>
          <span className="pce-badge">
            {item.entry_cefr} → {item.target_cefr}
          </span>
          {provenanceBadge && (
            <span className="pce-badge" data-tone={provenanceBadge.tone}>
              {provenanceBadge.label}
            </span>
          )}
          <span className="pce-badge" data-tone={statusBadge.tone}>
            {statusBadge.label}
          </span>
          {(mod.adapted_from_evaluation_id || mod.adaptation_notes) && (
            <Badge variant="info" data-testid="pce-adaptation-badge">
              Điều chỉnh từ đánh giá
            </Badge>
          )}
        </div>
      </div>

      {task && (
        <Alert variant="info">
          <AlertDescription>
            Đối chiếu kết quả Đọc và Nói trước khi duyệt. Nếu phiếu xác minh đã thay đổi, hãy tạo
            lại bản nháp. Lộ trình đã công bố từ cùng phiếu sẽ được giữ nguyên.
          </AlertDescription>
        </Alert>
      )}
      {mod.adaptation_notes && (
        <Alert variant="info" data-testid="pce-adaptation-notes">
          <AlertDescription>{mod.adaptation_notes}</AlertDescription>
        </Alert>
      )}

      {isRejected && (
        <Alert variant="warning" data-testid="pce-rejected-recovery-notice">
          <AlertDescription>
            {rejectionNote
              ? `Bản nháp trước đã bị từ chối (${rejectionNote}). Nhập hướng dẫn mới nếu cần rồi bấm "Tạo lại bài học".`
              : 'Bản nháp trước đã bị từ chối. Nhập hướng dẫn mới nếu cần rồi bấm "Tạo lại bài học".'}
          </AlertDescription>
        </Alert>
      )}

      <PceValidationStrip report={item.validation_report} />

      <div className="pce-review-grid" data-single={!hasAside ? 'true' : undefined}>
        <div className="pce-review-form">
          <div className="pce-review-form-row">
            <Field id={'pce-title-' + moduleId} label="Tên chặng học">
              <Input
                id={'pce-title-' + moduleId}
                value={title}
                disabled={busy}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field id={'pce-topics-' + moduleId} label="Chủ đề">
              <Input
                id={'pce-topics-' + moduleId}
                value={topicsText}
                disabled={busy}
                onChange={(event) => setTopicsText(event.target.value)}
              />
            </Field>
          </div>

          <Field id={'pce-lo-' + moduleId} label="Mục tiêu">
            <Textarea
              id={'pce-lo-' + moduleId}
              rows={3}
              value={objectivesText}
              disabled={busy}
              onChange={(event) => setObjectivesText(event.target.value)}
            />
          </Field>

          <Field id={'pce-note-' + moduleId} label="Ghi chú">
            <Textarea
              id={'pce-note-' + moduleId}
              rows={2}
              value={reviewNote}
              disabled={busy}
              onChange={(event) => setReviewNote(event.target.value)}
            />
          </Field>
        </div>

        {hasAside && (
          <div className="pce-section">
            {lessons.length > 0 && (
              <div className="pce-section">
                <h3>Bài học</h3>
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
              </div>
            )}

            {citations.length > 0 && (
              <div className="pce-section">
                <h3>Học liệu đính kèm</h3>
                <ul className="pce-asset-list">
                  {citations.map((entry) => {
                    const isAudio = isAudioAssetMime(entry.mimeType);
                    const isPdf = isPdfAssetMime(entry.mimeType);
                    return (
                      <li key={entry.key} className="pce-asset-row">
                        <div className="pce-asset-meta">
                          <span className="font-medium text-foreground">{entry.title}</span>
                          <div className="pce-badge-row">
                            {entry.cefrLevel && (
                              <span className="pce-badge">{entry.cefrLevel}</span>
                            )}
                            {entry.license && <span className="pce-badge">{entry.license}</span>}
                            {entry.streamUrl && !isAudio && (
                              <a
                                href={entry.streamUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-describedby={newTabHintId}
                                className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4"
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
            )}
          </div>
        )}
      </div>

      {(localError || error) && (
        <Notice error>
          {localError || error}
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

      <div className="pce-review-actions">
        {isRejected ? (
          <Button
            type="button"
            variant="default"
            disabled={busy}
            onClick={() => submitAction('regenerate')}
          >
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            <span>{busy ? 'Đang tạo lại…' : 'Tạo lại bài học'}</span>
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="default"
              disabled={busy}
              onClick={() => submitAction('approve')}
            >
              <IconCheck data-icon="inline-start" aria-hidden="true" />
              <span>{busy ? 'Đang xử lý…' : 'Phê duyệt & phát hành'}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => submitAction('regenerate')}
            >
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Tạo lại bài học</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => submitAction('reject')}
            >
              <IconX data-icon="inline-start" aria-hidden="true" />
              <span>Từ chối</span>
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

export function TeacherPackageReviewCard({
  item,
  busy,
  policyBusy = false,
  autoReleaseRemedial,
  error,
  conflict,
  onReload,
  onReview,
  onToggleAutoRelease,
}: {
  item: PceReviewQueuePackageItem;
  busy: boolean;
  policyBusy?: boolean | undefined;
  autoReleaseRemedial?: boolean | undefined;
  error?: string | undefined;
  conflict?: boolean | undefined;
  onReload?: (() => void) | undefined;
  onReview: (packageId: string, body: PceReviewPackageInput) => void;
  onToggleAutoRelease?: ((enrollmentId: string, nextValue: boolean) => void) | undefined;
}) {
  const newTabHintId = useId();
  const autoReleaseSwitchId = useId();
  const pkg = item.package;
  const packageId = pkg.id;

  const [reviewNote, setReviewNote] = useState('');
  const [localError, setLocalError] = useState('');

  const stageLabel = formatPackageStageLabel(pkg.stage);
  const provenanceBadge = normalizeProvenanceBadge(pkg.provenance);
  const statusBadge = normalizeFrameworkStatusBadge(pkg.review_status);
  const stage3Plan = pkg.stage === 'stage_3_pre_lesson' ? extractStage3Plan(pkg) : null;
  const stage4Remedial = pkg.stage === 'stage_4_remedial' ? extractStage4Remedial(pkg) : null;
  const stage5Eval = pkg.stage === 'stage_5_module_eval' ? extractStage5Eval(pkg) : null;
  const stage6Report = pkg.stage === 'stage_6_final_report' ? extractStage6Report(pkg) : null;
  const targetCefr =
    stage3Plan?.target_cefr ??
    stage4Remedial?.target_cefr ??
    stage5Eval?.target_cefr ??
    stage6Report?.exit_cefr;
  const durationMinutes =
    stage3Plan?.duration_minutes ??
    stage4Remedial?.estimated_total_minutes ??
    stage5Eval?.estimated_minutes;
  const effectiveAutoRelease = autoReleaseRemedial ?? item.auto_release_remedial;

  function submitAction(action: 'approve' | 'reject' | 'regenerate') {
    setLocalError('');
    const trimmedNote = reviewNote.trim();

    if (action === 'reject' && trimmedNote.length < 4) {
      setLocalError('Nhập ghi chú tối thiểu 4 ký tự.');
      return;
    }

    onReview(packageId, {
      action,
      expected_version: pkg.version,
      ...(trimmedNote ? { review_note: trimmedNote } : {}),
    });
  }

  return (
    <article
      className="pce-review-card"
      data-testid={'pce-review-package-card-' + packageId}
      aria-label={'Kiểm duyệt ' + pkg.title}
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      <div className="pce-review-header">
        <div className="pce-review-student">
          <h2>{item.student_name.trim()}</h2>
          {item.course_title && <p className="pce-review-submeta">{item.course_title}</p>}
          {pkg.title && <p className="pce-review-submeta">{pkg.title}</p>}
        </div>
        <div className="pce-badge-row">
          <span className="pce-badge" data-tone="info">
            {stageLabel}
          </span>
          {targetCefr && <span className="pce-badge">{targetCefr}</span>}
          {durationMinutes && <span className="pce-badge">{durationMinutes} phút</span>}
          {item.lesson_starts_at && (
            <span className="pce-badge">{fullDay(item.lesson_starts_at)}</span>
          )}
          {provenanceBadge && (
            <span className="pce-badge" data-tone={provenanceBadge.tone}>
              {provenanceBadge.label}
            </span>
          )}
          <span className="pce-badge" data-tone={statusBadge.tone}>
            {statusBadge.label}
          </span>
          {item.booked_lesson_id && (
            <Link
              className="pce-badge pce-badge-link"
              to={'/teacher/buoi-hoc/' + encodeURIComponent(item.booked_lesson_id)}
            >
              Mở buổi học
            </Link>
          )}
        </div>
      </div>

      <PceValidationStrip report={item.validation_report} />

      {pkg.stage === 'stage_4_remedial' && onToggleAutoRelease && (
        <div className="pce-policy-row">
          <AutoReleaseSwitch
            id={autoReleaseSwitchId}
            checked={effectiveAutoRelease}
            disabled={policyBusy || busy}
            onChange={(nextValue) => onToggleAutoRelease(item.enrollment_id, nextValue)}
          />
        </div>
      )}

      {pkg.stage === 'stage_3_pre_lesson' ? (
        <Stage3PlanPreview
          pkg={pkg}
          role="teacher"
          newTabHintId={newTabHintId}
          citations={item.retrieved_citations}
        />
      ) : pkg.stage === 'stage_4_remedial' ? (
        <Stage4RemedialPreview
          pkg={pkg}
          newTabHintId={newTabHintId}
          citations={item.retrieved_citations}
        />
      ) : pkg.stage === 'stage_5_module_eval' ? (
        <Stage5EvalSummaryPreview
          pkg={pkg}
          newTabHintId={newTabHintId}
          citations={item.retrieved_citations}
        />
      ) : pkg.stage === 'stage_6_final_report' && stage6Report ? (
        <div className="pce-stage-body" data-testid="pce-stage6-preview">
          {stage6Report.summary && <p className="pce-task-text">{stage6Report.summary}</p>}
          <PceEntryExitSpider
            entryCefr={stage6Report.entry_cefr}
            exitCefr={stage6Report.exit_cefr}
            cefrGainSteps={stage6Report.cefr_gain_steps}
            entrySkillScores={stage6Report.entry_skill_scores}
            exitSkillScores={stage6Report.exit_skill_scores}
            skillDeltas={stage6Report.skill_deltas}
            compact
          />
          {stage6Report.continuation_roadmap && (
            <div className="pce-badge-row">
              <Badge variant="outline">
                Tiếp nối: {stage6Report.continuation_roadmap.recommended_track_title}
              </Badge>
              <Badge variant="success">
                Mục tiêu {stage6Report.continuation_roadmap.next_target_cefr}
              </Badge>
              <Badge variant="secondary">
                {stage6Report.continuation_roadmap.recommended_weeks} tuần
              </Badge>
            </div>
          )}
        </div>
      ) : (
        <PcePackageAssetList
          assets={collectPackageAssets(pkg.items, item.retrieved_citations)}
          newTabHintId={newTabHintId}
        />
      )}

      <Field id={'pce-pkg-note-' + packageId} label="Ghi chú">
        <Textarea
          id={'pce-pkg-note-' + packageId}
          rows={2}
          value={reviewNote}
          disabled={busy}
          onChange={(event) => setReviewNote(event.target.value)}
        />
      </Field>

      {(localError || error) && (
        <Notice error>
          {localError || error}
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

      <div className="pce-review-actions">
        <Button
          type="button"
          variant="default"
          disabled={busy}
          onClick={() => submitAction('approve')}
        >
          <IconCheck data-icon="inline-start" aria-hidden="true" />
          <span>{busy ? 'Đang xử lý…' : 'Phê duyệt & phát hành'}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => submitAction('regenerate')}
        >
          <IconRefresh data-icon="inline-start" aria-hidden="true" />
          <span>Tạo lại</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => submitAction('reject')}
        >
          <IconX data-icon="inline-start" aria-hidden="true" />
          <span>Từ chối</span>
        </Button>
      </div>
    </article>
  );
}

export function TeacherReviewQueue({ user }: { user: User }) {
  const { result, reload } = useLoad(
    'teacher-pce-review-queue:' + user.id,
    (signal) => loadTeacherPceReviewQueue(signal),
    { retainOnReload: true },
  );
  const [filter, setFilter] = useState<ReviewQueueFilter>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [policyBusyEnrollmentId, setPolicyBusyEnrollmentId] = useState<string | null>(null);
  const [autoReleaseOverrides, setAutoReleaseOverrides] = useState<Record<string, boolean>>({});
  const [itemErrors, setItemErrors] = useState<
    Record<string, { message: string; conflict: boolean }>
  >({});
  const [confirmation, setConfirmation] = useState('');

  async function handleReviewModule(moduleId: string, body: PceReviewModuleInput) {
    if (busyKey) return;
    setBusyKey('module:' + moduleId);
    setConfirmation('');
    setItemErrors((prev) => {
      const next = { ...prev };
      delete next[moduleId];
      return next;
    });

    try {
      const saved = await reviewTeacherPceModule(moduleId, body, crypto.randomUUID());
      if (body.action === 'approve') {
        setConfirmation(
          saved.synced_plan_id ? 'Đã phê duyệt và đồng bộ lộ trình.' : 'Đã phê duyệt giáo trình.',
        );
      } else if (body.action === 'regenerate') {
        setConfirmation('Đã tạo lại bản nháp mới.');
      } else {
        setConfirmation('Đã từ chối bản nháp. Bạn có thể bấm "Tạo lại bài học" để tạo lại.');
      }
      reload();
    } catch (caught) {
      const isConflict =
        caught instanceof ApiError && (caught.status === 409 || caught.code === 'VERSION_CONFLICT');
      if (isConflict) reload();
      setItemErrors((prev) => ({
        ...prev,
        [moduleId]: { message: errorMessage(caught), conflict: isConflict },
      }));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleReviewPackage(packageId: string, body: PceReviewPackageInput) {
    if (busyKey) return;
    setBusyKey('package:' + packageId);
    setConfirmation('');
    setItemErrors((prev) => {
      const next = { ...prev };
      delete next[packageId];
      return next;
    });

    try {
      const saved = await reviewTeacherPcePackage(packageId, body, crypto.randomUUID());
      if (body.action === 'approve') {
        if (saved.package.stage === 'stage_5_module_eval') {
          setConfirmation('Đã phê duyệt và giao bài đánh giá cho học viên.');
        } else if (saved.package.stage === 'stage_6_final_report') {
          setConfirmation('Đã phê duyệt và phát hành báo cáo năng lực.');
        } else {
          setConfirmation(
            saved.synced_assignment_id
              ? 'Đã phê duyệt và đồng bộ bài tập.'
              : 'Đã phê duyệt và phát hành.',
          );
        }
      } else if (body.action === 'regenerate') {
        setConfirmation('Đã tạo lại bản nháp mới.');
      } else {
        setConfirmation('Đã từ chối bản nháp.');
      }
      reload();
    } catch (caught) {
      const isConflict =
        caught instanceof ApiError && (caught.status === 409 || caught.code === 'VERSION_CONFLICT');
      setItemErrors((prev) => ({
        ...prev,
        [packageId]: { message: errorMessage(caught), conflict: isConflict },
      }));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleAutoRelease(enrollmentId: string, nextValue: boolean) {
    if (policyBusyEnrollmentId) return;
    setPolicyBusyEnrollmentId(enrollmentId);
    setConfirmation('');
    setAutoReleaseOverrides((prev) => ({ ...prev, [enrollmentId]: nextValue }));
    try {
      const updated = await updateEnrollmentRemedialPolicy(enrollmentId, nextValue);
      setAutoReleaseOverrides((prev) => ({
        ...prev,
        [enrollmentId]: updated.auto_release_remedial,
      }));
      setConfirmation(
        updated.auto_release_remedial
          ? 'Đã bật tự phát hành bài tập củng cố.'
          : 'Đã tắt tự phát hành bài tập củng cố.',
      );
      reload();
    } catch (caught) {
      setAutoReleaseOverrides((prev) => {
        const next = { ...prev };
        delete next[enrollmentId];
        return next;
      });
      setConfirmation('');
      setItemErrors((prev) => ({
        ...prev,
        ['policy:' + enrollmentId]: { message: errorMessage(caught), conflict: false },
      }));
    } finally {
      setPolicyBusyEnrollmentId(null);
    }
  }

  const items = result.state === 'ready' ? result.data.items : [];
  const packages = result.state === 'ready' ? (result.data.packages ?? []) : [];
  const total =
    result.state === 'ready'
      ? typeof result.data.total === 'number'
        ? result.data.total
        : items.length + packages.length
      : 0;

  const stage3Count = packages.filter(
    (entry) => entry.package.stage === 'stage_3_pre_lesson',
  ).length;
  const stage4Count = packages.filter((entry) => entry.package.stage === 'stage_4_remedial').length;
  const stage56Count = packages.filter(
    (entry) =>
      entry.package.stage === 'stage_5_module_eval' ||
      entry.package.stage === 'stage_6_final_report',
  ).length;

  const visibleModules = filter === 'all' || filter === 'module' ? items : [];
  const visiblePackages =
    filter === 'all'
      ? packages
      : filter === 'module'
        ? []
        : filter === 'stage_5_6'
          ? packages.filter(
              (entry) =>
                entry.package.stage === 'stage_5_module_eval' ||
                entry.package.stage === 'stage_6_final_report',
            )
          : packages.filter((entry) => entry.package.stage === filter);

  const filterTabs: ReadonlyArray<{ id: ReviewQueueFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: items.length + packages.length },
    { id: 'module', label: 'Chặng học', count: items.length },
    { id: 'stage_3_pre_lesson', label: 'Giáo án trước buổi', count: stage3Count },
    { id: 'stage_4_remedial', label: 'Bài tập sau buổi', count: stage4Count },
    { id: 'stage_5_6', label: 'Đánh giá & Báo cáo', count: stage56Count },
  ];

  return (
    <div className="pce-review-queue" data-testid="pce-teacher-review-queue">
      <Heading
        title="Kiểm duyệt giáo trình"
        aside={
          <div className="pce-badge-row">
            {result.state === 'ready' && (
              <span className="pce-badge" data-tone={total > 0 ? 'warning' : 'secondary'}>
                {total} bản chờ duyệt
              </span>
            )}
            <Button type="button" variant="outline" size="sm" onClick={reload}>
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>
        }
      />

      {result.state === 'ready' && (items.length > 0 || packages.length > 0) && (
        <div className="pce-filter-bar" role="group" aria-label="Lọc loại nội dung chờ duyệt">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="pce-filter-pill"
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
            >
              <span>{tab.label}</span>
              <span className="pce-filter-count">{tab.count}</span>
            </button>
          ))}
        </div>
      )}

      {confirmation && <Notice>{confirmation}</Notice>}

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : visibleModules.length === 0 && visiblePackages.length === 0 ? (
        <Empty>
          {filter === 'stage_3_pre_lesson'
            ? 'Chưa có giáo án trước buổi chờ duyệt.'
            : filter === 'stage_4_remedial'
              ? 'Chưa có bài tập sau buổi chờ duyệt.'
              : filter === 'stage_5_6'
                ? 'Chưa có đánh giá hoặc báo cáo chờ duyệt.'
                : 'Chưa có giáo trình chờ duyệt.'}
        </Empty>
      ) : (
        <div className="pce-review-list">
          {visibleModules.map((item) => {
            const moduleId = item.module.id;
            const itemErr = itemErrors[moduleId];
            return (
              <TeacherReviewCard
                key={`${moduleId}:${item.module.version}`}
                item={item}
                busy={busyKey === 'module:' + moduleId}
                error={itemErr?.message}
                conflict={itemErr?.conflict}
                onReload={reload}
                onReview={(id, body) => void handleReviewModule(id, body)}
              />
            );
          })}
          {visiblePackages.map((item) => {
            const packageId = item.package.id;
            const itemErr = itemErrors[packageId] ?? itemErrors['policy:' + item.enrollment_id];
            return (
              <TeacherPackageReviewCard
                key={`${packageId}:${item.package.version}`}
                item={item}
                busy={busyKey === 'package:' + packageId}
                policyBusy={policyBusyEnrollmentId === item.enrollment_id}
                autoReleaseRemedial={autoReleaseOverrides[item.enrollment_id]}
                error={itemErr?.message}
                conflict={itemErr?.conflict}
                onReload={reload}
                onReview={(id, body) => void handleReviewPackage(id, body)}
                onToggleAutoRelease={(enrollmentId, nextValue) =>
                  void handleToggleAutoRelease(enrollmentId, nextValue)
                }
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
