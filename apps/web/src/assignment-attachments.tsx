import { useEffect, useId, useRef, useState } from 'react';
import {
  IconDownload,
  IconExternalLink,
  IconFile,
  IconPaperclip,
  IconTrash,
  IconUpload,
  IconX,
} from '@tabler/icons-react';
import { request, requestFormData, useAction, useLoad } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
import { Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type LearningAttachmentList = Output<'/api/v1/assignments/{id}/attachments'>;
export type LearningAttachment = LearningAttachmentList['items'][number];

export const ACCEPTED_ATTACHMENT_TYPES =
  '.pdf,.txt,.md,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.ogg,.webm';

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function uploadAttachmentFile(path: string, file: File): Promise<LearningAttachment> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return requestFormData<LearningAttachment>(path, formData);
}

export interface AttachmentControlsState {
  showUpload: boolean;
  allowDelete: boolean;
  showLockedNotice: boolean;
  showStorageDisabledNotice: boolean;
}

export function resolveAttachmentControlsState(input: {
  canUpload: boolean;
  storageEnabled: boolean;
  locked?: boolean | undefined;
  remainingSlots: number;
}): AttachmentControlsState {
  const isLocked = Boolean(input.locked);
  const showStorageDisabledNotice = input.canUpload && !isLocked && !input.storageEnabled;
  const showUpload =
    input.canUpload && !isLocked && input.storageEnabled && input.remainingSlots > 0;
  const allowDelete = !isLocked;
  return {
    showUpload,
    allowDelete,
    showLockedNotice: isLocked,
    showStorageDisabledNotice,
  };
}

export function StagedFilePicker({
  files,
  onChange,
  disabled = false,
  storageEnabled = true,
  label = 'Tệp đính kèm (PDF, ảnh, Word/Excel/PowerPoint, âm thanh, tối đa 10MB/tệp)',
}: {
  files: File[];
  onChange: (next: File[]) => void;
  disabled?: boolean;
  storageEnabled?: boolean | undefined;
  label?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const effectiveDisabled = disabled || !storageEnabled;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border/90 bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex items-center gap-1.5 text-sm font-medium text-foreground"
        >
          <IconPaperclip size={16} aria-hidden="true" />
          <span>{label}</span>
        </label>
        <div>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            multiple
            accept={ACCEPTED_ATTACHMENT_TYPES}
            className="sr-only"
            disabled={effectiveDisabled}
            onChange={(event) => {
              const selected = Array.from(event.currentTarget.files ?? []);
              if (selected.length > 0) {
                const combined = [...files, ...selected].slice(0, 10);
                onChange(combined);
              }
              event.currentTarget.value = '';
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={effectiveDisabled || files.length >= 10}
            onClick={() => inputRef.current?.click()}
          >
            <IconUpload data-icon="inline-start" aria-hidden="true" />
            <span>Chọn tệp</span>
          </Button>
        </div>
      </div>

      {!storageEnabled && (
        <p
          className="m-0 text-xs text-muted-foreground"
          role="status"
          data-testid="staged-picker-storage-disabled"
        >
          Kho lưu trữ tệp đính kèm hiện đang tắt trong cấu hình máy chủ nên chưa thể tải tệp lên.
        </p>
      )}

      {files.length > 0 && (
        <ul className="flex flex-col gap-1.5 pt-1">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                {file.name}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatFileSize(file.size)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                aria-label={`Bỏ tệp ${file.name}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <IconX data-icon="inline-start" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AttachmentList({
  kind,
  assignmentId,
  canUpload,
  locked = false,
  lockedReason,
  refreshKey = 0,
  title = 'Tệp đính kèm',
  onCountChange,
  onStorageStatus,
}: {
  kind: 'assignment' | 'submission';
  assignmentId: string;
  canUpload: boolean;
  locked?: boolean | undefined;
  lockedReason?: string | undefined;
  refreshKey?: number;
  title?: string;
  onCountChange?: (count: number) => void;
  onStorageStatus?: (enabled: boolean) => void;
}) {
  const endpoint =
    kind === 'assignment'
      ? `/assignments/${encodeURIComponent(assignmentId)}/attachments`
      : `/assignments/${encodeURIComponent(assignmentId)}/submission/attachments`;
  const newTabHintId = useId();
  const [localVersion, setLocalVersion] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const action = useAction();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { result, reload } = useLoad(
    `attachments:${kind}:${assignmentId}:${refreshKey}:${localVersion}`,
    async (signal) => request<LearningAttachmentList>(endpoint, { signal }),
  );

  useEffect(() => {
    if (result.state === 'ready') {
      onCountChange?.(result.data.items.length);
      onStorageStatus?.(result.data.storage_enabled);
    }
  }, [result, onCountChange, onStorageStatus]);

  if (result.state === 'loading') {
    return <p className="text-xs text-muted-foreground">Đang tải danh sách tệp đính kèm…</p>;
  }

  if (result.state === 'error') {
    return <Notice error>{result.message}</Notice>;
  }

  const data = result.data;
  if (!data.storage_enabled && data.items.length === 0 && !canUpload) {
    return null;
  }

  const remainingSlots = Math.max(0, data.max_attachments - data.items.length);
  const controls = resolveAttachmentControlsState({
    canUpload,
    storageEnabled: data.storage_enabled,
    locked,
    remainingSlots,
  });

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/20 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IconPaperclip size={16} aria-hidden="true" className="text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">{title}</span>
          <Badge variant="outline" className="tabular-nums">
            {data.items.length}/{data.max_attachments}
          </Badge>
        </div>

        {controls.showUpload && (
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
              <span>{action.busy ? 'Đang tải…' : 'Thêm tệp'}</span>
            </Button>
          </div>
        )}
      </div>

      {controls.showStorageDisabledNotice && (
        <p className="m-0 text-xs text-muted-foreground" role="status">
          Kho lưu trữ tệp đính kèm hiện đang tắt trong cấu hình máy chủ.
        </p>
      )}
      {controls.showLockedNotice && (
        <p className="m-0 text-xs text-muted-foreground" role="status">
          {lockedReason ?? 'Bài tập đã được chấm điểm nên không thể thêm hoặc xóa tệp đính kèm.'}
        </p>
      )}

      {uploadError && <Notice error>{uploadError}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}

      {data.items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Chưa có tệp đính kèm.</p>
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
                    {item.can_delete && controls.allowDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-destructive hover:text-destructive"
                        disabled={action.busy}
                        onClick={() => {
                          setUploadError('');
                          void action.run(async () => {
                            await request(`/attachments/${encodeURIComponent(item.id)}`, {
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
                    className="block max-w-md overflow-hidden rounded-md border border-border/70 bg-muted/20"
                  >
                    <img
                      src={item.content_url}
                      alt={item.file_name}
                      loading="lazy"
                      className="max-h-64 w-auto object-contain"
                    />
                  </a>
                )}

                {isAudio && (
                  <audio
                    controls
                    preload="none"
                    src={item.content_url}
                    className="w-full max-w-md"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>
    </div>
  );
}
