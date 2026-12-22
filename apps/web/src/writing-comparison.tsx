import type { TeacherPlacement } from './pce/pce-data';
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
export function WritingComparison({ data }: { data: TeacherPlacement }) {
  const report = data.comparison;
  if (!report) return null;
  const [a, b] = report.models;
  return (
    <section
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-4"
      aria-label="Chấm chéo bài Viết"
    >
      <h4 className="m-0 text-base font-semibold">Chấm chéo bài Viết</h4>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
        {report.models.map(({ model, writing }) => (
          <div key={model} title={model}>
            {model.startsWith('nvidia/') ? 'Nemotron' : 'Qwen'}{' '}
            <strong>{writing ? writing.score + '/100' : 'Chưa có điểm'}</strong>
          </div>
        ))}
        {report.gap !== null && <span>Chênh {report.gap} điểm</span>}
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        {report.gap === null ? 'Chưa đủ hai kết quả. ' : ''}
        {report.missingSources
          ? 'Thiếu dẫn chứng cho ' + report.missingSources + ' lượt chấm. '
          : ''}
        Điểm tham khảo. Quyết định của bạn không đổi điểm bài đã nộp.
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
                          {k === 0 ? 'Nemotron' : 'Qwen'} · {p?.score ?? '—'}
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
    </section>
  );
}
