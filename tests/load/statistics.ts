export function distribution(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? null;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted.at(-1) ?? null,
  };
}
export interface Sample {
  kind: 'read' | 'secondary' | 'mutation';
  endpoint: string;
  status: number;
  ms: number;
  arrival_ms: number;
  dispatch_delay_ms: number;
  expected: number;
}
export function summarize(samples: Sample[]) {
  const statusCounts: Record<string, number> = {};
  for (const sample of samples)
    statusCounts[sample.status] = (statusCounts[sample.status] ?? 0) + 1;
  const endpoints = [...new Set(samples.map((s) => s.endpoint))];
  return {
    completed: samples.length,
    status_counts: statusCounts,
    server_errors: samples.filter((s) => s.status >= 500).length,
    unexpected_http: samples.filter((s) => s.status !== s.expected).length,
    expected_conflicts: samples.filter((s) => s.status === 409 && s.expected === 409).length,
    latency_ms: distribution(samples.map((s) => s.ms)),
    reads_ms: distribution(samples.filter((s) => s.kind === 'read').map((s) => s.ms)),
    scheduled_arrival_ms: distribution(samples.map((s) => s.arrival_ms)),
    dispatch_delay_ms: distribution(samples.map((s) => s.dispatch_delay_ms)),
    mix: Object.fromEntries(
      ['read', 'secondary', 'mutation'].map((kind) => [
        kind,
        samples.filter((s) => s.kind === kind).length,
      ]),
    ),
    endpoints: Object.fromEntries(
      endpoints.map((endpoint) => [
        endpoint,
        distribution(samples.filter((s) => s.endpoint === endpoint).map((s) => s.ms)),
      ]),
    ),
  };
}
