import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { DemoFailure, redact } from './config';
import { command } from './commands';
import { prepareRun, startRun } from './runtime';
import type { Manifest } from './manifest';
import { runDirectory } from './manifest';

type Suite = {
  title: string;
  suites: Suite[];
  specs: {
    id: string;
    title: string;
    file: string;
    tests: { projectName: string; expectedStatus: string; results: { status: string }[] }[];
  }[];
};
const suiteSchema: z.ZodType<Suite> = z.lazy(() =>
  z.object({
    title: z.string(),
    suites: z.array(suiteSchema).default([]),
    specs: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          file: z.string(),
          tests: z.array(
            z.object({
              projectName: z.string(),
              expectedStatus: z.string(),
              results: z.array(z.object({ status: z.string() })),
            }),
          ),
        }),
      )
      .default([]),
  }),
);
const reportSchema = z.object({
  suites: z.array(suiteSchema),
  errors: z.array(z.unknown()).default([]),
});
export function browserEvidence(value: unknown) {
  const report = reportSchema.parse(value),
    cases: { id: string; title: string; file: string; expected: string; statuses: string[] }[] = [];
  function visit(suite: Suite, parents: string[]) {
    const titles = [...parents, suite.title].filter(Boolean);
    for (const spec of suite.specs)
      for (const test of spec.tests)
        cases.push({
          id: spec.id + ':' + test.projectName,
          title: [...titles, spec.title].join(' › '),
          file: spec.file,
          expected: test.expectedStatus,
          statuses: test.results.map((row) => row.status),
        });
    for (const child of suite.suites) visit(child, titles);
  }
  for (const suite of report.suites) visit(suite, []);
  return { cases, errors: report.errors.length };
}
export function browserFileFilter(file: string) {
  if (!/^[a-z0-9-]+\.spec\.ts$/.test(file)) throw new DemoFailure('Invalid browser spec name.');
  // Playwright CLI arguments are regular expressions against absolute paths.
  // An unanchored journey.spec.ts also selects personalized-journey.spec.ts.
  return '(?:^|[/\\\\])' + file.replaceAll('.', '\\.') + '$';
}
async function sanitizeArtifacts(directory: string, env: NodeJS.ProcessEnv) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isSymbolicLink()) throw new DemoFailure('Unexpected symlink in test output.');
    if (entry.isDirectory()) await sanitizeArtifacts(path, env);
    else if (/\.(json|log|md|txt)$/.test(entry.name)) {
      const source = await readFile(path, 'utf8');
      const updated = redact(source, env);
      if (updated !== source) await writeFile(path, updated, { mode: 0o600 });
    }
  }
}
export async function runBrowserGroup(
  started: Awaited<ReturnType<typeof startRun>>,
  specs: string[],
) {
  const directory = runDirectory(started.run.runId),
    browserDirectory = resolve(directory, 'browser');
  await mkdir(browserDirectory, { recursive: true, mode: 0o700 });
  const cli = resolve('node_modules/@playwright/test/cli.js');
  const env = {
    ...started.environment,
    NODE_EXTRA_CA_CERTS: started.caFile,
    FLUENTDUO_WEB_CERT: started.certificate,
    ...(started.run.browser && { FLUENTDUO_CHROMIUM: started.run.browser }),
    PLAYWRIGHT_NO_COPY_PROMPT: '1',
    PLAYWRIGHT_JSON_OUTPUT_FILE: resolve(browserDirectory, 'listed.json'),
  };
  const args = [
    'test',
    ...specs.map(browserFileFilter),
    '--reporter=json',
    '--output',
    resolve(browserDirectory, 'artifacts'),
  ];
  await command(
    process.execPath,
    [cli, ...args, '--list'],
    env,
    resolve(browserDirectory, 'list.log'),
    resolve('apps/web'),
    started.signal,
  );
  const listed = browserEvidence(
    JSON.parse(await readFile(env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'utf8')),
  );
  if (
    listed.errors ||
    !listed.cases.length ||
    listed.cases.some(
      (row) => !specs.includes(row.file.replaceAll('\\', '/').split('/').at(-1) ?? ''),
    ) ||
    new Set(listed.cases.map((row) => row.id)).size !== listed.cases.length
  )
    throw new DemoFailure('Browser test discovery failed or returned no cases.');
  const resultFile = resolve(browserDirectory, 'results.json');
  let failure: unknown;
  try {
    await command(
      process.execPath,
      [cli, ...args],
      { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: resultFile },
      resolve(browserDirectory, 'test.log'),
      resolve('apps/web'),
      started.signal,
    );
  } catch (error) {
    failure = error;
  }
  let result: ReturnType<typeof browserEvidence>;
  try {
    result = browserEvidence(JSON.parse(await readFile(resultFile, 'utf8')));
  } catch {
    await sanitizeArtifacts(browserDirectory, env);
    throw new DemoFailure(
      'Browser execution produced no valid report. Inspect the retained run log.',
    );
  }
  const seen = new Set(result.cases.map((row) => row.id)),
    missing = listed.cases.filter((row) => !seen.has(row.id));
  const passed = result.cases.filter(
    (row) => row.expected === 'passed' && row.statuses.length === 1 && row.statuses[0] === 'passed',
  );
  const summary = {
    runId: started.run.runId,
    source: started.run.source,
    specs,
    listed: listed.cases.length,
    passed: passed.length,
    failed: result.cases.length - passed.length,
    missing: missing.map((row) => row.title),
    cases: result.cases,
  };
  await writeFile(
    resolve(browserDirectory, 'summary.json'),
    JSON.stringify(summary, null, 2) + '\n',
    { mode: 0o600 },
  );
  await sanitizeArtifacts(browserDirectory, env);
  if (failure || result.errors || missing.length || passed.length !== listed.cases.length)
    throw new DemoFailure(
      'Browser group failed or skipped a required case. See browser/summary.json and private test log.',
      failure instanceof DemoFailure ? failure.exitCode : 1,
    );
  return summary;
}
export async function runBrowserSuite(suite: 'capstone' | 'all', env: NodeJS.ProcessEnv) {
  const available = (await readdir('apps/web/tests'))
    .filter((name) => name.endsWith('.spec.ts'))
    .sort();
  const specs = suite === 'all' ? available : ['personalized-capstone.spec.ts'];
  if (specs.some((file) => !available.includes(file)))
    throw new DemoFailure(
      'The requested capstone spec is missing. Check out the complete phase16 source.',
    );
  const summaries: Awaited<ReturnType<typeof runBrowserGroup>>[] = [],
    failures: string[] = [];
  let buildSource: Manifest | undefined;
  let failureCode = 1;
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    for (const spec of specs) {
      let started: Awaited<ReturnType<typeof startRun>> | undefined;
      try {
        const groupEnv =
          spec === 'quick-check.spec.ts'
            ? {
                ...env,
                FIRST_CONVERSATION_ENABLED: 'true',
                FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
              }
            : spec === 'first-conversation.spec.ts'
              ? {
                  ...env,
                  FIRST_CONVERSATION_ENABLED: 'true',
                  FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'false',
                }
              : env;
        const run = await prepareRun('qa', groupEnv, buildSource);
        buildSource ??= run;
        if (interrupted) throw new DemoFailure('The browser suite was cancelled.', 130);
        started = await startRun(run, groupEnv);
        console.log(
          JSON.stringify({ operation: 'browser_group_started', spec, run_id: run.runId }),
        );
        summaries.push(await runBrowserGroup(started, [spec]));
      } catch (error) {
        if (error instanceof DemoFailure) failureCode = error.exitCode;
        failures.push(spec);
        console.error(
          JSON.stringify({
            operation: 'browser_group_failed',
            spec,
            run_id: started?.run.runId ?? buildSource?.runId ?? null,
          }),
        );
      } finally {
        await started?.stop();
      }
      if (interrupted || started?.signal.aborted || !buildSource) break;
    }
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
  const completed = new Set(summaries.flatMap((row) => row.specs));
  const report = {
    commit: buildSource?.source.commit,
    groups: summaries.map(({ cases, ...row }) => ({
      ...row,
      caseIds: cases.map((item) => item.id),
    })),
    failedSpecs: failures,
    requestedSpecs: specs,
    notPassedSpecs: specs.filter((file) => !completed.has(file)),
    interrupted,
    passed: summaries.reduce((sum, row) => sum + row.passed, 0),
  };
  const reportFile = resolve('.data/local-demo', `suite-${Date.now()}.json`);
  await mkdir(resolve('.data/local-demo'), { recursive: true });
  await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  console.log(
    JSON.stringify({
      operation: 'browser_suite_finished',
      report: reportFile,
      passed: report.passed,
      failed_groups: failures.length,
    }),
  );
  if (failures.length || interrupted || report.notPassedSpecs.length)
    throw new DemoFailure(
      'The browser suite has failed groups. The report records every requested spec; no automatic retry was performed.',
      interrupted ? 130 : failureCode,
    );
  return report;
}
