import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { z } from 'zod';
import {
  lessonJournalFixture,
  bookJournalLesson,
  moveJournalClock,
} from '../helpers/lesson-journal-fixture';
import { objectBody, valueId, valueVersion } from '../helpers/test-app';
import {
  journalOutput,
  preparationOutput,
  agendaOutput,
  followUpOutput,
  journalSourcePage,
  journalRevisionsOutput,
} from '../../apps/api/src/modules/learning/journal/journal.contract';
import { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { NotesRepository } from '../../apps/api/src/modules/learning/infrastructure/notes.repository';
import type { AgendaInput } from '../../apps/api/src/modules/learning/journal/journal.contract';

type Fixture = Awaited<ReturnType<typeof lessonJournalFixture>>;
type Client = Fixture['s'];
const key = () => ({ 'Idempotency-Key': randomUUID() });
const path = (lessonId: string) => `/api/v1/lessons/${lessonId}`;
const preparation = (version = 0) => ({
  version,
  needs_help_with: 'I need help explaining why I chose the past tense.',
  desired_outcome: 'Explain my project independently.',
});
const agenda = (version = 0, preparationVersion: number | null = null) => ({
  version,
  preparation_version: preparationVersion,
  focus: 'Explain the past project and discuss the learner question.',
  sources: [],
});
const futureDeadline = (f: Fixture) =>
  new Date(f.ctx.clock.now().getTime() + 86400000).toISOString();

function status(response: { status: number; body: unknown }, expected = 200) {
  assert.equal(response.status, expected, JSON.stringify(response.body));
}
function problem(response: { status: number; body: unknown }, expected: number, code?: string) {
  status(response, expected);
  if (code) assert.equal(objectBody(response.body).code, code);
}
async function journal(f: Fixture, lessonId = f.futureLessonId, client: Client = f.s) {
  const response = await client.request('GET', `${path(lessonId)}/journal`);
  status(response);
  return journalOutput.parse(response.body);
}
async function savedPreparation(
  f: Fixture,
  input = preparation(),
  headers = key(),
  lessonId = f.futureLessonId,
) {
  const response = await f.s.request('PUT', `${path(lessonId)}/preparation`, input, headers);
  status(response);
  return preparationOutput.parse(response.body);
}
async function savedAgenda(
  f: Fixture,
  input: AgendaInput = agenda(),
  headers = key(),
  lessonId = f.futureLessonId,
  client: Client = f.m,
) {
  const response = await client.request('PUT', `${path(lessonId)}/agenda`, input, headers);
  status(response);
  return agendaOutput.parse(response.body);
}
async function createAction(
  f: Fixture,
  owner: 'student' | 'teacher' = 'student',
  lessonId = f.completedLessonId,
  task = 'Prepare the next project explanation',
  dueAt = futureDeadline(f),
  headers = key(),
) {
  const response = await f.m.request(
    'POST',
    `${path(lessonId)}/follow-up-actions`,
    { owner_role: owner, task, due_at: dueAt },
    headers,
  );
  status(response, 201);
  return followUpOutput.parse(response.body);
}
async function counts(f: Fixture, lessonId = f.futureLessonId) {
  return (
    await f.ctx.fixtures.query(
      `SELECT
    (SELECT count(*)::int FROM lesson_preparations WHERE lesson_id=$1) AS preparations,
    (SELECT count(*)::int FROM lesson_agendas WHERE lesson_id=$1) AS agendas,
    (SELECT count(*)::int FROM lesson_follow_up_actions WHERE lesson_id=$1) AS actions,
    (SELECT count(*)::int FROM audit_events WHERE entity_type='lesson' AND entity_id=$1) AS audit,
    (SELECT count(*)::int FROM idempotency_records WHERE request_scope LIKE $2) AS idempotency`,
      [lessonId, `%/lessons/${lessonId}/%`],
    )
  ).rows[0];
}
function gate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function waitForBlocked(f: Fixture, blockerPid: number) {
  const until = Date.now() + 3000;
  let blocked = 0;
  while (Date.now() < until) {
    const result = await f.ctx.fixtures.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',
      [blockerPid],
    );
    blocked = result.rows[0]?.n ?? 0;
    if (blocked > 0) return;
    await delay(10);
  }
  assert.ok(blocked > 0, 'The actual API transaction must be waiting for the held parent lock');
}

test('lesson journal API exists, returns an empty shared sheet and never creates data merely by reading', async () => {
  const f = await lessonJournalFixture();
  try {
    // This must fail as HTTP404 on the unimplemented baseline before any new-table query runs.
    const response = await f.s.request('GET', `${path(f.futureLessonId)}/journal`);
    status(response);
    const sheet = journalOutput.parse(response.body);
    assert.equal(sheet.lesson_id, f.futureLessonId);
    assert.equal(sheet.preparation, null);
    assert.equal(sheet.agenda, null);
    assert.equal(sheet.preparation_used, null);
    assert.equal(sheet.preparation_changed, false);
    assert.deepEqual(sheet.follow_up_actions, []);
    assert.equal(sheet.can_prepare, true);
    assert.equal(sheet.can_set_agenda, false);
    const before = await counts(f);
    assert.deepEqual(await journal(f), await journal(f));
    assert.deepEqual(await counts(f), before);
    assert.ok(!JSON.stringify(sheet).includes('agreed_price_vnd'));
    assert.ok(!JSON.stringify(sheet).includes('correct_index'));
    const note = await f.s.request('GET', `${path(f.completedLessonId)}/notes`);
    status(note);
    assert.ok(objectBody(note.body).summary);
  } finally {
    await f.ctx.close();
  }
});

test('agenda records exact preparation revisions and server source labels while the latest learner input can change', async () => {
  const f = await lessonJournalFixture();
  try {
    const first = await savedPreparation(f);
    const selected = [];
    for (const kind of ['criterion', 'error', 'assignment'] as const) {
      const response = await f.m.request(
        'GET',
        `${path(f.futureLessonId)}/agenda-sources?kind=${kind}&limit=20`,
      );
      status(response);
      const page = journalSourcePage.parse(response.body);
      const expectedId =
        kind === 'criterion' ? f.p.criterionId : kind === 'error' ? f.errorId : f.assignmentId;
      const found = page.items.find((item) => item.id === expectedId);
      assert.ok(found, `Expected authorized ${kind} source`);
      selected.push(found);
    }
    const firstAgenda = await savedAgenda(f, {
      ...agenda(0, first.version),
      sources: selected.map(({ kind, id, version }) => ({ kind, id, version })),
    });
    assert.deepEqual(
      [...firstAgenda.sources].sort((a, b) => a.kind.localeCompare(b.kind)),
      selected
        .map(({ kind, id, version, label, is_current }) => ({
          kind,
          id,
          version,
          label,
          is_current,
        }))
        .sort((a, b) => a.kind.localeCompare(b.kind)),
    );
    moveJournalClock(f, new Date(f.ctx.clock.now().getTime() + 1000));
    const latest = await savedPreparation(f, {
      ...preparation(1),
      needs_help_with: 'I also need to explain why the project failed.',
    });
    const changed = await journal(f);
    assert.equal(changed.preparation?.id, latest.id);
    assert.equal(changed.preparation_used?.id, first.id);
    assert.equal(changed.preparation_used?.needs_help_with, first.needs_help_with);
    assert.equal(changed.preparation_changed, true);
    problem(
      await f.m.request(
        'PUT',
        `${path(f.futureLessonId)}/agenda`,
        {
          ...agenda(firstAgenda.version, first.version),
          focus: 'Trying to use an outdated preparation',
        },
        key(),
      ),
      409,
      'STALE_PREPARATION',
    );
    assert.equal((await journal(f)).agenda?.version, 1);
    const finalAgenda = await savedAgenda(f, agenda(1, latest.version));
    assert.equal(finalAgenda.version, 2);
    assert.equal((await journal(f)).preparation_changed, false);
    const revisions = await f.s.request(
      'GET',
      `${path(f.futureLessonId)}/journal-revisions?kind=preparation&limit=1`,
    );
    status(revisions);
    const page = journalRevisionsOutput.parse(revisions.body);
    assert.equal(page.items[0]?.version, 2);
    assert.ok(page.next_cursor);
    const older = await f.s.request(
      'GET',
      `${path(f.futureLessonId)}/journal-revisions?kind=preparation&limit=1&cursor=${encodeURIComponent(page.next_cursor)}`,
    );
    status(older);
    assert.equal(journalRevisionsOutput.parse(older.body).items[0]?.version, 1);
    await assert.rejects(
      f.ctx.fixtures.query('UPDATE lesson_preparations SET needs_help_with=$2 WHERE id=$1', [
        first.id,
        'Overwrite an earlier concern',
      ]),
    );
    await assert.rejects(
      f.ctx.fixtures.query('DELETE FROM lesson_preparations WHERE id=$1', [latest.id]),
    );
    await assert.rejects(
      f.ctx.fixtures.query('UPDATE lesson_agendas SET focus=$2 WHERE id=$1', [
        firstAgenda.id,
        'Overwrite the teacher decision',
      ]),
    );
    await assert.rejects(
      f.ctx.fixtures.query('DELETE FROM lesson_agendas WHERE id=$1', [finalAgenda.id]),
    );
    await assert.rejects(
      f.ctx.fixtures.query(
        'INSERT INTO lesson_agendas(id,lesson_id,version,preparation_version,focus,created_at) VALUES($1,$2,3,999,$3,$4)',
        [randomUUID(), f.futureLessonId, 'Missing preparation revision', f.ctx.clock.now()],
      ),
    );
    const events = await f.ctx.fixtures.query<{ safe_metadata: unknown }>(
      "SELECT safe_metadata FROM audit_events WHERE entity_type='lesson' AND entity_id=$1",
      [f.futureLessonId],
    );
    const metadata = JSON.stringify(events.rows);
    assert.ok(!metadata.includes(first.needs_help_with));
    assert.ok(!metadata.includes(latest.needs_help_with));
    assert.ok(!metadata.includes(firstAgenda.focus));
  } finally {
    await f.ctx.close();
  }
});

test('journal rights distinguish actual lesson teacher, mentor-only, student owner and read-only admin', async () => {
  const f = await lessonJournalFixture();
  try {
    status(await f.a.request('GET', `${path(f.futureLessonId)}/journal`));
    problem(await f.b.request('GET', `${path(f.futureLessonId)}/journal`), 404);
    problem(await f.o.request('GET', `${path(f.futureLessonId)}/journal`), 404);
    problem(await f.outsider.request('GET', `${path(f.futureLessonId)}/journal`), 404);
    problem(await f.m.request('GET', `${path(f.substituteLessonId)}/journal`), 404, 'NOT_FOUND');
    const substitute = await journal(f, f.substituteLessonId, f.o);
    assert.equal(substitute.can_set_agenda, true);
    assert.equal(substitute.can_link_learning_sources, false);
    assert.equal((await journal(f, f.futureLessonId, f.m)).can_link_learning_sources, true);
    const writes: [Client, string, string, unknown][] = [
      [f.a, 'PUT', `${path(f.futureLessonId)}/preparation`, preparation()],
      [f.m, 'PUT', `${path(f.futureLessonId)}/preparation`, preparation()],
      [f.a, 'PUT', `${path(f.futureLessonId)}/agenda`, agenda()],
      [f.s, 'PUT', `${path(f.futureLessonId)}/agenda`, agenda()],
      [
        f.a,
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions`,
        { owner_role: 'student', task: 'Read the recap', due_at: futureDeadline(f) },
      ],
      [
        f.s,
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions`,
        { owner_role: 'student', task: 'Read the recap', due_at: futureDeadline(f) },
      ],
    ];
    for (const [client, method, url, body] of writes)
      problem(await client.request(method, url, body, key()), 403);
    problem(
      await f.b.request('PUT', `${path(f.futureLessonId)}/preparation`, preparation(), key()),
      404,
    );
    problem(await f.o.request('PUT', `${path(f.futureLessonId)}/agenda`, agenda(), key()), 404);
    problem(
      await f.o.request('GET', `${path(f.substituteLessonId)}/agenda-sources?kind=criterion`),
      404,
    );
    problem(
      await f.o.request('GET', `${path(f.substituteLessonId)}/agenda-sources?kind=error`),
      404,
    );
    problem(
      await f.a.request('GET', `${path(f.futureLessonId)}/agenda-sources?kind=assignment`),
      403,
    );
    const own = await f.o.request(
      'GET',
      `${path(f.substituteLessonId)}/agenda-sources?kind=assignment`,
    );
    status(own);
    assert.deepEqual(
      journalSourcePage.parse(own.body).items.map((item) => item.id),
      [f.substituteAssignmentId],
    );
    const substituteInput: AgendaInput = {
      ...agenda(),
      sources: [
        {
          kind: 'assignment',
          id: f.substituteAssignmentId,
          version: f.substituteAssignmentVersion,
        },
      ],
    };
    const substituteKey = key();
    await savedAgenda(f, substituteInput, substituteKey, f.substituteLessonId, f.o);
    problem(
      await f.o.request(
        'PUT',
        `${path(f.substituteLessonId)}/agenda`,
        {
          ...agenda(1),
          sources: [{ kind: 'assignment', id: f.assignmentId, version: f.assignmentVersion }],
        },
        key(),
      ),
      409,
      'STALE_LEARNING_SOURCE',
    );
    assert.equal((await journal(f, f.substituteLessonId, f.o)).agenda?.version, 1);
    await f.ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
      f.other.id,
    ]);
    problem(
      await f.o.request(
        'PUT',
        `${path(f.substituteLessonId)}/agenda`,
        substituteInput,
        substituteKey,
      ),
      403,
    );
    problem(await f.o.request('GET', `${path(f.substituteLessonId)}/journal`), 404);
  } finally {
    await f.ctx.close();
  }
});

test('preparation CAS and idempotency preserve one revision per intent under concurrent requests', async () => {
  const f = await lessonJournalFixture();
  try {
    const headers = key(),
      input = preparation();
    const responses = await Promise.all(
      [1, 2].map(() => f.s.request('PUT', `${path(f.futureLessonId)}/preparation`, input, headers)),
    );
    responses.forEach((response) => status(response));
    assert.deepEqual(responses[0]?.body, responses[1]?.body);
    problem(
      await f.s.request(
        'PUT',
        `${path(f.futureLessonId)}/preparation`,
        { ...input, desired_outcome: 'A different request' },
        headers,
      ),
      409,
      'IDEMPOTENCY_MISMATCH',
    );
    problem(
      await f.s.request(
        'PUT',
        `${path(f.futureLessonId)}/preparation`,
        { ...input, desired_outcome: 'Stale first write' },
        key(),
      ),
      409,
      'VERSION_CONFLICT',
    );
    const updates = await Promise.all(
      ['First edit', 'Second edit'].map((needs_help_with) =>
        f.s.request(
          'PUT',
          `${path(f.futureLessonId)}/preparation`,
          { ...preparation(1), needs_help_with },
          key(),
        ),
      ),
    );
    assert.deepEqual(updates.map((response) => response.status).sort(), [200, 409]);
    assert.equal((await journal(f)).preparation?.version, 2);
    const rows = await f.ctx.fixtures.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM lesson_preparations WHERE lesson_id=$1',
      [f.futureLessonId],
    );
    assert.equal(rows.rows[0]?.n, 2);
    const meetingHost = f.ctx.config.env.MEETING_HOSTS.split(',')
      .map((value) => value.trim())
      .find(Boolean);
    assert.ok(meetingHost);
    status(
      await f.m.request('PATCH', `${path(f.futureLessonId)}/meeting-link`, {
        version: f.futureLesson.version,
        meeting_url: `https://${meetingHost}/journal-fixture-room`,
      }),
    );
    assert.equal(
      (
        await savedPreparation(f, {
          ...preparation(2),
          desired_outcome: 'Continue preparing after the room link changes',
        })
      ).version,
      3,
      'A harmless lesson version change must not invalidate preparation CAS',
    );
  } finally {
    await f.ctx.close();
  }
});

test('new preparation and agenda freeze at exact lesson start but an authorized successful replay stays a no-op', async () => {
  const f = await lessonJournalFixture();
  try {
    const input = preparation(),
      headers = key();
    const original = await savedPreparation(f, input, headers);
    const agendaInput = agenda(0, 1),
      agendaHeaders = key();
    const originalAgenda = await savedAgenda(f, agendaInput, agendaHeaders);
    moveJournalClock(f, f.futureLesson.startsAt);
    f.s = await f.ctx.client(f.student);
    f.m = await f.ctx.client(f.mentor);
    problem(
      await f.s.request('PUT', `${path(f.futureLessonId)}/preparation`, preparation(1), key()),
      409,
      'JOURNAL_CLOSED',
    );
    problem(
      await f.m.request('PUT', `${path(f.futureLessonId)}/agenda`, agenda(1, 1), key()),
      409,
      'JOURNAL_CLOSED',
    );
    const replay = await f.s.request(
      'PUT',
      `${path(f.futureLessonId)}/preparation`,
      input,
      headers,
    );
    status(replay);
    assert.deepEqual(replay.body, original);
    const replayAgenda = await f.m.request(
      'PUT',
      `${path(f.futureLessonId)}/agenda`,
      agendaInput,
      agendaHeaders,
    );
    status(replayAgenda);
    assert.deepEqual(replayAgenda.body, originalAgenda);
    const sheet = await journal(f);
    assert.equal(sheet.can_prepare, false);
    assert.equal(sheet.can_set_agenda, false);
    assert.equal(sheet.preparation?.version, 1);
    assert.equal(sheet.agenda?.version, 1);
  } finally {
    await f.ctx.close();
  }
});

test('cutoff is evaluated after waiting for the enrollment lock, not before it', async () => {
  const f = await lessonJournalFixture();
  const blocker = await f.ctx.fixtures.connect();
  let pending: ReturnType<Client['request']> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [f.enrollmentId]);
    const pid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid()::int AS pid'))
      .rows[0]?.pid;
    assert.ok(pid);
    pending = f.s.request('PUT', `${path(f.futureLessonId)}/preparation`, preparation(), key());
    await waitForBlocked(f, pid);
    moveJournalClock(f, f.futureLesson.startsAt);
    await blocker.query('COMMIT');
    problem(await pending, 409, 'JOURNAL_CLOSED');
    assert.equal((await counts(f))?.preparations, 0);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await Promise.allSettled(pending ? [pending] : []);
    await f.ctx.close();
  }
});

test('candidate and revision cursors are bounded, literal-search scoped and cannot retain mentor-tier access', async () => {
  const f = await lessonJournalFixture();
  try {
    const ids: string[] = [];
    for (let index = 0; index < 21; index++) {
      const created = await f.m.request('POST', '/api/v1/assignments', {
        enrollment_id: f.enrollmentId,
        title: `Discuss %_ literal item ${index}`,
        instructions: 'A discussion task',
        due_at: futureDeadline(f),
      });
      status(created, 201);
      ids.push(valueId(created.body));
    }
    status(
      await f.m.request('POST', '/api/v1/assignments', {
        enrollment_id: f.enrollmentId,
        title: 'Discuss XY ordinary item',
        instructions: 'Does not contain literal wildcard characters',
        due_at: futureDeadline(f),
      }),
      201,
    );
    const q = encodeURIComponent('%_');
    const endpoint = `${path(f.futureLessonId)}/agenda-sources?kind=assignment&q=${q}`;
    const first = await f.m.request('GET', endpoint);
    status(first);
    const page = journalSourcePage.parse(first.body);
    assert.equal(page.items.length, 20);
    assert.ok(page.next_cursor);
    assert.ok(page.items.every((item) => item.label.includes('%_')));
    const second = await f.m.request(
      'GET',
      `${endpoint}&cursor=${encodeURIComponent(page.next_cursor)}`,
    );
    status(second);
    const rest = journalSourcePage.parse(second.body);
    assert.equal(rest.items.length, 1);
    assert.equal(rest.next_cursor, null);
    assert.deepEqual([...page.items, ...rest.items].map((item) => item.id).sort(), [...ids].sort());
    problem(
      await f.m.request(
        'GET',
        `${path(f.futureLessonId)}/agenda-sources?kind=assignment&q=ordinary&cursor=${encodeURIComponent(page.next_cursor)}`,
      ),
      422,
      'INVALID_CURSOR',
    );
    problem(
      await f.m.request('GET', `${path(f.futureLessonId)}/agenda-sources?kind=assignment&limit=21`),
      422,
    );
    await savedPreparation(f);
    moveJournalClock(f, new Date(f.ctx.clock.now().getTime() + 1));
    await savedPreparation(f, {
      ...preparation(1),
      desired_outcome: 'A later preparation revision',
    });
    const revisions = await f.s.request(
      'GET',
      `${path(f.futureLessonId)}/journal-revisions?kind=preparation&limit=1`,
    );
    status(revisions);
    const history = journalRevisionsOutput.parse(revisions.body);
    assert.ok(history.next_cursor);
    problem(
      await f.s.request(
        'GET',
        `${path(f.futureLessonId)}/journal-revisions?kind=agenda&cursor=${encodeURIComponent(history.next_cursor)}`,
      ),
      422,
      'INVALID_CURSOR',
    );
    problem(
      await f.m.request(
        'GET',
        `${path(f.futureLessonId)}/journal-revisions?kind=preparation&cursor=${encodeURIComponent(history.next_cursor)}`,
      ),
      422,
      'INVALID_CURSOR',
    );
    await f.ctx.fixtures.query('UPDATE enrollments SET mentor_id=$2 WHERE id=$1', [
      f.enrollmentId,
      f.other.id,
    ]);
    assert.equal((await journal(f, f.futureLessonId, f.m)).can_link_learning_sources, false);
    problem(
      await f.m.request('GET', `${endpoint}&cursor=${encodeURIComponent(page.next_cursor)}`),
      422,
      'INVALID_CURSOR',
    );
    problem(
      await f.m.request('GET', `${path(f.futureLessonId)}/agenda-sources?kind=criterion`),
      404,
    );
  } finally {
    await f.ctx.close();
  }
});

test('agenda source validation waits for a real note correction and rejects stale, draft, foreign and client-labelled references', async () => {
  const f = await lessonJournalFixture();
  const repo = f.ctx.app.get(NotesRepository);
  const original = repo.put.bind(repo);
  const entered = gate(),
    release = gate();
  let correction: ReturnType<Client['request']> | undefined;
  let blockedAgenda: ReturnType<Client['request']> | undefined;
  try {
    const initial = await savedAgenda(f, {
      ...agenda(),
      sources: [{ kind: 'error', id: f.errorId, version: f.errorVersion }],
    });
    let blockerPid = 0;
    repo.put = async (...args) => {
      const result = await original(...args);
      blockerPid =
        (await args[0].query<{ pid: number }>('SELECT pg_backend_pid()::int AS pid')).rows[0]
          ?.pid ?? 0;
      entered.release();
      await release.promise;
      return result;
    };
    correction = f.m.request('PUT', `${path(f.completedLessonId)}/notes`, {
      version: f.noteVersion,
      summary: 'Corrected source note after checking the lesson evidence',
      strengths: 'Clear examples',
      improvements: 'Use the completed past form',
    });
    await Promise.race([
      entered.promise,
      correction.then((response) => {
        throw new Error(`Correction did not enter the held write: ${response.status}`);
      }),
    ]);
    assert.ok(blockerPid);
    blockedAgenda = f.m.request(
      'PUT',
      `${path(f.futureLessonId)}/agenda`,
      {
        ...agenda(1),
        sources: [{ kind: 'error', id: f.errorId, version: f.errorVersion }],
      },
      key(),
    );
    await waitForBlocked(f, blockerPid);
    release.release();
    status(await correction);
    problem(await blockedAgenda, 409, 'STALE_LEARNING_SOURCE');
    const current = await journal(f);
    assert.equal(current.agenda?.version, 1);
    assert.deepEqual(
      current.agenda?.sources,
      initial.sources.map((source) => ({ ...source, is_current: false })),
      'Historical labels and versions remain intact while the source validity changes',
    );
    repo.put = original;
    const foreignAssignment = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentB,
      title: 'Another learner task',
      instructions: 'Private to another enrollment',
      due_at: futureDeadline(f),
    });
    status(foreignAssignment, 201);
    for (const source of [
      { kind: 'criterion', id: f.p.criterionId, version: f.planVersion + 1 },
      { kind: 'criterion', id: f.pb.criterionId, version: f.planVersion },
      {
        kind: 'assignment',
        id: valueId(foreignAssignment.body),
        version: valueVersion(foreignAssignment.body),
      },
    ])
      problem(
        await f.m.request(
          'PUT',
          `${path(f.futureLessonId)}/agenda`,
          { ...agenda(1), sources: [source] },
          key(),
        ),
        409,
        'STALE_LEARNING_SOURCE',
      );
    problem(
      await f.m.request(
        'PUT',
        `${path(f.futureLessonId)}/agenda`,
        {
          ...agenda(1),
          sources: [
            {
              kind: 'error',
              id: f.errorId,
              version: f.errorVersion,
              label: 'Client must not forge the shared label',
            },
          ],
        },
        key(),
      ),
      422,
    );
    const draft = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans`,
      {
        base_plan_id: f.p.id,
        base_version: f.planVersion,
        goal: 'The next draft goal',
        items: [{ skill: 'speaking', objective: 'A new draft stage' }],
      },
    );
    status(draft, 201);
    const configured = await f.m.request(
      'PUT',
      `/api/v1/learning-plans/${valueId(draft.body)}/criteria`,
      {
        version: valueVersion(draft.body),
        criteria: [{ competency_code: f.code, skill: 'speaking', label: 'A draft-only criterion' }],
      },
    );
    status(configured);
    const draftCriterion = z
      .object({ criteria: z.array(z.object({ id: z.uuid() })) })
      .parse(configured.body).criteria[0];
    assert.ok(draftCriterion);
    problem(
      await f.m.request(
        'PUT',
        `${path(f.futureLessonId)}/agenda`,
        {
          ...agenda(1),
          sources: [
            { kind: 'criterion', id: draftCriterion.id, version: valueVersion(configured.body) },
          ],
        },
        key(),
      ),
      409,
      'STALE_LEARNING_SOURCE',
    );
    status(
      await f.m.request(
        'POST',
        `/api/v1/learning-plans/${valueId(draft.body)}/publications`,
        { version: valueVersion(configured.body) },
        key(),
      ),
    );
    problem(
      await f.m.request(
        'PUT',
        `${path(f.futureLessonId)}/agenda`,
        {
          ...agenda(1),
          sources: [{ kind: 'criterion', id: f.p.criterionId, version: f.planVersion }],
        },
        key(),
      ),
      409,
      'STALE_LEARNING_SOURCE',
    );
  } finally {
    release.release();
    repo.put = original;
    await Promise.allSettled([
      ...(correction ? [correction] : []),
      ...(blockedAgenda ? [blockedAgenda] : []),
    ]);
    await f.ctx.close();
  }
});

test('follow-up ownership, late completion and terminal closure do not grade homework or change credits', async () => {
  const f = await lessonJournalFixture();
  try {
    const beforeLedger = await f.s.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/credit-ledger`,
    );
    status(beforeLedger);
    const beforeAssignments = await f.s.request(
      'GET',
      `/api/v1/assignments?enrollment_id=${f.enrollmentId}&limit=20`,
    );
    status(beforeAssignments);
    problem(
      await f.m.request(
        'POST',
        `${path(f.futureLessonId)}/follow-up-actions`,
        { owner_role: 'student', task: 'Too early', due_at: futureDeadline(f) },
        key(),
      ),
      409,
      'INVALID_STATE',
    );
    problem(
      await f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions`,
        {
          owner_role: 'student',
          task: 'Invalid deadline',
          due_at: f.ctx.clock.now().toISOString(),
        },
        key(),
      ),
      422,
      'INVALID_DEADLINE',
    );
    const action = await createAction(
      f,
      'student',
      f.completedLessonId,
      'Prepare an outline for the next session',
      new Date(f.ctx.clock.now().getTime() + 1000).toISOString(),
    );
    assert.equal(action.assignee_id, f.student.id);
    assert.equal(action.can_complete, false);
    assert.equal(action.can_cancel, true);
    const studentAction = (await journal(f, f.completedLessonId)).follow_up_actions.find(
      (row) => row.id === action.id,
    );
    assert.equal(studentAction?.can_complete, true);
    assert.equal(studentAction?.can_cancel, false);
    problem(
      await f.a.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${action.id}/completions`,
        { version: 1, result_text: 'Admin cannot complete for the learner' },
        key(),
      ),
      403,
    );
    problem(
      await f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${action.id}/completions`,
        { version: 1, result_text: 'Teacher cannot complete for the learner' },
        key(),
      ),
      404,
    );
    problem(
      await f.s.request(
        'POST',
        `${path(f.futureLessonId)}/follow-up-actions/${action.id}/completions`,
        { version: 1, result_text: 'Foreign lesson action' },
        key(),
      ),
      404,
    );
    moveJournalClock(f, new Date(f.ctx.clock.now().getTime() + 2000));
    assert.equal(
      (await journal(f, f.completedLessonId)).follow_up_actions.find((row) => row.id === action.id)
        ?.overdue,
      true,
    );
    const completeInput = { version: 1, result_text: 'I prepared an outline and two questions.' },
      headers = key();
    const completed = await f.s.request(
      'POST',
      `${path(f.completedLessonId)}/follow-up-actions/${action.id}/completions`,
      completeInput,
      headers,
    );
    status(completed);
    const closed = followUpOutput.parse(completed.body);
    assert.equal(closed.status, 'completed');
    assert.equal(closed.version, 2);
    assert.equal(closed.overdue, false);
    assert.ok(closed.closed_at);
    await assert.rejects(
      f.ctx.fixtures.query(
        "UPDATE lesson_follow_up_actions SET status='open',result_text=NULL,closed_at=NULL,version=version+1 WHERE id=$1",
        [action.id],
      ),
    );
    await assert.rejects(
      f.ctx.fixtures.query('DELETE FROM lesson_follow_up_actions WHERE id=$1', [action.id]),
    );
    const replay = await f.s.request(
      'POST',
      `${path(f.completedLessonId)}/follow-up-actions/${action.id}/completions`,
      completeInput,
      headers,
    );
    status(replay);
    assert.deepEqual(replay.body, completed.body);
    problem(
      await f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${action.id}/cancellations`,
        { version: closed.version, reason: 'Cannot reopen or cancel completed work' },
        key(),
      ),
      409,
      'INVALID_STATE',
    );
    const teacherAction = await createAction(f, 'teacher');
    assert.equal(teacherAction.assignee_id, f.mentor.id);
    problem(
      await f.s.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${teacherAction.id}/completions`,
        { version: 1, result_text: 'Not my assigned role' },
        key(),
      ),
      404,
    );
    const cancelled = await f.m.request(
      'POST',
      `${path(f.completedLessonId)}/follow-up-actions/${teacherAction.id}/cancellations`,
      { version: 1, reason: 'Replaced by an agreed discussion in the next lesson' },
      key(),
    );
    status(cancelled);
    assert.equal(followUpOutput.parse(cancelled.body).status, 'cancelled');
    const afterLedger = await f.s.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/credit-ledger`,
    );
    status(afterLedger);
    assert.deepEqual(objectBody(afterLedger.body).totals, objectBody(beforeLedger.body).totals);
    const afterAssignments = await f.s.request(
      'GET',
      `/api/v1/assignments?enrollment_id=${f.enrollmentId}&limit=20`,
    );
    status(afterAssignments);
    assert.deepEqual(afterAssignments.body, beforeAssignments.body);
    const goal = await f.s.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-workspace`,
    );
    status(goal);
    assert.ok(
      z
        .object({ criteria: z.array(z.object({ achieved: z.boolean() })) })
        .parse(goal.body)
        .criteria.every((row) => !row.achieved),
    );
  } finally {
    await f.ctx.close();
  }
});

test('follow-up actions are available after attended completion but never after no-show', async () => {
  const f = await lessonJournalFixture();
  try {
    const now = f.ctx.clock.now();
    moveJournalClock(f, new Date(now.getTime() - 48 * 3600000));
    const missed = await bookJournalLesson(
      f,
      f.mentor.id,
      f.m,
      new Date(now.getTime() - 42 * 3600000),
    );
    moveJournalClock(f, now);
    const noShow = await f.m.request(
      'POST',
      `${path(missed.id)}/completions`,
      { version: missed.version, attendance: 'no_show', summary: 'Learner did not attend' },
      key(),
    );
    status(noShow);
    const sheet = await journal(f, missed.id, f.m);
    assert.equal(sheet.can_create_follow_up, false);
    problem(
      await f.m.request(
        'POST',
        `${path(missed.id)}/follow-up-actions`,
        {
          owner_role: 'student',
          task: 'No attended lesson to follow up',
          due_at: futureDeadline(f),
        },
        key(),
      ),
      409,
      'INVALID_STATE',
    );
    assert.equal((await journal(f, f.completedLessonId, f.m)).can_create_follow_up, true);
  } finally {
    await f.ctx.close();
  }
});

test('the tenth-ever follow-up slot is claimed once under concurrency and cancellation does not free a slot', async () => {
  const f = await lessonJournalFixture();
  try {
    const existing = [];
    for (let index = 0; index < 9; index++)
      existing.push(
        await createAction(f, 'student', f.completedLessonId, `Follow-up item ${index + 1}`),
      );
    const first = existing[0];
    assert.ok(first);
    status(
      await f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${first.id}/cancellations`,
        { version: 1, reason: 'Preserve cancelled history' },
        key(),
      ),
    );
    const inputs = ['Tenth candidate A', 'Tenth candidate B'].map((task) => ({
      owner_role: 'teacher',
      task,
      due_at: futureDeadline(f),
    }));
    const headers = [key(), key()];
    const results = await Promise.all(
      inputs.map((input, index) =>
        f.m.request(
          'POST',
          `${path(f.completedLessonId)}/follow-up-actions`,
          input,
          headers[index],
        ),
      ),
    );
    assert.deepEqual(results.map((response) => response.status).sort(), [201, 409]);
    const winner = results.findIndex((response) => response.status === 201);
    const won = results[winner],
      wonInput = inputs[winner],
      wonHeaders = headers[winner];
    assert.ok(won && wonInput && wonHeaders);
    const loser = results.find((response) => response.status === 409);
    assert.ok(loser);
    problem(loser, 409, 'FOLLOW_UP_LIMIT_REACHED');
    const replay = await f.m.request(
      'POST',
      `${path(f.completedLessonId)}/follow-up-actions`,
      wonInput,
      wonHeaders,
    );
    status(replay, 201);
    assert.deepEqual(replay.body, won.body);
    problem(
      await f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions`,
        { owner_role: 'teacher', task: 'Eleventh item', due_at: futureDeadline(f) },
        key(),
      ),
      409,
      'FOLLOW_UP_LIMIT_REACHED',
    );
    const sheet = await journal(f, f.completedLessonId, f.m);
    assert.deepEqual(
      sheet.follow_up_actions.map((row) => row.sequence_no),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    );
    assert.equal(sheet.can_create_follow_up, false);
    await assert.rejects(
      f.ctx.fixtures.query(
        'INSERT INTO lesson_follow_up_actions(id,lesson_id,sequence_no,owner_role,task,due_at,created_at) VALUES($1,$2,11,$3,$4,$5,$6)',
        [
          randomUUID(),
          f.completedLessonId,
          'teacher',
          'Bypass the slot cap',
          futureDeadline(f),
          f.ctx.clock.now(),
        ],
      ),
    );
  } finally {
    await f.ctx.close();
  }
});

test('assignee completion and teacher cancellation share one terminal version under race', async () => {
  const f = await lessonJournalFixture();
  try {
    const action = await createAction(f);
    const results = await Promise.all([
      f.s.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${action.id}/completions`,
        { version: 1, result_text: 'Completed my preparation' },
        key(),
      ),
      f.m.request(
        'POST',
        `${path(f.completedLessonId)}/follow-up-actions/${action.id}/cancellations`,
        { version: 1, reason: 'Teacher changed the next task' },
        key(),
      ),
    ]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
    const final = (await journal(f, f.completedLessonId)).follow_up_actions.find(
      (row) => row.id === action.id,
    );
    assert.ok(final);
    assert.equal(final.version, 2);
    assert.ok(final.closed_at);
    assert.ok(final.status === 'completed' || final.status === 'cancelled');
    assert.equal(final.status === 'completed', final.result_text !== null);
    assert.equal(final.status === 'cancelled', final.cancellation_reason !== null);
  } finally {
    await f.ctx.close();
  }
});

test('a real lesson cancellation commits before the waiting preparation and closes its write window', async () => {
  const f = await lessonJournalFixture();
  const repo = f.ctx.app.get(LessonRepository);
  const original = repo.cancel.bind(repo);
  const entered = gate(),
    release = gate();
  let cancellation: ReturnType<Client['request']> | undefined;
  let pendingPreparation: ReturnType<Client['request']> | undefined;
  try {
    let blockerPid = 0;
    repo.cancel = async (...args) => {
      const result = await original(...args);
      blockerPid =
        (await args[0].query<{ pid: number }>('SELECT pg_backend_pid()::int AS pid')).rows[0]
          ?.pid ?? 0;
      entered.release();
      await release.promise;
      return result;
    };
    cancellation = f.m.request(
      'POST',
      `${path(f.futureLessonId)}/cancellations`,
      {
        version: f.futureLesson.version,
        reason: 'Center cancelled the scheduled lesson',
        accept_late_charge: false,
      },
      key(),
    );
    await Promise.race([
      entered.promise,
      cancellation.then((response) => {
        throw new Error(`Cancellation never entered the held write: ${response.status}`);
      }),
    ]);
    assert.ok(blockerPid);
    pendingPreparation = f.s.request(
      'PUT',
      `${path(f.futureLessonId)}/preparation`,
      preparation(),
      key(),
    );
    await waitForBlocked(f, blockerPid);
    release.release();
    status(await cancellation);
    problem(await pendingPreparation, 409, 'JOURNAL_CLOSED');
    const sheet = await journal(f);
    assert.equal(sheet.preparation, null);
    assert.equal(sheet.can_prepare, false);
    assert.equal(sheet.can_set_agenda, false);
  } finally {
    release.release();
    repo.cancel = original;
    await Promise.allSettled([
      ...(cancellation ? [cancellation] : []),
      ...(pendingPreparation ? [pendingPreparation] : []),
    ]);
    await f.ctx.close();
  }
});

test('an actual audit insert failure rolls back the preparation and its idempotency claim together', async () => {
  const f = await lessonJournalFixture();
  // Names and UUID are generated by the test, never taken from a request or user-supplied SQL.
  const suffix = randomUUID().replaceAll('-', '');
  const functionName = `journal_test_audit_${suffix}`,
    triggerName = `journal_test_audit_${suffix}`;
  let installed = false;
  try {
    await f.ctx.fixtures
      .query(`CREATE FUNCTION ${functionName}() RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN IF NEW.entity_type='lesson' AND NEW.entity_id='${f.futureLessonId}'::uuid THEN
        RAISE EXCEPTION 'Injected journal audit insert failure';
      END IF; RETURN NEW; END; $$`);
    await f.ctx.fixtures.query(
      `CREATE TRIGGER ${triggerName} BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
    );
    installed = true;
    const before = await counts(f);
    const input = preparation(),
      headers = key();
    problem(await f.s.request('PUT', `${path(f.futureLessonId)}/preparation`, input, headers), 500);
    assert.deepEqual(
      await counts(f),
      before,
      'No child, audit or idempotency record may remain from the failed transaction',
    );
    const claim = await f.ctx.fixtures.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM idempotency_records WHERE actor_id=$1 AND key=$2',
      [f.student.id, headers['Idempotency-Key']],
    );
    assert.equal(claim.rows[0]?.n, 0);
    await f.ctx.fixtures.query(`DROP TRIGGER ${triggerName} ON audit_events`);
    installed = false;
    const retried = await f.s.request(
      'PUT',
      `${path(f.futureLessonId)}/preparation`,
      input,
      headers,
    );
    status(retried);
    assert.equal(preparationOutput.parse(retried.body).version, 1);
    assert.equal((await journal(f)).preparation?.id, valueId(retried.body));
  } finally {
    try {
      if (installed)
        await f.ctx.fixtures.query(`DROP TRIGGER IF EXISTS ${triggerName} ON audit_events`);
      await f.ctx.fixtures.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    } finally {
      await f.ctx.close();
    }
  }
});

test('source lock cutoff rejects an agenda when lesson start arrives while waiting for unchanged evidence', async () => {
  const f = await lessonJournalFixture();
  const blocker = await f.ctx.fixtures.connect();
  let pending: ReturnType<Client['request']> | undefined;
  try {
    const before = await counts(f);
    await blocker.query('BEGIN');
    await blocker.query('SELECT lesson_id FROM lesson_notes WHERE lesson_id=$1 FOR UPDATE', [
      f.completedLessonId,
    ]);
    const pid = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid()::int AS pid'))
      .rows[0]?.pid;
    assert.ok(pid);
    const headers = key();
    pending = f.m.request(
      'PUT',
      `${path(f.futureLessonId)}/agenda`,
      {
        ...agenda(),
        sources: [{ kind: 'error', id: f.errorId, version: f.errorVersion }],
      },
      headers,
    );
    await waitForBlocked(f, pid);
    moveJournalClock(f, f.futureLesson.startsAt);
    // No evidence changed: only the lesson write window closed while resolving the source.
    await blocker.query('COMMIT');
    problem(await pending, 409, 'JOURNAL_CLOSED');
    assert.deepEqual(await counts(f), before);
    const claim = await f.ctx.fixtures.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM idempotency_records WHERE actor_id=$1 AND key=$2',
      [f.mentor.id, headers['Idempotency-Key']],
    );
    assert.equal(claim.rows[0]?.n, 0);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await Promise.allSettled(pending ? [pending] : []);
    await f.ctx.close();
  }
});
