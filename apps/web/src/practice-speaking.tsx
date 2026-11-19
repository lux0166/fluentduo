import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconClock,
  IconMicrophone,
  IconPlayerStop,
  IconSparkles,
} from '@tabler/icons-react';
import { useAction } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
import { Empty, Field, Notice } from './ui';

type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type PracticeAttempt = PracticeSession['attempts'][number];
type AttemptSubmitResponse = Output<'/api/v1/ai-practice/sessions/{id}/attempts', 'post', 201>;
type SpeakingFeedback = Extract<
  NonNullable<PracticeAttempt['ai_feedback_payload']>,
  { kind: 'speaking_feedback' }
>;
type ErrorCategory = SpeakingFeedback['errors'][number]['category'];

const DIFFICULTY_LABELS: Record<PracticeSession['difficulty_band'], string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const PART_KIND_LABELS: Record<
  'part1_interview' | 'part2_cue_card' | 'part3_discussion' | 'roleplay_scenario',
  string
> = {
  part1_interview: 'Part 1: Phỏng vấn phản xạ',
  part2_cue_card: 'Part 2: Trình bày theo thẻ gợi ý (Cue Card)',
  part3_discussion: 'Part 3: Thảo luận mở rộng',
  roleplay_scenario: 'Tình huống giao tiếp thực tế',
};

const ERROR_CATEGORY_LABELS: Record<ErrorCategory, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc & liên kết',
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function getLatestSpeakingTranscript(attempts: readonly PracticeAttempt[]): string {
  for (let i = attempts.length - 1; i >= 0; i -= 1) {
    const sub = attempts[i]?.submission_payload;
    if (sub && 'transcript_text' in sub) {
      return sub.transcript_text;
    }
  }
  return '';
}

function formatDeltaBadge(
  delta: number | null,
  unitLabel: string,
): { text: string; tone: 'positive' | 'neutral' | 'negative' } | null {
  if (delta === null) return null;
  if (delta > 0) {
    return { text: `+${delta} ${unitLabel} so với lượt trước`, tone: 'positive' };
  }
  if (delta < 0) {
    return { text: `${delta} ${unitLabel} so với lượt trước`, tone: 'negative' };
  }
  return { text: `Giữ nguyên (${delta} ${unitLabel}) so với lượt trước`, tone: 'neutral' };
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function PracticeSpeakingWorkspace({
  session,
  onSessionUpdated,
}: {
  session: PracticeSession;
  onSessionUpdated: (next: PracticeSession) => void;
}) {
  const prompt = session.prompt_payload?.skill === 'speaking' ? session.prompt_payload : null;
  const attempts = useMemo(
    () => [...session.attempts].sort((a, b) => a.attempt_number - b.attempt_number),
    [session.attempts],
  );
  const latestAttempt = attempts[attempts.length - 1];
  const [viewedAttemptNum, setViewedAttemptNum] = useState<number | null>(
    latestAttempt?.attempt_number ?? null,
  );
  const [transcriptText, setTranscriptText] = useState<string>(() =>
    getLatestSpeakingTranscript(attempts),
  );
  const [inputModality, setInputModality] = useState<'speech_recognition' | 'typed_fallback'>(
    'typed_fallback',
  );
  const [localNotice, setLocalNotice] = useState('');
  const [timerMode, setTimerMode] = useState<'idle' | 'prep' | 'speaking'>('idle');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);

  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const submitAction = useAction();
  const completeAction = useAction();

  useEffect(() => {
    setTranscriptText(getLatestSpeakingTranscript(attempts));
    setInputModality('typed_fallback');
    setLocalNotice('');
    setTimerMode('idle');
    setRemainingSeconds(0);
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [session.id]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  useEffect(() => {
    if (timerMode === 'idle' || remainingSeconds <= 0) {
      if (remainingSeconds <= 0 && timerMode !== 'idle') {
        setTimerMode('idle');
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [timerMode, remainingSeconds]);

  useEffect(() => {
    return () => {
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [recordedAudioUrl]);

  if (!prompt) {
    return (
      <Empty>
        {session.status === 'queued'
          ? 'Hệ thống đang chuẩn bị đề bài luyện nói…'
          : 'Không tìm thấy đề bài luyện nói cho phiên này.'}
      </Empty>
    );
  }

  const hasPendingAttempt = attempts.some(
    (att) => att.status === 'queued' || att.status === 'running',
  );
  const hasSucceededAttempt = attempts.some((att) => att.status === 'succeeded');
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') &&
    attempts.length < 3 &&
    !hasPendingAttempt;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt && !hasPendingAttempt;

  const viewedAttempt =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'speaking_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const words = countWords(transcriptText);
  const deltaBadge = viewedFeedback
    ? formatDeltaBadge(viewedFeedback.delta_from_previous, viewedFeedback.unit_label)
    : null;

  function startSpeechCapture() {
    setLocalNotice('');
    setInputModality('speech_recognition');
    const win = window as unknown as Record<string, unknown>;
    const SpeechRecCtor = (win.SpeechRecognition ?? win.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;

    if (!SpeechRecCtor) {
      setLocalNotice(
        'Trình duyệt hiện tại không bật Web Speech Recognition. Bạn có thể nhập hoặc dán trực tiếp nội dung lời nói vào ô văn bản bên dưới để AI chấm điểm 3/4 tiêu chí.',
      );
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        const chunks: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const item = event.results[i]?.[0];
          if (item?.transcript) chunks.push(item.transcript);
        }
        if (chunks.length > 0) {
          setTranscriptText(chunks.join(' ').trim());
        }
      };
      rec.onerror = () => {
        setIsRecognizing(false);
      };
      rec.onend = () => {
        setIsRecognizing(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsRecognizing(true);
    } catch {
      setIsRecognizing(false);
      setLocalNotice(
        'Không thể khởi động micro nhận diện giọng nói. Vui lòng nhập văn bản lời nói vào ô bên dưới.',
      );
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          const recorder = new MediaRecorder(stream);
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.onstop = () => {
            stream.getTracks().forEach((t) => t.stop());
            if (chunks.length > 0) {
              const blob = new Blob(chunks, { type: 'audio/webm' });
              setRecordedAudioUrl(URL.createObjectURL(blob));
            }
          };
          mediaRecorderRef.current = recorder;
          recorder.start();
        })
        .catch(() => {
          // Microphone permission optional; typed fallback remains available
        });
    }
  }

  function stopSpeechCapture() {
    recognitionRef.current?.stop();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecognizing(false);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = transcriptText.trim();
    if (!trimmed || !canSubmitAttempt) return;
    stopSpeechCapture();
    setLocalNotice('');
    void submitAction.run(
      async () => {
        const res = await submitAction.send<AttemptSubmitResponse>(
          `/ai-practice/sessions/${session.id}/attempts`,
          {
            method: 'POST',
            body: {
              transcript_text: trimmed,
              input_modality: inputModality,
              duration_seconds: prompt ? prompt.speaking_seconds : 60,
            },
          },
          true,
        );
        onSessionUpdated(res.session);
        setViewedAttemptNum(res.attempt.attempt_number);
        setLocalNotice(
          res.attempt.status === 'queued' || res.attempt.status === 'running'
            ? `Đã gửi bài nói lượt ${res.attempt.attempt_number}/3. Hệ thống đang chấm 3/4 tiêu chí…`
            : `Đã nhận phản hồi bài nói lượt ${res.attempt.attempt_number}/3.`,
        );
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleComplete() {
    if (!canComplete) return;
    stopSpeechCapture();
    setLocalNotice('');
    void completeAction.run(
      async () => {
        const updated = await completeAction.send<PracticeSession>(
          `/ai-practice/sessions/${session.id}/complete`,
          {
            method: 'POST',
            body: {},
          },
          true,
        );
        onSessionUpdated(updated);
        setLocalNotice('Đã hoàn thành phiên luyện Nói.');
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <div className="practice-writing-layout" data-testid="practice-speaking-workspace">
      <div className="practice-workspace-header">
        <div>
          <p className="eyebrow">
            Luyện Nói · {PART_KIND_LABELS[prompt.part_kind]} ·{' '}
            {DIFFICULTY_LABELS[prompt.difficulty_band]}
          </p>
          <h3>{prompt.prompt_title}</h3>
        </div>
        <div className="practice-badge-row">
          <span className="pill">{session.resolved_rubric.title}</span>
          <span className="pill">Lượt {attempts.length}/3</span>
          {session.status === 'completed' && <span className="pill positive">Đã hoàn thành</span>}
        </div>
      </div>

      <div
        className="practice-warmup-banner"
        role="note"
        data-testid="speaking-partial-rubric-banner"
      >
        <strong>Chế độ chấm 3/4 tiêu chí Nói (Minh bạch thang điểm)</strong>
        <span>
          Ở chế độ trình duyệt / văn bản lời nói, AI chấm 3 tiêu chí có bằng chứng nguyên văn (Độ
          trôi chảy &amp; mạch lạc, Vốn từ vựng, Ngữ pháp). Tiêu chí{' '}
          <strong>Phát âm (Pronunciation)</strong> được đánh dấu rõ là{' '}
          <em>Chưa chấm ở chế độ văn bản/trình duyệt</em>.
        </span>
      </div>

      <section className="practice-prompt-box" aria-label="Đề bài luyện nói">
        <p style={{ margin: 0 }}>{prompt.prompt_text}</p>

        <div>
          <strong style={{ display: 'block', marginBottom: 6 }}>
            Gợi ý triển khai ý (Cue card)
          </strong>
          <ul className="practice-checklist">
            {prompt.cue_points.map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        </div>

        <div>
          <strong style={{ display: 'block', marginBottom: 6 }}>
            Câu hỏi thảo luận mở rộng (Follow-up)
          </strong>
          <ul className="practice-checklist">
            {prompt.follow_up_questions.map((q, idx) => (
              <li key={idx}>{q}</li>
            ))}
          </ul>
        </div>

        <div>
          <strong style={{ display: 'block', marginBottom: 6 }}>Dàn ý mẫu tham khảo</strong>
          <ul className="practice-checklist">
            {prompt.model_outline.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="practice-audio-card" aria-label="Đồng hồ bấm giờ và thu âm luyện nói">
        <div className="practice-workspace-header">
          <div className="practice-badge-row">
            <IconClock size={18} aria-hidden="true" />
            <strong>
              Thời gian chuẩn bị: {prompt.prep_seconds}s · Thời gian nói: {prompt.speaking_seconds}s
            </strong>
          </div>
          {timerMode !== 'idle' && (
            <span className="pill pending" data-testid="speaking-countdown-pill">
              {timerMode === 'prep' ? 'Đang chuẩn bị: ' : 'Đang tính giờ nói: '}
              {formatSeconds(remainingSeconds)}
            </span>
          )}
        </div>

        <div className="practice-audio-controls">
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setTimerMode('prep');
              setRemainingSeconds(prompt.prep_seconds);
            }}
          >
            Bấm giờ chuẩn bị ({prompt.prep_seconds}s)
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setTimerMode('speaking');
              setRemainingSeconds(prompt.speaking_seconds);
            }}
          >
            Bấm giờ trình bày ({prompt.speaking_seconds}s)
          </button>
          {!isRecognizing ? (
            <button
              type="button"
              className="button secondary"
              disabled={!canSubmitAttempt}
              onClick={startSpeechCapture}
              data-testid="speaking-start-rec-btn"
            >
              <IconMicrophone size={18} aria-hidden="true" />
              <span>Ghi nhận giọng nói (Web Speech)</span>
            </button>
          ) : (
            <button
              type="button"
              className="button primary"
              onClick={stopSpeechCapture}
              data-testid="speaking-stop-rec-btn"
            >
              <IconPlayerStop size={18} aria-hidden="true" />
              <span>Dừng thu âm</span>
            </button>
          )}
        </div>

        {recordedAudioUrl && (
          <div>
            <span className="muted" style={{ display: 'block', marginBottom: 4 }}>
              Nghe lại bản thu âm cá nhân trên trình duyệt:
            </span>
            <audio controls src={recordedAudioUrl} style={{ width: '100%' }} />
          </div>
        )}
      </section>

      {localNotice && <Notice>{localNotice}</Notice>}
      {submitAction.error && <Notice error>{submitAction.error}</Notice>}
      {completeAction.error && <Notice error>{completeAction.error}</Notice>}
      {hasPendingAttempt && (
        <Notice>
          AI đang phân tích nội dung bài nói theo các tiêu chí rubric. Kết quả sẽ hiển thị ngay khi
          hoàn tất.
        </Notice>
      )}

      <form className="practice-writing-layout" onSubmit={handleSubmit}>
        <Field
          id={`speaking-transcript-${session.id}`}
          label="Nội dung bài nói (nhận diện giọng nói hoặc nhập văn bản)"
          help="Bạn có thể dùng nút Ghi nhận giọng nói phía trên hoặc nhập/chỉnh sửa trực tiếp bản lời nói tiếng Anh tại đây (tối đa 3 lượt)."
        >
          <textarea
            id={`speaking-transcript-${session.id}`}
            className="practice-essay-textarea"
            value={transcriptText}
            onChange={(event) => setTranscriptText(event.target.value)}
            placeholder="Nhập hoặc chỉnh sửa nội dung bài nói tiếng Anh của bạn tại đây…"
            disabled={!canSubmitAttempt || submitAction.busy}
            rows={6}
          />
        </Field>

        <div className="practice-word-row">
          <span className="practice-word-counter in-range">
            Số từ hiện tại: {words} từ · Phương thức:{' '}
            {inputModality === 'speech_recognition'
              ? 'Nhận diện giọng nói trình duyệt'
              : 'Nhập văn bản (Fallback)'}
          </span>
        </div>

        <div className="form-actions">
          {canSubmitAttempt ? (
            <button
              type="submit"
              className="button primary"
              disabled={!transcriptText.trim() || submitAction.busy}
            >
              <IconMicrophone size={18} aria-hidden="true" />
              <span>
                {submitAction.busy
                  ? 'Đang gửi bài nói…'
                  : `Nộp bài Nói (lượt ${attempts.length + 1}/3)`}
              </span>
            </button>
          ) : !hasPendingAttempt ? (
            <span className="muted">
              {session.status === 'completed'
                ? 'Phiên luyện Nói đã hoàn thành.'
                : 'Bạn đã dùng hết 3 lượt nộp trong phiên này.'}
            </span>
          ) : null}

          {canComplete && (
            <button
              type="button"
              className="button secondary"
              disabled={completeAction.busy}
              onClick={handleComplete}
            >
              <IconCheck size={18} aria-hidden="true" />
              <span>{completeAction.busy ? 'Đang hoàn tất…' : 'Hoàn thành phiên Nói'}</span>
            </button>
          )}
        </div>
      </form>

      {attempts.length > 0 && (
        <div className="practice-attempt-tabs" role="tablist" aria-label="Các lượt nộp bài Nói">
          {attempts.map((att) => (
            <button
              key={att.id}
              type="button"
              role="tab"
              aria-selected={viewedAttempt?.attempt_number === att.attempt_number}
              className={
                'practice-attempt-tab' +
                (viewedAttempt?.attempt_number === att.attempt_number ? ' active' : '')
              }
              onClick={() => setViewedAttemptNum(att.attempt_number)}
            >
              Lượt {att.attempt_number}
              {att.status === 'queued' || att.status === 'running' ? ' (đang chấm…)' : ''}
            </button>
          ))}
        </div>
      )}

      {viewedFeedback && (
        <section className="practice-writing-layout" aria-label="Nhận xét bài nói theo rubric">
          <div className="ai-score-summary">
            <div className="ai-score-highlight">
              <strong>
                {viewedFeedback.overall_score} {viewedFeedback.unit_label}
              </strong>
              <span>
                ({viewedFeedback.score_percent}% · đã chấm{' '}
                {viewedFeedback.criteria_evaluated.length}/
                {viewedFeedback.criteria_evaluated.length + viewedFeedback.criteria_omitted.length}{' '}
                tiêu chí)
              </span>
            </div>
            {deltaBadge && (
              <span className={`practice-delta-badge ${deltaBadge.tone}`}>{deltaBadge.text}</span>
            )}
            <p style={{ margin: 0, width: '100%' }}>{viewedFeedback.overall_comment}</p>
            {viewedFeedback.pronunciation_disclaimer && (
              <p
                style={{ margin: 0, width: '100%', fontWeight: 600 }}
                data-testid="speaking-feedback-disclaimer"
              >
                {viewedFeedback.pronunciation_disclaimer}
              </p>
            )}
          </div>

          <ul className="ai-criteria-list" aria-label="Điểm theo từng tiêu chí bài nói">
            {viewedFeedback.criterion_scores.map((criterion) => (
              <li key={criterion.criterion_code} className="ai-criterion-card">
                <div className="ai-criterion-top">
                  <strong>{criterion.title}</strong>
                  <span className="pill">
                    {criterion.score} / {viewedFeedback.scale_max} {viewedFeedback.unit_label}
                  </span>
                </div>
                <p style={{ margin: 0 }}>{criterion.rationale}</p>
                <blockquote className="ai-quote">
                  <span className="ai-quote-label">Trích dẫn trong bài nói</span>“
                  {criterion.evidence_quote}”
                </blockquote>
              </li>
            ))}
            {viewedFeedback.criteria_omitted.map((omittedCode) => (
              <li
                key={omittedCode}
                className="ai-criterion-card"
                data-testid="speaking-omitted-criterion"
              >
                <div className="ai-criterion-top">
                  <strong>Phát âm (Pronunciation · {omittedCode})</strong>
                  <span className="pill pending">Chưa chấm ở chế độ văn bản/trình duyệt</span>
                </div>
                <p className="muted" style={{ margin: 0 }}>
                  Tiêu chí phát âm cần tín hiệu âm thanh gốc hoặc đánh giá trực tiếp từ giáo viên
                  trong buổi học.
                </p>
              </li>
            ))}
          </ul>

          <div className="ai-points-grid">
            <div className="ai-points-card">
              <div className="practice-badge-row">
                <IconSparkles size={16} aria-hidden="true" />
                <strong>Điểm làm tốt</strong>
              </div>
              <ul>
                {viewedFeedback.strengths.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="ai-points-card">
              <strong>Bước cải thiện tiếp theo</strong>
              <ul>
                {viewedFeedback.next_steps.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {viewedFeedback.errors.length > 0 && (
            <div>
              <h4>Lỗi diễn đạt cần khắc phục ({viewedFeedback.errors.length})</h4>
              <ul className="practice-error-list">
                {viewedFeedback.errors.map((err, idx) => (
                  <li key={idx} className="practice-error-card">
                    <div className="practice-badge-row">
                      <span className="pill pending">{ERROR_CATEGORY_LABELS[err.category]}</span>
                    </div>
                    <div>
                      <strong>Lời nói gốc:</strong> “{err.quote}”
                    </div>
                    <div>
                      <strong>Gợi ý sửa:</strong> “{err.correction}”
                    </div>
                    <p style={{ margin: 0 }} className="muted">
                      {err.explanation}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
