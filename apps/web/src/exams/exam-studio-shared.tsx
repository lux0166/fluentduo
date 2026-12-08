import { IconCheck, IconCircle, IconLoader2 } from '@tabler/icons-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import {
  resolveExamGenerationModeLabel,
  resolveExamTrackLabel,
  type ExamCefrLevel,
  type ExamGenerationMode,
  type ExamSkill,
  type ExamSkillBlueprintItem,
  type ExamTrack,
} from './exams-utils';

export interface StudioGoalPreset {
  id: string;
  label: string;
  track: ExamTrack;
  objective: string;
}

export const STUDIO_DEFAULT_GOAL: StudioGoalPreset = {
  id: 'entry_assessment',
  label: 'Đánh giá năng lực đầu vào',
  track: 'general',
  objective: 'Đánh giá năng lực đầu vào',
};

export const STUDIO_GOAL_PRESETS: readonly StudioGoalPreset[] = [
  STUDIO_DEFAULT_GOAL,
  {
    id: 'ielts_mock',
    label: 'Thi thử IELTS học thuật',
    track: 'ielts',
    objective: 'Thi thử IELTS học thuật',
  },
  {
    id: 'toeic_mock',
    label: 'Thi thử TOEIC công sở',
    track: 'toeic',
    objective: 'Thi thử TOEIC công sở',
  },
  {
    id: 'work_comm',
    label: 'Giao tiếp công việc & thuyết trình',
    track: 'general',
    objective: 'Giao tiếp công việc và thuyết trình',
  },
  {
    id: 'cefr_benchmark',
    label: 'Kiểm tra chuẩn CEFR tổng hợp',
    track: 'cefr',
    objective: 'Kiểm tra chuẩn CEFR tổng hợp',
  },
];

export interface StudioLevelOption {
  id: string;
  label: string;
  badge: string;
  cefr: ExamCefrLevel;
}

export const STUDIO_DEFAULT_LEVEL: StudioLevelOption = {
  id: 'A2_B1',
  label: 'A2 – B1 (Trung cấp thấp → Trung cấp)',
  badge: 'A2 – B1',
  cefr: 'B1',
};

export const STUDIO_LEVEL_OPTIONS: readonly StudioLevelOption[] = [
  { id: 'A1', label: 'A1 (Sơ cấp)', badge: 'A1', cefr: 'A1' },
  { id: 'A2', label: 'A2 (Sơ trung cấp)', badge: 'A2', cefr: 'A2' },
  STUDIO_DEFAULT_LEVEL,
  { id: 'B1', label: 'B1 (Trung cấp)', badge: 'B1', cefr: 'B1' },
  {
    id: 'B1_B2',
    label: 'B1 – B2 (Trung cấp → Trung cao cấp)',
    badge: 'B1 – B2',
    cefr: 'B2',
  },
  { id: 'B2', label: 'B2 (Trung cao cấp)', badge: 'B2', cefr: 'B2' },
  { id: 'C1', label: 'C1 (Cao cấp)', badge: 'C1', cefr: 'C1' },
  { id: 'C2', label: 'C2 (Thành thạo)', badge: 'C2', cefr: 'C2' },
];

export function resolveDefaultExamLevelId(
  entryCefr: string | null | undefined,
  targetCefr: string | null | undefined,
): string {
  const entry = entryCefr?.trim().toUpperCase() ?? '';
  const target = targetCefr?.trim().toUpperCase() ?? '';
  if (entry === 'B1' && target === 'B2') return 'B1_B2';
  if (entry === 'A2' && target === 'B1') return 'A2_B1';
  if (target && STUDIO_LEVEL_OPTIONS.some((opt) => opt.id === target)) return target;
  if (entry && STUDIO_LEVEL_OPTIONS.some((opt) => opt.id === entry)) return entry;
  return STUDIO_DEFAULT_LEVEL.id;
}

export const STUDIO_SKILL_BAR_CLASSES: Record<ExamSkill, string> = {
  listening: 'bg-primary',
  speaking: 'bg-primary/80',
  reading: 'bg-primary',
  writing: 'bg-primary/90',
};

export const STUDIO_PROGRESS_STAGES = [
  { id: 'analyze', label: 'Phân tích mục tiêu và cấp độ', targetPercent: 22 },
  { id: 'blueprint', label: 'Xác định cấu trúc đề thi', targetPercent: 45 },
  { id: 'content', label: 'Truy xuất kho đề chuẩn hóa & tạo nội dung câu hỏi', targetPercent: 72 },
  { id: 'validate', label: 'Kiểm tra độ khó và tính cân bằng', targetPercent: 89 },
  { id: 'finalize', label: 'Hoàn tất bản đề thi', targetPercent: 100 },
] as const;

export function ExamStudioBlueprintCard({
  track,
  cefrBadge,
  questionCount,
  estimatedMinutes,
  generationMode,
  blueprint,
  subtitle = 'Cấu trúc phân bổ dự kiến theo kỹ năng',
}: {
  track: ExamTrack;
  cefrBadge: string;
  questionCount: number;
  estimatedMinutes: number;
  generationMode: ExamGenerationMode;
  blueprint: readonly ExamSkillBlueprintItem[];
  subtitle?: string;
}) {
  return (
    <Card className="border-border bg-card shadow-xs">
      <CardHeader>
        <CardTitle className="text-base">Cấu trúc đề thi</CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/40 p-3 text-center">
          <div>
            <p className="m-0 text-[11px] text-muted-foreground">Khung đề</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">
              {resolveExamTrackLabel(track)}
            </p>
          </div>
          <div>
            <p className="m-0 text-[11px] text-muted-foreground">Trình độ</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground">{cefrBadge}</p>
          </div>
          <div>
            <p className="m-0 text-[11px] text-muted-foreground">Thời lượng</p>
            <p className="mt-0.5 text-sm font-semibold text-foreground tabular-nums">
              {estimatedMinutes}p · {questionCount} câu
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {blueprint.map((item) => (
            <div key={item.skill} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">{item.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {item.count} câu ({item.percent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-150 ease-out',
                    STUDIO_SKILL_BAR_CLASSES[item.skill],
                  )}
                  style={{ width: `${Math.max(4, item.percent)}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        <p className="m-0 text-xs text-muted-foreground">
          Nguồn câu hỏi:{' '}
          <strong className="text-foreground">
            {resolveExamGenerationModeLabel(generationMode)}
          </strong>
        </p>
      </CardContent>
    </Card>
  );
}

export function ExamStudioProgressCard({
  progressPercent,
  title = 'Đang lắp ráp đề thi từ kho đề chuẩn hóa & AI…',
  description = 'Hệ thống đang truy xuất câu hỏi chuẩn hóa, tạo câu bổ sung và kiểm định độ khó.',
}: {
  progressPercent: number;
  title?: string;
  description?: string;
}) {
  return (
    <Card className="border-border bg-card shadow-xs">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between text-sm font-semibold text-foreground tabular-nums">
          <span>Tiến độ xử lý</span>
          <span>{progressPercent}%</span>
        </div>
        <Progress value={progressPercent} className="h-2.5" />
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
          {STUDIO_PROGRESS_STAGES.map((stage) => {
            const done = progressPercent >= stage.targetPercent;
            const active = !done && progressPercent >= stage.targetPercent - 25;
            return (
              <li
                key={stage.id}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg border px-3 py-2',
                  done
                    ? 'border-primary/30 bg-primary/5 text-foreground'
                    : active
                      ? 'border-border bg-muted/40 text-foreground'
                      : 'border-border/60 text-muted-foreground',
                )}
              >
                {done ? (
                  <IconCheck size={16} className="shrink-0 text-primary" aria-hidden="true" />
                ) : active ? (
                  <IconLoader2
                    size={16}
                    className="shrink-0 animate-spin text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <IconCircle
                    size={16}
                    className="shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span>{stage.label}</span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
