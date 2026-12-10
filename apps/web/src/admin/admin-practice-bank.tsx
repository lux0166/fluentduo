import { useRef, useState } from 'react';
import { IconDownload, IconFileUpload, IconInfoCircle } from '@tabler/icons-react';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/admin/ui/alert-dialog';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { request, type Output, useAction, useLoad } from '../api';
import { formatFileSize } from '../assignment-attachments';
import {
  classifyExamAttachmentKind,
  formatExamPaperDisplay,
  resolveGlobalPaperAttachments,
  resolveQuestionAttachments,
} from '../exams/exams-utils';
import { LoadState } from '../ui';
import { AdminCatalogSubnav } from './admin-subnav';
import { AdminSelect } from './admin-select';

type Bank = Output<'/api/v1/admin/practice-bank'>;
type Paper = Bank['papers'][number];
type Preview = Output<'/api/v1/admin/practice-bank/preview', 'post'>;
type Import = Output<'/api/v1/admin/practice-bank/imports', 'post', 201>;
type Detail = Output<'/api/v1/exams/papers/{id}'>;
const bankPath = '/admin/practice-bank';
const statusLabel = {
  draft: 'Bản nháp',
  published: 'Đã phát hành',
  archived: 'Đã lưu trữ',
};
const statusVariant = { draft: 'warning', published: 'success', archived: 'outline' } as const;
const trackLabel = { cefr: 'CEFR', general: 'Giao tiếp', ielts: 'IELTS', toeic: 'TOEIC' };
const axisLabel: Record<'difficulty' | 'accuracy' | 'copyright' | 'rubric', string> = {
  difficulty: 'Độ khó',
  accuracy: 'Chính xác',
  copyright: 'Bản quyền',
  rubric: 'Rubric',
};
const issueLabel: Record<string, string> = {
  invalid_json: 'Tệp chưa đúng định dạng JSON UTF-8.',
  invalid_id: 'ID cần là UUID chữ thường và duy nhất trong tệp.',
  missing_answer: 'Câu hỏi thiếu đáp án.',
  invalid_answer: 'Đáp án và lựa chọn chưa khớp với loại câu hỏi.',
  missing_audio: 'Câu nghe cần có tệp âm thanh đã kiểm tra.',
  missing_rubric: 'Câu tự luận/viết/nói cần có Rubric chấm điểm cấu trúc.',
  invalid_rubric: 'Cấu trúc Rubric chưa hợp lệ.',
  missing_source: 'Thiếu thông tin nguồn gốc và bản quyền.',
  missing_rights_url: 'Nguồn ngoài cần đủ cả liên kết nguồn và liên kết bản quyền.',
  invalid_source_url: 'Liên kết nguồn phải là URL HTTPS công khai hợp lệ.',
  invalid_rights_url: 'Liên kết bản quyền phải là URL HTTPS công khai hợp lệ.',
  missing_license: 'Thiếu thông tin giấy phép bản quyền (license).',
  invalid_license: 'Giấy phép bản quyền chưa nằm trong danh sách cho phép.',
  copyright_violation: 'Phát hiện dấu hiệu nội dung bản quyền không được phép.',
  difficulty_mismatch: 'Trình độ CEFR câu hỏi lệch quá xa trình độ của đề.',
  invalid_cefr_level: 'Trình độ CEFR không hợp lệ.',
  invalid_duration: 'Thời lượng đề cần nằm trong khoảng 5–180 phút.',
  low_quality_text: 'Nội dung câu hỏi chứa ký tự lỗi hoặc văn bản giữ chỗ.',
  prompt_injection: 'Phát hiện ký tự hoặc thẻ không hợp lệ trong nội dung.',
  duplicate_question: 'Câu hỏi bị trùng lặp trong cùng một đề.',
  invalid_attachment: 'Tệp đính kèm không hợp lệ.',
  invalid_attachment_ref: 'Tham chiếu đính kèm không khớp câu hỏi hoặc định dạng.',
  invalid_attachment_source: 'Tải lên qua web chỉ hỗ trợ đính kèm dạng base64.',
  invalid_attachment_path: 'Đường dẫn tệp đính kèm không an toàn.',
  missing_attachment_file: 'Không tìm thấy tệp đính kèm khai báo.',
  invalid_file_signature: 'Nội dung tệp đính kèm không khớp định dạng khai báo.',
  attachment_checksum_mismatch: 'Mã kiểm tra SHA-256 của tệp đính kèm không khớp.',
  attachment_too_large: 'Dung lượng tệp đính kèm vượt quá giới hạn cho phép.',
};

function downloadTemplate() {
  const template = {
    schema_version: 1,
    papers: [
      {
        id: crypto.randomUUID(),
        title: '',
        summary: '',
        exam_track: 'cefr',
        cefr_level: 'B1',
        duration_minutes: 20,
        is_timed: true,
        source: { publisher: '', title: '', usage: '', verified_on: '' },
        questions: [
          {
            id: crypto.randomUUID(),
            skill: 'reading',
            question_type: 'short_answer',
            passage: '',
            prompt: '',
            correct_answer: '',
            explanation: '',
            points: 1,
          },
        ],
      },
    ],
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }),
  );
  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: 'mau-ngan-hang-cau-hoi.json',
  });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PaperPreview({ paper, onClose }: { paper: Paper; onClose: () => void }) {
  const { result, reload } = useLoad(`bank-review:${paper.id}`, (signal) =>
    request<Detail>(`/exams/papers/${paper.id}`, { signal }),
  );
  const paperDisplay = formatExamPaperDisplay(
    paper.title,
    result.state === 'ready' ? result.data.summary : null,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-y-auto text-left sm:max-w-2xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{paperDisplay.title}</DialogTitle>
          <DialogDescription>
            {paper.question_count} câu · {paper.cefr_level} · {statusLabel[paper.status]}
            {paperDisplay.attribution ? ` · Nguồn: ${paperDisplay.attribution}` : ''}
          </DialogDescription>
        </DialogHeader>
        {result.state === 'ready' ? (
          (() => {
            const allAttachments = result.data.attachments ?? [];
            const globalAttachments = resolveGlobalPaperAttachments(
              result.data.questions,
              allAttachments,
            );
            return (
              <>
                {paperDisplay.summary && (
                  <p className="text-sm text-muted-foreground">{paperDisplay.summary}</p>
                )}
                {globalAttachments.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3">
                    <p className="m-0 text-xs font-semibold text-foreground">
                      Tài liệu chung ({globalAttachments.length})
                    </p>
                    {globalAttachments.map((att) => {
                      const kind = classifyExamAttachmentKind(att.mime_type);
                      return (
                        <div key={att.id} className="flex flex-col gap-1.5 text-xs">
                          <span className="font-medium text-foreground">
                            {att.file_name} ({formatFileSize(att.size_bytes)})
                          </span>
                          {kind === 'audio' && (
                            <audio
                              controls
                              preload="metadata"
                              src={att.content_url}
                              className="w-full"
                            />
                          )}
                          {kind === 'image' && (
                            <img
                              src={att.content_url}
                              alt={att.file_name}
                              className="max-h-56 w-auto rounded border object-contain"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <ol className="divide-y rounded-md border">
                  {result.data.questions.map((question) => {
                    const qAttachments = resolveQuestionAttachments(question, allAttachments);
                    return (
                      <li key={question.id} className="flex flex-col gap-3 p-4 text-sm">
                        {qAttachments.map((att) => {
                          const kind = classifyExamAttachmentKind(att.mime_type);
                          return (
                            <div
                              key={att.id}
                              className="flex flex-col gap-1.5 rounded-md border bg-muted/25 p-2.5 text-xs"
                            >
                              <span className="font-medium text-foreground">{att.file_name}</span>
                              {kind === 'audio' && (
                                <audio
                                  controls
                                  preload="metadata"
                                  src={att.content_url}
                                  className="w-full"
                                />
                              )}
                              {kind === 'image' && (
                                <img
                                  src={att.content_url}
                                  alt={att.file_name}
                                  className="max-h-56 w-auto rounded border object-contain"
                                />
                              )}
                            </div>
                          );
                        })}
                        {question.passage && (
                          <p className="whitespace-pre-wrap rounded-md bg-muted p-3">
                            {question.passage}
                          </p>
                        )}
                        <p className="whitespace-pre-line font-medium">
                          Câu {question.order_index}. {question.prompt}
                        </p>
                        {question.options.length > 0 && (
                          <ul className="flex flex-col gap-1 text-muted-foreground">
                            {question.options.map((option) => (
                              <li key={option.key}>
                                {option.key}. {option.text}
                              </li>
                            ))}
                          </ul>
                        )}
                        {question.correct_answer && (
                          <p>
                            Đáp án <strong>{question.correct_answer}</strong>
                          </p>
                        )}
                        {question.transcript && (
                          <div className="rounded-md bg-muted/40 p-2.5 text-xs">
                            <p className="m-0 mb-1 font-semibold text-foreground">Transcript</p>
                            <p className="m-0 whitespace-pre-wrap text-muted-foreground">
                              {question.transcript}
                            </p>
                          </div>
                        )}
                        {question.rubric && question.rubric.criteria.length > 0 && (
                          <div className="rounded-md border bg-muted/30 p-2.5 text-xs">
                            <p className="m-0 mb-1 font-semibold text-foreground">
                              Rubric chấm điểm ({question.rubric.scale})
                            </p>
                            <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                              {question.rubric.criteria.map((c) => (
                                <li key={c.code}>
                                  <strong className="text-foreground">{c.title}</strong> (
                                  {c.max_points}đ): {c.description}
                                </li>
                              ))}
                            </ul>
                            {question.rubric.sample_answer && (
                              <p className="mt-2 whitespace-pre-wrap border-t pt-2 text-muted-foreground">
                                <strong className="text-foreground">Bài mẫu: </strong>
                                {question.rubric.sample_answer}
                              </p>
                            )}
                          </div>
                        )}
                        {question.explanation && (
                          <p className="whitespace-pre-wrap text-muted-foreground">
                            {question.explanation}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </>
            );
          })()
        ) : (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function AdminPracticeBank() {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState<Paper['status'] | ''>('');
  const [page, setPage] = useState(1);
  const [reviewPaper, setReviewPaper] = useState<Paper | null>(null);
  const [publishPaper, setPublishPaper] = useState<Paper | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const action = useAction();
  const params = new URLSearchParams({ page: String(page) });
  if (status) params.set('status', status);
  const { result, reload } = useLoad(`practice-bank:${params}`, (signal) =>
    request<Bank>(`${bankPath}?${params}`, { signal }),
  );

  function selectFile(next: File | null) {
    setFile(null);
    setFileError('');
    setPreview(null);
    setNotice('');
    action.clearError();
    if (!next) return;
    if (!next.name.toLowerCase().endsWith('.json') || next.size === 0 || next.size > 1024 * 1024) {
      setFileError('Chọn tệp .json có nội dung và dung lượng tối đa 1 MB.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setFile(next);
  }

  function inspectFile() {
    if (!file) return;
    const body = new FormData();
    body.set('file', file);
    void action.run(async () => {
      setPreview(null);
      setPreview(await action.sendFormData<Preview>(bankPath + '/preview', body));
    });
  }

  function saveDrafts() {
    if (!file || !preview?.papers.length || preview.issues.length) return;
    const body = new FormData();
    body.set('file', file);
    void action.run(async () => {
      const saved = await action.sendFormData<Import>(bankPath + '/imports', body);
      if (fileInput.current) fileInput.current.value = '';
      setFile(null);
      setPreview(null);
      setNotice(
        `Đã lưu ${saved.inserted} bản nháp. ${saved.existing ? `${saved.existing} đề đã có trong ngân hàng.` : ''}`.trim(),
      );
      setStatus(saved.inserted ? 'draft' : '');
      setPage(1);
      reload();
    });
  }

  function publish() {
    if (!publishPaper) return;
    void action.run(async () => {
      await action.send(`${bankPath}/${publishPaper.id}/publish`, { method: 'POST' });
      setNotice(`Đã phát hành “${publishPaper.title}”.`);
      setStatus('');
      setPage(1);
      reload();
    });
  }

  return (
    <section className="mx-auto grid w-full max-w-6xl min-w-0 gap-7">
      <AdminCatalogSubnav active="practice-bank" />
      <header>
        <h1 className="m-0 text-2xl font-semibold tracking-tight sm:text-3xl">Ngân hàng câu hỏi</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Nhập đề luyện và đề thi, kiểm tra nội dung trước khi mở cho học viên.
        </p>
      </header>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.44fr)]">
        <Card className="min-w-0 shadow-none">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <IconFileUpload className="size-5" aria-hidden="true" /> Nhập đề từ tệp
            </CardTitle>
            <CardDescription>Tệp JSON UTF-8 tối đa 1 MB, 20 đề mỗi tệp.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="bank-file">Tệp JSON</Label>
              <Input
                id="bank-file"
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                disabled={action.busy}
                onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
              />
              {file && (
                <span className="break-all text-xs text-muted-foreground">
                  {file.name} · {formatFileSize(file.size)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!file || action.busy} onClick={inspectFile}>
                Kiểm tra tệp
              </Button>
              {Boolean(preview?.papers.length) && (
                <Button variant="outline" disabled={action.busy} onClick={saveDrafts}>
                  Lưu bản nháp
                </Button>
              )}
              <Button variant="ghost" onClick={downloadTemplate}>
                <IconDownload data-icon="inline-start" aria-hidden="true" /> Tải mẫu JSON
              </Button>
            </div>
          </CardContent>
        </Card>
        <aside className="grid content-start gap-2 rounded-xl border bg-muted/30 p-5 text-sm">
          <h2 className="m-0 flex items-center gap-2 text-sm font-semibold">
            <IconInfoCircle className="size-4" aria-hidden="true" /> Trước khi phát hành
          </h2>
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
            <li>Ghi nguồn, quyền sử dụng và đáp án trong tệp.</li>
            <li>Xử lý các mục thiếu đáp án hoặc âm thanh.</li>
            <li>Mở bản nháp để đối chiếu nội dung và chế độ làm bài.</li>
          </ul>
        </aside>
      </div>

      {(fileError || action.error) && (
        <Alert variant="destructive">
          <AlertTitle>Không thể hoàn tất thao tác</AlertTitle>
          <AlertDescription>{fileError || action.error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert role="status">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {preview && (
        <section className="min-w-0 rounded-lg border p-4" aria-label="Kết quả kiểm tra tệp">
          {preview.issues.length > 0 ? (
            <>
              <h2 className="text-base font-semibold">Cần xem lại {preview.issues.length} mục</h2>
              <ul className="mt-3 divide-y">
                {preview.issues.map((issue, index) => (
                  <li
                    key={index}
                    className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-2 text-sm"
                  >
                    {issue.axis && <Badge variant="outline">{axisLabel[issue.axis]}</Badge>}
                    <code className="break-all text-muted-foreground">{issue.path || 'Tệp'}</code>
                    <span>{issueLabel[issue.reason] ?? issue.message}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold">
                {preview.papers.length} đề sẵn sàng để lưu nháp
              </h2>
              <ul className="mt-3 divide-y">
                {preview.papers.map((paper) => (
                  <li
                    key={paper.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <span className="min-w-0 break-words font-medium">{paper.title}</span>
                    <span className="text-muted-foreground">
                      {paper.cefr_level} · {paper.question_count} câu · {paper.publisher}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section aria-labelledby="uploaded-papers" className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="uploaded-papers" className="m-0 text-lg font-semibold">
            Đề trong ngân hàng
          </h2>
          <AdminSelect
            className="w-40"
            aria-label="Lọc theo trạng thái"
            value={status}
            onChange={(event) => {
              const selected = event.target.value as Paper['status'] | '';
              setStatus(selected);
              setPage(1);
            }}
          >
            <option value="">Mọi trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="published">Đã phát hành</option>
            <option value="archived">Đã lưu trữ</option>
          </AdminSelect>
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <div className="min-w-0 overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Đề</TableHead>
                    <TableHead>Chế độ</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.papers.map((paper) => {
                    const paperDisplay = formatExamPaperDisplay(paper.title);
                    return (
                      <TableRow key={paper.id}>
                        <TableCell className="max-w-80 whitespace-normal">
                          <div className="break-words font-medium">{paperDisplay.title}</div>
                          <div className="text-xs text-muted-foreground">
                            {trackLabel[paper.exam_track]} · {paper.cefr_level} ·{' '}
                            {paper.question_count} câu
                          </div>
                        </TableCell>
                        <TableCell>
                          {paper.is_timed ? `Thi ${paper.duration_minutes} phút` : 'Luyện tự do'}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant[paper.status]}>
                            {statusLabel[paper.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => setReviewPaper(paper)}>
                            Xem đề
                          </Button>
                          {paper.status === 'draft' && paper.stored_in_r2 && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={action.busy}
                              onClick={() => setPublishPaper(paper)}
                            >
                              Phát hành
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {result.data.papers.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                        Chưa có đề ở trạng thái này.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            {(page > 1 || result.data.has_more) && (
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Trang trước
                </Button>
                <span className="text-sm text-muted-foreground">Trang {page}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!result.data.has_more}
                  onClick={() => setPage(page + 1)}
                >
                  Trang sau
                </Button>
              </div>
            )}
          </>
        )}
      </section>
      {reviewPaper && <PaperPreview paper={reviewPaper} onClose={() => setReviewPaper(null)} />}
      <AlertDialog
        open={Boolean(publishPaper)}
        onOpenChange={(open) => {
          if (!open) setPublishPaper(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Phát hành đề?</AlertDialogTitle>
            <AlertDialogDescription>
              “{publishPaper?.title}” sẽ xuất hiện trong Kho luyện đề của học viên.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={publish}>Phát hành</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
