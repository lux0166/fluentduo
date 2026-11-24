import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  downsampleFloat32,
  encodeFloat32ToWavBuffer,
  mixChannelsToMono,
  selectSpeechWavSampleRate,
} from '../src/audio-wav-encoder';

test('audio WAV encoder produces canonical RIFF/WAVE PCM16LE headers, downsamples stereo cleanly, and stays under 5MB at 180s', () => {
  // 1. Stereo -> Mono mixing
  const left = new Float32Array([0.5, -0.5, 1.0, 0.0]);
  const right = new Float32Array([0.5, 0.5, -1.0, 0.2]);
  const mono = mixChannelsToMono([left, right]);
  assert.equal(mono.length, 4);
  assert.ok(Math.abs((mono[0] ?? 0) - 0.5) < 1e-6);
  assert.ok(Math.abs(mono[1] ?? 1) < 1e-6);
  assert.ok(Math.abs(mono[2] ?? 1) < 1e-6);
  assert.ok(Math.abs((mono[3] ?? 0) - 0.1) < 1e-6);

  // 2. Downsampling 48kHz -> 16kHz (1 second of sine wave)
  const sr48 = 48000;
  const tone48 = new Float32Array(sr48);
  for (let i = 0; i < sr48; i += 1) {
    tone48[i] = Math.sin((2 * Math.PI * 440 * i) / sr48) * 0.4;
  }
  const down = downsampleFloat32(tone48, sr48, 16000);
  assert.equal(down.length, 16000);

  // 3. Encode to RIFF/WAVE PCM16LE and validate binary header fields
  const wavBuf = encodeFloat32ToWavBuffer(down, 16000);
  const view = new DataView(wavBuf);
  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...new Uint8Array(wavBuf, offset, len));

  assert.equal(wavBuf.byteLength, 44 + 16000 * 2);
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(view.getUint32(4, true), 36 + 16000 * 2);
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 16000); // SampleRate
  assert.equal(view.getUint32(28, true), 32000); // ByteRate
  assert.equal(view.getUint16(34, true), 16); // BitsPerSample
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), 16000 * 2);

  // Verify non-silent PCM payload
  let peak = 0;
  for (let i = 0; i < 16000; i += 1) {
    const sample = Math.abs(view.getInt16(44 + i * 2, true));
    if (sample > peak) peak = sample;
  }
  assert.ok(peak > 10000, `Expected non-silent PCM amplitude, got peak=${peak}`);

  // 4. Sample rate selection keeps even max 180s speech strictly under 5MB (5,242,880 bytes)
  assert.equal(selectSpeechWavSampleRate(120), 16000);
  assert.equal(selectSpeechWavSampleRate(150), 16000);
  assert.equal(selectSpeechWavSampleRate(180), 12000);
  const maxBytesAt180s = 44 + 180 * selectSpeechWavSampleRate(180) * 2;
  assert.ok(
    maxBytesAt180s < 5_242_880,
    `180s WAV must stay under 5MB limit (got ${maxBytesAt180s} bytes)`,
  );
});
