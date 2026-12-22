import assert from 'node:assert/strict';

export function qaStatus(score: number | null) {
  return score == null ? 'Chưa có điểm chính hợp lệ' : 'Điểm chính đã lưu ' + score + '/100';
}

export function confirmQaSnapshot(message: Record<string, unknown>, stored: unknown) {
  const { ready, ...payload } = message;
  assert.equal(ready, true);
  assert.deepEqual(payload, stored);
}

interface Sample {
  hash: string;
  model: string;
  score: number | null;
}
export function repeatDrift(a: Sample, b: Sample) {
  if (
    !/^[a-f0-9]{64}$/.test(a.hash) ||
    a.hash !== b.hash ||
    !a.model ||
    a.model !== b.model ||
    a.score == null ||
    b.score == null
  )
    return null;
  return Math.abs(a.score - b.score);
}

// Reads only. Reconcile a timed-out submission or delivery against Oracle before attempting it again.
export async function retryQaRead<T>(read: () => Promise<T>, reconnect: () => Promise<void>) {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'SSH closed') throw error;
    await reconnect();
    return read();
  }
}
