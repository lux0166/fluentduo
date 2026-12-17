import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { IconArrowLeft } from '@tabler/icons-react';
import { cn } from '@/lib/utils';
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
  title,
  subtitle,
  currentTitle,
  switchOptions,
  currentId,
  tabs,
  activeTab,
  onTabChange,
  backTo,
  backLabel,
  hideBackButton = false,
  trailingAction,
}: {
  kindLabel: string;
  title?: string | undefined;
  subtitle?: string | undefined;
  currentTitle: string;
  switchOptions?: ReadonlyArray<DetailSwitchOption> | undefined;
  currentId?: string | undefined;
  tabs: ReadonlyArray<DetailPillTab>;
  activeTab: string;
  onTabChange: (id: string) => void;
  backTo: string;
  backLabel: string;
  hideBackButton?: boolean | undefined;
  trailingAction?: ReactNode | undefined;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const hasMultipleOptions = Boolean(switchOptions && switchOptions.length > 1);
  const headingTitle = title ?? currentTitle;
  const showTopActionRow = !hideBackButton || hasMultipleOptions || Boolean(trailingAction);

  return (
    <section
      aria-label={`Điều hướng ${kindLabel}`}
      data-testid="learner-detail-header"
      className="flex flex-col gap-3 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 sm:p-5"
    >
      {showTopActionRow && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {!hideBackButton && (
              <Link
                to={backTo}
                data-testid="learner-detail-close"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconArrowLeft size={16} stroke={1.75} aria-hidden="true" />
                <span>{backLabel}</span>
              </Link>
            )}
            {hasMultipleOptions && switchOptions && (
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <NativeSelect
                  aria-label={`Chuyển nhanh ${kindLabel}`}
                  data-testid="learner-detail-switcher"
                  value={currentId ?? switchOptions[0]?.id ?? ''}
                  onChange={(event) => {
                    const chosen = switchOptions.find((opt) => opt.id === event.target.value);
                    if (chosen && chosen.to) {
                      void navigate(chosen.to, { state: location.state });
                    }
                  }}
                  className="min-h-11 w-full rounded-lg bg-card text-xs font-medium"
                >
                  {switchOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
          </div>

          {trailingAction && (
            <div className="flex flex-wrap items-center gap-2">{trailingAction}</div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          {headingTitle}
        </h1>
        {subtitle && <p className="text-sm text-muted-foreground tabular-nums">{subtitle}</p>}
      </div>

      {tabs.length > 0 && (
        <div
          role="group"
          aria-label={`Phân khu ${kindLabel}`}
          className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3"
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
