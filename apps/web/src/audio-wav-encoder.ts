/**
 * Client-side PCM16LE WAV encoder for Speaking audio recordings.
 * Ensures browser MediaRecorder captures (typically WebM/Opus or MP4/AAC) can be transcoded
 * into canonical mono audio/wav compatible with both Gemini and OpenAI input_audio providers.
 */

export function mixChannelsToMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const length = first.length;
  const mono = new Float32Array(length);
  const count = channels.length;
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < count; ch += 1) {
      sum += channels[ch]?.[i] ?? 0;
    }
    mono[i] = sum / count;
  }
  return mono;
}

export function downsampleFloat32(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number,
): Float32Array {
  if (
    !Number.isFinite(inputSampleRate) ||
    !Number.isFinite(targetSampleRate) ||
    inputSampleRate <= targetSampleRate ||
    targetSampleRate <= 0
  ) {
    return samples;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(samples.length / ratio));
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += samples[j] ?? 0;
    }
    result[i] = sum / (end - start);
  }
  return result;
}

export function selectSpeechWavSampleRate(durationSeconds: number): number {
  // 16kHz mono PCM16 = 32 KB/s (150s ~= 4.58 MB < 5MB limit).
  // Above 150s (up to 180s max), step down to 12kHz mono PCM16 (~4.12 MB at 180s).
  return durationSeconds > 150 ? 12000 : 16000;
}

export function encodeFloat32ToWavBuffer(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const safeRate = Math.max(8000, Math.min(192000, Math.trunc(sampleRate)));
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

export async function convertAudioBlobToWav(
  blob: Blob,
  maxDurationSeconds?: number,
): Promise<Blob | null> {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const maxSamples =
      maxDurationSeconds === undefined
        ? decoded.length
        : Math.floor(maxDurationSeconds * decoded.sampleRate);
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < decoded.numberOfChannels; ch += 1) {
      channels.push(decoded.getChannelData(ch).subarray(0, maxSamples));
    }
    const mono = mixChannelsToMono(channels);
    const targetRate = selectSpeechWavSampleRate(mono.length / decoded.sampleRate);
    const resampled = downsampleFloat32(mono, decoded.sampleRate, targetRate);
    const finalRate = decoded.sampleRate <= targetRate ? decoded.sampleRate : targetRate;
    const wavBuffer = encodeFloat32ToWavBuffer(resampled, finalRate);
    return new Blob([wavBuffer], { type: 'audio/wav' });
  } catch {
    return null;
  } finally {
    if (ctx) {
      await ctx.close().catch(() => undefined);
    }
  }
}
