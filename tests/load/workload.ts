import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { loadFixture } from './fixture';
import type { Sample } from './statistics';
import { MAX_IN_FLIGHT } from './config';
export type LoadUser = Awaited<ReturnType<typeof loadFixture>>['users'][number] & {
  client: Awaited<ReturnType<Awaited<ReturnType<typeof loadFixture>>['client']>>;
};

export async function preflight(users: LoadUser[]) {
  for (const user of users) {
    const progress = await user.client.request(
      'GET',
      `/api/v1/enrollments/${user.enrollmentId}/progress`,
    );
    assert.equal(progress.status, 200);
    const data = z
      .object({
        skills: z.array(z.object({ baseline: z.number(), latest: z.number(), delta: z.number() })),
        assigned: z.number().optional(),
        assignments: z.object({
          assigned: z.number(),
          submitted: z.number(),
          reviewed: z.number(),
        }),
      })
      .parse(progress.body);
    assert.equal(data.skills.length, 4);
    assert.ok(data.skills.every((s) => s.baseline === 45 && s.latest === 70 && s.delta === 25));
    assert.deepEqual(data.assignments, { assigned: 3, submitted: 2, reviewed: 1 });
    const plans = await user.client.request(
      'GET',
      `/api/v1/enrollments/${user.enrollmentId}/learning-plans`,
    );
    const visible = z
      .array(z.object({ status: z.string(), revision: z.number(), items: z.array(z.unknown()) }))
      .parse(z.object({ items: z.array(z.unknown()) }).parse(plans.body).items);
    assert.equal(visible.length, 1);
    assert.equal(visible[0]?.status, 'published');
    assert.equal(visible[0]?.revision, 2);
    assert.equal(visible[0]?.items.length, 4);
    const notifications = await user.client.request('GET', '/api/v1/notifications');
    assert.ok(
      z.object({ items: z.array(z.unknown()) }).parse(notifications.body).items.length >= 3,
    );
  }
}
export async function contention(users: LoadUser[], future: number) {
  const keys = Array.from({ length: 20 }, () => randomUUID());
  const responses = await Promise.all(
    users.map((user, index) =>
      user.client.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: user.contentionEnrollmentId,
          availability_id: user.raceAvailabilityId,
          starts_at: new Date(future + 6 * 86400000).toISOString(),
        },
        { 'Idempotency-Key': keys[index] ?? assert.fail('Missing key') },
      ),
    ),
  );
  const winner = responses.findIndex((response) => response.status === 201);
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  const losers = responses.filter((response) => response.status !== 201);
  assert.equal(losers.length, 19);
  for (const loser of losers) {
    assert.equal(loser.status, 409);
    assert.equal(z.object({ code: z.string() }).parse(loser.body).code, 'SLOT_CONFLICT');
  }
  const key = keys[winner];
  assert.ok(key);
  const user = users[winner];
  assert.ok(user);
  const input = {
    enrollment_id: user.contentionEnrollmentId,
    availability_id: user.raceAvailabilityId,
    starts_at: new Date(future + 6 * 86400000).toISOString(),
  };
  assert.deepEqual(
    (await user.client.request('POST', '/api/v1/lessons', input, { 'Idempotency-Key': key })).body,
    responses[winner]?.body,
  );
  return {
    requests: 20,
    winners: 1,
    expected_slot_conflicts: 19,
    replay: 'same response, excluded from measured workload',
  };
}
export async function runPhase(users: LoadUser[], future: number, duration: number, rps: number) {
  const samples: Sample[] = [];
  let transportErrors = 0,
    peakInFlight = 0;
  const active = new Set<Promise<void>>();
  const planned = duration * rps;
  const begin = performance.now();
  for (let index = 0; index < planned; index++) {
    const due = begin + (index * 1000) / rps;
    if (due > performance.now()) await delay(due - performance.now());
    if (active.size >= MAX_IN_FLIGHT) await Promise.race(active);
    const user = users[Math.floor(index / 10) % users.length];
    if (!user) throw new Error('Missing load user');
    const mode = index % 10;
    const kind = mode < 7 ? 'read' : mode < 9 ? 'secondary' : 'mutation';
    let endpoint: string,
      path: string,
      method = 'GET',
      body: unknown;
    const headers: Record<string, string> = {};
    if (mode < 7) {
      const choice = index % 3;
      endpoint = choice === 0 ? 'progress' : choice === 1 ? 'learning-plans' : 'lessons';
      path =
        choice === 0
          ? `/api/v1/enrollments/${user.enrollmentId}/progress`
          : choice === 1
            ? `/api/v1/enrollments/${user.enrollmentId}/learning-plans`
            : `/api/v1/lessons?from=${new Date(future - 30 * 86400000).toISOString()}&to=${new Date(future).toISOString()}`;
    } else if (mode < 9) {
      endpoint = mode === 7 ? 'notifications' : 'profile';
      path = mode === 7 ? '/api/v1/notifications' : `/api/v1/students/${user.student.id}`;
    } else {
      endpoint = 'booking';
      path = '/api/v1/lessons';
      method = 'POST';
      body = {
        enrollment_id: user.enrollmentId,
        availability_id: user.availabilityId,
        starts_at: new Date(future + user.nextSlot++ * 3600000).toISOString(),
      };
      headers['Idempotency-Key'] = randomUUID();
    }
    const dispatched = performance.now();
    const task = (async () => {
      try {
        const response = await user.client.request(method, path, body, headers);
        const end = performance.now();
        samples.push({
          kind,
          endpoint,
          status: response.status,
          expected: method === 'GET' ? 200 : 201,
          ms: end - dispatched,
          arrival_ms: end - due,
          dispatch_delay_ms: dispatched - due,
        });
      } catch {
        transportErrors++;
      }
    })();
    active.add(task);
    peakInFlight = Math.max(peakInFlight, active.size);
    void task.finally(() => active.delete(task));
  }
  await Promise.all(active);
  const deadline = begin + duration * 1000;
  if (deadline > performance.now()) await delay(deadline - performance.now());
  return {
    samples,
    transportErrors,
    peakInFlight,
    planned,
    elapsed_seconds: (performance.now() - begin) / 1000,
  };
}
