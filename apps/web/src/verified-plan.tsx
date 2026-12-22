import { useState } from 'react';
import { Link } from 'react-router';
import { collectPages, request, useAction, useLoad, type Input, type Plan } from './api';
import type { TeacherPlacement } from './pce/pce-data';
import { Button } from './components/ui/button';
import { Textarea } from './components/ui/textarea';
import { Notice } from './ui';
import { errorMessage } from './copy';

export function verifiedObjectives(data: TeacherPlacement) {
  const rec = data.recommendation;
  if (data.status !== 'confirmed' || !rec) return [];
  const items = [
    {
      skill: rec.skill as 'reading' | 'speaking' | 'listening' | 'writing',
      objective: rec.activity + ' ' + (rec.material ?? ''),
    },
  ];
  const listening = data.skill_profile.listening;
  if (listening?.independent?.completed === false || listening?.transfer?.completed === false)
    items.push({
      skill: 'listening',
      objective:
        'Nghe thông báo đổi lịch một lần. Phân biệt giờ cũ và giờ mới, ghi lại ngày và giờ trước khi trả lời.',
    });
  if (data.writing_action === 'recheck' || data.writing_action === 'defer')
    items.push({
      skill: 'writing',
      objective:
        'Viết thư xác nhận lịch mới cho đồng nghiệp. Đối chiếu mục đích, chi tiết, cách diễn đạt và ngữ pháp với giáo viên.',
    });
  items.push({ skill: rec.skill, objective: rec.success_criterion });
  return items;
}
const label = { reading: 'Đọc', speaking: 'Nói', writing: 'Viết', listening: 'Nghe' };
export function VerifiedPlan({ data, enrollment }: { data: TeacherPlacement; enrollment: string }) {
  const [items, setItems] = useState(() => verifiedObjectives(data));
  const path = '/enrollments/' + encodeURIComponent(enrollment) + '/learning-plans';
  const link = '/teacher/hoc-vien?ho-so=' + encodeURIComponent(enrollment);
  const { result, reload } = useLoad('verify-plan:' + enrollment, (signal) =>
    collectPages<Plan>(path, {}, signal),
  );
  const action = useAction();
  const [draft, setDraft] = useState<Plan>();
  const [published, setPublished] = useState(false);
  const rec = data.recommendation;
  if (!rec || !items.length || result.state === 'loading') return null;
  if (result.state === 'error')
    return (
      <Button type="button" variant="outline" onClick={reload}>
        Tải lại lộ trình
      </Button>
    );
  if (published || (!draft && result.data.length))
    return (
      <div className="flex flex-col gap-2 text-sm">
        {published && <strong role="status">Đã công bố lộ trình cho học viên.</strong>}
        <Link className="underline" to={link}>
          Xem lộ trình trong hồ sơ học viên
        </Link>
      </div>
    );
  return (
    <section
      aria-label="Lộ trình sau xác minh"
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      <h4 className="m-0 text-base font-semibold">
        {draft ? 'Bản nháp lộ trình' : 'Đề xuất lộ trình sau xác minh'}
      </h4>
      <p className="m-0 text-sm">{rec.goal}</p>
      {items.map(({ skill, objective }, i) => (
        <label key={i} className="flex flex-col gap-1 text-sm">
          <strong>
            {i + 1}. {label[skill]}
          </strong>
          {draft ? (
            <span>{objective}</span>
          ) : (
            <Textarea
              value={objective}
              maxLength={2000}
              rows={3}
              disabled={action.busy}
              onChange={(e) =>
                setItems(
                  items.map((item, j) => (i === j ? { ...item, objective: e.target.value } : item)),
                )
              }
            />
          )}
        </label>
      ))}
      {action.error && <Notice error>{action.error}</Notice>}
      {draft ? (
        <>
          <p className="m-0 text-sm">Sau khi công bố, học viên sẽ thấy các mục tiêu này.</p>
          <Button
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await action.send(
                  '/learning-plans/' + draft.id + '/publications',
                  { method: 'POST', body: { version: draft.version } },
                  true,
                );
                setPublished(true);
              }, errorMessage)
            }
          >
            Công bố lộ trình cho học viên
          </Button>
          <Link className="text-sm underline" to={link + '&lo-trinh=' + draft.id}>
            Sửa bản nháp
          </Link>
        </>
      ) : (
        <Button
          disabled={action.busy || items.some((i) => !i.objective.trim())}
          onClick={() =>
            void action.run(
              async () => {
                const body: Input<'/api/v1/enrollments/{id}/learning-plans'> = {
                  goal: rec.goal,
                  base_plan_id: null,
                  base_version: 0,
                  items: items.map((i) => ({
                    ...i,
                    objective: i.objective.trim(),
                    target_score: null,
                    target_date: null,
                  })),
                };
                setDraft(await request<Plan>(path, { method: 'POST', body }));
              },
              (error) => {
                reload();
                return errorMessage(error);
              },
            )
          }
        >
          Tạo bản nháp từ phiếu xác minh
        </Button>
      )}
    </section>
  );
}
