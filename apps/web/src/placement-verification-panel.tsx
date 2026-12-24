import { VerifiedTeacherMatch } from './verified-teacher-match';
import { VerifiedPlan } from './verified-plan';
import { WritingComparison, writingActions } from './writing-comparison';
import { useState, useEffect } from 'react';
import {
  IconCircleCheck,
  IconClock,
  IconClipboardCheck,
  IconRefresh,
  IconAlertCircle,
} from '@tabler/icons-react';
import { ApiError, useAction, useLoad } from './api';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Textarea } from './components/ui/textarea';
import { Notice } from './ui';
import { errorMessage } from './copy';
import {
  loadPlacement,
  placementPath,
  type PlacementView,
  type TeacherPlacement,
  type PlacementObservation,
  type PlacementDecision,
} from './pce/pce-data';

const skills = ['reading', 'speaking'] as const;
const phases = ['independent', 'assisted', 'transfer'] as const;
const skillName = { reading: 'Đọc', speaking: 'Nói', listening: 'Nghe' };
const phaseName = { independent: 'Tự làm', assisted: 'Có hỗ trợ', transfer: 'Tình huống mới' };
const fields = { day: 'Ngày họp', time: 'Giờ họp', room: 'Phòng họp', preparation: 'Cần chuẩn bị' };
const statusName = {
  confirmed: 'Đã xác minh',
  review_required: 'Cần bổ sung',
  provisional: 'Chờ xác minh',
};
const predictions = { pass: 'Đạt', fail: 'Chưa đạt', insufficient: 'Chưa đủ dữ liệu' };
type Task = TeacherPlacement['tasks'][number];
type Save = (body: PlacementObservation | PlacementDecision) => void;

function ProgressTable({
  profile,
  showMissing,
}: {
  profile: TeacherPlacement['skill_profile'];
  showMissing: boolean;
}) {
  const visible = profile.listening ? [...skills, 'listening' as const] : skills;
  return (
    <table className="w-full table-fixed text-left text-sm tabular-nums">
      <caption className="sr-only">Số chi tiết đúng trong từng nhiệm vụ</caption>
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th className="w-2/5 py-2 font-medium" scope="col">
            Nhiệm vụ
          </th>
          {visible.map((skill) => (
            <th key={skill} className="text-center font-medium" scope="col">
              {skillName[skill]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {phases.map((phase) => (
          <tr className="border-t border-border" key={phase}>
            <th className="py-2 font-normal" scope="row">
              {phaseName[phase]}
            </th>
            {visible.map((skill) => {
              const result = profile[skill]?.[phase];
              const missing =
                showMissing && result?.completed === false
                  ? (['day', 'time'] as const)
                      .filter((field) => result.missedRequired.includes(field))
                      .map((field) => fields[field].toLowerCase())
                  : [];
              return (
                <td key={skill} className="py-2 text-center">
                  {!result ? (
                    <span aria-label="Chưa ghi nhận">—</span>
                  ) : result.completed == null ? (
                    'Sự cố'
                  ) : (
                    <span className="inline-flex flex-col items-center gap-1">
                      <span className="inline-flex items-center gap-1">
                        {result.completed ? (
                          <IconCircleCheck size={16} className="text-primary" aria-hidden="true" />
                        ) : (
                          <IconAlertCircle size={16} aria-hidden="true" />
                        )}
                        {result.correct}/{result.total}
                      </span>
                      <span className="text-xs font-medium">
                        {result.completed ? 'Đạt' : 'Chưa đạt'}
                      </span>
                      {missing.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          Thiếu {missing.join(', ')}
                        </span>
                      )}
                    </span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Advice({ data, lessonId }: { data: TeacherPlacement; lessonId: string }) {
  const [fresh, setFresh] = useState<{
    initial: TeacherPlacement;
    reviews: TeacherPlacement['reviews'];
  }>();
  const reviews = (fresh?.initial === data ? fresh.reviews : data.reviews) ?? [];
  const partial = skills.some(
    (skill) => (reviews.find((r) => r.skill === skill)?.ratings.length ?? 0) < 2,
  );
  useEffect(() => {
    if (!partial || data.status === 'confirmed') return;
    const controller = new AbortController();
    let timer: number;
    let remaining = 10;
    async function tick() {
      try {
        const view = await loadPlacement(lessonId, controller.signal);
        if (
          controller.signal.aborted ||
          !view ||
          !teacherView(view) ||
          view.status !== data.status ||
          view.revision !== data.revision ||
          view.attempt_id !== data.attempt_id
        )
          return;
        setFresh({ initial: data, reviews: view.reviews });
        if (--remaining > 0) timer = window.setTimeout(tick, 5000);
      } catch {
        // Advisory refresh must never reset an unsaved observation.
        return;
      }
    }
    timer = window.setTimeout(tick, 5000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [data, lessonId, partial]);

  const rec = data.recommendation;

  const online = data.source === 'direct' ? undefined : data.online;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      {online && (
        <p className="m-0 text-sm">
          Bài đầu vào{' '}
          <strong className="tabular-nums">
            {online.correct}/{online.total}
          </strong>{' '}
          câu đúng
        </p>
      )}
      {online && online.reading_ratings.length > 0 && (
        <details>
          <summary className="cursor-pointer py-3 text-sm font-medium">
            Đọc hiểu trước buổi học{online.simulation ? ' (mô phỏng)' : ''}
          </summary>
          {online.reading_ratings.map((r) => (
            <p key={r.rater_slot}>
              AI {r.rater_slot} · {predictions[r.prediction]} — {r.reason_vi}
            </p>
          ))}
        </details>
      )}
      <div className="flex flex-col gap-2">
        <h4 className="m-0 text-sm font-semibold">Đánh giá chéo sau khi tự làm</h4>
        {partial && data.status !== 'confirmed' && (
          <p role="status" className="m-0 text-sm">
            Chưa đủ kết quả chấm chéo. Nếu xác nhận ngay, các lượt chấm còn chờ sẽ dừng.
          </p>
        )}
        {!reviews.length ? (
          <p className="m-0 text-sm text-muted-foreground">
            Chưa có đánh giá AI. Giáo viên có thể dựa vào kết quả quan sát.
          </p>
        ) : (
          skills.map((skill) => {
            const review = reviews.find((r) => r.skill === skill);
            if (!review?.ratings.length)
              return <p key={skill}>{skillName[skill]} · Chưa có đánh giá AI</p>;
            const label =
              review.ratings.length < 2
                ? 'Chỉ có một đánh giá'
                : review.status === 'agreement'
                  ? 'Hai AI đồng thuận'
                  : review.status === 'disagreement'
                    ? 'Hai AI bất đồng'
                    : 'Chưa đủ dữ liệu';
            return (
              <details key={skill}>
                <summary className="cursor-pointer py-3 text-sm font-medium">
                  {skillName[skill]} · {label}
                </summary>
                {review.ratings.map((r) => (
                  <p className="mt-1 text-sm text-muted-foreground" key={r.slot}>
                    AI {r.slot} · {predictions[r.prediction]} — {r.reason_vi}
                  </p>
                ))}
              </details>
            );
          })
        )}
      </div>
      {rec && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Gợi ý theo quy tắc</span>
          <strong>{rec.title}</strong>
          <span>{rec.activity}</span>
          {rec.material && (
            <span>
              <strong>Học liệu</strong> · {rec.material}
            </span>
          )}
          <span>{rec.success_criterion}</span>
          <span>{rec.teacher_reason}</span>
        </div>
      )}
    </div>
  );
}

function ObservationForm({
  task,
  data,
  busy,
  save,
}: {
  task: Task;
  data: TeacherPlacement;
  busy: boolean;
  save: Save;
}) {
  const [issue, setIssue] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [hint, setHint] = useState('');
  const assisted = task.phase === 'assisted';
  const answers = Object.fromEntries(
    Object.entries(values)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v),
  );
  const valid = (issue || Object.keys(answers).length > 0) && (!assisted || !!hint.trim());
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || busy) return;
        save({
          attempt_id: data.attempt_id,
          expected_revision: data.revision,
          task_version: task.task_version,
          phase: task.phase,
          skill: task.skill,
          fields: issue ? {} : answers,
          support: assisted ? [hint.trim()] : [],
          technical_issue: issue,
        });
      }}
    >
      <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
        <p lang="en" className="m-0 text-base font-medium">
          {task.prompt}
        </p>
        <p className="m-0 text-sm text-muted-foreground">{task.instruction}</p>
      </div>
      {!issue && (
        <div className="grid grid-cols-2 gap-3">
          {(Object.keys(fields) as (keyof typeof fields)[])
            .filter((key) => task.fields.includes(key))
            .map((key) => (
              <label key={key} className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                {fields[key]}
                <Input
                  className="min-h-11"
                  autoComplete="off"
                  disabled={busy}
                  maxLength={key === 'preparation' ? 120 : 60}
                  value={values[key] ?? ''}
                  onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                />
              </label>
            ))}
        </div>
      )}
      {assisted && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Gợi ý đã dùng
          <Input
            disabled={busy}
            className="min-h-11"
            maxLength={160}
            required
            value={hint}
            onChange={(event) => setHint(event.target.value)}
          />
        </label>
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          className="size-4"
          type="checkbox"
          disabled={busy}
          checked={issue}
          onChange={(event) => setIssue(event.target.checked)}
        />
        Sự cố kỹ thuật, chưa thể chấm
      </label>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy || !valid} type="submit">
          Lưu quan sát
        </Button>
        <Button
          className="min-h-11"
          disabled={busy}
          type="button"
          variant="outline"
          onClick={() => {
            setValues({});
            setHint('');
            setIssue(false);
          }}
        >
          Hủy nhập
        </Button>
      </div>
    </form>
  );
}

function TeacherForm({
  data,
  busy,
  save,
  lessonId,
}: {
  lessonId: string;
  data: TeacherPlacement;
  busy: boolean;
  save: Save;
}) {
  const [selected, setSelected] = useState('');
  const [review, setReview] = useState<{ key: string; action: keyof typeof writingActions }>();
  const [rationale, setRationale] = useState('');
  const blind = skills.some((skill) => data.skill_profile[skill]?.independent?.completed == null);
  const confirmed = data.status === 'confirmed';
  const required = data.required;
  const tasks = [...data.tasks].sort((a, b) => priority(a) - priority(b));
  function priority(task: Task) {
    return task.phase === 'independent'
      ? 0
      : required.some((t) => t.skill === task.skill && t.phase === task.phase)
        ? 1
        : 2;
  }
  const key = (t: Task) => t.skill + '-' + t.phase;
  const task = tasks.find((t) => key(t) === selected) ?? tasks[0];
  const versioned =
    Number.isInteger(data.revision) &&
    data.revision >= 0 &&
    (!!data.attempt_id || (data.attempt_id === null && data.source === 'direct'));
  function decide(action: PlacementDecision['action']) {
    if (
      !data.attempt_id ||
      !versioned ||
      busy ||
      !rationale.trim() ||
      (action === 'confirm' && required.length)
    )
      return;
    save({
      attempt_id: data.attempt_id,
      evidence_version: data.revision,
      action,
      ...(review && review.key === data.comparison?.key ? { writing_review: review } : {}),
      rationale: rationale.trim(),
    });
  }
  return (
    <>
      {!confirmed && required.length > 0 && (
        <p className="m-0 text-sm text-muted-foreground">
          Cần ghi nhận{' '}
          {required
            .map((t) => skillName[t.skill] + ' (' + phaseName[t.phase].toLowerCase() + ')')
            .join(', ')}
          .
        </p>
      )}
      {!confirmed && !versioned && (
        <Notice tone="warning">Chưa có phiên bản phiếu hợp lệ. Hãy tải lại.</Notice>
      )}
      {!confirmed && task && versioned && (
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Nhiệm vụ đang ghi nhận
            <select
              className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 focus-visible:ring-2 focus-visible:ring-ring"
              disabled={busy}
              value={key(task)}
              onChange={(event) => setSelected(event.target.value)}
            >
              {tasks.map((t) => (
                <option key={key(t)} value={key(t)}>
                  {skillName[t.skill]} · {phaseName[t.phase]}
                </option>
              ))}
            </select>
          </label>
          <ObservationForm key={key(task)} task={task} data={data} busy={busy} save={save} />
        </div>
      )}
      {blind && !confirmed ? (
        <p className="m-0 text-sm text-muted-foreground">
          Nhận xét AI sẽ hiện sau khi học viên tự làm cả hai kỹ năng.
        </p>
      ) : (
        !blind && (
          <>
            <Advice data={data} lessonId={lessonId} />
            <WritingComparison data={data} lessonId={lessonId} />
            {!confirmed && data.comparison && (
              <label className="flex flex-col gap-2 text-sm font-medium">
                Hướng xử lý bài Viết
                <select
                  className="min-h-11 rounded-md border border-input bg-background px-3"
                  disabled={busy}
                  value={review?.key === data.comparison.key ? review.action : ''}
                  onChange={(e) =>
                    setReview(
                      e.target.value && data.comparison
                        ? {
                            key: data.comparison.key,
                            action: e.target.value as keyof typeof writingActions,
                          }
                        : undefined,
                    )
                  }
                >
                  <option value="">Chọn sau khi đối chiếu</option>
                  {Object.entries(writingActions).map(([k, label]) => (
                    <option
                      key={k}
                      value={k}
                      disabled={k === 'accept' && data.comparison?.gap == null}
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )
      )}
      {!confirmed && !tasks.length && !data.observations.length && (
        <p className="m-0 text-sm text-muted-foreground">Chưa có nhiệm vụ khả dụng cho buổi này.</p>
      )}
      {versioned &&
        data.attempt_id &&
        data.status === 'provisional' &&
        data.observations.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Lý do quyết định
              <Textarea
                value={rationale}
                maxLength={800}
                disabled={busy}
                onChange={(event) => setRationale(event.target.value)}
                placeholder="Ghi nhận điều học viên đã tự làm được…"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="min-h-11"
                disabled={
                  busy ||
                  !!required.length ||
                  blind ||
                  !rationale.trim() ||
                  (!!data.comparison && review?.key !== data.comparison.key)
                }
                onClick={() => decide('confirm')}
              >
                Xác nhận kết quả
              </Button>
              <Button
                type="button"
                className="min-h-11"
                variant="outline"
                disabled={busy || !rationale.trim() || !tasks.length}
                onClick={() => decide('request_more')}
              >
                Yêu cầu bổ sung
              </Button>
            </div>
          </div>
        )}
    </>
  );
}

function teacherView(data: PlacementView): data is TeacherPlacement {
  return (
    'context' in data &&
    (data.context === 'trial' || data.context === 'first_paid') &&
    'tasks' in data &&
    Array.isArray(data.tasks) &&
    'required' in data &&
    Array.isArray(data.required) &&
    'observations' in data &&
    Array.isArray(data.observations) &&
    !!data.skill_profile
  );
}
export function PlacementVerificationPanel({
  enrollment,
  verificationOpen,
  lessonId,
  role,
}: {
  lessonId: string;
  verificationOpen: boolean;
  enrollment?: string;
  role: 'teacher' | 'student';
}) {
  const { result, reload } = useLoad('placement:' + role + ':' + lessonId, (signal) =>
    loadPlacement(lessonId, signal),
  );
  const action = useAction();
  const [message, setMessage] = useState('');
  const save: Save = (body) => {
    if (!verificationOpen || role !== 'teacher') return;
    void action.run(
      async () => {
        setMessage('');
        await action.send(
          placementPath(lessonId, 'action' in body ? 'decision' : 'observations'),
          { method: 'POST', body },
          true,
        );
        setMessage('action' in body ? 'Đã lưu quyết định.' : 'Đã lưu quan sát.');
        reload();
      },
      (error) => {
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          reload();
          return '';
        }
        if (error instanceof ApiError && error.status === 409) {
          reload();
          return 'Phiếu đã thay đổi. Kiểm tra bản mới trước khi nhập lại.';
        }
        return errorMessage(error);
      },
    );
  };
  if (result.state === 'error')
    return (
      <Notice tone="warning">
        Chưa tải được phiếu xác minh.{' '}
        <Button type="button" variant="outline" onClick={reload}>
          Tải lại phiếu
        </Button>
      </Notice>
    );
  if (result.state !== 'ready' || !result.data) return null;
  const data: PlacementView = result.data;
  const teacher = role === 'teacher' && teacherView(data) ? data : null;
  if (role === 'teacher' && !teacher) return null;
  const confirmed = data.status === 'confirmed';
  const StatusIcon = confirmed ? IconCircleCheck : IconClock;
  return (
    <section
      aria-label="Xác minh đầu vào"
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card shadow-sm p-4 text-card-foreground [overflow-wrap:anywhere] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-2 text-base font-semibold">
          <IconClipboardCheck size={20} className="text-primary" aria-hidden="true" />
          Xác minh đầu vào
        </h3>
        {teacher && !confirmed && (
          <Button
            type="button"
            className="min-h-11"
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              action.clearError();
              setMessage('');
              reload();
            }}
          >
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            Tải lại
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <StatusIcon size={17} aria-hidden="true" />
        {statusName[data.status]}
        {teacher && (teacher.context === 'trial' ? ' · Học thử' : ' · Buổi chính thức đầu tiên')}
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
      {message && (
        <span role="status" className="text-sm text-primary">
          {message}
        </span>
      )}
      {!teacher && (
        <p className="m-0 text-sm text-muted-foreground">
          {confirmed
            ? 'Giáo viên đã kiểm tra cách bạn đọc thông báo và xác nhận lịch họp bằng lời. Kết quả giúp chọn bài luyện tiếp theo.'
            : data.status === 'review_required'
              ? 'Giáo viên cần thêm một lần quan sát trước khi chốt lộ trình.'
              : 'Bạn sẽ đọc thông báo và nói lại lịch họp để giáo viên chọn bài luyện phù hợp.'}
        </p>
      )}
      {data.skill_profile?.listening && (
        <p className="m-0 text-sm text-muted-foreground">
          Mỗi lượt có bốn chi tiết. Cần đúng cả ngày và giờ để đạt. Nghe và Nói được kiểm tra riêng.
        </p>
      )}
      {(teacher || confirmed) && data.skill_profile && (
        <ProgressTable profile={data.skill_profile} showMissing={!!teacher} />
      )}
      {!teacher && confirmed && data.skill_profile && (
        <VerifiedTeacherMatch profile={data.skill_profile} />
      )}
      {teacher &&
        (verificationOpen || confirmed ? (
          <>
            <TeacherForm lessonId={lessonId} data={teacher} busy={action.busy} save={save} />
            {confirmed && enrollment && teacher.recommendation && (
              <VerifiedPlan key={teacher.attempt_id} data={teacher} enrollment={enrollment} />
            )}
          </>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Ghi nhận khi buổi học bắt đầu.</p>
        ))}
    </section>
  );
}
