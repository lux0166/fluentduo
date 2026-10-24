import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { testApp, valueId } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';

async function main(): Promise<void> {
  const duration = Number(process.env.LOAD_DURATION_SECONDS ?? 600),
    rps = Number(process.env.LOAD_RPS ?? 10);
  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 600 ||
    !Number.isInteger(rps) ||
    rps < 1 ||
    rps > 20
  )
    throw new Error('Bounded test duration/rate required');
  const ctx = await testApp();
  try {
    const academics = ctx.app.get(AcademicsService),
      availability = ctx.app.get(AvailabilityService),
      billing = ctx.app.get(BillingService);
    const admin = await ctx.actor('admin');
    const course = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Synthetic load fixture',
      package_units: 100,
      price_vnd: 1000000,
    });
    const users = [];
    for (let i = 0; i < 20; i++) {
      const student = await ctx.actor('student'),
        teacher = await ctx.actor('teacher');
      const enrollment = await academics.createEnrollment(admin, {
        student_id: student.id,
        mentor_id: teacher.id,
        course_id: course.id,
      });
      const receipt = await billing.create(
        admin,
        {
          enrollment_id: enrollment.id,
          amount_vnd: 1000000,
          credit_units: 100,
          method: 'cash',
          reference: randomUUID(),
        },
        randomUUID(),
      );
      await billing.action(
        admin,
        valueId(receipt.body),
        { version: 1, reason: 'Synthetic load fixture' },
        'confirm',
        randomUUID(),
      );
      const window = await availability.create(teacher, {
        teacher_id: teacher.id,
        starts_at: '2026-10-25T00:00:00Z',
        ends_at: '2026-10-28T00:00:00Z',
      });
      users.push({
        student,
        teacher,
        enrollment,
        availabilityId: window.id,
        client: await ctx.client(student),
        nextSlot: 0,
      });
    }
    const samples: { ms: number; status: number; kind: string }[] = [];
    const active = new Set<Promise<void>>();
    let issued = 0;
    let transportErrors = 0;
    const begin = performance.now();
    const started = new Date().toISOString();
    const clockOrigin = ctx.clock.now().getTime();
    while (performance.now() - begin < duration * 1000) {
      const due = begin + (issued * 1000) / rps;
      const wait = due - performance.now();
      if (wait > 0) await delay(wait);
      if (performance.now() - begin >= duration * 1000) break;
      // A load run must advance the injected server clock so rolling rate windows expire.
      ctx.clock.instant = new Date(clockOrigin + performance.now() - begin);
      const index = issued++;
      const user = users[Math.floor(index / 10) % users.length];
      if (!user) throw new Error('Load fixture missing');
      const mode = index % 10;
      const kind = mode < 7 ? 'read' : mode < 9 ? 'secondary' : 'mutation';
      let path: string;
      let method = 'GET';
      let body: unknown;
      const headers: Record<string, string> = {};
      if (mode < 7) {
        const choice = index % 3;
        path =
          choice === 0
            ? `/api/v1/enrollments/${user.enrollment.id}/progress`
            : choice === 1
              ? `/api/v1/enrollments/${user.enrollment.id}/learning-plans`
              : `/api/v1/lessons?from=2026-10-25T00:00:00Z&to=2026-10-28T00:00:00Z`;
      } else if (mode < 9)
        path = mode === 7 ? '/api/v1/notifications' : `/api/v1/students/${user.student.id}`;
      else {
        method = 'POST';
        path = '/api/v1/lessons';
        const start = new Date(Date.parse('2026-10-25T00:00:00Z') + user.nextSlot++ * 3600000);
        body = {
          enrollment_id: user.enrollment.id,
          availability_id: user.availabilityId,
          starts_at: start.toISOString(),
        };
        headers['Idempotency-Key'] = randomUUID();
      }
      const task = (async () => {
        const start = performance.now();
        try {
          const response = await user.client.request(method, path, body, headers);
          samples.push({ ms: performance.now() - start, status: response.status, kind });
        } catch {
          transportErrors++;
        }
      })();
      active.add(task);
      void task.finally(() => active.delete(task));
      if (active.size >= 20) await Promise.race(active);
    }
    await Promise.all(active);
    const elapsed = (performance.now() - begin) / 1000;
    const summary = (values: number[]) => {
      values.sort((a, b) => a - b);
      const at = (p: number) => values[Math.max(0, Math.ceil(values.length * p) - 1)] ?? null;
      return { requests: values.length, p50_ms: at(0.5), p95_ms: at(0.95), p99_ms: at(0.99) };
    };
    const statusCounts: Record<string, number> = {};
    for (const s of samples) statusCounts[s.status] = (statusCounts[s.status] ?? 0) + 1;
    const counts = (
      await ctx.db.query<{ table_name: string; row_count: number }>(
        `SELECT 'users' AS table_name,COUNT(*)::int AS row_count FROM users UNION ALL SELECT 'lessons',COUNT(*)::int FROM lessons UNION ALL SELECT 'credit_entries',COUNT(*)::int FROM credit_entries`,
      )
    ).rows;
    const serverErrors = samples.filter((s) => s.status >= 500).length;
    const report = {
      started_at: started,
      node: process.version,
      platform: process.platform,
      cpu: cpus()[0]?.model,
      cpu_count: cpus().length,
      total_memory_bytes: totalmem(),
      rss_bytes: process.memoryUsage().rss,
      concurrent_users: 20,
      max_in_flight: 20,
      target_rps: rps,
      duration_seconds: elapsed,
      issued,
      completed: samples.length,
      achieved_rps: samples.length / elapsed,
      transport_errors: transportErrors,
      server_errors: serverErrors,
      status_counts: statusCounts,
      all: summary(samples.map((s) => s.ms)),
      reads: summary(samples.filter((s) => s.kind === 'read').map((s) => s.ms)),
      dataset: counts,
      limitations: [
        'Synthetic fixtures on dedicated local test DB',
        'HTTP loopback timing includes client/proxy-free API round trip',
        'Load driver and API share one machine/process',
        'No public network or VPS performance conclusion',
      ],
    };
    await mkdir('docs/evidence/local', { recursive: true });
    await writeFile('docs/evidence/local/api-load.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
    if (serverErrors || transportErrors || samples.some((s) => s.status < 200 || s.status >= 400))
      process.exitCode = 1;
  } finally {
    await ctx.close();
  }
}
void main().catch(() => {
  console.error('API load verification failed');
  process.exitCode = 1;
});
