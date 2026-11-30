import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { IconX } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { NativeSelect } from '@/components/ui/native-select';

export interface DetailSwitchOption {
  id: string;
  label: string;
  to: string;
}

export interface DetailPillTab {
  id: string;
  label: string;
  count?: number | undefined;
}

export function LearnerDetailHeader({
  kindLabel,
  currentTitle,
  switchOptions,
  currentId,
  tabs,
  activeTab,
  onTabChange,
  backTo,
  backLabel,
  trailingAction,
}: {
  kindLabel: string;
  currentTitle: string;
  switchOptions?: ReadonlyArray<DetailSwitchOption> | undefined;
  currentId?: string | undefined;
  tabs: ReadonlyArray<DetailPillTab>;
  activeTab: string;
  onTabChange: (id: string) => void;
  backTo: string;
  backLabel: string;
  trailingAction?: ReactNode | undefined;
}) {
  const navigate = useNavigate();
  const hasMultipleOptions = Boolean(switchOptions && switchOptions.length > 1);

  return (
    <section
      aria-label={`Điều hướng ${kindLabel}`}
      data-testid="learner-detail-header"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Badge variant="info" className="shrink-0">
            {kindLabel}
          </Badge>
          {hasMultipleOptions && switchOptions ? (
            <div className="min-w-0 flex-1 sm:max-w-sm">
              <NativeSelect
                aria-label={`Chuyển nhanh ${kindLabel}`}
                data-testid="learner-detail-switcher"
                value={currentId ?? switchOptions[0]?.id ?? ''}
                onChange={(event) => {
                  const chosen = switchOptions.find((opt) => opt.id === event.target.value);
                  if (chosen && chosen.to) {
                    void navigate(chosen.to);
                  }
                }}
                className="min-h-11 w-full rounded-full bg-card text-xs font-medium"
              >
                {switchOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : (
            <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
              {currentTitle}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trailingAction}
          <Link
            to={backTo}
            aria-label={backLabel}
            data-testid="learner-detail-close"
            className="inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <IconX size={18} stroke={1.75} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {tabs.length > 0 && (
        <div
          role="group"
          aria-label={`Phân khu ${kindLabel}`}
          className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                data-testid={`detail-pill-tab-${tab.id}`}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem] font-semibold text-foreground tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
