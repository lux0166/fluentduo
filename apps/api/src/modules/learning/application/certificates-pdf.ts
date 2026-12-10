import type { Skill } from '../learning.public';
import {
  buildPdf14Document,
  decodePdfUtf16BeHex,
  encodePdfUtf16BeHex,
  extractPdfActualText,
  fitUnicodeFontSize,
  fmtPdfNumber as fmt,
  renderUnicodePdfLine as renderUnicodeLine,
} from '../../../shared/pdf/vietnamese-pdf';

export { decodePdfUtf16BeHex, encodePdfUtf16BeHex };
export const extractCertificatePdfActualText = extractPdfActualText;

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
      fontSize: fitUnicodeFontSize(data.studentName, 470, 24, 14, true),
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
      fontSize: fitUnicodeFontSize(data.courseTitle, 470, 16.5, 11.5, true),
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
      fontSize: fitUnicodeFontSize(cefrDisplay, 158, 17, 10.5, true),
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

  return buildPdf14Document({
    ops,
    pageWidth,
    pageHeight,
    title: `Chứng chỉ hoàn thành - ${data.studentName}`,
    subject: `${data.courseTitle} (${data.certificateCode}) · CEFR ${data.cefrAchieved ?? 'N/A'}`,
    creator: 'FluentDuo Academic Engine',
  });
}
