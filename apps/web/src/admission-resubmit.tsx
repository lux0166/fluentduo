import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { IconArrowLeft, IconArrowRight, IconCheck } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import { PublicPage } from './public-page';
import { serverFields } from './setup-forms';
import { Field, LoadState, Notice } from './ui';
import './registration.css';

type ResubmitInfo = Output<'/api/v1/admissions/resubmit'>;
type ResubmitReceipt = Output<'/api/v1/admissions/resubmit', 'post', 200>;

const fieldMessages: Record<string, string> = {
  motivation: 'Nhập nội dung tối đa 2.000 ký tự.',
  availability: 'Nhập thời gian có thể sắp xếp, tối đa 500 ký tự.',
  specialties: 'Nhập chuyên môn giảng dạy từ 1 đến 500 ký tự.',
  experience_years: 'Nhập số năm từ 0 đến 60. Chưa có kinh nghiệm, hãy nhập 0.',
  profile_url: 'Dùng đường dẫn HTTPS đầy đủ đến hồ sơ hoặc tài liệu của bạn.',
};

function readTokenFromHash(): string {
  const hash = window.location.hash;
  if (!hash.startsWith('#')) return '';
  return (new URLSearchParams(hash.slice(1)).get('token') ?? '').trim();
}

export function AdmissionResubmitPage() {
  const action = useAction();
  const { hash } = useLocation();
  const [token, setToken] = useState(readTokenFromHash);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<ResubmitReceipt>();
  const formRef = useRef<HTMLFormElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const fieldToFocus = useRef('');

  useLayoutEffect(() => {
    function syncAndClearHash() {
      const fromHash = readTokenFromHash();
      if (fromHash) {
        setToken((prev) => {
          if (prev !== fromHash) {
            setReceipt(undefined);
            setErrors({});
          }
          return fromHash;
        });
      }
      if (window.location.hash) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search,
        );
      }
    }
    syncAndClearHash();
    window.addEventListener('hashchange', syncAndClearHash);
    return () => window.removeEventListener('hashchange', syncAndClearHash);
  }, [hash]);

  useEffect(() => {
    document.title = 'Bổ sung hồ sơ · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (receipt) successRef.current?.focus();
  }, [receipt]);

  useEffect(() => {
    if (action.busy || !fieldToFocus.current) return;
    formRef.current?.querySelector<HTMLElement>('#' + fieldToFocus.current)?.focus();
    fieldToFocus.current = '';
  }, [action.busy]);

  const loaded = useLoad(token ? `admission-resubmit:${token}` : '', async (signal) => {
    if (!token) return null;
    return request<ResubmitInfo>('/admissions/resubmit?token=' + encodeURIComponent(token), {
      signal,
    });
  });

  const info = loaded.result.state === 'ready' ? loaded.result.data : null;
  const tutor = info?.kind === 'tutor';

  return (
    <PublicPage
      id="admission-resubmit-main"
      layout="registration-layout"
      navigation="home"
      footer={
        <footer className="shell registration-footer">
          <span>© {new Date().getFullYear()} FluentDuo</span>
          <Link className="journey-text-link" to="/">
            Về trang giới thiệu
            <IconArrowRight size={16} aria-hidden="true" />
          </Link>
        </footer>
      }
    >
      <div className="registration-intro">
        <Link className="journey-text-link" to="/">
          <IconArrowLeft size={17} aria-hidden="true" />
          Về trang giới thiệu
        </Link>
        <h1 className="public-title">Bổ sung thông tin hồ sơ</h1>
        <p>
          Cập nhật thông tin theo yêu cầu của đội ngũ xét duyệt FluentDuo để tiếp tục xem xét hồ sơ
          của bạn.
        </p>
      </div>

      <section className="registration-card" aria-labelledby="resubmit-title">
        {!token ? (
          <div className="flex flex-col gap-4">
            <h2 id="resubmit-title">Thiếu mã bổ sung hồ sơ</h2>
            <Notice error>
              Liên kết bổ sung hồ sơ không hợp lệ hoặc thiếu mã xác thực. Vui lòng mở đúng liên kết
              trong email từ FluentDuo.
            </Notice>
            <Link className="journey-button button-primary" to="/">
              Về trang giới thiệu
            </Link>
          </div>
        ) : receipt ? (
          <div className="registration-success">
            <span className="registration-success-icon">
              <IconCheck size={30} aria-hidden="true" />
            </span>
            <h2 id="resubmit-title" ref={successRef} tabIndex={-1}>
              Đã gửi lại hồ sơ bổ sung
            </h2>
            <p>
              FluentDuo đã nhận thông tin mới và đưa hồ sơ của bạn về hàng chờ xét duyệt. Chúng tôi
              sẽ gửi email thông báo ngay khi có kết quả.
            </p>
            <div className="registration-receipt">
              <span>Mã hồ sơ</span>
              <code>{receipt.receipt_code}</code>
            </div>
            <Link className="journey-button button-primary" to="/">
              Về trang giới thiệu
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        ) : loaded.result.state !== 'ready' ? (
          <LoadState
            {...(loaded.result.state === 'error' && {
              message: loaded.result.message,
              retry: loaded.reload,
            })}
          />
        ) : !info ? (
          <Notice error>
            Liên kết bổ sung hồ sơ không hợp lệ, đã hết hạn hoặc đã được sử dụng.
          </Notice>
        ) : (
          <>
            <h2 id="resubmit-title">
              {tutor ? 'Cập nhật hồ sơ ứng tuyển giáo viên' : 'Cập nhật hồ sơ đăng ký học'}
            </h2>
            <p className="registration-description">
              Ứng viên: <strong>{info.display_name}</strong> · Hạn bổ sung:{' '}
              {fullDay(info.expires_at)}
            </p>
            {info.review_note && (
              <Notice>
                <strong>Yêu cầu từ bộ phận xét duyệt:</strong> {info.review_note}
              </Notice>
            )}
            <form
              ref={formRef}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const values = new FormData(form);
                const value = (name: string) => String(values.get(name) ?? '').trim();
                const found: Record<string, string> = {};
                if (!value('motivation')) {
                  found.motivation = tutor ? 'Hãy nhập cách giảng dạy.' : 'Hãy nhập mục tiêu học.';
                }
                if (!value('availability')) {
                  found.availability = 'Hãy nhập thời gian có thể sắp xếp.';
                }
                if (tutor && !value('specialties')) {
                  found.specialties = 'Hãy nhập chuyên môn giảng dạy.';
                }
                if (
                  tutor &&
                  (!value('experience_years') ||
                    !Number.isInteger(Number(value('experience_years'))) ||
                    Number(value('experience_years')) < 0 ||
                    Number(value('experience_years')) > 60)
                ) {
                  found.experience_years =
                    'Nhập số năm từ 0 đến 60. Chưa có kinh nghiệm, hãy nhập 0.';
                }
                if (tutor && value('profile_url')) {
                  try {
                    const url = new URL(value('profile_url'));
                    if (url.protocol !== 'https:' || url.username || url.password) {
                      throw new Error();
                    }
                  } catch {
                    found.profile_url =
                      'Dùng đường dẫn HTTPS đầy đủ đến hồ sơ hoặc tài liệu của bạn.';
                  }
                }
                setErrors(found);
                if (Object.keys(found).length > 0) {
                  form.querySelector<HTMLElement>('#' + Object.keys(found)[0])?.focus();
                  return;
                }

                const body: Input<'/api/v1/admissions/resubmit'> = {
                  token,
                  motivation: value('motivation'),
                  availability: value('availability'),
                  ...(tutor
                    ? {
                        specialties: value('specialties'),
                        experience_years: Number(value('experience_years')),
                        profile_url: value('profile_url') || null,
                      }
                    : {}),
                };

                void action.run(
                  async () => {
                    const res = await request<ResubmitReceipt>('/admissions/resubmit', {
                      method: 'POST',
                      body,
                    });
                    setReceipt(res);
                  },
                  (caught) => {
                    const fields = serverFields(caught, fieldMessages);
                    if (Object.keys(fields).length) {
                      fieldToFocus.current = Object.keys(fields)[0] ?? '';
                      setErrors(fields);
                      return '';
                    }
                    return errorMessage(caught);
                  },
                );
              }}
            >
              <fieldset disabled={action.busy}>
                <div className="registration-fields">
                  {tutor && (
                    <div className="form-grid">
                      <Field
                        id="specialties"
                        label="Chuyên môn giảng dạy *"
                        error={errors.specialties ?? ''}
                      >
                        <input
                          id="specialties"
                          name="specialties"
                          defaultValue={info.specialties ?? ''}
                          maxLength={500}
                          required
                          onChange={() => setErrors((p) => ({ ...p, specialties: '' }))}
                        />
                      </Field>
                      <Field
                        id="experience_years"
                        label="Số năm kinh nghiệm *"
                        error={errors.experience_years ?? ''}
                      >
                        <input
                          id="experience_years"
                          name="experience_years"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={60}
                          step={1}
                          defaultValue={info.experience_years ?? 0}
                          required
                          onChange={() => setErrors((p) => ({ ...p, experience_years: '' }))}
                        />
                      </Field>
                    </div>
                  )}

                  <Field
                    id="motivation"
                    label={
                      tutor
                        ? 'Cách bạn dạy và theo dõi học viên *'
                        : 'Bạn muốn cải thiện điều gì? *'
                    }
                    error={errors.motivation ?? ''}
                  >
                    <textarea
                      id="motivation"
                      name="motivation"
                      rows={4}
                      maxLength={2000}
                      defaultValue={info.motivation}
                      required
                      onChange={() => setErrors((p) => ({ ...p, motivation: '' }))}
                    />
                  </Field>

                  <Field
                    id="availability"
                    label={tutor ? 'Thời gian có thể dạy *' : 'Thời gian có thể học *'}
                    error={errors.availability ?? ''}
                  >
                    <textarea
                      id="availability"
                      name="availability"
                      rows={2}
                      maxLength={500}
                      defaultValue={info.availability}
                      required
                      onChange={() => setErrors((p) => ({ ...p, availability: '' }))}
                    />
                  </Field>

                  {tutor && (
                    <Field
                      id="profile_url"
                      label="Đường dẫn CV hoặc hồ sơ giảng dạy (không bắt buộc)"
                      help="Liên kết cần bắt đầu bằng https:// và cho phép người nhận xem tài liệu."
                      error={errors.profile_url ?? ''}
                    >
                      <input
                        id="profile_url"
                        name="profile_url"
                        type="url"
                        maxLength={2000}
                        defaultValue={info.profile_url ?? ''}
                        onChange={() => setErrors((p) => ({ ...p, profile_url: '' }))}
                      />
                    </Field>
                  )}
                </div>

                {action.error && <Notice error>{action.error}</Notice>}
                <button
                  type="submit"
                  className="journey-button button-primary registration-submit"
                  disabled={action.busy}
                >
                  {action.busy ? 'Đang gửi…' : 'Gửi lại hồ sơ'}
                  <IconArrowRight size={19} aria-hidden="true" />
                </button>
              </fieldset>
            </form>
          </>
        )}
      </section>
    </PublicPage>
  );
}
