import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { useMotion } from '@/motion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface TourStep {
  id: string;
  selector: string;
  title: string;
  body: string;
}

export const LEARNER_TOUR_STORAGE_KEY = 'fluentduo:learner-tour-seen';

export const LEARNER_TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'nav-dock',
    selector: 'nav.nav-dock',
    title: 'Thanh điều hướng & Ôn tập FSRS',
    body: 'Đi nhanh tới 7 khu vực cốt lõi: Hôm nay, Lịch học, Lộ trình, Bài tập, Năng lực, Ôn tập FSRS-6 và Tự luyện AI.',
  },
  {
    id: 'quick-search',
    selector: '[data-testid="learner-quick-search"]',
    title: 'Tìm nhanh Ctrl+K & Cần chú ý ngay',
    body: 'Nhấn Ctrl+K (hoặc biểu tượng kính lúp) ở bất kỳ màn hình nào để mở bảng lệnh, xem bài quá hạn, thẻ FSRS đến hạn và nhảy thẳng tới trang cần học.',
  },
  {
    id: 'folder-tabs',
    selector: '.learner-folder-tabs',
    title: 'Tab phân khu theo màn hình',
    body: 'Chuyển nhanh giữa các góc nhìn cùng nhóm như Tổng quan, Lộ trình, Kanban và Bài tập mà không mất hồ sơ đang chọn.',
  },
  {
    id: 'ai-coach',
    selector: '.learner-fleet-aside-panel',
    title: 'Trợ lý Alex · Gia sư AI theo ngữ cảnh',
    body: 'Đặt câu hỏi trực tiếp bằng chữ hoặc micro ngay ở cột phải để nhận hướng dẫn sát màn hình hiện tại và mở nhanh bài luyện phù hợp.',
  },
];

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function markTourSeen() {
  try {
    localStorage.setItem(LEARNER_TOUR_STORAGE_KEY, '1');
  } catch {
    // Do not break dismissal if browser storage is unavailable.
  }
}

export function LearnerGuidedTour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { reduced } = useMotion();
  const [stepIndex, setStepIndex] = useState(0);
  const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);

  const safeIndex = Math.max(0, Math.min(LEARNER_TOUR_STEPS.length - 1, stepIndex));
  const step = LEARNER_TOUR_STEPS[safeIndex] ?? LEARNER_TOUR_STEPS[0];
  const isLast = safeIndex >= LEARNER_TOUR_STEPS.length - 1;

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !step || typeof document === 'undefined') {
      setHighlightRect(null);
      return;
    }

    let rafId = 0;
    const measure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const el = document.querySelector(step.selector);
        if (!el) {
          setHighlightRect(null);
          return;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          setHighlightRect(null);
          return;
        }
        setHighlightRect({
          top: Math.max(4, rect.top - 4),
          left: Math.max(4, rect.left - 4),
          width: rect.width + 8,
          height: rect.height + 8,
        });
      });
    };

    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step]);

  if (!open || !step) return null;

  function finishAndClose() {
    markTourSeen();
    onClose();
  }

  return (
    <>
      {highlightRect && (
        <div
          aria-hidden="true"
          data-testid="learner-tour-spotlight"
          className={cn(
            'pointer-events-none fixed z-55 rounded-2xl border-2 border-[color:var(--learner-highlight)] ring-4 ring-[color:var(--learner-highlight)]/30',
            !reduced && 'transition-all duration-200',
          )}
          style={{
            top: `${highlightRect.top}px`,
            left: `${highlightRect.left}px`,
            width: `${highlightRect.width}px`,
            height: `${highlightRect.height}px`,
          }}
        />
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            finishAndClose();
          }
        }}
      >
        <DialogContent
          workspaceShell="learner"
          data-testid="learner-guided-tour"
          className="z-60 w-full max-w-md sm:rounded-2xl"
        >
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-8">
              <Badge variant="info">
                Bước {safeIndex + 1}/{LEARNER_TOUR_STEPS.length}
              </Badge>
            </div>
            <DialogTitle className="pt-1 text-base font-semibold text-foreground">
              {step.title}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
              {step.body}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 min-w-11 rounded-full"
              data-testid="learner-tour-skip"
              onClick={finishAndClose}
            >
              Bỏ qua
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 min-w-11 rounded-full"
                disabled={safeIndex === 0}
                data-testid="learner-tour-prev"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              >
                Quay lại
              </Button>
              <Button
                type="button"
                className="min-h-11 min-w-11 rounded-full"
                data-testid={isLast ? 'learner-tour-finish' : 'learner-tour-next'}
                onClick={() => {
                  if (isLast) {
                    finishAndClose();
                  } else {
                    setStepIndex((prev) => Math.min(LEARNER_TOUR_STEPS.length - 1, prev + 1));
                  }
                }}
              >
                {isLast ? 'Kết thúc' : 'Tiếp theo'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
