import { useEffect, useState } from 'react';
import { IconBookmarkPlus, IconCheck, IconVolume, IconX } from '@tabler/icons-react';
import { useAction } from '@/api';
import type { Output } from '@/api';
import { errorMessage } from '@/copy';
import { buildReviewCardPayloadFromGuide, type GrammarGuide } from '@/lib/grammar-guide-catalog';
import { Notice } from '@/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

type CreateReviewCardResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;

export interface GrammarGuideSheetProps {
  guide: GrammarGuide | null;
  open: boolean;
  onClose: () => void;
  enrollmentId?: string | null | undefined;
  sourceTag?: string | null | undefined;
  workspaceShell?: '' | 'learner' | 'teacher' | 'admin' | undefined;
  onSaved?: (() => void) | undefined;
}

function speakExample(text: string): void {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance !== 'function'
  ) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore browser speech synthesis failures
  }
}

export function GrammarGuideSheet({
  guide,
  open,
  onClose,
  enrollmentId,
  sourceTag,
  workspaceShell = 'learner',
  onSaved,
}: GrammarGuideSheetProps) {
  const saveAction = useAction();
  const [savedGuideIds, setSavedGuideIds] = useState<Record<string, boolean>>({});

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  useEffect(() => {
    saveAction.clearError();
    if (!open && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancellation errors
      }
    }
  }, [open, guide?.id]);

  const isSavedForGuide = Boolean(guide && savedGuideIds[guide.id]);

  function handleSaveToNotebook() {
    if (!guide || !enrollmentId || saveAction.busy || isSavedForGuide) return;
    const body = buildReviewCardPayloadFromGuide(guide, enrollmentId, sourceTag);
    void saveAction.run(
      async () => {
        await saveAction.send<CreateReviewCardResponse>(
          '/ai-practice/review-cards',
          { method: 'POST', body },
          true,
        );
        setSavedGuideIds((prev) => ({ ...prev, [guide.id]: true }));
        onSaved?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <Sheet
      open={open && Boolean(guide)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetContent
        side="right"
        workspaceShell={workspaceShell}
        closeLabel="Đóng thẻ ngữ pháp"
        className="w-[min(94vw,480px)] p-0"
        data-testid="grammar-guide-sheet"
      >
        {guide && (
          <>
            <SheetHeader className="gap-2 bg-card px-5 py-4 pr-14">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{guide.cefrRange}</Badge>
                {sourceTag && sourceTag.trim() && (
                  <Badge variant="secondary">{sourceTag.trim()}</Badge>
                )}
              </div>
              <SheetTitle className="text-base leading-snug">{guide.title}</SheetTitle>
              <SheetDescription className="text-xs leading-relaxed">
                {guide.summary}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
              {saveAction.error && <Notice error>{saveAction.error}</Notice>}

              <section className="flex flex-col gap-2" aria-label="Công thức ngữ pháp">
                <h3 className="text-sm font-semibold text-foreground">Công thức</h3>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {guide.formula.map((line) => (
                    <li
                      key={line}
                      className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs leading-relaxed font-medium text-foreground"
                    >
                      {line}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="flex flex-col gap-2" aria-label="Cách dùng">
                <h3 className="text-sm font-semibold text-foreground">Cách dùng</h3>
                <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-foreground">
                  {guide.usagePoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </section>

              <section
                className="flex flex-col gap-2.5"
                aria-label="Lỗi người Việt hay mắc"
                data-testid="grammar-guide-pitfalls"
              >
                <h3 className="text-sm font-semibold text-foreground">Lỗi người Việt hay mắc</h3>
                <div className="flex flex-col gap-3">
                  {guide.vietnamesePitfalls.map((pitfall) => (
                    <div
                      key={pitfall.wrong}
                      className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5"
                    >
                      <div className="flex items-start gap-2 rounded-xl border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs leading-relaxed text-status-danger-fg">
                        <IconX size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold">Sai: </span>
                          <span>{pitfall.wrong}</span>
                        </div>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl border border-status-success-border bg-status-success-bg px-3 py-2 text-xs leading-relaxed text-status-success-fg">
                        <IconCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold">Đúng: </span>
                          <span>{pitfall.right}</span>
                        </div>
                      </div>
                      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                        {pitfall.reason_vi}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="flex flex-col gap-2.5" aria-label="Ví dụ song ngữ">
                <h3 className="text-sm font-semibold text-foreground">Ví dụ song ngữ</h3>
                <div className="flex flex-col gap-2.5">
                  {guide.examples.map((example) => (
                    <div
                      key={example.en}
                      className="flex items-start justify-between gap-2 rounded-2xl border border-border bg-muted/25 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-sm font-medium text-foreground">{example.en}</p>
                        <p className="mt-1 mb-0 text-xs leading-relaxed text-muted-foreground">
                          {example.vi}
                        </p>
                        {example.focus && (
                          <span className="mt-1.5 inline-block rounded-full border border-border bg-card px-2 py-0.5 text-xs font-medium text-foreground">
                            {example.focus}
                          </span>
                        )}
                      </div>
                      {ttsSupported && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="shrink-0 rounded-full"
                          aria-label={`Nghe câu ví dụ: ${example.en}`}
                          onClick={() => speakExample(example.en)}
                        >
                          <IconVolume aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section
                className="rounded-2xl border border-border bg-muted/35 p-3.5"
                aria-label="Mẹo kiểm tra nhanh"
              >
                <h3 className="m-0 text-xs font-semibold text-foreground">Mẹo kiểm tra nhanh</h3>
                <p className="mt-1 mb-0 text-xs leading-relaxed text-muted-foreground">
                  {guide.quickCheckTip}
                </p>
              </section>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
              <Button type="button" variant="outline" onClick={onClose}>
                Đóng
              </Button>
              {enrollmentId && (
                <Button
                  type="button"
                  disabled={saveAction.busy || isSavedForGuide}
                  data-testid="grammar-guide-save-btn"
                  onClick={handleSaveToNotebook}
                >
                  {isSavedForGuide ? (
                    <IconCheck data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                  )}
                  <span>
                    {saveAction.busy
                      ? 'Đang lưu…'
                      : isSavedForGuide
                        ? 'Đã lưu vào sổ tay'
                        : 'Lưu vào sổ tay'}
                  </span>
                </Button>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
