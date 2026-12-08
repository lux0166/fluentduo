import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconBrandGoogle,
  IconCheck,
  IconHeadphones,
  IconInfoCircle,
  IconMicrophone,
  IconPencil,
  IconPlayerStop,
  IconRefresh,
  IconRoute,
  IconVolume,
  IconX,
} from '@tabler/icons-react';
import { PublicCatalogFooter } from './public-catalog';
import { PublicPage } from './public-page';
import {
  buildPersonalizedCurriculum,
  estimatePlacementLevel,
  writePlacementSnapshot,
} from './curriculum-recommendation';
import {
  buildTrialSummary,
  clearTrialDraft,
  createInitialTrialDraft,
  evaluateTrialWriting,
  readTrialDraft,
  TRIAL_TRACK_ORDER,
  TRIAL_TRACKS,
  writeTrialDraft,
  type TrialDraft,
  type TrialOptionKey,
  type TrialStep,
  type TrialTrack,
  type TrialTrackId,
} from './trial-lesson-data';
import './trial-lesson.css';

const PROGRESS_STEPS = [
  { key: 'listening', label: '1. Nghe hiểu' },
  { key: 'reading', label: '2. Đọc & Sửa câu' },
  { key: 'writing', label: '3. Viết câu' },
  { key: 'speaking', label: '4. Thực hành Nói' },
] as const;

const OPTION_KEYS: readonly TrialOptionKey[] = ['a', 'b', 'c'];

function stepOrderIndex(step: TrialStep): number {
  switch (step) {
    case 'listening':
      return 0;
    case 'reading':
      return 1;
    case 'writing':
      return 2;
    case 'speaking':
      return 3;
    case 'summary':
      return 4;
    case 'pick':
      return -1;
  }
}

function renderDiffSnippet(beforeSnippet: string, wrongWord: string, rightWord: string) {
  const idx = beforeSnippet.indexOf(wrongWord);
  if (idx === -1) return <span>{beforeSnippet}</span>;
  const head = beforeSnippet.slice(0, idx);
  const tail = beforeSnippet.slice(idx + wrongWord.length);
  return (
    <span lang="en">
      {head}
      <del>{wrongWord}</del> <ins>{rightWord}</ins>
      {tail}
    </span>
  );
}

export function TrialLessonPage() {
  const [draft, setDraft] = useState<TrialDraft>(() => readTrialDraft());
  const [announcement, setAnnouncement] = useState('');
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'ready'>('idle');
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [micError, setMicError] = useState('');
  const [speechPlaying, setSpeechPlaying] = useState(false);
  const [signupModalOpen, setSignupModalOpen] = useState(false);

  const stageHeadingRef = useRef<HTMLHeadingElement>(null);
  const modalGoogleCtaRef = useRef<HTMLAnchorElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    document.title = 'Học thử tương tác · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    writeTrialDraft(draft);
  }, [draft]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) track.stop();
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    };
  }, [recordingUrl]);

  const activeTrack: TrialTrack | null = draft.trackId ? TRIAL_TRACKS[draft.trackId] : null;
  const activeStep: TrialStep = activeTrack ? draft.step : 'pick';
  const currentStepIdx = stepOrderIndex(activeStep);

  function moveToStep(step: TrialStep, noticeText = '') {
    setDraft((prev) => ({ ...prev, step }));
    if (noticeText) setAnnouncement(noticeText);
    requestAnimationFrame(() => {
      stageHeadingRef.current?.focus();
    });
  }

  function startTrack(trackId: TrialTrackId) {
    const fresh: TrialDraft = {
      ...createInitialTrialDraft(),
      trackId,
      step: 'listening',
    };
    setDraft(fresh);
    setSignupModalOpen(false);
    setRecordingState('idle');
    setRecordingUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setMicError('');
    setAnnouncement(`Đã chọn chủ đề ${TRIAL_TRACKS[trackId].title}. Bắt đầu bước 1: Nghe hiểu.`);
    requestAnimationFrame(() => {
      stageHeadingRef.current?.focus();
    });
  }

  function resetAll() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeechPlaying(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setRecordingState('idle');
    setRecordingUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setMicError('');
    setSignupModalOpen(false);
    clearTrialDraft();
    setDraft(createInitialTrialDraft());
    setAnnouncement('Đã đặt lại bài học thử.');
    requestAnimationFrame(() => {
      stageHeadingRef.current?.focus();
    });
  }

  function toggleSampleSpeech(sampleSentence: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speechPlaying) {
      window.speechSynthesis.cancel();
      setSpeechPlaying(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(sampleSentence);
    utterance.lang = 'en-US';
    utterance.rate = 0.92;
    utterance.onend = () => setSpeechPlaying(false);
    utterance.onerror = () => setSpeechPlaying(false);
    setSpeechPlaying(true);
    window.speechSynthesis.speak(utterance);
  }

  async function startRecording() {
    setMicError('');
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError(
        'Trình duyệt hiện tại không hỗ trợ thu âm trực tiếp. Bạn vẫn có thể tự đọc to và đánh dấu hoàn thành.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setRecordingUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setRecordingState('ready');
        setDraft((prev) => ({ ...prev, speakingRecorded: true }));
        for (const track of stream.getTracks()) track.stop();
        streamRef.current = null;
      };
      recorder.start();
      setRecordingState('recording');
    } catch {
      setMicError(
        'Không truy cập được micro. Bạn vẫn có thể tự luyện đọc thành tiếng và chuyển bước tiếp theo.',
      );
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  const canSpeakSample = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const writingEvaluation = activeTrack
    ? evaluateTrialWriting(activeTrack.writing, draft.writingText)
    : null;
  const summary = activeTrack ? buildTrialSummary(activeTrack, draft) : null;
  const placement = summary
    ? estimatePlacementLevel({
        listeningCorrect: summary.listeningScore.correct,
        listeningTotal: summary.listeningScore.total,
        readingCorrect: summary.readingScore.correct,
        readingTotal: summary.readingScore.total,
        writingStatus: summary.writingEvaluation.status,
      })
    : null;
  const curriculum =
    summary && placement
      ? buildPersonalizedCurriculum({
          trackId: summary.trackId,
          level: placement.level,
          listeningCorrect: summary.listeningScore.correct,
          listeningTotal: summary.listeningScore.total,
          readingCorrect: summary.readingScore.correct,
          readingTotal: summary.readingScore.total,
          writingStatus: summary.writingEvaluation.status,
          speakingCheckedCount: summary.speakingCheckedCount,
        })
      : null;

  useEffect(() => {
    if (activeStep !== 'summary' || !summary || !placement) return;
    writePlacementSnapshot({
      trackId: summary.trackId,
      level: placement.level,
      listeningCorrect: summary.listeningScore.correct,
      listeningTotal: summary.listeningScore.total,
      readingCorrect: summary.readingScore.correct,
      readingTotal: summary.readingScore.total,
      writingStatus: summary.writingEvaluation.status,
      speakingCheckedCount: summary.speakingCheckedCount,
      savedAt: new Date().toISOString(),
    });
  }, [
    activeStep,
    placement?.level,
    summary?.trackId,
    summary?.listeningScore.correct,
    summary?.listeningScore.total,
    summary?.readingScore.correct,
    summary?.readingScore.total,
    summary?.writingEvaluation.status,
    summary?.speakingCheckedCount,
  ]);

  useEffect(() => {
    if (!signupModalOpen) return;
    modalGoogleCtaRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSignupModalOpen(false);
        requestAnimationFrame(() => stageHeadingRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [signupModalOpen]);

  function closeSignupModal() {
    setSignupModalOpen(false);
    requestAnimationFrame(() => stageHeadingRef.current?.focus());
  }

  return (
    <PublicPage
      id="trial-lesson-main"
      layout="trial-lesson"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="trial-hero">
        <div className="trial-topbar">
          <Link className="journey-text-link" to="/">
            <IconArrowLeft size={16} aria-hidden="true" />
            Về trang giới thiệu
          </Link>
          {activeTrack && (
            <button type="button" className="link-button" onClick={resetAll}>
              <IconRefresh size={16} aria-hidden="true" />
              Làm lại từ đầu
            </button>
          )}
        </div>
        <p className="trial-kicker">
          Trải nghiệm mẫu 5 phút (không lưu điểm chính thức) · Không cần tài khoản
        </p>
        <h1 className="public-title">Trải nghiệm bài học mẫu cùng FluentDuo</h1>
        <p className="trial-lead">
          {activeTrack
            ? `Chủ đề đang học thử: ${activeTrack.title}. Làm nhanh 4 kỹ năng ngắn và nhận gợi ý bước tiếp theo ngay trên trình duyệt.`
            : 'Chọn một tình huống bạn quan tâm để thử ngay bài Nghe, Đọc & Sửa câu, Viết và Thực hành Nói trước khi đăng ký.'}
        </p>
      </div>

      {activeTrack && (
        <ol className="trial-progress" aria-label="Tiến độ bài học thử">
          {PROGRESS_STEPS.map((item, idx) => {
            const isCurrent = item.key === activeStep;
            const isDone = currentStepIdx > idx;
            return (
              <li
                key={item.key}
                aria-current={isCurrent ? 'step' : undefined}
                data-done={isDone ? 'true' : undefined}
              >
                {isDone && <IconCheck size={15} aria-hidden="true" />}
                <span>{item.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      <span className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </span>

      <div className="trial-stage">
        {activeStep === 'pick' && (
          <section aria-labelledby="trial-pick-heading" className="trial-stage">
            <div className="trial-section-heading">
              <h2 id="trial-pick-heading" ref={stageHeadingRef} tabIndex={-1}>
                Chọn mục tiêu bạn muốn học thử
              </h2>
              <p>Mỗi bài gồm 4 hoạt động ngắn (~5 phút) và không yêu cầu đăng nhập.</p>
            </div>
            <div className="trial-track-grid">
              {TRIAL_TRACK_ORDER.map((trackId) => {
                const track = TRIAL_TRACKS[trackId];
                return (
                  <article key={track.id} className="trial-track-card">
                    <div className="grid gap-3">
                      <div className="trial-track-meta">
                        <span>{track.durationLabel}</span>
                        <span>4 kỹ năng</span>
                      </div>
                      <h3>{track.title}</h3>
                      <p>{track.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      className="journey-button button-primary"
                      onClick={() => startTrack(track.id)}
                    >
                      Bắt đầu học thử
                      <IconArrowRight size={18} aria-hidden="true" />
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {activeTrack && activeStep === 'listening' && (
          <section aria-labelledby="trial-listening-heading" className="trial-stage">
            <div className="trial-section-heading">
              <h2 id="trial-listening-heading" ref={stageHeadingRef} tabIndex={-1}>
                <IconHeadphones
                  size={22}
                  aria-hidden="true"
                  className="inline-block align-text-bottom mr-2"
                />
                Bước 1 · Nghe hiểu tình huống
              </h2>
              <p>{activeTrack.listening.intro}</p>
            </div>

            <div className="trial-card">
              <audio
                className="trial-audio"
                controls
                preload="metadata"
                src={activeTrack.listening.audioPath}
                aria-label="Đoạn hội thoại bài Nghe học thử"
              />

              {activeTrack.listening.questions.map((question, qIndex) => {
                const selected = draft.listeningAnswers[question.id];
                const isCorrect = selected === question.correctOption;
                return (
                  <fieldset key={question.id} className="trial-question">
                    <legend>
                      Câu {qIndex + 1}. {question.prompt}
                    </legend>
                    <div className="trial-options">
                      {OPTION_KEYS.map((optionKey) => {
                        const checked = selected === optionKey;
                        const state = !draft.listeningChecked
                          ? undefined
                          : optionKey === question.correctOption
                            ? 'correct'
                            : checked
                              ? 'wrong'
                              : undefined;
                        return (
                          <label key={optionKey} className="trial-option" data-state={state}>
                            <input
                              type="radio"
                              name={`listening-${question.id}`}
                              value={optionKey}
                              checked={checked}
                              onChange={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  listeningAnswers: {
                                    ...prev.listeningAnswers,
                                    [question.id]: optionKey,
                                  },
                                }))
                              }
                            />
                            <span>{question.options[optionKey]}</span>
                          </label>
                        );
                      })}
                    </div>

                    {draft.listeningChecked && (
                      <div className="trial-feedback" data-tone={isCorrect ? 'success' : 'error'}>
                        <span className="trial-feedback-title">
                          {isCorrect ? (
                            <>
                              <IconCheck size={16} aria-hidden="true" />
                              Đúng
                            </>
                          ) : (
                            <>
                              <IconX size={16} aria-hidden="true" />
                              Chưa đúng · Đáp án đúng là “{question.options[question.correctOption]}
                              ”
                            </>
                          )}
                        </span>
                        <p>{question.explanation}</p>
                      </div>
                    )}
                  </fieldset>
                );
              })}

              {draft.listeningChecked && (
                <details className="trial-transcript">
                  <summary>Xem tóm tắt hội thoại</summary>
                  <p>{activeTrack.listening.transcriptNote}</p>
                </details>
              )}

              <div className="trial-actions">
                <button
                  type="button"
                  className="journey-button button-primary"
                  disabled={
                    Object.keys(draft.listeningAnswers).length <
                    activeTrack.listening.questions.length
                  }
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, listeningChecked: true }));
                    setAnnouncement('Đã chấm phần Nghe hiểu.');
                  }}
                >
                  Kiểm tra phần Nghe
                </button>
                {draft.listeningChecked && (
                  <button
                    type="button"
                    className="journey-button button-outline"
                    onClick={() => moveToStep('reading', 'Chuyển sang bước 2: Đọc và sửa câu.')}
                  >
                    Tiếp tục: Đọc & Sửa câu
                    <IconArrowRight size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTrack && activeStep === 'reading' && (
          <section aria-labelledby="trial-reading-heading" className="trial-stage">
            <div className="trial-section-heading">
              <h2 id="trial-reading-heading" ref={stageHeadingRef} tabIndex={-1}>
                <IconBook
                  size={22}
                  aria-hidden="true"
                  className="inline-block align-text-bottom mr-2"
                />
                Bước 2 · Đọc & Sửa câu
              </h2>
              <p>{activeTrack.reading.intro}</p>
            </div>

            <div className="trial-card">
              <blockquote className="trial-passage" lang="en">
                {activeTrack.reading.passage}
              </blockquote>

              {activeTrack.reading.questions.map((question, qIndex) => {
                const selected = draft.readingAnswers[question.id];
                const isCorrect = selected === question.correctOption;
                return (
                  <fieldset key={question.id} className="trial-question">
                    <legend>
                      Câu {qIndex + 1}. {question.prompt}
                    </legend>
                    {question.beforeSnippet && (
                      <p className="text-sm text-[var(--lp-text-muted)]" lang="en">
                        Câu gốc: “{question.beforeSnippet}”
                      </p>
                    )}
                    <div className="trial-options">
                      {OPTION_KEYS.map((optionKey) => {
                        const checked = selected === optionKey;
                        const state = !draft.readingChecked
                          ? undefined
                          : optionKey === question.correctOption
                            ? 'correct'
                            : checked
                              ? 'wrong'
                              : undefined;
                        return (
                          <label key={optionKey} className="trial-option" data-state={state}>
                            <input
                              type="radio"
                              name={`reading-${question.id}`}
                              value={optionKey}
                              checked={checked}
                              onChange={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  readingAnswers: {
                                    ...prev.readingAnswers,
                                    [question.id]: optionKey,
                                  },
                                }))
                              }
                            />
                            <span>{question.options[optionKey]}</span>
                          </label>
                        );
                      })}
                    </div>

                    {draft.readingChecked && (
                      <div className="trial-feedback" data-tone={isCorrect ? 'success' : 'error'}>
                        <span className="trial-feedback-title">
                          {isCorrect ? (
                            <>
                              <IconCheck size={16} aria-hidden="true" />
                              Đúng
                            </>
                          ) : (
                            <>
                              <IconX size={16} aria-hidden="true" />
                              Chưa đúng · Đáp án đúng là “{question.options[question.correctOption]}
                              ”
                            </>
                          )}
                        </span>
                        {question.beforeSnippet && question.wrongWord && question.rightWord && (
                          <div className="trial-diff">
                            {renderDiffSnippet(
                              question.beforeSnippet,
                              question.wrongWord,
                              question.rightWord,
                            )}
                          </div>
                        )}
                        <p>{question.explanation}</p>
                      </div>
                    )}
                  </fieldset>
                );
              })}

              <div className="trial-actions">
                <button
                  type="button"
                  className="link-button"
                  onClick={() => moveToStep('listening')}
                >
                  <IconArrowLeft size={16} aria-hidden="true" />
                  Quay lại Nghe
                </button>
                <button
                  type="button"
                  className="journey-button button-primary"
                  disabled={
                    Object.keys(draft.readingAnswers).length < activeTrack.reading.questions.length
                  }
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, readingChecked: true }));
                    setAnnouncement('Đã chấm phần Đọc và sửa câu.');
                  }}
                >
                  Kiểm tra phần Đọc & Sửa câu
                </button>
                {draft.readingChecked && (
                  <button
                    type="button"
                    className="journey-button button-outline"
                    onClick={() => moveToStep('writing', 'Chuyển sang bước 3: Viết câu.')}
                  >
                    Tiếp tục: Viết câu
                    <IconArrowRight size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTrack && activeStep === 'writing' && writingEvaluation && (
          <section aria-labelledby="trial-writing-heading" className="trial-stage">
            <div className="trial-section-heading">
              <h2 id="trial-writing-heading" ref={stageHeadingRef} tabIndex={-1}>
                <IconPencil
                  size={22}
                  aria-hidden="true"
                  className="inline-block align-text-bottom mr-2"
                />
                Bước 3 · Viết câu ngắn
              </h2>
              <p>{activeTrack.writing.prompt}</p>
            </div>

            <div className="trial-card">
              <div className="trial-passage">
                <strong>Câu gợi ý ban đầu: </strong>
                <span lang="en">{activeTrack.writing.sourceSentence}</span>
              </div>

              <div className="trial-writing-area">
                <label htmlFor="trial-writing-input">Câu trả lời tiếng Anh của bạn</label>
                <textarea
                  id="trial-writing-input"
                  maxLength={600}
                  placeholder="Nhập câu tiếng Anh của bạn tại đây..."
                  value={draft.writingText}
                  onChange={(event) => {
                    const nextText = event.target.value;
                    setDraft((prev) => ({ ...prev, writingText: nextText }));
                  }}
                />
                <div className="trial-writing-meta">
                  <span>{activeTrack.writing.starterHint}</span>
                  <span>
                    {writingEvaluation.wordCount} / {activeTrack.writing.minWords} từ tối thiểu
                  </span>
                </div>
              </div>

              {draft.writingChecked && (
                <div
                  className="trial-feedback"
                  data-tone={writingEvaluation.status === 'strong' ? 'success' : 'warning'}
                >
                  <span className="trial-feedback-title">
                    {writingEvaluation.status === 'strong' ? (
                      <>
                        <IconCheck size={16} aria-hidden="true" />
                        Rõ ý & đúng trọng tâm
                      </>
                    ) : writingEvaluation.status === 'needs_revision' ? (
                      <>
                        <IconAlertCircle size={16} aria-hidden="true" />
                        Gần đạt, thử chỉnh thêm
                      </>
                    ) : (
                      <>
                        <IconAlertCircle size={16} aria-hidden="true" />
                        Cần viết đầy đủ hơn
                      </>
                    )}
                  </span>
                  <p>{writingEvaluation.feedback}</p>
                  {writingEvaluation.suggestions.length > 0 && (
                    <ul>
                      {writingEvaluation.suggestions.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                  <p>
                    <strong>Câu tham khảo:</strong>{' '}
                    <span lang="en">{activeTrack.writing.modelAnswer}</span>
                  </p>
                </div>
              )}

              <div className="trial-actions">
                <button type="button" className="link-button" onClick={() => moveToStep('reading')}>
                  <IconArrowLeft size={16} aria-hidden="true" />
                  Quay lại Đọc
                </button>
                <button
                  type="button"
                  className="journey-button button-primary"
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, writingChecked: true }));
                    setAnnouncement('Đã kiểm tra câu viết.');
                  }}
                >
                  {draft.writingChecked ? 'Kiểm tra lại' : 'Kiểm tra câu viết'}
                </button>
                {draft.writingChecked && (
                  <button
                    type="button"
                    className="journey-button button-outline"
                    onClick={() => moveToStep('speaking', 'Chuyển sang bước 4: Thực hành Nói.')}
                  >
                    Tiếp tục: Thực hành Nói
                    <IconArrowRight size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {activeTrack && activeStep === 'speaking' && (
          <section aria-labelledby="trial-speaking-heading" className="trial-stage">
            <div className="trial-section-heading">
              <h2 id="trial-speaking-heading" ref={stageHeadingRef} tabIndex={-1}>
                <IconMicrophone
                  size={22}
                  aria-hidden="true"
                  className="inline-block align-text-bottom mr-2"
                />
                Bước 4 · Thực hành Nói theo khung 3 ý
              </h2>
              <p>{activeTrack.speaking.prompt}</p>
            </div>

            <div className="trial-card">
              <ol className="trial-speaking-frame">
                {activeTrack.speaking.frame.map((stepText) => (
                  <li key={stepText}>{stepText}</li>
                ))}
              </ol>

              <div className="trial-speaking-sample">
                <strong>Mẫu câu gợi ý để đọc thử</strong>
                <p lang="en">{activeTrack.speaking.sampleSentence}</p>
                <div className="trial-speaking-tools">
                  {canSpeakSample && (
                    <button
                      type="button"
                      className="journey-button button-outline"
                      onClick={() => toggleSampleSpeech(activeTrack.speaking.sampleSentence)}
                    >
                      <IconVolume size={18} aria-hidden="true" />
                      {speechPlaying ? 'Dừng đọc mẫu' : 'Nghe câu mẫu'}
                    </button>
                  )}
                  {recordingState === 'recording' ? (
                    <button
                      type="button"
                      className="journey-button button-primary"
                      onClick={stopRecording}
                    >
                      <IconPlayerStop size={18} aria-hidden="true" />
                      Dừng thu âm
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="journey-button button-outline"
                      onClick={() => void startRecording()}
                    >
                      <IconMicrophone size={18} aria-hidden="true" />
                      {recordingState === 'ready' ? 'Thu âm lại' : 'Tự thu âm thử (tùy chọn)'}
                    </button>
                  )}
                </div>
                {recordingUrl && (
                  <audio
                    className="trial-audio"
                    controls
                    src={recordingUrl}
                    aria-label="Bản thu âm thử của bạn"
                  />
                )}
                {micError && (
                  <div className="trial-feedback" data-tone="warning">
                    <span className="trial-feedback-title">
                      <IconInfoCircle size={16} aria-hidden="true" />
                      Lưu ý micro
                    </span>
                    <p>{micError}</p>
                  </div>
                )}
              </div>

              <fieldset className="trial-question">
                <legend>Tự kiểm tra sau khi đọc thành tiếng</legend>
                <div className="trial-options">
                  {activeTrack.speaking.selfChecks.map((label, index) => (
                    <label key={label} className="trial-option">
                      <input
                        type="checkbox"
                        checked={draft.speakingChecks[index] ?? false}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setDraft((prev) => {
                            const nextChecks: [boolean, boolean, boolean] = [
                              ...prev.speakingChecks,
                            ];
                            nextChecks[index] = checked;
                            return { ...prev, speakingChecks: nextChecks };
                          });
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="trial-actions">
                <button type="button" className="link-button" onClick={() => moveToStep('writing')}>
                  <IconArrowLeft size={16} aria-hidden="true" />
                  Quay lại Viết
                </button>
                <button
                  type="button"
                  className="journey-button button-primary"
                  onClick={() => {
                    moveToStep(
                      'summary',
                      'Đã hoàn thành bài học thử và mở hộp thoại đăng ký lưu lộ trình.',
                    );
                    setSignupModalOpen(true);
                  }}
                >
                  Hoàn thành & Xem tổng kết
                  <IconArrowRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        )}

        {activeTrack && activeStep === 'summary' && summary && (
          <section aria-labelledby="trial-summary-heading" className="trial-stage">
            <span className="trial-badge-honest">
              <IconInfoCircle size={16} aria-hidden="true" />
              Kết quả học thử nhanh trên trình duyệt · Chưa phải đánh giá chính thức từ giáo viên
            </span>

            <div className="trial-section-heading">
              <h2 id="trial-summary-heading" ref={stageHeadingRef} tabIndex={-1}>
                Tổng kết bài học thử · {summary.trackTitle}
              </h2>
              <p>
                Dưới đây là kết quả từ phần tự làm vừa rồi và gợi ý bước luyện tiếp theo phù hợp với
                bạn.
              </p>
            </div>

            <div className="trial-summary-grid">
              <div className="trial-summary-item">
                <span className="trial-summary-label">Nghe hiểu</span>
                <span className="trial-summary-value">
                  <IconHeadphones size={18} aria-hidden="true" />
                  {summary.listeningScore.correct}/{summary.listeningScore.total} câu đúng
                </span>
              </div>
              <div className="trial-summary-item">
                <span className="trial-summary-label">Đọc & Sửa câu</span>
                <span className="trial-summary-value">
                  <IconBook size={18} aria-hidden="true" />
                  {summary.readingScore.correct}/{summary.readingScore.total} câu đúng
                </span>
              </div>
              <div className="trial-summary-item">
                <span className="trial-summary-label">Viết câu</span>
                <span className="trial-summary-value">
                  <IconPencil size={18} aria-hidden="true" />
                  {summary.writingEvaluation.status === 'strong'
                    ? 'Đạt yêu cầu'
                    : summary.writingEvaluation.status === 'needs_revision'
                      ? 'Cần chỉnh thêm'
                      : 'Chưa đủ ý'}
                </span>
              </div>
              <div className="trial-summary-item">
                <span className="trial-summary-label">Thực hành Nói</span>
                <span className="trial-summary-value">
                  <IconMicrophone size={18} aria-hidden="true" />
                  {summary.speakingCheckedCount}/3 tiêu chí tự kiểm
                  {summary.speakingRecorded ? ' · Đã thu âm thử' : ''}
                </span>
              </div>
            </div>

            <div className="trial-card">
              {placement && (
                <div className="grid gap-1.5 border-b border-[var(--lp-border-subtle)] pb-3">
                  <span className="trial-summary-label">Mức gợi ý ban đầu theo bài làm thử</span>
                  <strong className="text-lg font-bold text-[var(--lp-action)]">
                    {placement.label}
                  </strong>
                  <p className="text-sm text-[var(--lp-text-muted)]">{placement.summary}</p>
                </div>
              )}
              <h3 className="text-base font-bold">Gợi ý luyện tập tiếp theo</h3>
              <ul className="m-0 grid gap-2 pl-5 text-sm text-[var(--lp-text-muted)]">
                {summary.nextSteps.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>

            {curriculum && (
              <section className="trial-curriculum-card" aria-labelledby="trial-curriculum-heading">
                <div className="trial-curriculum-header">
                  <div>
                    <span className="trial-summary-label">
                      <IconRoute
                        size={15}
                        aria-hidden="true"
                        className="inline-block align-text-bottom mr-1"
                      />
                      Giáo trình cá nhân hóa đề xuất cho bạn
                    </span>
                    <h3 id="trial-curriculum-heading" className="text-lg font-bold">
                      Lộ trình {curriculum.level} → {curriculum.targetLevel} ·{' '}
                      {curriculum.estimatedWeeks} tuần ({curriculum.totalSessions} buổi 1-1)
                    </h3>
                  </div>
                  <span className="trial-badge-honest">
                    Ưu tiên: {curriculum.prioritySkills.slice(0, 2).join(' · ')}
                  </span>
                </div>

                <div className="trial-diagnosis-grid">
                  {curriculum.skillDiagnoses.map((diag) => (
                    <div key={diag.key} className="trial-diagnosis-item" data-status={diag.status}>
                      <div className="trial-diagnosis-head">
                        <strong>{diag.label}</strong>
                        <span>{diag.status === 'focus' ? 'Ưu tiên cải thiện' : 'Nền tảng ổn'}</span>
                      </div>
                      <p>{diag.summary}</p>
                    </div>
                  ))}
                </div>

                <div className="trial-first-lesson">
                  <strong>{curriculum.firstTrialLessonTitle}</strong>
                  <p>{curriculum.firstTrialLessonSummary}</p>
                </div>

                <div className="trial-phase-list">
                  {curriculum.phases.map((phase) => (
                    <article key={phase.phaseNumber} className="trial-phase-item">
                      <div className="trial-phase-meta">
                        <span>{phase.lessonRange}</span>
                        <span>Trọng tâm: {phase.focusSkill}</span>
                      </div>
                      <h4>{phase.title}</h4>
                      <ul>
                        {phase.objectives.map((obj) => (
                          <li key={obj}>{obj}</li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              </section>
            )}

            <div className="trial-summary-cta">
              <h3>Muốn lưu giáo trình này và nhận 1 buổi học thử 1-1 miễn phí?</h3>
              <p>
                Đăng ký nhanh bằng Google để giữ nguyên kết quả 4 kỹ năng, giáo trình cá nhân hóa và
                chọn lịch học 1-1 cùng giáo viên ngay.
              </p>
              <div className="trial-actions">
                <a
                  className="journey-button button-white"
                  href="/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau"
                >
                  <IconBrandGoogle size={18} aria-hidden="true" />
                  Đăng ký nhanh với Google
                </a>
                <Link
                  className="journey-button button-outline-dark"
                  to={`/dang-ky?goal=${encodeURIComponent(summary.trackId)}`}
                >
                  Đăng ký để lưu lộ trình & đánh giá 1-1
                  <IconArrowRight size={18} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  className="journey-button button-outline-dark"
                  onClick={resetAll}
                >
                  Thử chủ đề khác
                </button>
                <Link className="journey-button button-outline-dark" to="/khoa-hoc">
                  Xem danh mục khóa học
                </Link>
              </div>
            </div>

            {signupModalOpen && placement && curriculum && (
              <div
                className="trial-modal-backdrop"
                onClick={(event) => {
                  if (event.target === event.currentTarget) closeSignupModal();
                }}
              >
                <div
                  className="trial-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="trial-signup-modal-title"
                >
                  <div className="trial-modal-top">
                    <span className="trial-kicker">Hoàn thành bài kiểm tra 4 kỹ năng</span>
                    <button
                      type="button"
                      className="trial-modal-close"
                      aria-label="Đóng hộp thoại đăng ký"
                      onClick={closeSignupModal}
                    >
                      <IconX size={18} aria-hidden="true" />
                    </button>
                  </div>
                  <h2 id="trial-signup-modal-title">
                    Mở khóa giáo trình cá nhân hóa &amp; 1 buổi học thử 1-1 miễn phí
                  </h2>
                  <p className="text-sm text-[var(--lp-text-muted)]">
                    Bạn vừa hoàn thành bài kiểm tra nhanh. Đăng ký tài khoản để lưu lộ trình{' '}
                    <strong>
                      {curriculum.level} → {curriculum.targetLevel}
                    </strong>{' '}
                    và chọn giáo viên cho buổi học thử 1-1 miễn phí.
                  </p>
                  <div className="trial-modal-highlights">
                    <div>
                      <span>Mức ước tính</span>
                      <strong>{placement.label}</strong>
                    </div>
                    <div>
                      <span>Ưu tiên cải thiện</span>
                      <strong>{curriculum.prioritySkills.slice(0, 2).join(' · ')}</strong>
                    </div>
                    <div>
                      <span>Quyền lợi ngay</span>
                      <strong>1 buổi 1-1 miễn phí (0 ₫)</strong>
                    </div>
                  </div>
                  <div className="trial-modal-actions">
                    <a
                      ref={modalGoogleCtaRef}
                      className="journey-button button-primary"
                      href="/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau"
                    >
                      <IconBrandGoogle size={18} aria-hidden="true" />
                      Đăng ký nhanh với Google
                    </a>
                    <Link
                      className="journey-button button-outline"
                      to={`/dang-ky?goal=${encodeURIComponent(summary.trackId)}`}
                    >
                      Đăng ký bằng Email
                    </Link>
                    <button type="button" className="link-button" onClick={closeSignupModal}>
                      Xem nhanh kết quả &amp; giáo trình trước
                    </button>
                  </div>
                  <p className="text-xs text-[var(--lp-text-muted)]">
                    Đã có tài khoản?{' '}
                    <Link className="public-inline-link" to="/dang-nhap?next=%2Fstudent%2Fbat-dau">
                      Đăng nhập
                    </Link>
                  </p>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </PublicPage>
  );
}
