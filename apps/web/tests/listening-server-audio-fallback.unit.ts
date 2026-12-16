import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const listeningPath = resolve(import.meta.dirname, '../src/practice-listening.tsx');
const listeningSource = readFileSync(listeningPath, 'utf8');

test('PracticeListeningWorkspace uses AI_REQUEST_TIMEOUT_MS for server TTS synthesis and falls back cleanly to browser TTS when segments exist', () => {
  assert.match(listeningSource, /import\s*\{[^}]*AI_REQUEST_TIMEOUT_MS[^}]*\}\s*from\s*'\.\/api'/);
  assert.match(
    listeningSource,
    /\/ai-practice\/sessions\/\$\{encodeURIComponent\(session\.id\)\}\/audio`[\s\S]{0,160}timeoutMs:\s*AI_REQUEST_TIMEOUT_MS/,
  );
  assert.match(listeningSource, /function startBrowserPlayback\(startSegmentIndex = 0\)/);
  assert.match(
    listeningSource,
    /if\s*\(ttsSupported && prompt\.segments\.length > 0\)\s*\{[\s\S]{0,260}startBrowserPlayback\(startSegmentIndex\)/,
  );
  assert.match(
    listeningSource,
    /serverAudioFallbackNote && <Notice tone="info">\{serverAudioFallbackNote\}<\/Notice>/,
  );
  assert.doesNotMatch(listeningSource, /Âm thanh máy chủ tạm bận[^']*[—–]/);
});
