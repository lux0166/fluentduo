import { z } from 'zod';
export const command = z.object({
  id: z.number().int(),
  type: z.enum(['reset', 'sample', 'summary', 'stop']),
});
const percentiles = z.object({
  count: z.number(),
  p50: z.number().nullable(),
  p95: z.number().nullable(),
  p99: z.number().nullable(),
  max: z.number().nullable(),
});
export const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), base: z.url() }),
  z.object({
    type: z.literal('reply'),
    id: z.number(),
    elapsed_ms: z.number(),
    cpu_ms: z.number(),
    rss_bytes: z.number(),
    heap_bytes: z.number(),
    pool: z.object({ total: z.number(), idle: z.number(), waiting: z.number() }),
    requests: z.number(),
    server_ms: percentiles,
  }),
]);
export type WorkerReply = Extract<z.infer<typeof event>, { type: 'reply' }>;
