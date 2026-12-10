type ShapeMark = 'circumflex' | 'breve' | 'horn' | 'bar';
type ToneMark = 'acute' | 'grave' | 'hook' | 'tilde' | 'dot';

interface DecomposedChar {
  base: string;
  shape: ShapeMark | null;
  tone: ToneMark | null;
  uppercase: boolean;
}

// Complete Vietnamese NFC letter decomposition map (all 134 accented letters + Đ/đ).
const VIETNAMESE_CHAR_MAP: Readonly<Record<string, DecomposedChar>> = (() => {
  const map: Record<string, DecomposedChar> = {};
  const addGroup = (chars: string, base: string, shape: ShapeMark | null, uppercase: boolean) => {
    const tones: Array<ToneMark | null> = [null, 'grave', 'acute', 'hook', 'tilde', 'dot'];
    const list = [...chars];
    for (let i = 0; i < list.length; i++) {
      const ch = list[i];
      if (!ch) continue;
      map[ch] = { base, shape, tone: tones[i] ?? null, uppercase };
    }
  };

  // Lowercase
  addGroup('aàáảãạ', 'a', null, false);
  addGroup('ăằắẳẵặ', 'a', 'breve', false);
  addGroup('âầấẩẫậ', 'a', 'circumflex', false);
  addGroup('eèéẻẽẹ', 'e', null, false);
  addGroup('êềếểễệ', 'e', 'circumflex', false);
  addGroup('iìíỉĩị', 'i', null, false);
  addGroup('oòóỏõọ', 'o', null, false);
  addGroup('ôồốổỗộ', 'o', 'circumflex', false);
  addGroup('ơờớởỡợ', 'o', 'horn', false);
  addGroup('uùúủũụ', 'u', null, false);
  addGroup('ưừứửữự', 'u', 'horn', false);
  addGroup('yỳýỷỹỵ', 'y', null, false);
  map['đ'] = { base: 'd', shape: 'bar', tone: null, uppercase: false };

  // Uppercase
  addGroup('AÀÁẢÃẠ', 'A', null, true);
  addGroup('ĂẰẮẲẴẶ', 'A', 'breve', true);
  addGroup('ÂẦẤẨẪẬ', 'A', 'circumflex', true);
  addGroup('EÈÉẺẼẸ', 'E', null, true);
  addGroup('ÊỀẾỂỄỆ', 'E', 'circumflex', true);
  addGroup('IÌÍỈĨỊ', 'I', null, true);
  addGroup('OÒÓỎÕỌ', 'O', null, true);
  addGroup('ÔỒỐỔỖỘ', 'O', 'circumflex', true);
  addGroup('ƠỜỚỞỠỢ', 'O', 'horn', true);
  addGroup('UÙÚỦŨỤ', 'U', null, true);
  addGroup('ƯỪỨỬỮỰ', 'U', 'horn', true);
  addGroup('YỲÝỶỸỴ', 'Y', null, true);
  map['Đ'] = { base: 'D', shape: 'bar', tone: null, uppercase: true };

  // Common typographic punctuation mapped cleanly for base draw
  map['–'] = { base: '-', shape: null, tone: null, uppercase: false };
  map['—'] = { base: '-', shape: null, tone: null, uppercase: false };
  map['•'] = { base: '-', shape: null, tone: null, uppercase: false };
  map['·'] = { base: '-', shape: null, tone: null, uppercase: false };
  map['→'] = { base: '>', shape: null, tone: null, uppercase: false };
  map['₫'] = { base: 'd', shape: 'bar', tone: null, uppercase: false };

  return map;
})();

// Standard Adobe Helvetica AFM advance widths (in 1/1000 em units) for ASCII 32..126.
const HELVETICA_WIDTHS: Readonly<Record<string, number>> = {
  ' ': 278,
  '!': 278,
  '"': 355,
  '#': 556,
  $: 556,
  '%': 889,
  '&': 667,
  "'": 191,
  '(': 333,
  ')': 333,
  '*': 389,
  '+': 584,
  ',': 278,
  '-': 333,
  '.': 278,
  '/': 278,
  '0': 556,
  '1': 556,
  '2': 556,
  '3': 556,
  '4': 556,
  '5': 556,
  '6': 556,
  '7': 556,
  '8': 556,
  '9': 556,
  ':': 278,
  ';': 278,
  '<': 584,
  '=': 584,
  '>': 584,
  '?': 556,
  '@': 1015,
  A: 667,
  B: 667,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 500,
  K: 667,
  L: 556,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  '[': 278,
  '\\': 278,
  ']': 278,
  '^': 469,
  _: 556,
  '`': 333,
  a: 556,
  b: 556,
  c: 500,
  d: 556,
  e: 556,
  f: 278,
  g: 556,
  h: 556,
  i: 222,
  j: 222,
  k: 500,
  l: 222,
  m: 833,
  n: 556,
  o: 556,
  p: 556,
  q: 556,
  r: 333,
  s: 500,
  t: 278,
  u: 556,
  v: 500,
  w: 722,
  x: 500,
  y: 500,
  z: 500,
  '{': 334,
  '|': 260,
  '}': 334,
  '~': 584,
};

// Standard Adobe Helvetica Bold AFM advance widths (in 1/1000 em units) for ASCII 32..126.
const HELVETICA_BOLD_WIDTHS: Readonly<Record<string, number>> = {
  ' ': 278,
  '!': 333,
  '"': 474,
  '#': 556,
  $: 556,
  '%': 889,
  '&': 722,
  "'": 238,
  '(': 333,
  ')': 333,
  '*': 389,
  '+': 584,
  ',': 278,
  '-': 333,
  '.': 278,
  '/': 278,
  '0': 556,
  '1': 556,
  '2': 556,
  '3': 556,
  '4': 556,
  '5': 556,
  '6': 556,
  '7': 556,
  '8': 556,
  '9': 556,
  ':': 333,
  ';': 333,
  '<': 584,
  '=': 584,
  '>': 584,
  '?': 611,
  '@': 975,
  A: 722,
  B: 722,
  C: 722,
  D: 722,
  E: 667,
  F: 611,
  G: 778,
  H: 722,
  I: 278,
  J: 556,
  K: 722,
  L: 611,
  M: 833,
  N: 722,
  O: 778,
  P: 667,
  Q: 778,
  R: 722,
  S: 667,
  T: 611,
  U: 722,
  V: 667,
  W: 944,
  X: 667,
  Y: 667,
  Z: 611,
  '[': 333,
  '\\': 278,
  ']': 333,
  '^': 584,
  _: 556,
  '`': 333,
  a: 556,
  b: 611,
  c: 556,
  d: 611,
  e: 556,
  f: 333,
  g: 611,
  h: 611,
  i: 278,
  j: 278,
  k: 556,
  l: 278,
  m: 889,
  n: 611,
  o: 611,
  p: 611,
  q: 611,
  r: 389,
  s: 556,
  t: 333,
  u: 611,
  v: 556,
  w: 778,
  x: 556,
  y: 556,
  z: 500,
  '{': 389,
  '|': 280,
  '}': 389,
  '~': 584,
};

export function fmtPdfNumber(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

function escapePdfLiteral(ascii: string): string {
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Encodes any JavaScript UTF-16 string as a PDF UTF-16BE hex string with BOM (`<FEFF...>`). */
export function encodePdfUtf16BeHex(text: string): string {
  const nfc = text.normalize('NFC');
  let hex = 'FEFF';
  for (let i = 0; i < nfc.length; i++) {
    hex += nfc.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

/** Decodes a PDF UTF-16BE hex string (`<FEFF...>`) back into a JavaScript string. */
export function decodePdfUtf16BeHex(hexBody: string): string {
  const clean = hexBody.replace(/[^0-9A-Fa-f]/g, '');
  const start = clean.toUpperCase().startsWith('FEFF') ? 4 : 0;
  let out = '';
  for (let i = start; i + 3 < clean.length; i += 4) {
    out += String.fromCharCode(Number.parseInt(clean.slice(i, i + 4), 16));
  }
  return out;
}

/** Extracts all PDF 1.4 `/ActualText <FEFF...>` Unicode strings from a PDF buffer. */
export function extractPdfActualText(pdfBuffer: Buffer): string[] {
  const text = pdfBuffer.toString('latin1');
  const matches = text.matchAll(/\/ActualText\s*<([0-9A-Fa-f]+)>/g);
  const out: string[] = [];
  for (const m of matches) {
    if (m[1]) {
      out.push(decodePdfUtf16BeHex(m[1]));
    }
  }
  return out;
}

function decomposeChar(ch: string): DecomposedChar {
  const mapped = VIETNAMESE_CHAR_MAP[ch];
  if (mapped) return mapped;
  const code = ch.charCodeAt(0);
  if (code >= 0x20 && code <= 0x7e) {
    return { base: ch, shape: null, tone: null, uppercase: code >= 65 && code <= 90 };
  }
  const stripped = ch
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
  return { base: stripped || ' ', shape: null, tone: null, uppercase: false };
}

function charAdvance(ch: string, fontSize: number, bold: boolean): number {
  const dec = decomposeChar(ch);
  const table = bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS;
  const baseWidth = table[dec.base] ?? 556;
  return (baseWidth * fontSize) / 1000;
}

export function measureUnicodeLineWidth(text: string, fontSize: number, bold: boolean): number {
  const nfc = text.normalize('NFC');
  let total = 0;
  for (const ch of nfc) {
    total += charAdvance(ch, fontSize, bold);
  }
  return total;
}

/** Shrinks font size down to `minFontSize` so `text` fits within `maxWidth` points without overflow. */
export function fitUnicodeFontSize(
  text: string,
  maxWidth: number,
  maxFontSize: number,
  minFontSize: number,
  bold: boolean,
): number {
  const fullWidth = measureUnicodeLineWidth(text, maxFontSize, bold);
  if (fullWidth <= maxWidth || fullWidth <= 0) return maxFontSize;
  const scaled = (maxFontSize * maxWidth) / fullWidth;
  return Math.max(minFontSize, Math.floor(scaled * 10) / 10);
}

/** Wraps Unicode text at word boundaries so every line stays within `maxWidth` points. */
export function wrapUnicodeLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  bold: boolean,
  maxLines = 3,
): string[] {
  const nfc = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!nfc) return [''];
  if (measureUnicodeLineWidth(nfc, fontSize, bold) <= maxWidth || maxLines <= 1) {
    return [nfc];
  }
  const words = nfc.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || measureUnicodeLineWidth(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines - 1) {
        current = word;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines - 1);
  let tail = lines.slice(maxLines - 1).join(' ');
  while (tail.length > 1 && measureUnicodeLineWidth(`${tail}...`, fontSize, bold) > maxWidth) {
    tail = tail.slice(0, -1).trimEnd();
  }
  kept.push(`${tail}...`);
  return kept;
}

function drawDiacriticPaths(
  dec: DecomposedChar,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  bold: boolean,
  rgbStroke: string,
): string[] {
  const ops: string[] = [];
  if (!dec.shape && !dec.tone) return ops;

  const cx = x + width * 0.5;
  const sw = Math.max(0.65, fontSize * (bold ? 0.082 : 0.066));
  const isLowerI = dec.base === 'i' && !dec.uppercase;
  const baseTop = y + fontSize * (dec.uppercase ? 0.74 : isLowerI ? 0.72 : 0.55);
  let toneY = baseTop + fontSize * (isLowerI ? 0.07 : 0.11);
  let toneX = cx;

  ops.push(`q ${rgbStroke} RG ${rgbStroke} rg ${fmtPdfNumber(sw)} w 1 J 1 j`);

  if (dec.shape === 'bar') {
    if (dec.uppercase) {
      const barY = y + fontSize * 0.37;
      ops.push(
        `${fmtPdfNumber(x + width * 0.0)} ${fmtPdfNumber(barY)} m ${fmtPdfNumber(x + width * 0.44)} ${fmtPdfNumber(barY)} l S`,
      );
    } else {
      const barY = y + fontSize * 0.62;
      ops.push(
        `${fmtPdfNumber(x + width * 0.44)} ${fmtPdfNumber(barY)} m ${fmtPdfNumber(x + width * 0.98)} ${fmtPdfNumber(barY)} l S`,
      );
    }
  } else if (dec.shape === 'circumflex') {
    const halfW = fontSize * 0.15;
    const h = fontSize * 0.125;
    const by = baseTop + fontSize * 0.04;
    ops.push(
      `${fmtPdfNumber(cx - halfW)} ${fmtPdfNumber(by)} m ${fmtPdfNumber(cx)} ${fmtPdfNumber(by + h)} l ${fmtPdfNumber(cx + halfW)} ${fmtPdfNumber(by)} l S`,
    );
    toneY = by + h + fontSize * 0.055;
    if (dec.tone === 'acute') toneX = cx + fontSize * 0.12;
    else if (dec.tone === 'grave') toneX = cx - fontSize * 0.12;
  } else if (dec.shape === 'breve') {
    const halfW = fontSize * 0.15;
    const by = baseTop + fontSize * 0.15;
    const dip = baseTop + fontSize * 0.03;
    ops.push(
      `${fmtPdfNumber(cx - halfW)} ${fmtPdfNumber(by)} m ${fmtPdfNumber(cx - halfW * 0.5)} ${fmtPdfNumber(dip)} ${fmtPdfNumber(cx + halfW * 0.5)} ${fmtPdfNumber(dip)} ${fmtPdfNumber(cx + halfW)} ${fmtPdfNumber(by)} c S`,
    );
    toneY = by + fontSize * 0.055;
    if (dec.tone === 'acute') toneX = cx + fontSize * 0.12;
    else if (dec.tone === 'grave') toneX = cx - fontSize * 0.12;
  } else if (dec.shape === 'horn') {
    const hx = x + width * (dec.uppercase ? 0.84 : 0.86);
    const hy = baseTop - fontSize * 0.03;
    ops.push(
      `${fmtPdfNumber(hx)} ${fmtPdfNumber(hy)} m ${fmtPdfNumber(hx + fontSize * 0.12)} ${fmtPdfNumber(hy + fontSize * 0.05)} ${fmtPdfNumber(hx + fontSize * 0.14)} ${fmtPdfNumber(hy + fontSize * 0.16)} ${fmtPdfNumber(hx + fontSize * 0.04)} ${fmtPdfNumber(hy + fontSize * 0.18)} c S`,
    );
    if (dec.tone && dec.tone !== 'dot') {
      toneX = cx - fontSize * 0.04;
    }
  }

  if (dec.tone === 'acute') {
    ops.push(
      `${fmtPdfNumber(toneX - fontSize * 0.06)} ${fmtPdfNumber(toneY - fontSize * 0.03)} m ${fmtPdfNumber(toneX + fontSize * 0.09)} ${fmtPdfNumber(toneY + fontSize * 0.11)} l S`,
    );
  } else if (dec.tone === 'grave') {
    ops.push(
      `${fmtPdfNumber(toneX + fontSize * 0.06)} ${fmtPdfNumber(toneY - fontSize * 0.03)} m ${fmtPdfNumber(toneX - fontSize * 0.09)} ${fmtPdfNumber(toneY + fontSize * 0.11)} l S`,
    );
  } else if (dec.tone === 'tilde') {
    const hw = fontSize * 0.15;
    ops.push(
      `${fmtPdfNumber(toneX - hw)} ${fmtPdfNumber(toneY + fontSize * 0.02)} m ${fmtPdfNumber(toneX - hw * 0.35)} ${fmtPdfNumber(toneY + fontSize * 0.11)} ${fmtPdfNumber(toneX + hw * 0.35)} ${fmtPdfNumber(toneY - fontSize * 0.05)} ${fmtPdfNumber(toneX + hw)} ${fmtPdfNumber(toneY + fontSize * 0.06)} c S`,
    );
  } else if (dec.tone === 'hook') {
    const r = fontSize * 0.075;
    ops.push(
      `${fmtPdfNumber(toneX - r * 0.7)} ${fmtPdfNumber(toneY + r * 1.4)} m ${fmtPdfNumber(toneX - r * 0.6)} ${fmtPdfNumber(toneY + r * 2.3)} ${fmtPdfNumber(toneX + r * 1.1)} ${fmtPdfNumber(toneY + r * 2.2)} ${fmtPdfNumber(toneX + r * 0.9)} ${fmtPdfNumber(toneY + r * 1.1)} c ${fmtPdfNumber(toneX + r * 0.7)} ${fmtPdfNumber(toneY + r * 0.4)} ${fmtPdfNumber(toneX)} ${fmtPdfNumber(toneY + r * 0.4)} ${fmtPdfNumber(toneX)} ${fmtPdfNumber(toneY - r * 0.2)} c S`,
    );
  } else if (dec.tone === 'dot') {
    const r = Math.max(0.85, fontSize * 0.052);
    const dy = y - fontSize * 0.13;
    const k = r * 0.5523;
    ops.push(
      `${fmtPdfNumber(cx)} ${fmtPdfNumber(dy + r)} m ` +
        `${fmtPdfNumber(cx + k)} ${fmtPdfNumber(dy + r)} ${fmtPdfNumber(cx + r)} ${fmtPdfNumber(dy + k)} ${fmtPdfNumber(cx + r)} ${fmtPdfNumber(dy)} c ` +
        `${fmtPdfNumber(cx + r)} ${fmtPdfNumber(dy - k)} ${fmtPdfNumber(cx + k)} ${fmtPdfNumber(dy - r)} ${fmtPdfNumber(cx)} ${fmtPdfNumber(dy - r)} c ` +
        `${fmtPdfNumber(cx - k)} ${fmtPdfNumber(dy - r)} ${fmtPdfNumber(cx - r)} ${fmtPdfNumber(dy - k)} ${fmtPdfNumber(cx - r)} ${fmtPdfNumber(dy)} c ` +
        `${fmtPdfNumber(cx - r)} ${fmtPdfNumber(dy + k)} ${fmtPdfNumber(cx - k)} ${fmtPdfNumber(dy + r)} ${fmtPdfNumber(cx)} ${fmtPdfNumber(dy + r)} c f`,
    );
  }

  ops.push('Q');
  return ops;
}

/** Renders a single Unicode line with lossless PDF `/ActualText` (UTF-16BE) and crisp vector Vietnamese diacritics. */
export function renderUnicodePdfLine(params: {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  bold?: boolean;
  rgb?: string;
  align?: 'left' | 'center' | 'right';
  pageWidth?: number;
  rightX?: number;
}): string {
  const nfc = params.text.normalize('NFC');
  const bold = Boolean(params.bold);
  const rgb = params.rgb ?? '0.10 0.14 0.22';
  const fontRef = bold ? '/F2' : '/F1';
  const width = measureUnicodeLineWidth(nfc, params.fontSize, bold);
  const startX =
    params.align === 'center'
      ? ((params.pageWidth ?? 595) - width) / 2
      : params.align === 'right'
        ? (params.rightX ?? (params.pageWidth ?? 595) - 50) - width
        : params.x;

  let asciiBase = '';
  const diacriticOps: string[] = [];
  let cursorX = startX;
  for (const ch of nfc) {
    const dec = decomposeChar(ch);
    const adv = charAdvance(ch, params.fontSize, bold);
    asciiBase += dec.base;
    if (dec.shape || dec.tone) {
      diacriticOps.push(
        ...drawDiacriticPaths(dec, cursorX, params.y, adv, params.fontSize, bold, rgb),
      );
    }
    cursorX += adv;
  }

  const lines: string[] = [
    `/Span << /ActualText ${encodePdfUtf16BeHex(nfc)} >> BDC`,
    `BT ${rgb} rg ${fontRef} ${fmtPdfNumber(params.fontSize)} Tf ${fmtPdfNumber(startX)} ${fmtPdfNumber(params.y)} Td (${escapePdfLiteral(asciiBase)}) Tj ET`,
    ...diacriticOps,
    'EMC',
  ];
  return lines.join('\n');
}

/** Builds a byte-accurate single-page PDF-1.4 document with Helvetica Regular (/F1), Bold (/F2), and UTF-16BE metadata. */
export function buildPdf14Document(params: {
  ops: readonly string[];
  pageWidth?: number;
  pageHeight?: number;
  title: string;
  subject: string;
  creator: string;
}): Buffer {
  const pageWidth = params.pageWidth ?? 595;
  const pageHeight = params.pageHeight ?? 842;
  const streamBody = params.ops.join('\n');
  const streamBytes = Buffer.byteLength(streamBody, 'latin1');

  const infoTitle = encodePdfUtf16BeHex(params.title);
  const infoSubject = encodePdfUtf16BeHex(params.subject);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `7 0 obj\n<< /Title ${infoTitle} /Subject ${infoSubject} /Author (FluentDuo) /Creator (${escapePdfLiteral(params.creator)}) >>\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
