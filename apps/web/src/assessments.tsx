import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconPlus, IconScale } from '@tabler/icons-react';
import { readStudentProfile, useAction, useLoad } from './api';
import type { Enrollment, User } from './api';
import { completeAssessment, latestAssessment, loadAssessments } from './assessment-data';
import type { Assessment } from './assessment-data';
import { AssessmentEditor } from './assessment-editor';
import { AssessmentPicker, AssessmentResult } from './competency-profile';
import { errorCode, errorMessage } from './copy';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { Empty, Heading, LoadState, Modal, Notice } from './ui';
import { LearningLinks } from './learning-links';
import { ReassessmentCheckpoints } from './reassessment';
import { loadRubrics } from './rubric-catalog';
import { useTeacherWorkspace } from './teacher-shell';

export function Assessments({
  enrollment,
  user,
  role = 'teacher',
  hideLinks = false,
}: {
  enrollment: Enrollment;
  user: User;
  role?: 'admin' | 'teacher';
  hideLinks?: boolean;
}) {
  const workspace = useTeacherWorkspace();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<{ initial?: Assessment; correction?: boolean }>();
  const [publishing, setPublishing] = useState<Assessment>();
  const [message, setMessage] = useState('');
  const action = useAction();
  const wasEditing = useRef(false);
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [rows, profile, rubrics] = await Promise.all([
      loadAssessments(enrollment.id, signal),
      readStudentProfile(enrollment.student_id, signal),
      loadRubrics(signal, true).catch(() => []),
    ]);
    return { rows, profile, rubrics };
  });
  const writable =
    role === 'teacher' &&
    user.roles.includes('teacher') &&
    user.id === enrollment.mentor_id &&
    enrollment.status !== 'closed';
  useEffect(() => {
    if (editing) wasEditing.current = true;
    else if (wasEditing.current && result.state === 'ready') {
      document.getElementById('assessment-add')?.focus();
      wasEditing.current = false;
    }
  }, [editing, result.state]);
  const selected = params.get('danh-gia');
  const current =
    result.state === 'ready'
      ? selected
        ? result.data.rows.find((row) => row.id === selected)
        : (result.data.rows.find((row) => row.status === 'draft') ??
          latestAssessment(result.data.rows))
      : undefined;
  const successor =
    result.state === 'ready'
      ? result.data.rows.find((row) => row.supersedes_id === current?.id)
      : undefined;
  const currentRubric =
    result.state === 'ready' && current
      ? result.data.rubrics.find((item) => item.version === current.rubric_version)
      : undefined;
  const canPublishCurrent = current ? completeAssessment(current, currentRubric) : false;

  function choose(id: string) {
    const next = new URLSearchParams(params);
    next.set('ho-so', enrollment.id);
    next.set('danh-gia', id);
    setParams(next);
  }

  return (
    <>
      <Heading
        title="Đánh giá năng lực"
        description={
          result.state === 'ready'
            ? result.data.profile.display_name + ' · ' + enrollment.course_title_snapshot
            : undefined
        }
        aside={
          <>
            <Button variant="outline" asChild>
              <Link to={'/' + role + '/thang-danh-gia'}>
                <IconScale data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Thang đánh giá
              </Link>
            </Button>
            {writable && !editing && (
              <Button
                id="assessment-add"
                type="button"
                disabled={result.state !== 'ready'}
                onClick={() => {
                  setMessage('');
                  setEditing({});
                }}
              >
                <IconPlus data-icon="inline-start" stroke={2} aria-hidden="true" />
                Thêm đánh giá
              </Button>
            )}
          </>
        }
      />
      {message && <Notice>{message}</Notice>}
      {!hideLinks && <LearningLinks role={role} enrollment={enrollment} />}
      {action.error && !publishing && <Notice error>{action.error}</Notice>}
      {editing ? (
        <AssessmentEditor
          key={editing.initial?.id ?? 'new'}
          enrollmentId={enrollment.id}
          initial={editing.initial}
          correction={editing.correction ?? false}
          close={() => {
            setEditing(undefined);
            reload();
          }}
          saved={(row, confirmation) => {
            setEditing(undefined);
            choose(row.id);
            setMessage(confirmation);
            reload();
          }}
        />
      ) : result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(240px,360px)] sm:items-end">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">
                  {enrollment.course_title_snapshot}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {result.data.profile.display_name}
                </p>
              </div>
              {result.data.rows.length > 0 && (
                <AssessmentPicker
                  rows={result.data.rows}
                  selected={current?.id ?? ''}
                  choose={choose}
                />
              )}
            </CardContent>
          </Card>
          {!writable && (
            <Notice>
              {enrollment.status === 'closed'
                ? 'Hồ sơ đã kết thúc nên không thể ghi nhận hoặc chỉnh sửa đánh giá.'
                : 'Chỉ giáo viên phụ trách hồ sơ này được ghi nhận và công bố đánh giá.'}
            </Notice>
          )}
          {current ? (
            <>
              <AssessmentResult assessment={current} replaced={successor?.status === 'published'} />
              {writable && (
                <div className="flex flex-wrap items-center gap-2">
                  {current.status === 'draft' ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setMessage('');
                          setEditing({ initial: current });
                        }}
                      >
                        Sửa bản nháp
                      </Button>
                      <Button
                        type="button"
                        disabled={!canPublishCurrent}
                        onClick={() => {
                          action.clearError();
                          setPublishing(current);
                        }}
                      >
                        Công bố đánh giá
                      </Button>
                      {!canPublishCurrent && (
                        <p className="text-xs text-muted-foreground">
                          {current.rubric_version === 'internal-v1'
                            ? 'Cần có điểm cho đủ bốn kỹ năng trước khi công bố.'
                            : 'Cần hoàn thành đủ bốn kỹ năng và toàn bộ tiêu chí chấm trước khi công bố.'}
                        </p>
                      )}
                    </>
                  ) : successor ? (
                    <Button type="button" variant="outline" onClick={() => choose(successor.id)}>
                      {successor.status === 'draft'
                        ? 'Mở bản điều chỉnh nháp'
                        : 'Mở kết quả điều chỉnh'}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setMessage('');
                        setEditing({ initial: current, correction: true });
                      }}
                    >
                      Điều chỉnh kết quả
                    </Button>
                  )}
                </div>
              )}
            </>
          ) : (
            <Empty>
              {selected
                ? 'Đánh giá này không có trong hồ sơ đang xem. Chọn một lần đánh giá ở phía trên.'
                : writable
                  ? 'Chưa có đánh giá cho hồ sơ này. Chọn Thêm đánh giá để ghi nhận kết quả.'
                  : 'Chưa có đánh giá cho hồ sơ này.'}
            </Empty>
          )}
        </div>
      )}
      {!editing && result.state === 'ready' && (
        <div className="mt-5">
          <ReassessmentCheckpoints
            enrollmentId={enrollment.id}
            role={role}
            revision={result.data.rows.map((row) => row.id + row.version).join()}
            onAssess={writable ? () => setEditing({}) : undefined}
          />
        </div>
      )}
      {publishing && (
        <Modal title="Công bố đánh giá" close={() => setPublishing(undefined)} busy={action.busy}>
          <p className="text-sm text-foreground">
            Học viên sẽ xem được điểm và nhận xét này. Sau khi công bố, cần tạo bản điều chỉnh nếu
            muốn sửa kết quả.
          </p>
          {publishing.supersedes_id && (
            <p className="text-xs text-muted-foreground">
              Bản điều chỉnh sẽ thay thế kết quả trước đó. Bản trước vẫn được lưu trong lịch sử đánh
              giá.
            </p>
          )}
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setPublishing(undefined)}
            >
              Giữ bản nháp
            </Button>
            <Button
              type="button"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    await action.send(
                      '/assessments/' + publishing.id + '/publications',
                      { method: 'POST', body: { version: publishing.version } },
                      true,
                    );
                    setPublishing(undefined);
                    setMessage(
                      'Đã công bố đánh giá. Học viên có thể xem điểm và nhận xét từ bây giờ.',
                    );
                    workspace.reloadEnrollments();
                    reload();
                  },
                  (error) => {
                    if (
                      ['VERSION_CONFLICT', 'INVALID_STATE', 'ALREADY_SUPERSEDED'].includes(
                        errorCode(error),
                      )
                    ) {
                      setPublishing(undefined);
                      workspace.reloadEnrollments();
                      reload();
                    }
                    return errorMessage(error);
                  },
                )
              }
            >
              {action.busy ? 'Đang công bố…' : 'Công bố đánh giá'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
