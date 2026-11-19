import { DemoFailure, parseCommand, safeFailure } from './local-demo/config';
import { loadManifest, runDirectory } from './local-demo/manifest';
import { prepareRun, startRun, stopRun } from './local-demo/runtime';
import { runBrowserSuite } from './local-demo/browser';

async function main() {
  const command = parseCommand(process.argv.slice(2));
  if (command.mode === 'stop') {
    await stopRun(command.run ?? '');
    console.log(JSON.stringify({ operation: 'demo_stopped', run_id: command.run }));
    return;
  }
  if (command.mode === 'qa') {
    await runBrowserSuite(command.suite ?? 'capstone', process.env);
    return;
  }
  const run = command.run
    ? await loadManifest(command.run)
    : await prepareRun('preview', process.env);
  const active = await startRun(run);
  console.log(
    JSON.stringify({
      operation: 'preview_ready',
      run_id: run.runId,
      url: run.origin,
      access_file: runDirectory(run.runId) + '/access.txt',
      ca_file: active.caFile,
      commit: run.source.commit,
      dirty: run.source.dirty,
    }),
  );
  await active.ended;
}
void main().catch((error) => {
  console.error(safeFailure(error));
  process.exitCode = error instanceof DemoFailure ? error.exitCode : 1;
});
