import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrandGoogle,
  IconCheck,
  IconClipboardCheck,
  IconSchool,
} from '@tabler/icons-react';
import { request, useAction } from './api';
import type { Input, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { serverFields, validEmail, validPassword } from './setup-forms';
import { Field, Notice, PasswordInput } from './ui';
import { PublicPage } from './public-page';
import { isTrialTrackId, registrationGoalForTrack } from './trial-lesson-data';
import './registration.css';

type Kind = 'student' | 'tutor';
type Receipt = Output<'/api/v1/admissions', 'post', 201>;
const PASSWORD_ERROR = 'Nhập mật khẩu từ 12 đến 128 ký tự.';
const EMAIL_TAKEN = 'Email này đã có tài khoản. Hãy đăng nhập hoặc dùng email khác.';
const fieldMessages: Record<string, string> = {
  display_name: 'Nhập họ và tên từ 1 đến 120 ký tự.',
  email: 'Nhập email đúng định dạng, tối đa 254 ký tự.',
  password: PASSWORD_ERROR,
  specialties: 'Nhập chuyên môn giảng dạy từ 1 đến 500 ký tự.',
  experience_years: 'Nhập số năm từ 0 đến 60. Chưa có kinh nghiệm, hãy nhập 0.',
  motivation: 'Nhập nội dung tối đa 2.000 ký tự.',
  availability: 'Nhập thời gian có thể sắp xếp, tối đa 500 ký tự.',
  profile_url: 'Dùng đường dẫn HTTPS đầy đủ đến hồ sơ hoặc tài liệu của bạn.',
};

export function Registration({ kind }: { kind: Kind }) {
  const tutor = kind === 'tutor';
  const [searchParams] = useSearchParams();
  const goalParam = searchParams.get('goal');
  const resolvedTrackId = isTrialTrackId(goalParam) ? goalParam : undefined;
  const prefilledGoal = !tutor && resolvedTrackId ? registrationGoalForTrack(resolvedTrackId) : '';
  const action = useAction();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [takenEmail, setTakenEmail] = useState('');
  const [receipt, setReceipt] = useState<Receipt>();
  const [copyStatus, setCopyStatus] = useState('');
  const success = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fieldToFocus = useRef('');
  const registrationKey = useRef<string | undefined>(undefined);
  const emailCheck = useRef<AbortController | undefined>(undefined);
  const title = tutor ? 'Đăng ký dạy tiếng Anh tại FluentDuo' : 'Tạo tài khoản học viên';
  useEffect(() => {
    document.title = (tutor ? 'Trở thành giáo viên' : 'Đăng ký học viên') + ' · FluentDuo';
    window.scrollTo(0, 0);
  }, [tutor]);
  useEffect(() => {
    if (receipt) success.current?.focus();
  }, [receipt]);
  useEffect(() => () => emailCheck.current?.abort(), [tutor]);
  useEffect(() => {
    if (action.busy || !fieldToFocus.current) return;
    formRef.current?.querySelector<HTMLElement>('#' + fieldToFocus.current)?.focus();
    fieldToFocus.current = '';
  }, [action.busy]);

  function input(name: string) {
    return {
      id: name,
      name,
      onChange: () => setErrors((previous) => ({ ...previous, [name]: '' })),
    };
  }

  function checkEmail(value: string) {
    const email = value.trim().toLowerCase();
    if (tutor || !validEmail(email) || email === takenEmail) return;
    emailCheck.current?.abort();
    const check = new AbortController();
    emailCheck.current = check;
    const body: Input<'/api/v1/admissions/email-check'> = { email };
    void request<void>('/admissions/email-check', {
      method: 'POST',
      body,
      signal: check.signal,
    }).catch((caught) => {
      if (!check.signal.aborted && errorCode(caught) === 'EMAIL_EXISTS') setTakenEmail(email);
    });
  }

  return (
    <PublicPage
      id="registration-main"
      layout="registration-layout"
      navigation="home"
      footer={
        <footer className="shell registration-footer">
          <span>© {new Date().getFullYear()} FluentDuo</span>
          <Link className="journey-text-link" to={tutor ? '/dang-ky' : '/tro-thanh-giao-vien'}>
            {tutor ? 'Đăng ký học' : 'Trở thành giáo viên'}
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
        <h1 className="public-title">{title}</h1>
        <p>
          {tutor
            ? 'Gửi chuyên môn, kinh nghiệm và lịch có thể dạy. FluentDuo sẽ xem hồ sơ và liên hệ qua email bạn cung cấp.'
            : 'Điền họ tên, email và đặt mật khẩu. Mục tiêu và lịch học sẽ được chọn ngay ở bước bắt đầu.'}
        </p>
      </div>
      <section className="registration-card" aria-labelledby="registration-title">
        {receipt ? (
          <div className="registration-success">
            <span className="registration-success-icon">
              <IconCheck size={30} aria-hidden="true" />
            </span>
            <h2 id="registration-title" ref={success} tabIndex={-1}>
              {tutor ? 'Đã nhận hồ sơ của bạn' : 'Đã nhận đăng ký của bạn'}
            </h2>
            <p>
              {tutor
                ? 'FluentDuo sẽ xem hồ sơ và liên hệ qua email bạn đã điền. Bạn nhận tài khoản giáo viên sau khi hồ sơ được duyệt.'
                : 'Mở liên kết trong email xác minh từ FluentDuo và nhấn Xác minh và bắt đầu để kích hoạt tài khoản. Hãy kiểm tra cả thư rác.'}
            </p>
            <div className="registration-receipt">
              <span>Mã hồ sơ</span>
              <code>{receipt.receipt_code}</code>
              <button
                type="button"
                className="journey-button button-outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(receipt.receipt_code);
                    setCopyStatus('Đã sao chép mã hồ sơ.');
                  } catch {
                    setCopyStatus('Hãy chọn mã hồ sơ ở trên và sao chép thủ công.');
                  }
                }}
              >
                Sao chép mã hồ sơ
              </button>
              <small role="status">{copyStatus}</small>
            </div>
            <p className="muted">Dùng mã này khi cần liên hệ FluentDuo về đăng ký.</p>
            <Link className="journey-button button-primary" to={tutor ? '/' : '/dang-nhap'}>
              {tutor ? 'Về trang giới thiệu' : 'Đến trang đăng nhập'}
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
            {!tutor && (
              <Link className="public-inline-link" to="/xac-minh-email">
                Gửi lại email xác minh
              </Link>
            )}
          </div>
        ) : (
          <>
            <h2 id="registration-title">{tutor ? 'Trở thành giáo viên' : 'Đăng ký học viên'}</h2>
            {!tutor && (
              <div className="registration-oauth-box">
                <a
                  className="journey-button button-primary registration-google-btn"
                  href="/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau"
                >
                  <IconBrandGoogle size={18} aria-hidden="true" />
                  <span>Đăng ký nhanh với Google</span>
                </a>
                <p className="registration-divider">Hoặc điền biểu mẫu email bên dưới</p>
              </div>
            )}
            <p className="registration-description">Các trường có dấu * là bắt buộc.</p>
            <form
              ref={formRef}
              noValidate
              onChange={() => {
                registrationKey.current = undefined;
              }}
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const values = new FormData(form);
                const value = (name: string) => String(values.get(name) ?? '').trim();
                const password = String(values.get('password') ?? '');
                const confirmPassword = String(values.get('confirm_password') ?? '');
                const found: Record<string, string> = {};
                for (const [name, label] of [
                  ['display_name', 'họ và tên'],
                  ['email', 'email'],
                  ...(tutor
                    ? [
                        ['motivation', 'cách giảng dạy'],
                        ['availability', 'thời gian có thể dạy'],
                        ['specialties', 'chuyên môn'],
                      ]
                    : []),
                ]) {
                  if (name && !value(name)) {
                    found[name] = 'Hãy nhập ' + label + '.';
                  }
                }
                if (value('email') && !validEmail(value('email')))
                  found.email = 'Nhập email đúng định dạng, ví dụ ten@example.com.';
                if (!tutor && takenEmail && value('email').toLowerCase() === takenEmail)
                  found.email = EMAIL_TAKEN;
                if (!tutor && !validPassword(password)) found.password = PASSWORD_ERROR;
                if (!tutor && !confirmPassword) {
                  found.confirm_password = 'Hãy nhập lại mật khẩu để xác nhận.';
                } else if (!tutor && confirmPassword !== password) {
                  found.confirm_password = 'Mật khẩu xác nhận chưa khớp.';
                }
                if (
                  tutor &&
                  (!value('experience_years') ||
                    !Number.isInteger(Number(value('experience_years'))) ||
                    Number(value('experience_years')) < 0 ||
                    Number(value('experience_years')) > 60)
                )
                  found.experience_years =
                    'Nhập số năm từ 0 đến 60. Chưa có kinh nghiệm, hãy nhập 0.';
                if (tutor && value('profile_url')) {
                  try {
                    const url = new URL(value('profile_url'));
                    if (url.protocol !== 'https:' || url.username || url.password)
                      throw new Error();
                  } catch {
                    found.profile_url =
                      'Dùng đường dẫn HTTPS đầy đủ đến hồ sơ hoặc tài liệu của bạn.';
                  }
                }
                if (!values.has('consent'))
                  found.consent = 'Hãy xác nhận đồng ý lưu thông tin và liên hệ về hồ sơ.';
                setErrors(found);
                if (Object.keys(found).length) {
                  const field = '#' + Object.keys(found)[0];
                  form.querySelector<HTMLElement>(field)?.focus();
                  return;
                }
                const normalizedEmail = value('email').toLowerCase();
                const body: Input<'/api/v1/admissions'> = tutor
                  ? {
                      kind: 'tutor',
                      display_name: value('display_name'),
                      email: normalizedEmail,
                      motivation: value('motivation'),
                      availability: value('availability'),
                      consent: true as const,
                      specialties: value('specialties'),
                      experience_years: Number(value('experience_years')),
                      ...(value('profile_url') && { profile_url: value('profile_url') }),
                    }
                  : {
                      kind: 'student',
                      display_name: value('display_name'),
                      email: normalizedEmail,
                      ...(prefilledGoal && { motivation: prefilledGoal }),
                      consent: true as const,
                      password,
                    };
                void action.run(
                  async () => {
                    if (tutor) {
                      setReceipt(
                        await action.send<Receipt>('/admissions', { method: 'POST', body }, true),
                      );
                    } else {
                      const key = (registrationKey.current ??= crypto.randomUUID());
                      setReceipt(
                        await action.send<Receipt>('/admissions', { method: 'POST', body, key }),
                      );
                    }
                  },
                  (caught) => {
                    if (!tutor && errorCode(caught) === 'EMAIL_EXISTS') {
                      fieldToFocus.current = 'email';
                      setTakenEmail(normalizedEmail);
                      return '';
                    }
                    if (!tutor && errorCode(caught) === 'ADMISSION_ALREADY_PENDING') {
                      return 'Đăng ký cho email này đang chờ. Hãy kiểm tra hộp thư hoặc gửi lại email xác minh.';
                    }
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
                  {!tutor && prefilledGoal && (
                    <p
                      className="registration-placement-note"
                      data-testid="registration-trial-goal"
                    >
                      Mục tiêu từ buổi học thử: <strong>{prefilledGoal}</strong>
                    </p>
                  )}
                  <Field id="display_name" label="Họ và tên *" error={errors.display_name ?? ''}>
                    <input
                      {...input('display_name')}
                      autoComplete="name"
                      maxLength={120}
                      required
                    />
                  </Field>
                  <Field
                    id="email"
                    label="Email liên hệ *"
                    help={
                      tutor
                        ? 'FluentDuo dùng email này để trao đổi về hồ sơ.'
                        : 'FluentDuo gửi liên kết xác minh đến email này.'
                    }
                    error={errors.email || (!tutor && takenEmail ? EMAIL_TAKEN : '')}
                  >
                    <input
                      {...input('email')}
                      onChange={() => {
                        input('email').onChange();
                        if (!tutor) {
                          emailCheck.current?.abort();
                          setTakenEmail('');
                        }
                      }}
                      onBlur={(event) => checkEmail(event.currentTarget.value)}
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                    />
                  </Field>
                  {!tutor && (
                    <>
                      <Field
                        id="password"
                        label="Mật khẩu *"
                        help="Từ 12 đến 128 ký tự. Dùng để xác minh email và đăng nhập."
                        error={errors.password}
                      >
                        <PasswordInput
                          {...input('password')}
                          onChange={() =>
                            setErrors((previous) => ({
                              ...previous,
                              password: '',
                              confirm_password: '',
                            }))
                          }
                          autoComplete="new-password"
                          maxLength={128}
                          required
                        />
                      </Field>
                      <Field
                        id="confirm_password"
                        label="Xác nhận mật khẩu *"
                        help="Nhập lại đúng mật khẩu vừa đặt."
                        error={errors.confirm_password}
                      >
                        <PasswordInput
                          {...input('confirm_password')}
                          autoComplete="new-password"
                          maxLength={128}
                          required
                        />
                      </Field>
                    </>
                  )}
                  {tutor && (
                    <div className="form-grid">
                      <Field
                        id="specialties"
                        label="Chuyên môn giảng dạy *"
                        error={errors.specialties ?? ''}
                        help="Ví dụ: giao tiếp công sở, luyện phát âm."
                      >
                        <input {...input('specialties')} maxLength={500} required />
                      </Field>
                      <Field
                        id="experience_years"
                        label="Số năm kinh nghiệm *"
                        error={errors.experience_years ?? ''}
                        help="Chưa có kinh nghiệm, hãy nhập 0."
                      >
                        <input
                          {...input('experience_years')}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={60}
                          step={1}
                          required
                        />
                      </Field>
                    </div>
                  )}
                  {tutor && (
                    <>
                      <Field
                        id="motivation"
                        label="Cách bạn dạy và theo dõi học viên *"
                        help="Ghi cách bạn chuẩn bị bài, giao bài tập và nhận xét bài làm."
                        error={errors.motivation}
                      >
                        <textarea {...input('motivation')} rows={4} maxLength={2000} required />
                      </Field>
                      <Field
                        id="availability"
                        label="Thời gian có thể dạy *"
                        help="Ví dụ: thứ Ba và thứ Năm, 19:00–20:00 (giờ Việt Nam)."
                        error={errors.availability}
                      >
                        <textarea {...input('availability')} rows={2} maxLength={500} required />
                      </Field>
                    </>
                  )}
                  {tutor && (
                    <Field
                      id="profile_url"
                      label="Đường dẫn CV hoặc hồ sơ giảng dạy (không bắt buộc)"
                      help="Liên kết cần bắt đầu bằng https:// và cho phép người nhận xem tài liệu."
                      error={errors.profile_url ?? ''}
                    >
                      <input {...input('profile_url')} type="url" maxLength={2000} />
                    </Field>
                  )}
                  <fieldset
                    aria-describedby={errors.consent ? 'consent-error' : undefined}
                    className="field"
                  >
                    <legend>Đồng ý sử dụng thông tin *</legend>
                    <div className="registration-consent">
                      <input
                        {...input('consent')}
                        type="checkbox"
                        required
                        aria-invalid={Boolean(errors.consent)}
                        aria-describedby={errors.consent ? 'consent-error' : undefined}
                      />
                      <label htmlFor="consent">
                        {`Tôi đồng ý để FluentDuo lưu thông tin đã cung cấp và liên hệ về ${
                          tutor ? 'hồ sơ ứng tuyển' : 'đăng ký đánh giá đầu vào'
                        }.`}
                      </label>
                    </div>
                    {errors.consent && (
                      <small className="field-error" id="consent-error" role="alert">
                        {errors.consent}
                      </small>
                    )}
                  </fieldset>
                </div>
                {action.error && (
                  <Notice error>{action.error} Thông tin bạn nhập vẫn được giữ trên trang.</Notice>
                )}
                <button
                  className="journey-button button-primary registration-submit"
                  disabled={action.busy}
                >
                  {action.busy ? 'Đang gửi…' : tutor ? 'Gửi hồ sơ ứng tuyển' : 'Gửi đăng ký'}
                  <IconArrowRight size={19} aria-hidden="true" />
                </button>
              </fieldset>
            </form>
            <p className="registration-signin">
              Đã có tài khoản?{' '}
              <Link className="public-inline-link" to="/dang-nhap">
                Đăng nhập
              </Link>
              {!tutor && (
                <>
                  {' · '}
                  <Link className="public-inline-link" to="/quen-mat-khau">
                    Quên mật khẩu
                  </Link>
                  {' · '}
                  <Link className="public-inline-link" to="/xac-minh-email">
                    Gửi lại email xác minh
                  </Link>
                </>
              )}
            </p>
          </>
        )}
      </section>
      <aside className="registration-details" aria-label="Sau khi gửi đăng ký">
        <img
          className="registration-photo"
          src={
            tutor
              ? '/images/landing-journey/video-lesson.webp'
              : '/images/landing-journey/learner-notes.webp'
          }
          alt=""
          width={tutor ? 1180 : 1040}
          height={tutor ? 800 : 1120}
          loading="lazy"
          decoding="async"
        />
        <ol className="registration-steps" aria-label="Các bước tiếp theo">
          {(tutor
            ? [
                ['Gửi hồ sơ', 'Trình bày kinh nghiệm, chuyên môn và giờ có thể dạy.'],
                ['Xem xét hồ sơ', 'FluentDuo xem thông tin và liên hệ nếu cần trao đổi thêm.'],
                ['Nhận tài khoản', 'Bạn nhận tài khoản giáo viên sau khi hồ sơ được duyệt.'],
              ]
            : [
                ['Gửi đăng ký', 'Điền thông tin và đặt mật khẩu cho tài khoản.'],
                ['Xác minh email', 'Mở liên kết trong email để kích hoạt tài khoản ngay lập tức.'],
                [
                  'Đánh giá & Học thử 1–1',
                  'Làm bài đánh giá đầu vào trực tuyến để nhận lộ trình đề xuất và 1 buổi học thử miễn phí (0 ₫).',
                ],
              ]
          ).map(([heading, description], index) => (
            <li key={heading}>
              <span aria-hidden="true">0{index + 1}</span>
              <div>
                <h2>{heading}</h2>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="registration-aside-note">
          {tutor ? (
            <IconSchool size={23} aria-hidden="true" />
          ) : (
            <IconClipboardCheck size={23} aria-hidden="true" />
          )}
          <p>
            {tutor
              ? 'Hồ sơ cần được duyệt trước khi bạn nhận lớp.'
              : 'Gửi đăng ký chưa phát sinh học phí. Sau khi xác minh email, bạn làm đánh giá đầu vào trực tuyến ngay trên web và nhận 1 buổi học thử 1–1 miễn phí (0 ₫).'}
          </p>
        </div>
      </aside>
    </PublicPage>
  );
}
