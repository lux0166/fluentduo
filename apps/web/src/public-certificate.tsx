import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  IconArrowLeft,
  IconAward,
  IconCircleCheck,
  IconCircleX,
  IconSearch,
} from '@tabler/icons-react';
import type { Output } from './api';
import { fullDay } from './dates';
import { PublicCatalogFooter } from './public-catalog';
import { PublicPage, PublicStatus } from './public-page';
import { Badge } from './components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import './public-catalog.css';

type PublicCertificate = Output<'/api/v1/public/certificates/{code}'>;

export type PublicCertificateResult =
  { status: 'ready'; data: PublicCertificate } | { status: 'not_found' } | { status: 'error' };

async function drainResponseBody(res: Response): Promise<void> {
  try {
    if (typeof res.text === 'function') {
      await res.text();
    }
  } catch {
    // Fall through to cancel if reading failed or aborted.
  }
  if (res.body && !res.bodyUsed && typeof res.body.cancel === 'function') {
    await res.body.cancel().catch(() => undefined);
  }
}

export async function fetchPublicCertificate(
  code: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<PublicCertificateResult> {
  const res = await fetchImpl(`/api/v1/public/certificates/${encodeURIComponent(code)}`, {
    ...(signal ? { signal } : {}),
  });
  if (res.status === 404) {
    await drainResponseBody(res);
    return { status: 'not_found' };
  }
  if (!res.ok) {
    await drainResponseBody(res);
    return { status: 'error' };
  }
  const data = (await res.json()) as PublicCertificate;
  return { status: 'ready', data };
}

export function PublicCertificateLookupPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Tra cứu chứng chỉ · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Hãy nhập mã chứng chỉ cần xác thực.');
      return;
    }
    setError('');
    navigate(`/chung-chi/${encodeURIComponent(trimmed)}`);
  }

  return (
    <PublicPage
      id="public-certificate-lookup"
      layout="legal-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-4">
        <div className="flex flex-col gap-2">
          <Link className="journey-text-link" to="/">
            <IconArrowLeft size={16} aria-hidden="true" />
            Về trang giới thiệu
          </Link>
          <h1 className="public-title">Tra cứu và xác thực chứng chỉ</h1>
          <p className="catalog-lead">
            Nhập mã chứng chỉ in trên bản cấp của học viên để kiểm tra trạng thái hợp lệ trực tiếp
            từ hệ thống FluentDuo.
          </p>
        </div>

        <Card data-testid="public-certificate-lookup-card">
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-foreground">
                <IconAward size={20} stroke={1.75} aria-hidden="true" />
              </span>
              <div>
                <CardTitle>Kiểm tra mã chứng chỉ</CardTitle>
                <p className="text-xs text-muted-foreground">Ví dụ định dạng mã: FD-2026-CERT01</p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="certificate-code-input"
                  className="text-sm font-medium text-foreground"
                >
                  Mã chứng chỉ
                </label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Input
                    id="certificate-code-input"
                    type="text"
                    value={code}
                    onChange={(event) => {
                      setCode(event.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Nhập mã chứng chỉ (ví dụ: FD-2026-CERT01)"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    className="h-11 font-mono"
                  />
                  <button type="submit" className="journey-button button-primary shrink-0">
                    <IconSearch size={17} aria-hidden="true" />
                    Xác thực
                  </button>
                </div>
                {error && (
                  <p role="alert" className="m-0 text-sm text-destructive">
                    {error}
                  </p>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </PublicPage>
  );
}

export function PublicCertificatePage() {
  const { code = '' } = useParams<{ code: string }>();
  const [state, setState] = useState<{ status: 'loading' } | PublicCertificateResult>({
    status: 'loading',
  });

  useEffect(() => {
    const controller = new AbortController();
    document.title = `Xác thực chứng chỉ ${code} · FluentDuo`;
    setState({ status: 'loading' });
    void fetchPublicCertificate(code, controller.signal)
      .then((nextState) => {
        if (!controller.signal.aborted) {
          setState(nextState);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          void err;
          setState({ status: 'error' });
        }
      });
    return () => controller.abort();
  }, [code]);

  if (state.status === 'loading') {
    return <PublicStatus title="Đang xác thực chứng chỉ…" loading />;
  }

  if (state.status === 'not_found') {
    return (
      <PublicStatus
        title="Không tìm thấy chứng chỉ"
        actions={
          <>
            <Link to="/tra-cuu-chung-chi" className="journey-button button-primary">
              Tra cứu mã khác
            </Link>
            <Link to="/" className="journey-button button-outline">
              Về trang chủ
            </Link>
          </>
        }
      >
        <p>Mã chứng chỉ “{code}” không tồn tại trong hệ thống FluentDuo.</p>
      </PublicStatus>
    );
  }

  if (state.status === 'error') {
    return (
      <PublicStatus
        title="Chưa thể xác thực chứng chỉ"
        actions={
          <>
            <Link to="/tra-cuu-chung-chi" className="journey-button button-primary">
              Tra cứu mã khác
            </Link>
            <Link to="/" className="journey-button button-outline">
              Về trang chủ
            </Link>
          </>
        }
      >
        <p>Đã có lỗi kết nối khi tra cứu mã chứng chỉ. Hãy tải lại trang để thử lại.</p>
      </PublicStatus>
    );
  }

  const cert = state.data;

  return (
    <PublicPage
      id="public-certificate"
      layout="legal-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-4">
        <Card data-testid="public-certificate-card">
          <CardHeader className="items-center border-b border-border pb-4">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-foreground">
                <IconAward size={20} stroke={1.75} aria-hidden="true" />
              </span>
              <div>
                <CardTitle>Chứng chỉ hoàn thành khóa học</CardTitle>
                <p className="text-xs text-muted-foreground font-mono">{cert.certificate_code}</p>
              </div>
            </div>
            <Badge
              variant={cert.valid ? 'success' : 'destructive'}
              icon={
                cert.valid ? (
                  <IconCircleCheck size={14} stroke={2} aria-hidden="true" />
                ) : (
                  <IconCircleX size={14} stroke={2} aria-hidden="true" />
                )
              }
            >
              {cert.valid ? 'Chứng chỉ hợp lệ' : 'Chứng chỉ đã thu hồi'}
            </Badge>
          </CardHeader>
          <CardContent className="pt-4">
            <dl className="divide-y divide-border text-sm">
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Học viên</dt>
                <dd className="font-semibold text-foreground">{cert.student_name_snapshot}</dd>
              </div>
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Khóa học</dt>
                <dd className="font-medium text-foreground">{cert.course_title_snapshot}</dd>
              </div>
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Trình độ CEFR đạt được</dt>
                <dd className="font-medium text-foreground">
                  {cert.cefr_achieved ?? 'Hoàn thành chương trình'}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Ngày cấp</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {fullDay(cert.issued_at)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <div>
          <Link className="journey-text-link" to="/tra-cuu-chung-chi">
            <IconArrowLeft size={16} aria-hidden="true" />
            Tra cứu mã chứng chỉ khác
          </Link>
        </div>
      </div>
    </PublicPage>
  );
}
