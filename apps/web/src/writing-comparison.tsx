import type { TeacherPlacement } from './pce/pce-data';
import { AssessmentRagPanel } from './assessment-rag-panel';
const criteria = {
  task_achievement: 'Đáp ứng yêu cầu',
  coherence: 'Mạch lạc',
  lexical_resource: 'Từ vựng',
  grammar_accuracy: 'Ngữ pháp',
};
export const writingActions = {
  accept: 'Giữ nhận xét hiện tại',
  recheck: 'Xem lại bài Viết',
  defer: 'Cần thêm bài viết',
};
function raterName(model?: string) {
  switch (model) {
    case 'nvidia/nemotron-3.5-lightning-30b-a3b':
      return 'Nemotron';
    case 'qwen/qwen4-35b-a3b':
      return 'Qwen';
    case 'poolside/laguna-xs-2.1':
      return 'Poolside Laguna XS 2.1';
    default:
      return model ?? '—';
  }
}
export function WritingComparison({
  data,
  lessonId,
}: {
  data: TeacherPlacement;
  lessonId?: string;
}) {
  const report = data.comparison;
  const ragEnabled = Boolean(lessonId && data.rag_preview_enabled);
  if (!report && !ragEnabled) return null;
  if (!report) {
    return (
      <section
        className="flex min-w-0 flex-col gap-2 border-t border-border pt-4"
        aria-label="Chấm chéo bài Viết"
      >
        {lessonId && <AssessmentRagPanel key={lessonId} lessonId={lessonId} />}
      </section>
    );
  }
  const [a, b] = report.models;
  const flat = report.models.filter(({ writing }) => {
    const scores = writing?.tasks.flatMap((t) => t.points.map((p) => p.score));
    return scores?.length === 8 && new Set(scores).size === 1;
  });
  const flagged =
    report.rubric === 'office-dual-v2-primary'
      ? (a?.writing?.tasks ?? []).flatMap((task, i) => {
          const other = b?.writing?.tasks.find((t) => t.id === task.id);
          return task.points.flatMap((p) => {
            const counterpart = other?.points.find((point) => point.criterion === p.criterion);
            if (!counterpart) return [];
            const delta = Math.abs(p.score - counterpart.score);
            return delta >= 10
              ? ['Bài ' + (i + 1) + ' · ' + criteria[p.criterion] + ' chênh ' + delta + ' điểm.']
              : [];
          });
        })
      : [];
  return (
    <section
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-4"
      aria-label="Chấm chéo bài Viết"
    >
      <h4 className="m-0 text-base font-semibold">Chấm chéo bài Viết</h4>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
        {report.models.map(({ model, writing }) => (
          <div key={model} title={model}>
            {raterName(model)} <strong>{writing ? writing.score + '/100' : 'Chưa có điểm'}</strong>
          </div>
        ))}
        {report.gap !== null && <span>Tổng điểm chênh {report.gap} điểm</span>}
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        {report.gap === null ? 'Chưa đủ hai kết quả. ' : ''}
        {report.missingSources
          ? 'Thiếu dẫn chứng cho ' + report.missingSources + ' lượt chấm. '
          : ''}
        {report.rubric === 'office-dual-v2-primary'
          ? b?.model === 'poolside/laguna-xs-2.1'
            ? 'Nemotron chấm bài. Poolside Laguna XS 2.1 chấm độc lập thay Qwen.'
            : b?.writing
              ? 'Nemotron chấm bài. Qwen chấm độc lập để giáo viên đối chiếu.'
              : 'Chưa nhận được điểm chấm độc lập.'
          : 'Điểm tham khảo. Quyết định của bạn không đổi điểm bài đã nộp.'}
        {flat.length > 0 && (
          <span className="mt-1 block font-medium text-foreground">
            {flat.map((m) => raterName(m.model)).join(' và ')} cho cùng một mức điểm ở cả 8 lượt
            chấm. Hãy đối chiếu từng dẫn chứng trước khi xác nhận.
          </span>
        )}
        {flagged.length > 0 && (
          <span className="mt-1 block font-medium text-foreground">{flagged.join(' ')}</span>
        )}
      </p>
      {([0, 1] as const).map((i) => {
        const left = a?.writing?.tasks[i],
          right = b?.writing?.tasks[i];
        if (!left && !right) return null;
        return (
          <details key={i} className="border-t border-border">
            <summary className="cursor-pointer py-3 text-sm font-medium">
              Bài {i + 1} · {left?.score ?? '—'} và {right?.score ?? '—'} điểm
            </summary>
            {Object.entries(criteria).map(([key, label]) => {
              const l = left?.points.find((p) => p.criterion === key),
                r = right?.points.find((p) => p.criterion === key);
              return (
                <div key={key} className="mb-3 text-sm">
                  <strong>{label}</strong>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[l, r].map((p, k) => (
                      <div key={k} className="min-w-0 break-words">
                        <div className="font-medium tabular-nums">
                          {raterName(report.models[k]?.model)} · {p?.score ?? '—'}
                        </div>
                        <p className="m-0 text-muted-foreground" lang={p?.quote ? 'en' : 'vi'}>
                          {p?.quote ? '“' + p.quote + '”' : 'Chưa có dẫn chứng'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </details>
        );
      })}
      {data.writing_action && (
        <p>
          Giáo viên đã chọn <strong>{writingActions[data.writing_action]}</strong>
        </p>
      )}
      {lessonId && data.rag_preview_enabled && (
        <AssessmentRagPanel key={lessonId} lessonId={lessonId} />
      )}
    </section>
  );
}
