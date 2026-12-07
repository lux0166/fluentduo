import { createContext, useContext, useId, useMemo } from 'react';
import type { ComponentProps, ComponentType, CSSProperties, ReactNode } from 'react';
import * as RechartsPrimitive from 'recharts';
import type {
  DefaultLegendContentProps,
  DefaultTooltipContentProps,
  TooltipValueType,
} from 'recharts';
import { cn } from '@/lib/utils';

type TooltipNameType = number | string;

const INITIAL_DIMENSION = { width: 320, height: 220 } as const;

export type ChartConfig = Record<
  string,
  {
    label?: ReactNode;
    icon?: ComponentType<{ className?: string }>;
  } & (
    { color?: string; theme?: never } | { color?: never; theme: { light: string; dark: string } }
  )
>;

interface ChartContextProps {
  config: ChartConfig;
}

const ChartContext = createContext<ChartContextProps | null>(null);

function useChart() {
  const context = useContext(ChartContext);
  if (!context) {
    throw new Error('useChart must be used within a <ChartContainer />');
  }
  return context;
}

const DARK_CHART_SELECTORS = [
  "[data-theme='dark']",
  "[data-learner-theme='dark']",
  "[data-admin-theme='dark']",
] as const;

function buildChartCssVars(config: ChartConfig, extraStyle?: CSSProperties): CSSProperties {
  const vars: Record<string, string> = {};
  for (const [key, item] of Object.entries(config)) {
    if (!item.theme && item.color) {
      vars[`--color-${key}`] = item.color;
    }
  }
  return { ...(vars as CSSProperties), ...extraStyle };
}

function buildChartThemeCss(chartId: string, config: ChartConfig): string | null {
  const themedEntries = Object.entries(config).filter(([, item]) => Boolean(item.theme));
  if (themedEntries.length === 0) return null;
  const safeId = chartId.replace(/[^a-zA-Z0-9_-]/g, '');
  const lightRules = themedEntries
    .map(([key, item]) => (item.theme?.light ? `  --color-${key}: ${item.theme.light};` : null))
    .filter(Boolean)
    .join('\n');
  const darkRules = themedEntries
    .map(([key, item]) => (item.theme?.dark ? `  --color-${key}: ${item.theme.dark};` : null))
    .filter(Boolean)
    .join('\n');
  const darkSelector = DARK_CHART_SELECTORS.map((sel) => `${sel} [data-chart="${safeId}"]`).join(
    ',\n',
  );
  return `[data-chart="${safeId}"] {\n${lightRules}\n}\n${darkSelector} {\n${darkRules}\n}`;
}

function ChartContainer({
  id,
  className,
  style,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: ComponentProps<'div'> & {
  config: ChartConfig;
  children: ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>['children'];
  initialDimension?: {
    width: number;
    height: number;
  };
}) {
  const uniqueId = useId();
  const chartId = `chart-${(id ?? uniqueId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const chartStyle = useMemo(() => buildChartCssVars(config, style), [config, style]);
  const themeCss = useMemo(() => buildChartThemeCss(chartId, config), [chartId, config]);

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        style={chartStyle}
        className={cn(
          "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/60 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector]:outline-hidden [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-surface]:outline-hidden",
          className,
        )}
        {...props}
      >
        {themeCss && <style>{themeCss}</style>}
        <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

const ChartTooltip = RechartsPrimitive.Tooltip;

function getPayloadConfigFromPayload(config: ChartConfig, payload: unknown, key: string) {
  if (typeof payload !== 'object' || payload === null) {
    return undefined;
  }

  const record = payload as Record<string, unknown>;
  const nested =
    typeof record.payload === 'object' && record.payload !== null
      ? (record.payload as Record<string, unknown>)
      : undefined;

  let configLabelKey = key;
  if (typeof record[key] === 'string') {
    configLabelKey = record[key];
  } else if (nested && typeof nested[key] === 'string') {
    configLabelKey = nested[key];
  }

  return configLabelKey in config ? config[configLabelKey] : config[key];
}

function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = 'dot',
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  valueFormatter,
  color,
  nameKey,
  labelKey,
}: ComponentProps<'div'> &
  Partial<
    Pick<
      DefaultTooltipContentProps<TooltipValueType, TooltipNameType>,
      'label' | 'payload' | 'labelFormatter' | 'formatter' | 'labelClassName'
    >
  > & {
    active?: boolean;
    hideLabel?: boolean;
    hideIndicator?: boolean;
    indicator?: 'line' | 'dot' | 'dashed';
    nameKey?: string;
    labelKey?: string;
    color?: string;
    valueFormatter?: (value: TooltipValueType, name: string) => ReactNode;
  }) {
  const { config } = useChart();

  const tooltipLabel = useMemo(() => {
    if (hideLabel || !payload?.length) {
      return null;
    }

    const firstItem = payload[0];
    if (!firstItem) return null;

    const key = `${labelKey ?? firstItem.dataKey ?? firstItem.name ?? 'value'}`;
    const itemConfig = getPayloadConfigFromPayload(config, firstItem, key);
    const value =
      !labelKey && typeof label === 'string' ? (config[label]?.label ?? label) : itemConfig?.label;

    if (labelFormatter) {
      return (
        <div className={cn('font-medium text-foreground', labelClassName)}>
          {labelFormatter(value, payload)}
        </div>
      );
    }

    if (!value) {
      return null;
    }

    return <div className={cn('font-medium text-foreground', labelClassName)}>{value}</div>;
  }, [label, labelFormatter, payload, hideLabel, labelClassName, config, labelKey]);

  if (!active || !payload?.length) {
    return null;
  }

  const nestLabel = payload.length === 1 && indicator !== 'dot';

  return (
    <div
      className={cn(
        'grid min-w-[8rem] items-start gap-1.5 rounded-xl border border-border/80 bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lg',
        className,
      )}
    >
      {!nestLabel ? tooltipLabel : null}
      <div className="grid gap-1.5">
        {payload
          .filter((item) => item.type !== 'none')
          .map((item, index) => {
            const key = `${nameKey ?? item.name ?? item.dataKey ?? 'value'}`;
            const itemConfig = getPayloadConfigFromPayload(config, item, key);
            const payloadRecord =
              typeof item.payload === 'object' && item.payload !== null
                ? (item.payload as Record<string, unknown>)
                : undefined;
            const payloadFill =
              payloadRecord && typeof payloadRecord.fill === 'string'
                ? payloadRecord.fill
                : undefined;
            const indicatorColor = color ?? payloadFill ?? item.color ?? 'var(--primary)';

            const formattedValue =
              item.value !== undefined && item.value !== null
                ? valueFormatter
                  ? valueFormatter(item.value, String(item.name ?? key))
                  : typeof item.value === 'number'
                    ? item.value.toLocaleString('vi-VN')
                    : String(item.value)
                : null;

            return (
              <div
                key={`${String(item.dataKey ?? key)}-${index}`}
                className={cn(
                  'flex w-full flex-wrap items-stretch gap-2 [&>svg]:size-3 [&>svg]:text-muted-foreground',
                  indicator === 'dot' && 'items-center',
                )}
              >
                {formatter && item.value !== undefined && item.name !== undefined ? (
                  formatter(item.value, item.name, item, index, payload)
                ) : (
                  <>
                    {itemConfig?.icon ? (
                      <itemConfig.icon />
                    ) : (
                      !hideIndicator && (
                        <div
                          className={cn('shrink-0 rounded-[2px]', {
                            'size-2.5': indicator === 'dot',
                            'w-1': indicator === 'line',
                            'w-0 border-[1.5px] border-dashed bg-transparent':
                              indicator === 'dashed',
                            'my-0.5': nestLabel && indicator === 'dashed',
                          })}
                          style={
                            indicator === 'dashed'
                              ? { borderColor: indicatorColor }
                              : { backgroundColor: indicatorColor }
                          }
                        />
                      )
                    )}
                    <div
                      className={cn(
                        'flex flex-1 justify-between gap-3 leading-none',
                        nestLabel ? 'items-end' : 'items-center',
                      )}
                    >
                      <div className="grid gap-1">
                        {nestLabel ? tooltipLabel : null}
                        <span className="text-muted-foreground">
                          {itemConfig?.label ?? item.name}
                        </span>
                      </div>
                      {formattedValue !== null && (
                        <span className="font-semibold text-foreground tabular-nums">
                          {formattedValue}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

const ChartLegend = RechartsPrimitive.Legend;

function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  verticalAlign = 'bottom',
  nameKey,
}: ComponentProps<'div'> & {
  hideIcon?: boolean;
  nameKey?: string;
} & Partial<Pick<DefaultLegendContentProps, 'payload' | 'verticalAlign'>>) {
  const { config } = useChart();

  if (!payload?.length) {
    return null;
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-center gap-3',
        verticalAlign === 'top' ? 'pb-2.5' : 'pt-2.5',
        className,
      )}
    >
      {payload
        .filter((item) => item.type !== 'none')
        .map((item, index) => {
          const key = `${nameKey ?? item.dataKey ?? 'value'}`;
          const itemConfig = getPayloadConfigFromPayload(config, item, key);
          return (
            <div
              key={`${key}-${index}`}
              className="flex items-center gap-1.5 text-xs font-medium text-foreground [&>svg]:size-3 [&>svg]:text-muted-foreground"
            >
              {itemConfig?.icon && !hideIcon ? (
                <itemConfig.icon />
              ) : (
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: item.color }}
                />
              )}
              <span>{itemConfig?.label ?? item.value}</span>
            </div>
          );
        })}
    </div>
  );
}

export { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent };
