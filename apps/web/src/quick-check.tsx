import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, useAction, useLoad } from './api';
import { errorMessage } from './copy';
import {
  firstConversationApi,
  firstConversationAssessmentApi,
  firstConversationPath,
  loadQuickCheck,
  type FirstConversationUpdate,
  type QuickCheckUpdate,
  type QuickCheckView,
} from './first-conversation-data';
import { PublicPage, PublicStatus } from './public-page';
import { QuickCheckRecording } from './quick-check-recording';
import './first-conversation.css';

type Session = NonNullable<QuickCheckView['session']>;
type Answers = Session['listening_answers'];
type ConsentMode = Extract<QuickCheckUpdate, { action: 'set_consent' }>['mode'];
const skillLabels = {
  task: 'Trả lời đúng trọng tâm',
  organization: 'Sắp xếp ý',
  intelligibility: 'Độ dễ hiểu',
};
const signalLabels = {
  observed: 'Thể hiện được trong mẫu',
  needs_practice: 'Nên luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};
const skillTips = {
  task: 'Mở đầu bằng điều đã thay đổi, rồi nêu lý do và việc làm tiếp theo.',
  organization: 'Thử nói theo ba ý: ý chính, ví dụ, kết luận.',
  intelligibility: 'Nói theo cụm ngắn và ngắt nghỉ giữa các ý.',
};

function Listening({
  listening,
  session,
  busy,
  onSave,
  onSubmit,
}: {
  listening: QuickCheckView['listening'];
  session: Session;
  busy: boolean;
  onSave: (answers: Answers, destination?: 'home' | 'proposal') => void;
  onSubmit: (answers: Extract<QuickCheckUpdate, { action: 'submit_listening' }>['answers']) => void;
}) {
  const [answers, setAnswers] = useState(session.listening_answers);
  const { purpose, category, time, preparation } = answers;
  const complete = purpose && category && time && preparation;
  return (
    <form
      className="first-conversation-form quick-check-listening"
      onSubmit={(event) => {
        event.preventDefault();
        if (purpose && category && time && preparation)
          onSubmit({ purpose, category, time, preparation });
      }}
    >
      <p>Nghe đoạn hội thoại tiếng Anh và chọn một đáp án cho mỗi câu. Bạn có thể nghe lại.</p>
      <audio
        controls
        preload="metadata"
        src={listening.audio_path}
        aria-label="Đoạn hội thoại dùng cho bài Nghe"
      />
      {listening.questions.map((question, index) => (
        <fieldset key={question.id} disabled={busy} className="first-conversation-choices">
          <legend>
            {index + 1}. {question.title}
          </legend>
          {(['a', 'b', 'c'] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={question.id}
                value={option}
                checked={answers[question.id] === option}
                onChange={() => setAnswers({ ...answers, [question.id]: option })}
              />
              {question.options[option]}
            </label>
          ))}
        </fieldset>
      ))}
      <div className="first-conversation-actions">
        <button
          type="submit"
          className="journey-button button-primary"
          disabled={busy || !complete}
        >
          Nộp phần Nghe
        </button>
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => onSave(answers, 'home')}
        >
          Lưu và thoát
        </button>
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => onSave(answers, 'proposal')}
        >
          Xem đề xuất trước
        </button>
      </div>
    </form>
  );
}

function Results({
  view,
  session,
  busy,
  onConsent,
  onUpload,
}: {
  view: QuickCheckView;
  session: Session;
  busy: boolean;
  onConsent: (mode: ConsentMode | null) => void;
  onUpload: (blob: Blob, fingerprint: string) => void;
}) {
  const pending = session.speaking_status === 'queued' || session.speaking_status === 'grading';
  const grade = session.speaking_result;
  const speakingMode = view.speaking_mode;
  return (
    <>
      <section className="quick-check-panel" aria-labelledby="quick-listening-result">
        <h2 id="quick-listening-result">Kết quả Nghe</h2>
        <dl className="quick-check-score">
          <div>
            <dt>Hiểu ý chính</dt>
            <dd>{session.listening_result?.gist} / 2</dd>
          </div>
          <div>
            <dt>Nắm chi tiết</dt>
            <dd>{session.listening_result?.details} / 2</dd>
          </div>
        </dl>
        <details>
          <summary>Nghe lại đoạn hội thoại</summary>
          <audio
            controls
            preload="none"
            src={view.listening.audio_path}
            aria-label="Nghe lại đoạn hội thoại"
          />
        </details>
      </section>
      <section className="quick-check-panel" aria-labelledby="quick-speaking-result">
        <h2 id="quick-speaking-result">Phần Nói</h2>
        {speakingMode === 'fixture' && (
          <p className="quick-check-note">
            Chế độ demo. Kết quả Nói minh họa cách hiển thị; đề xuất chỉ áp dụng điểm Nghe đã chấm.
          </p>
        )}
        {grade ? (
          <>
            <p className="quick-check-note" role="status">
              {grade.source === 'fixture' ? 'Kết quả Nói minh họa.' : 'Đã có kết quả phần Nói.'}
            </p>
            <dl className="quick-check-criteria">
              {(['task', 'organization', 'intelligibility'] as const).map((criterion) => (
                <div key={criterion}>
                  <dt>{skillLabels[criterion]}</dt>
                  <dd>{signalLabels[grade.criteria[criterion]]}</dd>
                  {grade.criteria[criterion] === 'needs_practice' && (
                    <dd>{skillTips[criterion]}</dd>
                  )}
                </div>
              ))}
            </dl>
          </>
        ) : pending ? (
          <p role="status">
            Đang xử lý bản ghi. Bạn có thể xem đề xuất theo phần Nghe và quay lại khi có kết quả.
          </p>
        ) : (
          <>
            {session.speaking_status === 'failed' ? (
              <p role="status">Chưa chấm được bản ghi. Kết quả Nghe đã được lưu.</p>
            ) : session.speaking_status === 'insufficient' ? (
              <p role="status">Bản ghi chưa đủ dữ liệu để đánh giá Nói.</p>
            ) : (
              <p>Nói chưa đánh giá.</p>
            )}
            {speakingMode === 'unavailable' ? (
              <p>Chấm Nói đang tạm thời chưa sẵn sàng. Bạn có thể xem đề xuất theo phần Nghe.</p>
            ) : !session.consent_matches_mode ? (
              <>
                <p>
                  {speakingMode === 'fixture'
                    ? 'Bản ghi trong chế độ demo được xử lý trong môi trường này.'
                    : 'Nếu bạn đồng ý, bản ghi sẽ được gửi đến nhà cung cấp AI để đánh giá Nói. Bạn có thể rút lại sự đồng ý.'}
                </p>
                <button
                  type="button"
                  className="journey-button button-outline quick-check-fit"
                  disabled={busy}
                  onClick={() => onConsent(speakingMode)}
                >
                  {speakingMode === 'fixture'
                    ? 'Đồng ý gửi bản ghi demo'
                    : 'Đồng ý gửi bản ghi cho AI'}
                </button>
              </>
            ) : session.can_upload ? (
              <>
                <p>
                  Trả lời bằng tiếng Anh trong khoảng 45–90 giây. Bạn có thể dùng một ví dụ tưởng
                  tượng.
                </p>
                <blockquote className="quick-check-prompt" lang="en">
                  {view.speaking_prompt}
                </blockquote>
                <QuickCheckRecording busy={busy} onUpload={onUpload} />
              </>
            ) : (
              <p>Bạn đã dùng hết số lượt gửi lại cho bài này.</p>
            )}
          </>
        )}
        {session.consent && (
          <button
            type="button"
            className="link-button quick-check-fit"
            disabled={busy}
            onClick={() => onConsent(null)}
          >
            Rút lại đồng ý dùng bản ghi
          </button>
        )}
      </section>
    </>
  );
}

export function QuickCheckPage({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { result, reload } = useLoad('quick-check:' + userId, loadQuickCheck, {
    retainOnReload: true,
  });
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const view = result.state === 'ready' ? result.data : null;
  const session = view?.session;
  const phase = session?.listening_result ? 'results' : session ? 'listening' : 'gateway';
  const ready = view !== null;
  const pending = session?.speaking_status === 'queued' || session?.speaking_status === 'grading';
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready, phase]);
  useEffect(() => {
    if (!pending) return;
    function refresh() {
      if (document.visibilityState === 'visible') reload();
    }
    const timer = window.setInterval(refresh, 2_500);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [pending, reload]);

  if (result.state === 'loading') return <PublicStatus title="Đang mở bài đánh giá…" loading />;
  if (result.state === 'error' || !view) {
    return (
      <PublicStatus
        title="Chưa mở được bài đánh giá"
        actions={
          <>
            <button type="button" className="journey-button button-primary" onClick={reload}>
              Thử lại
            </button>
            <Link className="journey-text-link" to={firstConversationPath}>
              Về cuộc trò chuyện
            </Link>
          </>
        }
      >
        {result.state === 'error' && <p>{result.message}</p>}
      </PublicStatus>
    );
  }

  const currentView = view;
  const heading =
    phase === 'gateway'
      ? 'Đánh giá đầu vào'
      : phase === 'listening'
        ? 'Bài Nghe'
        : 'Kết quả đánh giá';
  function update(body: QuickCheckUpdate) {
    return action.send<void>(firstConversationAssessmentApi, { method: 'PATCH', body }, true);
  }

  async function openProposal(useEvidence: boolean) {
    const body: FirstConversationUpdate | null =
      currentView.onboarding_step === 'portrait'
        ? {
            action: 'confirm',
            version: currentView.onboarding_version,
            ...(useEvidence && { use_assessment: true as const }),
          }
        : useEvidence
          ? { action: 'refresh_proposal', version: currentView.onboarding_version }
          : null;
    if (body) await action.send<void>(firstConversationApi, { method: 'PATCH', body }, true);
    navigate(firstConversationPath);
  }

  function run(work: () => Promise<void>) {
    void action.run(work, (error) => {
      if (error instanceof ApiError && error.code === 'QUICK_CHECK_CONSENT_MODE_CHANGED') {
        reload();
        return 'Chế độ chấm Nói vừa thay đổi. Hãy đọc thông tin mới trước khi đồng ý.';
      }
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') reload();
      return errorMessage(error);
    });
  }

  return (
    <PublicPage id="quick-check" layout="first-conversation">
      <ol className="first-conversation-progress" aria-label="Tiến trình onboarding">
        <li>Trò chuyện</li>
        <li aria-current="step">Đánh giá</li>
        <li>Đề xuất</li>
      </ol>
      <div className="first-conversation-content quick-check">
        <h1 ref={title} tabIndex={-1} className="public-title">
          {heading}
        </h1>
        {!session && (
          <>
            <p>
              Làm bài Nghe và Nói ngắn để FluentDuo chọn hoạt động tuần đầu phù hợp hơn. Bạn có thể
              dừng sau phần Nghe.
            </p>
            {view.speaking_mode === 'unavailable' && (
              <p>Phần Nghe đã sẵn sàng. Phần Nói có thể làm sau.</p>
            )}
            <div className="first-conversation-actions">
              <button
                type="button"
                className="journey-button button-primary"
                disabled={action.busy}
                onClick={() =>
                  run(async () => {
                    await update({ action: 'start' });
                    reload();
                  })
                }
              >
                Bắt đầu đánh giá nhanh
              </button>
              <button
                type="button"
                className="link-button"
                disabled={action.busy}
                onClick={() => run(() => openProposal(false))}
              >
                Xem đề xuất trước, đánh giá sau
              </button>
            </div>
          </>
        )}
        {session && !session.listening_result && (
          <Listening
            key={session.version}
            listening={view.listening}
            session={session}
            busy={action.busy}
            onSave={(answers, destination) =>
              run(async () => {
                await update({ action: 'save_listening', version: session.version, answers });
                if (destination === 'proposal') await openProposal(false);
                else if (destination === 'home') navigate('/student');
                else reload();
              })
            }
            onSubmit={(answers) =>
              run(async () => {
                await update({ action: 'submit_listening', version: session.version, answers });
                reload();
              })
            }
          />
        )}
        {session?.listening_result && (
          <>
            <Results
              view={view}
              session={session}
              busy={action.busy}
              onConsent={(mode) =>
                run(async () => {
                  await update(
                    mode === null
                      ? { action: 'revoke_consent' }
                      : { action: 'set_consent', version: session.version, allowed: true, mode },
                  );
                  reload();
                })
              }
              onUpload={(blob, fingerprint) =>
                run(async () => {
                  const data = new FormData();
                  data.append('audio', blob, 'speaking.wav');
                  await action.sendFormData<void>(
                    firstConversationAssessmentApi + '/speaking?version=' + session.version,
                    data,
                    fingerprint,
                  );
                  reload();
                })
              }
            />
            <div className="first-conversation-actions">
              <button
                type="button"
                className="journey-button button-primary"
                disabled={action.busy}
                onClick={() => run(() => openProposal(true))}
              >
                {view.onboarding_step !== 'portrait'
                  ? 'Cập nhật đề xuất'
                  : session.speaking_result?.source === 'ai'
                    ? 'Xem đề xuất tuần đầu'
                    : 'Xem đề xuất theo phần Nghe'}
              </button>
              <Link className="journey-text-link" to="/student">
                Lưu và thoát
              </Link>
            </div>
          </>
        )}
        {action.busy && <p role="status">Đang lưu…</p>}
        {action.error && (
          <div className="first-conversation-error" role="alert">
            <p>{action.error}</p>
          </div>
        )}
        {phase !== 'listening' && (
          <Link className="journey-text-link quick-check-fit" to={firstConversationPath}>
            Về cuộc trò chuyện
          </Link>
        )}
      </div>
    </PublicPage>
  );
}
