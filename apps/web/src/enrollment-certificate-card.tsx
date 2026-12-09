import { useState } from 'react';
import { Link } from 'react-router';
import { IconAward, IconDownload, IconExternalLink } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Output, Role } from './api';
import { fullDay } from './dates';
import { resolveCertificateEligibilitySummary } from './progress-timeline-api';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Notice } from './ui';

type EnrollmentCertificateStatus = Output<'/api/v1/enrollments/{id}/certificates'>;
type CourseCertificate = NonNullable<EnrollmentCertificateStatus['certificate']>;

function isValidCertStatus(data: unknown): data is EnrollmentCertificateStatus {
  return (
    typeof data === 'object' &&
    data !== null &&
    'eligibility' in data &&
    typeof (data as { eligibility?: { eligible?: unknown } }).eligibility?.eligible === 'boolean'
  );
}

export function EnrollmentCertificateCard({
  enrollmentId,
  role,
}: {
  enrollmentId: string;
  role: Role;
}) {
  const action = useAction();
  const [notice, setNotice] = useState('');
  const certLoad = useLoad(`enrollment-cert:${enrollmentId}`, async (signal) => {
    const data = await request<unknown>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/certificates`,
      { signal },
    ).catch(() => null);
    return isValidCertStatus(data) ? data : null;
  });

  if (certLoad.result.state !== 'ready' || !certLoad.result.data) {
    return null;
  }

  const { certificate, eligibility } = certLoad.result.data;

  async function handleIssue() {
    setNotice('');
    await action.run(async () => {
      const issued = await request<CourseCertificate>(
        `/enrollments/${encodeURIComponent(enrollmentId)}/certificates`,
        { method: 'POST', body: {} },
      );
      setNotice(`Đã cấp chứng chỉ hoàn thành khóa học (${issued.certificate_code}).`);
      certLoad.reload();
    });
  }

  async function handleDownloadPdf(cert: CourseCertificate) {
    setNotice('');
    await action.run(async () => {
      const response = await fetch(
        `/api/v1/certificates/${encodeURIComponent(cert.id)}/download.pdf`,
        { credentials: 'same-origin' },
      );
      if (!response.ok) {
        throw new Error('Không thể tải xuống chứng chỉ PDF.');
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
      const asciiMatch = /filename="([^"]+)"/i.exec(disposition);
      const downloadName = utf8Match?.[1]
        ? decodeURIComponent(utf8Match[1])
        : (asciiMatch?.[1] ?? `${cert.certificate_code}.pdf`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    });
  }

  const canSelfOrStaffIssue = !certificate && (eligibility.eligible || role === 'admin');
  const summary = resolveCertificateEligibilitySummary(eligibility);

  return (
    <Card
      aria-label="Chứng chỉ hoàn thành khóa học"
      data-testid="enrollment-certificate-card"
      className="mt-5"
    >
      <CardHeader className="items-center">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-foreground">
            <IconAward size={18} stroke={1.75} aria-hidden="true" />
          </span>
          <div>
            <CardTitle>Chứng chỉ hoàn thành khóa học</CardTitle>
            <p className="text-xs text-muted-foreground">
              Cấp sau khi hoàn tất chặng lộ trình khóa học hoặc PCE Stage 5/6 và đạt mục tiêu CEFR.
            </p>
          </div>
        </div>
        <CardAction>
          {certificate ? (
            <Badge variant={certificate.revoked_at ? 'destructive' : 'success'}>
              {certificate.revoked_at ? 'Đã thu hồi' : 'Đã cấp'}
            </Badge>
          ) : (
            <Badge variant={eligibility.eligible ? 'success' : 'secondary'}>
              {eligibility.eligible ? 'Đủ điều kiện cấp' : 'Đang hoàn thiện'}
            </Badge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {notice && <Notice>{notice}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}

        {certificate ? (
          <>
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Mã chứng chỉ</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {certificate.certificate_code}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Trình độ CEFR đạt được</dt>
                <dd className="font-semibold text-foreground">
                  {certificate.cefr_achieved ?? 'Hoàn thành'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Ngày cấp</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {fullDay(certificate.issued_at)}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              {!certificate.revoked_at && (
                <Button
                  type="button"
                  disabled={action.busy}
                  onClick={() => void handleDownloadPdf(certificate)}
                  data-testid="certificate-download-pdf"
                >
                  <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  Tải chứng chỉ PDF
                </Button>
              )}
              <Button variant="outline" asChild>
                <Link
                  to={`/chung-chi/${encodeURIComponent(certificate.certificate_code)}`}
                  data-testid="certificate-public-link"
                >
                  <IconExternalLink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  Trang xác thực công khai
                </Link>
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                <span>
                  Tiến độ: <strong className="text-foreground">{summary.stagesLabel}</strong> ·{' '}
                  {summary.reassessmentLabel}
                </span>
                {summary.cefrLabel && (
                  <span className="text-xs tabular-nums">{summary.cefrLabel}</span>
                )}
              </div>
              {canSelfOrStaffIssue && (
                <Button
                  type="button"
                  disabled={action.busy}
                  onClick={() => void handleIssue()}
                  data-testid="certificate-issue-button"
                >
                  <IconAward data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  {action.busy
                    ? 'Đang cấp…'
                    : role === 'admin'
                      ? 'Cấp chứng chỉ hoàn thành'
                      : 'Nhận chứng chỉ hoàn thành'}
                </Button>
              )}
            </div>
            {summary.missingRequirements.length > 0 && (
              <ul
                className="m-0 flex list-disc flex-col gap-1 rounded-lg border border-border bg-muted/30 py-2.5 pr-3 pl-7 text-xs text-muted-foreground"
                data-testid="certificate-eligibility-reasons"
              >
                {summary.missingRequirements.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
