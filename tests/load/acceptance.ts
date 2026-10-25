import type { summarize } from './statistics';

export function acceptance(
  summary: ReturnType<typeof summarize>,
  transportErrors: number,
  planned: number,
  elapsed: number,
  serverRequests: number,
  rps: number,
) {
  const errorRatio = (summary.unexpected_http + transportErrors) / planned;
  const throughput = summary.completed / elapsed;
  return {
    passed:
      summary.reads_ms.p95 !== null &&
      summary.reads_ms.p95 < 500 &&
      errorRatio < 0.01 &&
      summary.completed + transportErrors === planned &&
      serverRequests === planned &&
      throughput >= rps * 0.95,
    read_p95_below_500ms: summary.reads_ms.p95 !== null && summary.reads_ms.p95 < 500,
    unexpected_error_ratio: errorRatio,
    unexpected_error_ratio_below_1_percent: errorRatio < 0.01,
    all_arrivals_accounted:
      summary.completed + transportErrors === planned && serverRequests === planned,
    achieved_rps: throughput,
    throughput_at_least_95_percent: throughput >= rps * 0.95,
  };
}
