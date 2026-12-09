import type { Skill } from '../learning.public';

export interface CertificatePdfData {
  certificateCode: string;
  studentName: string;
  courseTitle: string;
  cefrAchieved: string | null;
  issuedAt: string;
  skillScores?: Partial<Record<Skill, number | null>> | null | undefined;
  totalStudyHours?: number | null | undefined;
  completionPath?: 'legacy' | 'pce' | 'hybrid' | null | undefined;
}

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

function fmt(n: number): string {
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

/**
 * Extracts all PDF 1.4 `/ActualText <FEFF...>` Unicode strings from a certificate PDF buffer.
 * Used to verify lossless Vietnamese UTF-8 preservation with zero stripped diacritics.
 */
export function extractCertificatePdfActualText(pdfBuffer: Buffer): string[] {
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
  const baseWidth = HELVETICA_WIDTHS[dec.base] ?? 556;
  const boldFactor = bold ? 1.04 : 1.0;
  return (baseWidth * boldFactor * fontSize) / 1000;
}

function measureTextWidth(text: string, fontSize: number, bold: boolean): number {
  const nfc = text.normalize('NFC');
  let total = 0;
  for (const ch of nfc) {
    total += charAdvance(ch, fontSize, bold);
  }
  return total;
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
  const sw = Math.max(0.65, fontSize * (bold ? 0.085 : 0.068));
  const baseTop = y + fontSize * (dec.uppercase ? 0.74 : 0.55);
  let toneY = baseTop + fontSize * 0.12;
  let toneX = cx;

  ops.push(`q ${rgbStroke} RG ${rgbStroke} rg ${fmt(sw)} w 1 J 1 j`);

  if (dec.shape === 'bar') {
    if (dec.uppercase) {
      // Horizontal stroke across left vertical stem of 'Đ'
      const barY = y + fontSize * 0.37;
      ops.push(
        `${fmt(x - fontSize * 0.04)} ${fmt(barY)} m ${fmt(x + width * 0.48)} ${fmt(barY)} l S`,
      );
    } else {
      // Horizontal stroke across upper stem of 'đ'
      const barY = y + fontSize * 0.62;
      ops.push(`${fmt(x + width * 0.34)} ${fmt(barY)} m ${fmt(x + width * 1.06)} ${fmt(barY)} l S`);
    }
  } else if (dec.shape === 'circumflex') {
    const halfW = fontSize * 0.16;
    const h = fontSize * 0.13;
    const by = baseTop + fontSize * 0.05;
    ops.push(
      `${fmt(cx - halfW)} ${fmt(by)} m ${fmt(cx)} ${fmt(by + h)} l ${fmt(cx + halfW)} ${fmt(by)} l S`,
    );
    toneY = by + h + fontSize * 0.06;
    if (dec.tone === 'acute') toneX = cx + fontSize * 0.13;
    else if (dec.tone === 'grave') toneX = cx - fontSize * 0.13;
  } else if (dec.shape === 'breve') {
    const halfW = fontSize * 0.16;
    const by = baseTop + fontSize * 0.16;
    const dip = baseTop + fontSize * 0.03;
    ops.push(
      `${fmt(cx - halfW)} ${fmt(by)} m ${fmt(cx - halfW * 0.5)} ${fmt(dip)} ${fmt(cx + halfW * 0.5)} ${fmt(dip)} ${fmt(cx + halfW)} ${fmt(by)} c S`,
    );
    toneY = by + fontSize * 0.06;
    if (dec.tone === 'acute') toneX = cx + fontSize * 0.14;
    else if (dec.tone === 'grave') toneX = cx - fontSize * 0.14;
  } else if (dec.shape === 'horn') {
    // Vietnamese horn attached to upper-right shoulder of o/u/O/U
    const hx = x + width * 0.88;
    const hy = baseTop - fontSize * 0.04;
    ops.push(
      `${fmt(hx)} ${fmt(hy)} m ${fmt(hx + fontSize * 0.13)} ${fmt(hy + fontSize * 0.05)} ${fmt(hx + fontSize * 0.15)} ${fmt(hy + fontSize * 0.17)} ${fmt(hx + fontSize * 0.05)} ${fmt(hy + fontSize * 0.19)} c S`,
    );
  }

  if (dec.tone === 'acute') {
    ops.push(
      `${fmt(toneX - fontSize * 0.06)} ${fmt(toneY - fontSize * 0.03)} m ${fmt(toneX + fontSize * 0.09)} ${fmt(toneY + fontSize * 0.11)} l S`,
    );
  } else if (dec.tone === 'grave') {
    ops.push(
      `${fmt(toneX + fontSize * 0.06)} ${fmt(toneY - fontSize * 0.03)} m ${fmt(toneX - fontSize * 0.09)} ${fmt(toneY + fontSize * 0.11)} l S`,
    );
  } else if (dec.tone === 'tilde') {
    const hw = fontSize * 0.15;
    ops.push(
      `${fmt(toneX - hw)} ${fmt(toneY + fontSize * 0.02)} m ${fmt(toneX - hw * 0.35)} ${fmt(toneY + fontSize * 0.11)} ${fmt(toneX + hw * 0.35)} ${fmt(toneY - fontSize * 0.05)} ${fmt(toneX + hw)} ${fmt(toneY + fontSize * 0.06)} c S`,
    );
  } else if (dec.tone === 'hook') {
    // Vietnamese dấu hỏi (small question-mark-like hook above)
    const r = fontSize * 0.075;
    ops.push(
      `${fmt(toneX - r * 0.7)} ${fmt(toneY + r * 1.4)} m ${fmt(toneX - r * 0.6)} ${fmt(toneY + r * 2.3)} ${fmt(toneX + r * 1.1)} ${fmt(toneY + r * 2.2)} ${fmt(toneX + r * 0.9)} ${fmt(toneY + r * 1.1)} c ${fmt(toneX + r * 0.7)} ${fmt(toneY + r * 0.4)} ${fmt(toneX)} ${fmt(toneY + r * 0.4)} ${fmt(toneX)} ${fmt(toneY - r * 0.2)} c S`,
    );
  } else if (dec.tone === 'dot') {
    // Vietnamese dấu nặng (filled dot below baseline)
    const r = Math.max(0.85, fontSize * 0.052);
    const dy = y - fontSize * 0.13;
    const k = r * 0.5523;
    ops.push(
      `${fmt(cx)} ${fmt(dy + r)} m ` +
        `${fmt(cx + k)} ${fmt(dy + r)} ${fmt(cx + r)} ${fmt(dy + k)} ${fmt(cx + r)} ${fmt(dy)} c ` +
        `${fmt(cx + r)} ${fmt(dy - k)} ${fmt(cx + k)} ${fmt(dy - r)} ${fmt(cx)} ${fmt(dy - r)} c ` +
        `${fmt(cx - k)} ${fmt(dy - r)} ${fmt(cx - r)} ${fmt(dy - k)} ${fmt(cx - r)} ${fmt(dy)} c ` +
        `${fmt(cx - r)} ${fmt(dy + k)} ${fmt(cx - k)} ${fmt(dy + r)} ${fmt(cx)} ${fmt(dy + r)} c f`,
    );
  }

  ops.push('Q');
  return ops;
}

function renderUnicodeLine(params: {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  bold?: boolean;
  rgb?: string;
  align?: 'left' | 'center';
  pageWidth?: number;
}): string {
  const nfc = params.text.normalize('NFC');
  const bold = Boolean(params.bold);
  const rgb = params.rgb ?? '0.10 0.14 0.22';
  const fontRef = bold ? '/F2' : '/F1';
  const width = measureTextWidth(nfc, params.fontSize, bold);
  const startX = params.align === 'center' ? ((params.pageWidth ?? 595) - width) / 2 : params.x;

  // Build plain ASCII base string + exact diacritic overlay paths inside a Marked Content /ActualText span.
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
    `BT ${rgb} rg ${fontRef} ${fmt(params.fontSize)} Tf ${fmt(startX)} ${fmt(params.y)} Td (${escapePdfLiteral(asciiBase)}) Tj ET`,
    ...diacriticOps,
    'EMC',
  ];
  return lines.join('\n');
}

function formatIssuedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Pure TypeScript PDF-1.4 Vietnamese UTF-8 course completion certificate generator:
 * - Zero external dependencies, exact byte-accurate xref table.
 * - Full Vietnamese Unicode fidelity via PDF-1.4 Marked Content `/ActualText` (UTF-16BE BOM)
 *   plus precision AFM-aligned Helvetica glyphs & crisp vector Vietnamese diacritics (`Đ/đ`,
 *   circumflex, breve, horn, acute, grave, hook, tilde, dot below) — ZERO ASCII stripping.
 * - Renders achieved CEFR level, 4-skill breakdown, cumulative 1-on-1 study hours, and
 *   certificate verification code.
 */
export function buildCertificatePdfBuffer(data: CertificatePdfData): Buffer {
  const pageWidth = 595;
  const pageHeight = 842;
  const navy = '0.106 0.212 0.365'; // #1B365D
  const coral = '0.847 0.349 0.290'; // #D8594A
  const ink = '0.11 0.15 0.24';
  const muted = '0.38 0.44 0.53';
  const borderGray = '0.84 0.87 0.91';
  const cardBg = '0.969 0.976 0.988';

  const ops: string[] = [];

  // Outer frame + navy top band + coral accent rule
  ops.push(`q ${navy} rg 0 742 595 100 re f Q`);
  ops.push(`q ${coral} rg 0 738 595 4 re f Q`);
  ops.push(`q ${borderGray} RG 1.2 w 28 28 539 786 re S Q`);
  ops.push(`q ${borderGray} RG 0.5 w 34 34 527 774 re S Q`);

  // Header brand + bilingual certificate title
  ops.push(
    renderUnicodeLine({
      text: 'FLUENTDUO · CHỨNG CHỈ HOÀN THÀNH KHÓA HỌC 1-1',
      x: 50,
      y: 794,
      fontSize: 11,
      bold: true,
      rgb: '0.92 0.95 1.0',
      align: 'center',
      pageWidth,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: 'CERTIFICATE OF COMPLETION',
      x: 50,
      y: 762,
      fontSize: 21,
      bold: true,
      rgb: '1 1 1',
      align: 'center',
      pageWidth,
    }),
  );

  // Certificate code line
  ops.push(
    renderUnicodeLine({
      text: `Mã chứng chỉ / Certificate Code: ${data.certificateCode}`,
      x: 50,
      y: 706,
      fontSize: 10.5,
      bold: false,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );

  // Recipient block
  ops.push(
    renderUnicodeLine({
      text: 'Chứng nhận học viên / This certifies that',
      x: 50,
      y: 662,
      fontSize: 11.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: data.studentName,
      x: 50,
      y: 622,
      fontSize: 24,
      bold: true,
      rgb: navy,
      align: 'center',
      pageWidth,
    }),
  );

  // Accent divider below recipient name
  ops.push(`q ${coral} RG 1.5 w 190 606 m 405 606 l S Q`);

  // Course completion line
  ops.push(
    renderUnicodeLine({
      text: 'Đã hoàn thành xuất sắc chương trình học tiếng Anh 1-1',
      x: 50,
      y: 576,
      fontSize: 11.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: data.courseTitle,
      x: 50,
      y: 544,
      fontSize: 16.5,
      bold: true,
      rgb: ink,
      align: 'center',
      pageWidth,
    }),
  );

  // Achievement metrics summary card (CEFR + 1-on-1 Study Hours + Issued Date)
  ops.push(`q ${cardBg} rg ${borderGray} RG 0.8 w 56 446 483 74 re B Q`);

  const cefrDisplay = data.cefrAchieved ?? 'Đạt chuẩn hoàn thành';
  ops.push(
    renderUnicodeLine({
      text: 'Cấp độ CEFR đạt được',
      x: 74,
      y: 498,
      fontSize: 9.5,
      rgb: muted,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: cefrDisplay,
      x: 74,
      y: 470,
      fontSize: 17,
      bold: true,
      rgb: navy,
    }),
  );

  const hoursVal =
    typeof data.totalStudyHours === 'number' && Number.isFinite(data.totalStudyHours)
      ? `${Math.round(data.totalStudyHours * 10) / 10} giờ`
      : 'Đã hoàn thành';
  ops.push(
    renderUnicodeLine({
      text: 'Tổng số giờ học 1-1',
      x: 248,
      y: 498,
      fontSize: 9.5,
      rgb: muted,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: hoursVal,
      x: 248,
      y: 470,
      fontSize: 15,
      bold: true,
      rgb: ink,
    }),
  );

  ops.push(
    renderUnicodeLine({
      text: 'Ngày cấp / Issued',
      x: 410,
      y: 498,
      fontSize: 9.5,
      rgb: muted,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: formatIssuedDate(data.issuedAt),
      x: 410,
      y: 470,
      fontSize: 14,
      bold: true,
      rgb: ink,
    }),
  );

  // 4-Skill Score Breakdown Panel
  ops.push(
    renderUnicodeLine({
      text: 'Bảng điểm 4 kỹ năng / 4-Skill Competency Breakdown',
      x: 56,
      y: 414,
      fontSize: 11.5,
      bold: true,
      rgb: navy,
    }),
  );

  const skillMeta: Array<{ key: Skill; label: string }> = [
    { key: 'listening', label: 'Nghe (Listening)' },
    { key: 'speaking', label: 'Nói (Speaking)' },
    { key: 'reading', label: 'Đọc (Reading)' },
    { key: 'writing', label: 'Viết (Writing)' },
  ];
  const scores = data.skillScores ?? {};
  const colWidth = 115;
  const startColX = 56;
  const boxY = 330;
  const boxH = 72;

  for (let i = 0; i < skillMeta.length; i++) {
    const meta = skillMeta[i];
    if (!meta) continue;
    const bx = startColX + i * (colWidth + 7.6);
    const rawScore = scores[meta.key];
    const scoreText =
      typeof rawScore === 'number' && Number.isFinite(rawScore)
        ? `${Math.round(rawScore * 10) / 10}`
        : '—';
    ops.push(`q ${cardBg} rg ${borderGray} RG 0.8 w ${fmt(bx)} ${boxY} ${colWidth} ${boxH} re B Q`);
    ops.push(
      renderUnicodeLine({
        text: meta.label,
        x: bx + 10,
        y: boxY + 48,
        fontSize: 9,
        rgb: muted,
      }),
    );
    ops.push(
      renderUnicodeLine({
        text: scoreText,
        x: bx + 10,
        y: boxY + 18,
        fontSize: 18,
        bold: true,
        rgb: navy,
      }),
    );
  }

  // Completion path note
  const pathNote =
    data.completionPath === 'pce'
      ? 'Lộ trình đánh giá: Chương trình cá nhân hóa PCE (Giai đoạn 5–6)'
      : data.completionPath === 'hybrid'
        ? 'Lộ trình đánh giá: Hoàn thành lộ trình học tập & PCE chuẩn hóa'
        : 'Lộ trình đánh giá: Hoàn thành đầy đủ chặng học tập & tái đánh giá';
  ops.push(
    renderUnicodeLine({
      text: pathNote,
      x: 56,
      y: 288,
      fontSize: 10,
      rgb: muted,
    }),
  );

  // Signature / Verification Footer
  ops.push(`q ${borderGray} RG 0.8 w 56 175 m 240 175 l S Q`);
  ops.push(
    renderUnicodeLine({
      text: 'Hội đồng Học thuật FluentDuo',
      x: 56,
      y: 158,
      fontSize: 10.5,
      bold: true,
      rgb: ink,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: 'Academic Verification Board',
      x: 56,
      y: 142,
      fontSize: 9,
      rgb: muted,
    }),
  );

  ops.push(
    renderUnicodeLine({
      text: `Xác thực trực tuyến tại: fluentduo.tech · Mã ${data.certificateCode}`,
      x: 56,
      y: 84,
      fontSize: 9.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );
  ops.push(
    renderUnicodeLine({
      text: `Issued timestamp (UTC): ${data.issuedAt}`,
      x: 56,
      y: 66,
      fontSize: 8.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );

  const streamBody = ops.join('\n');
  const streamBytes = Buffer.byteLength(streamBody, 'latin1');

  const infoTitle = encodePdfUtf16BeHex(`Chứng chỉ hoàn thành - ${data.studentName}`);
  const infoSubject = encodePdfUtf16BeHex(
    `${data.courseTitle} (${data.certificateCode}) · CEFR ${data.cefrAchieved ?? 'N/A'}`,
  );

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `7 0 obj\n<< /Title ${infoTitle} /Subject ${infoSubject} /Author (FluentDuo) /Creator (FluentDuo Academic Engine) >>\nendobj\n`,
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
