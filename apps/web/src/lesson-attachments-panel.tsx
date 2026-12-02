import { useId, useRef, useState } from 'react';
import {
  IconDownload,
  IconExternalLink,
  IconFile,
  IconPaperclip,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import {
  ACCEPTED_ATTACHMENT_TYPES,
  formatFileSize,
  uploadAttachmentFile,
} from './assignment-attachments';
import type { LearningAttachmentList } from './assignment-attachments';
import { errorMessage } from './copy';
import { Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function LessonAttachmentsPanel({
  lessonId,
  canUpload,
  refreshKey = 0,
  title = 'Tài liệu buổi học',
}: {
  lessonId: string;
  canUpload: boolean;
  refreshKey?: number;
  title?: string;
}) {
  const endpoint = `/lessons/${encodeURIComponent(lessonId)}/attachments`;
  const newTabHintId = useId();
  const [localVersion, setLocalVersion] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const action = useAction();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { result, reload } = useLoad(
    `lesson-attachments:${lessonId}:${refreshKey}:${localVersion}`,
    async (signal) => request<LearningAttachmentList>(endpoint, { signal }),
  );

  if (result.state === 'loading') {
    return (
      <section className="panel section-gap" aria-label={title}>
        <p className="text-xs text-muted-foreground">Đang tải tài liệu buổi học…</p>
      </section>
    );
  }

  if (result.state === 'error') {
    return (
      <section className="panel section-gap" aria-label={title}>
        <Notice error>{result.message}</Notice>
      </section>
    );
  }

  const data = result.data;
  if (!data.storage_enabled && data.items.length === 0) {
    return null;
  }

  const remainingSlots = Math.max(0, data.max_attachments - data.items.length);

  return (
    <section className="panel section-gap" aria-label={title}>
      <div className="panel-heading">
        <div className="flex items-center gap-2">
          <IconPaperclip size={18} aria-hidden="true" className="text-muted-foreground" />
          <h2>{title}</h2>
          <Badge variant="outline" className="tabular-nums">
            {data.items.length}/{data.max_attachments}
          </Badge>
        </div>

        {canUpload && data.storage_enabled && remainingSlots > 0 && (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_ATTACHMENT_TYPES}
              className="sr-only"
              disabled={action.busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                setUploadError('');
                void action.run(
                  async () => {
                    await uploadAttachmentFile(endpoint, file);
                    setLocalVersion((v) => v + 1);
                  },
                  (caught) => {
                    setUploadError(errorMessage(caught));
                    return '';
                  },
                );
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={action.busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <IconUpload data-icon="inline-start" aria-hidden="true" />
              <span>{action.busy ? 'Đang tải…' : 'Thêm tài liệu'}</span>
            </Button>
          </div>
        )}
      </div>

      {uploadError && <Notice error>{uploadError}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có tài liệu đính kèm cho buổi học này.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {data.items.map((item) => {
            const isImage = item.mime_type.startsWith('image/');
            const isAudio = item.mime_type.startsWith('audio/');
            const canPreview =
              isImage ||
              isAudio ||
              item.mime_type === 'application/pdf' ||
              item.mime_type === 'text/plain';

            return (
              <li
                key={item.id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <IconFile
                      size={16}
                      aria-hidden="true"
                      className="shrink-0 text-muted-foreground"
                    />
                    <span className="truncate text-sm font-medium text-foreground">
                      {item.file_name}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatFileSize(item.size_bytes)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canPreview && (
                      <Button variant="ghost" size="sm" className="h-8 px-2.5" asChild>
                        <a
                          href={item.content_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={newTabHintId}
                        >
                          <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                          <span>Xem</span>
                        </a>
                      </Button>
                    )}
                    <Button variant="outline" size="sm" className="h-8 px-2.5" asChild>
                      <a href={item.download_url}>
                        <IconDownload data-icon="inline-start" aria-hidden="true" />
                        <span>Tải về</span>
                      </a>
                    </Button>
                    {item.can_delete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-destructive hover:text-destructive"
                        disabled={action.busy}
                        onClick={() => {
                          setUploadError('');
                          void action.run(async () => {
                            await request(`${endpoint}/${encodeURIComponent(item.id)}`, {
                              method: 'DELETE',
                            });
                            reload();
                          });
                        }}
                      >
                        <IconTrash data-icon="inline-start" aria-hidden="true" />
                        <span>Xóa</span>
                      </Button>
                    )}
                  </div>
                </div>

                {isImage && (
                  <a
                    href={item.content_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby={newTabHintId}
                    className="block max-w-md overflow-hidden rounded-lg border border-border/70 bg-muted/20"
                  >
                    <img
                      src={item.content_url}
                      alt={item.file_name}
                      className="max-h-64 w-auto object-contain"
                      loading="lazy"
                    />
                  </a>
                )}

                {isAudio && (
                  <audio controls preload="none" src={item.content_url} className="w-full max-w-md">
                    Trình duyệt không hỗ trợ phát âm thanh.
                  </audio>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>
    </section>
  );
}
