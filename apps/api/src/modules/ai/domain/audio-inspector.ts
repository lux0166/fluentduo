import { createHash } from 'node:crypto';
import { AppError } from '../../../shared/errors/app-error';

export type CanonicalAudioMime =
  'audio/wav' | 'audio/webm' | 'audio/ogg' | 'audio/mpeg' | 'audio/mp4';

const CANONICAL_MIME_MAP: Record<string, CanonicalAudioMime> = {
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
};

export interface InspectedAudioMetadata {
  normalizedMimeType: CanonicalAudioMime;
  byteLength: number;
  durationSeconds: number;
  exactDurationSeconds: number;
  audioSha256: string;
  rmsAmplitude: number | null;
}

export function normalizeCanonicalAudioMime(rawMime: string): CanonicalAudioMime | null {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  return CANONICAL_MIME_MAP[base] ?? null;
}

export function sniffAudioContainerMime(buffer: Buffer): CanonicalAudioMime | null {
  if (buffer.byteLength < 12) return null;

  // RIFF .... WAVE
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }

  // EBML (WebM / Matroska): 0x1A 0x45 0xDF 0xA3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'audio/webm';
  }

  // Ogg capture pattern: OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }

  // ISO BMFF (MP4 / M4A): bytes 4..7 === 'ftyp'
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'audio/mp4';
  }

  // MP3 with ID3v2 header or raw MPEG audio frame sync (0xFF 0xE0..0xFF)
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'audio/mpeg';
  }
  const b0 = buffer[0] ?? 0;
  const b1 = buffer[1] ?? 0;
  if (b0 === 0xff && (b1 & 0xe0) === 0xe0) {
    return 'audio/mpeg';
  }

  return null;
}

interface WavParseResult {
  durationSeconds: number;
  rmsAmplitude: number | null;
  peakAmplitude: number | null;
}

function parseWavBuffer(buffer: Buffer): WavParseResult | null {
  if (buffer.byteLength < 44) return null;
  if (
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return null;
  }

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  let guard = 0;
  while (offset + 8 <= buffer.byteLength && guard < 128) {
    guard += 1;
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    const available = Math.max(0, buffer.byteLength - payloadStart);
    const effectiveSize = Math.min(chunkSize, available);

    if (chunkId === 'fmt ') {
      if (effectiveSize < 16) return null;
      audioFormat = buffer.readUInt16LE(payloadStart);
      numChannels = buffer.readUInt16LE(payloadStart + 2);
      sampleRate = buffer.readUInt32LE(payloadStart + 4);
      byteRate = buffer.readUInt32LE(payloadStart + 8);
      blockAlign = buffer.readUInt16LE(payloadStart + 12);
      bitsPerSample = buffer.readUInt16LE(payloadStart + 14);
      hasFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = effectiveSize;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    if (paddedSize < 0) return null;
    offset = payloadStart + paddedSize;
  }

  if (!hasFmt || dataOffset < 0 || dataSize === 0) return null;
  // Accept PCM (1: 8/16/24/32-bit) and IEEE float (3: 32-bit) so silence/RMS is always verified.
  if (audioFormat !== 1 && audioFormat !== 3) return null;
  if (numChannels < 1 || numChannels > 8) return null;
  if (sampleRate < 8000 || sampleRate > 192000) return null;
  if (audioFormat === 1 && ![8, 16, 24, 32].includes(bitsPerSample)) return null;
  if (audioFormat === 3 && bitsPerSample !== 32) return null;

  const bytesPerSample = bitsPerSample / 8;
  const expectedBlockAlign = numChannels * bytesPerSample;
  if (blockAlign !== expectedBlockAlign) return null;
  const expectedByteRate = sampleRate * expectedBlockAlign;
  if (byteRate !== expectedByteRate) return null;
  if (dataSize < expectedBlockAlign) return null;

  const durationSeconds = dataSize / expectedByteRate;

  const frameCount = Math.floor(dataSize / expectedBlockAlign);
  if (frameCount <= 0) return null;
  const frameStride = Math.max(1, Math.floor(frameCount / 4096));
  let sumSquares = 0;
  let peak = 0;
  let measured = 0;
  for (let frame = 0; frame < frameCount; frame += frameStride) {
    const frameStart = dataOffset + frame * expectedBlockAlign;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const pos = frameStart + ch * bytesPerSample;
      let sample = 0;
      if (audioFormat === 1 && bitsPerSample === 8) {
        sample = ((buffer[pos] ?? 128) - 128) / 128;
      } else if (audioFormat === 1 && bitsPerSample === 16) {
        sample = buffer.readInt16LE(pos) / 32768;
      } else if (audioFormat === 1 && bitsPerSample === 24) {
        const b0 = buffer[pos] ?? 0;
        const b1 = buffer[pos + 1] ?? 0;
        const b2 = buffer[pos + 2] ?? 0;
        let val = b0 | (b1 << 8) | (b2 << 16);
        if ((val & 0x800000) !== 0) val |= ~0xffffff;
        sample = val / 8388608;
      } else if (audioFormat === 1 && bitsPerSample === 32) {
        sample = buffer.readInt32LE(pos) / 2147483648;
      } else {
        const raw = buffer.readFloatLE(pos);
        if (!Number.isFinite(raw)) return null;
        sample = Math.max(-1, Math.min(1, raw));
      }
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
      sumSquares += sample * sample;
      measured += 1;
    }
  }
  const rmsAmplitude = measured > 0 ? Math.sqrt(sumSquares / measured) : 0;
  const peakAmplitude = peak;

  return { durationSeconds, rmsAmplitude, peakAmplitude };
}

export function inspectWavRms(buffer: Buffer): number | null {
  return parseWavBuffer(buffer)?.rmsAmplitude ?? null;
}

// EBML variable-length integer helpers (WebM / Matroska)
function readEbmlId(buffer: Buffer, offset: number): { id: number; length: number } | null {
  if (offset >= buffer.byteLength) return null;
  const first = buffer[offset] ?? 0;
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 4 || offset + length > buffer.byteLength) return null;
  let id = 0;
  for (let i = 0; i < length; i += 1) {
    id = id * 256 + (buffer[offset + i] ?? 0);
  }
  return { id, length };
}

function readEbmlSize(
  buffer: Buffer,
  offset: number,
): { value: number; length: number; unknown: boolean } | null {
  if (offset >= buffer.byteLength) return null;
  const first = buffer[offset] ?? 0;
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buffer.byteLength) return null;

  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < length; i += 1) {
    const byte = buffer[offset + i] ?? 0;
    if (byte !== 0xff) allOnes = false;
    value = value * 256 + byte;
  }
  return { value, length, unknown: allOnes };
}

function readEbmlUint(buffer: Buffer, offset: number, size: number): number {
  let result = 0;
  for (let i = 0; i < size && offset + i < buffer.byteLength; i += 1) {
    result = result * 256 + (buffer[offset + i] ?? 0);
  }
  return result;
}

function readEbmlFloat(buffer: Buffer, offset: number, size: number): number | null {
  if (size === 4 && offset + 4 <= buffer.byteLength) {
    return buffer.readFloatBE(offset);
  }
  if (size === 8 && offset + 8 <= buffer.byteLength) {
    return buffer.readDoubleBE(offset);
  }
  return null;
}

function parseWebmDuration(buffer: Buffer): number | null {
  if (buffer.byteLength < 16) return null;
  const headerId = readEbmlId(buffer, 0);
  if (!headerId || headerId.id !== 0x1a45dfa3) return null;
  const headerSize = readEbmlSize(buffer, headerId.length);
  if (!headerSize || headerSize.unknown) return null;

  const headerDataStart = headerId.length + headerSize.length;
  const headerEnd = headerDataStart + headerSize.value;
  if (headerEnd >= buffer.byteLength) return null;

  let docType: string | null = null;
  let hdrPos = headerDataStart;
  let hdrGuard = 0;
  while (hdrPos < headerEnd && hdrGuard < 64) {
    hdrGuard += 1;
    const hId = readEbmlId(buffer, hdrPos);
    if (!hId) break;
    const hSize = readEbmlSize(buffer, hdrPos + hId.length);
    if (!hSize || hSize.unknown) break;
    const valStart = hdrPos + hId.length + hSize.length;
    const valEnd = Math.min(headerEnd, valStart + hSize.value);
    if (hId.id === 0x4282) {
      docType = buffer.subarray(valStart, valEnd).toString('ascii').replace(/\0+$/, '').trim();
    }
    if (valEnd <= hdrPos) break;
    hdrPos = valEnd;
  }
  if (docType !== 'webm') return null;

  let offset = headerEnd;

  let timestampScaleNs = 1_000_000;
  let infoDurationTicks: number | null = null;
  let maxClusterEndTicks = -1;

  // Locate Segment (0x18538067)
  let topGuard = 0;
  while (offset < buffer.byteLength && topGuard < 32) {
    topGuard += 1;
    const elemId = readEbmlId(buffer, offset);
    if (!elemId) break;
    const elemSize = readEbmlSize(buffer, offset + elemId.length);
    if (!elemSize) break;
    const dataStart = offset + elemId.length + elemSize.length;
    const dataEnd = elemSize.unknown
      ? buffer.byteLength
      : Math.min(buffer.byteLength, dataStart + elemSize.value);

    if (elemId.id === 0x18538067) {
      // Walk Segment children: Info (0x1549A966) and Cluster (0x1F43B675)
      let segPos = dataStart;
      let segGuard = 0;
      while (segPos < dataEnd && segGuard < 8192) {
        segGuard += 1;
        const childId = readEbmlId(buffer, segPos);
        if (!childId) break;
        const childSize = readEbmlSize(buffer, segPos + childId.length);
        if (!childSize) break;
        const childDataStart = segPos + childId.length + childSize.length;
        const childDataEnd = childSize.unknown
          ? dataEnd
          : Math.min(dataEnd, childDataStart + childSize.value);

        if (childId.id === 0x1549a966) {
          // Info element
          let infoPos = childDataStart;
          let infoGuard = 0;
          while (infoPos < childDataEnd && infoGuard < 128) {
            infoGuard += 1;
            const infoId = readEbmlId(buffer, infoPos);
            if (!infoId) break;
            const infoSize = readEbmlSize(buffer, infoPos + infoId.length);
            if (!infoSize || infoSize.unknown) break;
            const valStart = infoPos + infoId.length + infoSize.length;
            const valEnd = Math.min(childDataEnd, valStart + infoSize.value);
            if (infoId.id === 0x2ad7b1 && infoSize.value >= 1 && infoSize.value <= 8) {
              const scale = readEbmlUint(buffer, valStart, infoSize.value);
              if (scale > 0) timestampScaleNs = scale;
            } else if (infoId.id === 0x4489) {
              const dur = readEbmlFloat(buffer, valStart, infoSize.value);
              if (dur !== null && Number.isFinite(dur) && dur > 0) {
                infoDurationTicks = dur;
              }
            }
            if (valEnd <= infoPos) break;
            infoPos = valEnd;
          }
        } else if (childId.id === 0x1f43b675) {
          // Cluster element: extract Timestamp (0xE7) and SimpleBlock (0xA3) relative timecodes
          let clusterPos = childDataStart;
          let clusterTimestamp = 0;
          let clusterMaxRel = 0;
          let sawClusterTimestamp = false;
          let clusterGuard = 0;
          while (clusterPos < childDataEnd && clusterGuard < 4096) {
            clusterGuard += 1;
            const cId = readEbmlId(buffer, clusterPos);
            if (!cId) break;
            // If unknown-size Cluster runs into next Segment-level Cluster/Cues/Info, stop inner loop
            if (
              childSize.unknown &&
              (cId.id === 0x1f43b675 || cId.id === 0x1c53bb6b || cId.id === 0x1549a966)
            ) {
              break;
            }
            const cSize = readEbmlSize(buffer, clusterPos + cId.length);
            if (!cSize || cSize.unknown) break;
            const cValStart = clusterPos + cId.length + cSize.length;
            const cValEnd = Math.min(childDataEnd, cValStart + cSize.value);
            if (cId.id === 0xe7 && cSize.value >= 1 && cSize.value <= 8) {
              clusterTimestamp = readEbmlUint(buffer, cValStart, cSize.value);
              sawClusterTimestamp = true;
            } else if (cId.id === 0xa3 && cSize.value >= 4) {
              // SimpleBlock: track VINT + int16BE relative timecode
              const trackVint = readEbmlSize(buffer, cValStart);
              if (trackVint && cValStart + trackVint.length + 2 <= cValEnd) {
                const relTime = buffer.readInt16BE(cValStart + trackVint.length);
                if (relTime > clusterMaxRel) clusterMaxRel = relTime;
              }
            }
            if (cValEnd <= clusterPos) break;
            clusterPos = cValEnd;
          }
          if (sawClusterTimestamp) {
            const clusterEnd = clusterTimestamp + clusterMaxRel;
            if (clusterEnd > maxClusterEndTicks) {
              maxClusterEndTicks = clusterEnd;
            }
          }
          if (childSize.unknown) {
            if (clusterPos <= segPos) break;
            segPos = clusterPos;
            continue;
          }
        }

        if (childDataEnd <= segPos) break;
        segPos = childDataEnd;
      }
      break;
    }

    if (dataEnd <= offset) break;
    offset = dataEnd;
  }

  if (infoDurationTicks !== null && infoDurationTicks > 0 && maxClusterEndTicks > 0) {
    const infoSec = (infoDurationTicks * timestampScaleNs) / 1_000_000_000;
    const clusterSec = (maxClusterEndTicks * timestampScaleNs) / 1_000_000_000;
    if (clusterSec > infoSec * 2 + 5) return null;
    return Math.max(infoSec, clusterSec);
  }
  if (infoDurationTicks !== null && infoDurationTicks > 0) {
    return (infoDurationTicks * timestampScaleNs) / 1_000_000_000;
  }
  if (maxClusterEndTicks > 0) {
    return (maxClusterEndTicks * timestampScaleNs) / 1_000_000_000;
  }
  return null;
}

function parseOggDuration(buffer: Buffer): number | null {
  if (buffer.byteLength < 28) return null;
  if (buffer.subarray(0, 4).toString('ascii') !== 'OggS') return null;

  const firstSegments = buffer[26] ?? 0;
  const firstPayloadStart = 27 + firstSegments;
  if (firstPayloadStart + 16 > buffer.byteLength) return null;

  let sampleRate = 0;
  let preSkip = 0;
  const sig8 = buffer.subarray(firstPayloadStart, firstPayloadStart + 8).toString('ascii');
  if (sig8 === 'OpusHead') {
    if (firstPayloadStart + 19 > buffer.byteLength) return null;
    sampleRate = 48000;
    preSkip = buffer.readUInt16LE(firstPayloadStart + 10);
  } else if (
    buffer[firstPayloadStart] === 0x01 &&
    buffer.subarray(firstPayloadStart + 1, firstPayloadStart + 7).toString('ascii') === 'vorbis'
  ) {
    if (firstPayloadStart + 16 > buffer.byteLength) return null;
    sampleRate = buffer.readUInt32LE(firstPayloadStart + 12);
  } else {
    return null;
  }

  if (sampleRate < 8000 || sampleRate > 192000) return null;

  // Walk Ogg pages sequentially (safe and exact) to capture highest valid granule_position
  let offset = 0;
  let lastGranule = -1n;
  let pageGuard = 0;
  while (offset + 27 <= buffer.byteLength && pageGuard < 65536) {
    pageGuard += 1;
    if (buffer.subarray(offset, offset + 4).toString('ascii') !== 'OggS') {
      return null;
    }
    const segCount = buffer[offset + 26] ?? 0;
    if (offset + 27 + segCount > buffer.byteLength) break;
    let bodyLen = 0;
    for (let i = 0; i < segCount; i += 1) {
      bodyLen += buffer[offset + 27 + i] ?? 0;
    }
    const pageEnd = offset + 27 + segCount + bodyLen;
    if (pageEnd > buffer.byteLength) break;

    const granule = buffer.readBigInt64LE(offset + 6);
    if (granule >= 0n && granule > lastGranule) {
      lastGranule = granule;
    }
    offset = pageEnd;
  }

  if (offset !== buffer.byteLength || lastGranule <= BigInt(preSkip)) return null;
  return Number(lastGranule - BigInt(preSkip)) / sampleRate;
}

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG1_L2_BITRATES = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0];
const MPEG1_L1_BITRATES = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0];
const MPEG2_L1_BITRATES = [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0];

const MPEG_SAMPLE_RATES: Record<number, readonly [number, number, number]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

function parseMp3Duration(buffer: Buffer): number | null {
  let offset = 0;
  if (buffer.byteLength >= 10 && buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    const b6 = buffer[6] ?? 0;
    const b7 = buffer[7] ?? 0;
    const b8 = buffer[8] ?? 0;
    const b9 = buffer[9] ?? 0;
    if ((b6 & 0x80) !== 0 || (b7 & 0x80) !== 0 || (b8 & 0x80) !== 0 || (b9 & 0x80) !== 0) {
      return null;
    }
    const id3Size = (b6 << 21) | (b7 << 14) | (b8 << 7) | b9;
    if (id3Size > 256 * 1024 || 10 + id3Size >= buffer.byteLength) return null;
    offset = 10 + id3Size;
  }

  let totalSeconds = 0;
  let frameCount = 0;
  let guard = 0;
  while (offset + 4 <= buffer.byteLength && guard < 100000) {
    guard += 1;
    const b0 = buffer[offset] ?? 0;
    const b1 = buffer[offset + 1] ?? 0;
    const b2 = buffer[offset + 2] ?? 0;

    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) {
      // Allow only a standard trailing 128-byte ID3v1 tag ('TAG') at EOF once valid frames exist
      if (
        frameCount > 0 &&
        offset + 128 === buffer.byteLength &&
        buffer.subarray(offset, offset + 3).toString('ascii') === 'TAG'
      ) {
        offset = buffer.byteLength;
        break;
      }
      return null;
    }

    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const bitrateIndex = (b2 >> 4) & 0x0f;
    const sampleRateIndex = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (versionBits === 1 || layerBits === 0 || bitrateIndex === 0 || bitrateIndex === 15) {
      return null;
    }
    const rateRow = MPEG_SAMPLE_RATES[versionBits];
    if (!rateRow || sampleRateIndex === 3) return null;
    const sampleRate = rateRow[sampleRateIndex];
    if (!sampleRate) return null;

    let bitrateKbps = 0;
    let samplesPerFrame = 1152;
    let frameSize = 0;

    if (layerBits === 3) {
      // Layer I
      bitrateKbps =
        versionBits === 3
          ? (MPEG1_L1_BITRATES[bitrateIndex] ?? 0)
          : (MPEG2_L1_BITRATES[bitrateIndex] ?? 0);
      samplesPerFrame = 384;
      frameSize = (Math.floor((12 * bitrateKbps * 1000) / sampleRate) + padding) * 4;
    } else if (layerBits === 2) {
      // Layer II
      bitrateKbps =
        versionBits === 3
          ? (MPEG1_L2_BITRATES[bitrateIndex] ?? 0)
          : (MPEG2_L3_BITRATES[bitrateIndex] ?? 0);
      samplesPerFrame = 1152;
      frameSize = Math.floor((144 * bitrateKbps * 1000) / sampleRate) + padding;
    } else {
      // Layer III
      bitrateKbps =
        versionBits === 3
          ? (MPEG1_L3_BITRATES[bitrateIndex] ?? 0)
          : (MPEG2_L3_BITRATES[bitrateIndex] ?? 0);
      samplesPerFrame = versionBits === 3 ? 1152 : 576;
      const coeff = versionBits === 3 ? 144 : 72;
      frameSize = Math.floor((coeff * bitrateKbps * 1000) / sampleRate) + padding;
    }

    if (bitrateKbps <= 0 || frameSize < 4 || offset + frameSize > buffer.byteLength) {
      return null;
    }

    totalSeconds += samplesPerFrame / sampleRate;
    frameCount += 1;
    offset += frameSize;
  }

  if (offset !== buffer.byteLength) return null;
  return frameCount > 0 && totalSeconds > 0 ? totalSeconds : null;
}

const ALLOWED_MP4_AUDIO_BRANDS = new Set([
  'M4A ',
  'M4B ',
  'mp41',
  'mp42',
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'dash',
  '3gp4',
  '3gp5',
]);

function parseMp4Duration(buffer: Buffer): number | null {
  if (buffer.byteLength < 16) return null;
  if (buffer.subarray(4, 8).toString('ascii') !== 'ftyp') return null;
  const majorBrand = buffer.subarray(8, 12).toString('ascii');
  if (!ALLOWED_MP4_AUDIO_BRANDS.has(majorBrand)) return null;

  let durationSeconds: number | null = null;
  let hasMediaPayload = false;
  let hasVideoTrack = false;
  let parsedTopEnd = 0;

  const walkBoxes = (start: number, end: number, depth: number) => {
    if (depth > 4) return;
    let offset = start;
    let guard = 0;
    while (offset + 8 <= end && guard < 256) {
      guard += 1;
      const size32 = buffer.readUInt32BE(offset);
      const boxType = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      let headerLen = 8;
      let boxSize = size32;

      if (size32 === 1) {
        if (offset + 16 > end) break;
        const size64 = buffer.readBigUInt64BE(offset + 8);
        if (size64 > BigInt(end - offset)) break;
        boxSize = Number(size64);
        headerLen = 16;
      } else if (size32 === 0) {
        boxSize = end - offset;
      }

      if (boxSize < headerLen || offset + boxSize > end) break;
      const payloadStart = offset + headerLen;
      const payloadEnd = offset + boxSize;

      if (boxType === 'mdat' && payloadEnd > payloadStart) {
        hasMediaPayload = true;
      }
      if (boxType === 'moov' || boxType === 'trak' || boxType === 'mdia') {
        walkBoxes(payloadStart, payloadEnd, depth + 1);
      } else if (boxType === 'hdlr' && payloadStart + 12 <= payloadEnd) {
        const handlerType = buffer.subarray(payloadStart + 8, payloadStart + 12).toString('ascii');
        if (handlerType === 'vide') hasVideoTrack = true;
      } else if (boxType === 'mvhd') {
        const version = buffer[payloadStart] ?? 0;
        if (version === 0 && payloadStart + 20 <= payloadEnd) {
          const timescale = buffer.readUInt32BE(payloadStart + 12);
          const duration = buffer.readUInt32BE(payloadStart + 16);
          if (timescale > 0 && duration > 0) {
            durationSeconds = duration / timescale;
          }
        } else if (version === 1 && payloadStart + 32 <= payloadEnd) {
          const timescale = buffer.readUInt32BE(payloadStart + 20);
          const duration = buffer.readBigUInt64BE(payloadStart + 24);
          if (timescale > 0 && duration > 0n) {
            durationSeconds = Number(duration) / timescale;
          }
        }
      }

      offset = payloadEnd;
    }
    if (depth === 0) parsedTopEnd = offset;
  };

  walkBoxes(0, buffer.byteLength, 0);
  if (
    parsedTopEnd !== buffer.byteLength ||
    durationSeconds === null ||
    !hasMediaPayload ||
    hasVideoTrack
  )
    return null;
  return durationSeconds;
}

export function inspectAudioBuffer(
  buffer: Buffer,
  declaredMimeType: string,
  options: {
    maxBytes: number;
    maxDurationSeconds?: number;
    minDurationSeconds?: number;
    rejectSilentWav?: boolean;
  },
): InspectedAudioMetadata {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }
  if (buffer.byteLength > options.maxBytes) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE');
  }

  const normalizedDeclared = normalizeCanonicalAudioMime(declaredMimeType);
  if (!normalizedDeclared) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  const sniffed = sniffAudioContainerMime(buffer);
  if (!sniffed || sniffed !== normalizedDeclared) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  const minDuration = options.minDurationSeconds ?? 0.5;
  const maxDuration = options.maxDurationSeconds ?? 180;

  let exactDurationSeconds: number | null = null;
  let rmsAmplitude: number | null = null;

  if (sniffed === 'audio/wav') {
    const wav = parseWavBuffer(buffer);
    if (!wav) {
      throw new AppError(422, 'INVALID_AUDIO_FORMAT');
    }
    exactDurationSeconds = wav.durationSeconds;
    rmsAmplitude = wav.rmsAmplitude;
    if (
      (options.rejectSilentWav ?? true) &&
      wav.peakAmplitude !== null &&
      wav.rmsAmplitude !== null &&
      (wav.peakAmplitude === 0 || wav.rmsAmplitude < 0.001)
    ) {
      throw new AppError(422, 'AUDIO_SILENT');
    }
  } else if (sniffed === 'audio/webm') {
    exactDurationSeconds = parseWebmDuration(buffer);
  } else if (sniffed === 'audio/ogg') {
    exactDurationSeconds = parseOggDuration(buffer);
  } else if (sniffed === 'audio/mpeg') {
    exactDurationSeconds = parseMp3Duration(buffer);
  } else if (sniffed === 'audio/mp4') {
    exactDurationSeconds = parseMp4Duration(buffer);
  }

  if (
    exactDurationSeconds === null ||
    !Number.isFinite(exactDurationSeconds) ||
    exactDurationSeconds < minDuration
  ) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  if (exactDurationSeconds > maxDuration) {
    throw new AppError(422, 'AUDIO_DURATION_EXCEEDED');
  }

  return {
    normalizedMimeType: sniffed,
    byteLength: buffer.byteLength,
    durationSeconds: Math.max(1, Math.min(maxDuration, Math.round(exactDurationSeconds))),
    exactDurationSeconds,
    audioSha256: createHash('sha256').update(buffer).digest('hex'),
    rmsAmplitude,
  };
}

export function wrapPcm16LeToWavBuffer(pcmBytes: Buffer, sampleRate: number, channels = 1): Buffer {
  const safeRate = Math.max(8000, Math.min(192000, Math.trunc(sampleRate)));
  const safeChannels = Math.max(1, Math.min(2, Math.trunc(channels)));
  const bitsPerSample = 16;
  const blockAlign = safeChannels * (bitsPerSample / 8);
  const byteRate = safeRate * blockAlign;
  const dataSize = pcmBytes.byteLength;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(safeChannels, 22);
  header.writeUInt32LE(safeRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBytes]);
}

export function extractPcm16LeFromWav(
  buffer: Buffer,
): { pcm: Buffer; sampleRate: number; channels: number } | null {
  if (buffer.byteLength < 44) return null;
  if (
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return null;
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  let guard = 0;
  while (offset + 8 <= buffer.byteLength && guard < 128) {
    guard += 1;
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    const available = Math.max(0, buffer.byteLength - payloadStart);
    const effectiveSize = Math.min(chunkSize, available);

    if (chunkId === 'fmt ') {
      if (effectiveSize < 16) return null;
      audioFormat = buffer.readUInt16LE(payloadStart);
      channels = buffer.readUInt16LE(payloadStart + 2);
      sampleRate = buffer.readUInt32LE(payloadStart + 4);
      bitsPerSample = buffer.readUInt16LE(payloadStart + 14);
      hasFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = effectiveSize;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    if (paddedSize < 0) return null;
    offset = payloadStart + paddedSize;
  }

  if (
    !hasFmt ||
    dataOffset < 0 ||
    dataSize === 0 ||
    audioFormat !== 1 ||
    bitsPerSample !== 16 ||
    channels < 1 ||
    channels > 2 ||
    dataSize % (channels * 2) !== 0 ||
    sampleRate < 8000 ||
    sampleRate > 192000
  ) {
    return null;
  }

  return {
    pcm: buffer.subarray(dataOffset, dataOffset + dataSize),
    sampleRate,
    channels,
  };
}

export function concatenateWavBuffersWithSilence(
  buffers: readonly Buffer[],
  pauseMs = 300,
): Buffer | null {
  if (buffers.length === 0) return null;
  const parsed: Array<{ pcm: Buffer; sampleRate: number; channels: number }> = [];
  for (const buf of buffers) {
    const item = extractPcm16LeFromWav(buf);
    if (!item) return null;
    parsed.push(item);
  }
  const first = parsed[0];
  if (!first) return null;
  for (const item of parsed) {
    if (item.sampleRate !== first.sampleRate || item.channels !== first.channels) {
      return null;
    }
  }
  const safePauseMs = Math.max(0, Math.min(2000, Math.trunc(pauseMs)));
  const pauseSamples = Math.round((first.sampleRate * safePauseMs) / 1000);
  const pauseBytes = pauseSamples > 0 ? Buffer.alloc(pauseSamples * first.channels * 2) : null;

  const parts: Buffer[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (!item) continue;
    parts.push(item.pcm);
    if (pauseBytes && i < parsed.length - 1) {
      parts.push(pauseBytes);
    }
  }
  return wrapPcm16LeToWavBuffer(Buffer.concat(parts), first.sampleRate, first.channels);
}

export function buildFixtureListeningWavBuffer(
  sessionId: string,
  segmentsCount: number,
): {
  buffer: Buffer;
  durationSeconds: number;
} {
  const safeSegments = Math.max(1, Math.min(12, Math.trunc(segmentsCount)));
  const sampleRate = 8000;
  // Build an honest 2-second multi-cadence WAV whose PCM length truly equals 2.000s
  const actualDurationSeconds = 2;
  const numSamples = sampleRate * actualDurationSeconds;
  const pcm = Buffer.alloc(numSamples * 2);

  const seedHash = createHash('sha256').update(`wav:${sessionId}:${safeSegments}`).digest();
  const baseFreq = 320 + (seedHash[0] ?? 0);
  const segSamples = Math.max(1, Math.floor(numSamples / safeSegments));

  for (let i = 0; i < numSamples; i += 1) {
    const segIdx = Math.min(safeSegments - 1, Math.floor(i / segSamples));
    const freq = baseFreq + (segIdx % 3) * 65;
    const envelope = (i % segSamples) / segSamples > 0.85 ? 0.2 : 1.0;
    const sample = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 6000 * envelope);
    pcm.writeInt16LE(sample, i * 2);
  }

  const buffer = wrapPcm16LeToWavBuffer(pcm, sampleRate, 1);
  return {
    buffer,
    durationSeconds: actualDurationSeconds,
  };
}
