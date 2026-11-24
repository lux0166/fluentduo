import { useEffect, useRef, useState } from 'react';
import { IconArrowRight } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { collectPages, request, safeHttpsUrl, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { validPassword } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice, PasswordInput } from './ui';
import './registration.css';

type Admission = Output<'/api/v1/admissions'>['items'][number];
const statusNames: Record<Admission['status'], string> = {
  pending: 'Chờ xem xét',
  needs_information: 'Cần bổ sung',
  accepted: 'Đã tiếp nhận',
  rejected: 'Không tiếp nhận',
};

export function AdmissionsAdmin() {
  const [search, setSearch] = useSearchParams();
  const [kind, setKind] = useState('');
  const requestedStatus = search.get('trang-thai') ?? 'pending';
  const status =
    requestedStatus === '' || Object.hasOwn(statusNames, requestedStatus)
      ? requestedStatus
      : 'pending';
  const [selected, setSelected] = useState<Admission>();
  const [decision, setDecision] = useState<'accepted' | 'needs_information' | 'rejected'>(
    'needs_information',
  );
  const [note, setNote] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [message, setMessage] = useState('');
  const [acceptedStudent, setAcceptedStudent] = useState<string>();
  const reloadController = useRef<AbortController | null>(null);
  useEffect(() => () => reloadController.current?.abort(), []);
  const action = useAction();
  const params = { ...(kind && { kind }), ...(status && { status }) };
  const { result, reload } = useLoad('admissions:' + kind + ':' + status, (signal) =>
    collectPages<Admission>('/admissions', params, signal),
  );

  return (
    <>
      <Heading
        title="Hồ sơ đăng ký"
        description="Xem đăng ký học, xét hồ sơ giáo viên và cấp tài khoản sau khi duyệt."
      />
      {message && <Notice>{message}</Notice>}
      {acceptedStudent && (
        <div className="setup-back">
          <Link className="button secondary" to={'/admin/ho-so-moi?hoc-vien=' + acceptedStudent}>
            Tạo hồ sơ học
            <IconArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
      )}
      <div className="admission-filters">
        <Field id="admission-kind" label="Loại hồ sơ">
          <select
            id="admission-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="">Tất cả hồ sơ</option>
            <option value="student">Học viên</option>
            <option value="tutor">Giáo viên</option>
          </select>
        </Field>
        <Field id="admission-status" label="Trạng thái">
          <select
            id="admission-status"
            value={status}
            onChange={(event) => {
              const next = new URLSearchParams(search);
              if (event.target.value === 'pending') next.delete('trang-thai');
              else next.set('trang-thai', event.target.value);
              setSearch(next);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statusNames).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data.length ? (
        <Empty>
          Không có hồ sơ theo bộ lọc đã chọn. Hãy chọn trạng thái khác hoặc xem tất cả hồ sơ.
        </Empty>
      ) : (
        <div className="admission-grid">
          {result.data.map((item) => (
            <article
              key={item.id}
              className="panel admission-card"
              aria-label={'Hồ sơ ' + item.display_name}
            >
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">
                    {item.kind === 'tutor' ? 'Ứng tuyển giáo viên' : 'Đăng ký học'}
                  </p>
                  <h2>{item.display_name}</h2>
                </div>
                <span
                  className={
                    'pill ' +
                    (item.status === 'accepted'
                      ? 'positive'
                      : item.status === 'pending'
                        ? 'pending'
                        : '')
                  }
                >
                  {statusNames[item.status]}
                </span>
              </div>
              <dl className="detail-list">
                <div>
                  <dt>Mã hồ sơ</dt>
                  <dd>
                    <code title={item.id}>{item.id.slice(0, 8)}</code>
                  </dd>
                </div>
                <div>
                  <dt>Email liên hệ</dt>
                  <dd>{item.email}</dd>
                </div>
                <div>
                  <dt>Thời điểm gửi</dt>
                  <dd>
                    {fullDay(item.created_at)} · {timeLabel(item.created_at)}
                  </dd>
                </div>
                <div>
                  <dt>Thời gian</dt>
                  <dd className="prose">{item.availability}</dd>
                </div>
                {item.kind === 'tutor' && (
                  <>
                    <div>
                      <dt>Chuyên môn</dt>
                      <dd>{item.specialties}</dd>
                    </div>
                    <div>
                      <dt>Kinh nghiệm</dt>
                      <dd>{item.experience_years} năm</dd>
                    </div>
                  </>
                )}
              </dl>
              <h3>{item.kind === 'tutor' ? 'Cách giảng dạy' : 'Mục tiêu học'}</h3>
              <p className="prose">{item.motivation}</p>
              {(() => {
                const profileLink = safeHttpsUrl(item.profile_url);
                return (
                  profileLink && (
                    <a
                      className="text-link"
                      href={profileLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở CV hoặc hồ sơ giảng dạy ({profileLink.host})
                      <IconArrowRight size={16} aria-hidden="true" />
                    </a>
                  )
                );
              })()}
              {item.review_note && (
                <div className="review-box">
                  <h3>Ghi chú xét duyệt</h3>
                  <p className="prose">{item.review_note}</p>
                </div>
              )}
              {item.user_id && (
                <p className="muted">
                  Đã cấp tài khoản {item.kind === 'tutor' ? 'giáo viên' : 'học viên'}. Người dùng
                  cần đổi mật khẩu khi đăng nhập lần đầu.
                </p>
              )}
              {item.kind === 'student' && item.status === 'accepted' && item.user_id && (
                <Link className="button secondary" to={'/admin/ho-so-moi?hoc-vien=' + item.user_id}>
                  Tạo hồ sơ học
                  <IconArrowRight size={17} aria-hidden="true" />
                </Link>
              )}
              {(item.status === 'pending' || item.status === 'needs_information') && (
                <button
                  className="button secondary"
                  onClick={() => {
                    action.clearError();
                    setNote('');
                    setPasswordError('');
                    setDecision('needs_information');
                    setSelected(item);
                  }}
                >
                  Xem xét hồ sơ
                  <IconArrowRight size={17} aria-hidden="true" />
                </button>
              )}
            </article>
          ))}
        </div>
      )}
      {selected && (
        <Modal
          title={selected.kind === 'tutor' ? 'Xét duyệt giáo viên' : 'Tiếp nhận học viên'}
          close={() => setSelected(undefined)}
          busy={action.busy}
        >
          <div className="admission-review">
            <p>
              <strong>{selected.display_name}</strong> · {selected.email}
            </p>
            <p className="muted">
              Mã hồ sơ: <code>{selected.id}</code> · {fullDay(selected.created_at)} ·{' '}
              {timeLabel(selected.created_at)}
            </p>
            <p className="muted">
              Ghi chú này chỉ lưu trong hồ sơ. Hãy liên hệ người đăng ký để trao đổi kết quả.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const temporaryPassword = String(fields.get('temporary_password') ?? '');
                setPasswordError('');
                if (decision === 'accepted' && !validPassword(temporaryPassword)) {
                  setPasswordError(
                    'Nhập mật khẩu tạm từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.',
                  );
                  event.currentTarget
                    .querySelector<HTMLInputElement>('#temporary-password')
                    ?.focus();
                  return;
                }
                const body: Input<'/api/v1/admissions/{id}/decisions'> =
                  decision === 'accepted'
                    ? {
                        status: decision,
                        version: selected.version,
                        note: note.trim(),
                        temporary_password: temporaryPassword,
                      }
                    : { status: decision, version: selected.version, note: note.trim() };
                void action.run(async () => {
                  try {
                    const updated = await request<Admission>(
                      '/admissions/' + selected.id + '/decisions',
                      {
                        method: 'POST',
                        body,
                      },
                    );
                    setAcceptedStudent(
                      updated.kind === 'student' && updated.status === 'accepted'
                        ? (updated.user_id ?? undefined)
                        : undefined,
                    );
                    setMessage(
                      decision === 'accepted'
                        ? 'Đã tiếp nhận hồ sơ và cấp tài khoản. Hãy gửi thông tin đăng nhập cho người đăng ký sau khi xác minh email.'
                        : decision === 'needs_information'
                          ? 'Đã lưu yêu cầu bổ sung. Hãy liên hệ người đăng ký và nêu rõ thông tin còn thiếu.'
                          : 'Đã lưu kết quả không tiếp nhận hồ sơ.',
                    );
                    setSelected(undefined);
                    reload();
                  } catch (error) {
                    if (errorCode(error) === 'VERSION_CONFLICT') {
                      reloadController.current?.abort();
                      const controller = new AbortController();
                      reloadController.current = controller;
                      const items = await collectPages<Admission>(
                        '/admissions',
                        {},
                        AbortSignal.any([controller.signal, timeoutSignal()]),
                      );
                      const fresh = items.find((item) => item.id === selected.id);
                      if (fresh) setSelected(fresh);
                      reload();
                    }
                    throw error;
                  }
                });
              }}
            >
              <Field id="admission-decision" label="Kết quả xét duyệt">
                <select
                  id="admission-decision"
                  value={decision}
                  onChange={(event) => {
                    setPasswordError('');
                    setDecision(event.target.value as typeof decision);
                  }}
                  disabled={
                    action.busy || selected.status === 'accepted' || selected.status === 'rejected'
                  }
                >
                  <option value="needs_information">Yêu cầu bổ sung thông tin</option>
                  <option value="accepted">
                    {selected.kind === 'tutor'
                      ? 'Phê duyệt và cấp tài khoản giáo viên'
                      : 'Tiếp nhận và cấp tài khoản học viên'}
                  </option>
                  <option value="rejected">Không tiếp nhận hồ sơ</option>
                </select>
              </Field>
              <Field
                id="review-note"
                label="Ghi chú xét duyệt"
                help="Ghi rõ thông tin còn thiếu hoặc lý do duyệt, từ chối hồ sơ."
              >
                <textarea
                  id="review-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={3}
                  maxLength={2000}
                  required
                  disabled={action.busy}
                />
              </Field>
              {decision === 'accepted' && (
                <>
                  <Notice>
                    {selected.kind === 'tutor'
                      ? 'Xác nhận sẽ tạo tài khoản giáo viên cho email trên hồ sơ.'
                      : 'Xác nhận sẽ tạo tài khoản học viên. Học viên cần có hồ sơ học, giáo viên phụ trách và số buổi trước khi đặt lịch.'}{' '}
                    Người dùng phải đổi mật khẩu khi đăng nhập lần đầu.
                  </Notice>
                  <Field
                    id="temporary-password"
                    label="Mật khẩu tạm"
                    help="Dùng từ 12 đến 128 ký tự."
                    error={passwordError}
                  >
                    <PasswordInput
                      id="temporary-password"
                      name="temporary_password"
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={128}
                      required
                      disabled={action.busy}
                      onChange={() => setPasswordError('')}
                    />
                  </Field>
                </>
              )}
              {action.error && <Notice error>{action.error}</Notice>}
              {(selected.status === 'accepted' || selected.status === 'rejected') && (
                <Notice error>
                  Hồ sơ đã được người khác xử lý. Hãy đóng hộp thoại để xem kết quả.
                </Notice>
              )}
              <div className="form-actions">
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => setSelected(undefined)}
                  disabled={action.busy}
                >
                  Quay lại
                </button>
                <button
                  className="button primary"
                  disabled={
                    action.busy ||
                    !note.trim() ||
                    selected.status === 'accepted' ||
                    selected.status === 'rejected'
                  }
                >
                  {action.busy
                    ? 'Đang lưu…'
                    : decision === 'accepted'
                      ? 'Xác nhận và cấp tài khoản'
                      : 'Lưu kết quả'}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </>
  );
}
