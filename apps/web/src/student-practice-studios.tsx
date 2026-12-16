import { lazy, Suspense, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { IconRefresh } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { useAiConsent } from './ai-consent';
import { errorCode, errorMessage } from './copy';
import { loadFirstPurchase } from './first-purchase';
import { Button } from '@/components/ui/button';
import { Empty, LoadState, Notice, TextLink } from './ui';
import './ai-practice.css';

const SentenceDrillStudio = lazy(() =>
  import('./sentence-drill-studio').then((m) => ({
    default: m.SentenceDrillStudio,
  })),
);
const PhraseStudio = lazy(() =>
  import('./phrase-studio').then((m) => ({
    default: m.PhraseStudio,
  })),
);
const VideoShadowingStudio = lazy(() =>
  import('./video-shadowing-studio').then((m) => ({
    default: m.VideoShadowingStudio,
  })),
);
const PracticeConversationWorkspace = lazy(() =>
  import('./practice-conversation').then((m) => ({
    default: m.PracticeConversationWorkspace,
  })),
);

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;

export function StudentPracticeGate({
  enrollment,
  children,
}: {
  enrollment: Enrollment;
  children: ReactNode;
}) {
  const { result } = useLoad(enrollment.id + ':practice-first-purchase', loadFirstPurchase);
  if (result.state === 'loading') return <LoadState />;
  if (
    result.state === 'ready' &&
    result.data.request?.enrollment_id === enrollment.id &&
    result.data.paid === false
  ) {
    return (
      <Empty
        action={
          <TextLink to={'/student/hoc-phi?ho-so=' + encodeURIComponent(enrollment.id)}>
            Xem học phí và thanh toán
          </TextLink>
        }
      >
        Thanh toán gói học đầu tiên để bắt đầu tự luyện với AI.
      </Empty>
    );
  }
  return <>{children}</>;
}

export function StudentSentenceDrillPage({ enrollment }: { enrollment: Enrollment }) {
  return (
    <StudentPracticeGate enrollment={enrollment}>
      <div className="flex flex-col gap-5 practice-shell">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Chép &amp; dịch câu
        </h1>
        <Suspense fallback={<LoadState />}>
          <SentenceDrillStudio
            enrollmentId={enrollment.id}
            canSaveVocab={enrollment.status === 'active'}
          />
        </Suspense>
      </div>
    </StudentPracticeGate>
  );
}

export function StudentPhraseStudioPage({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams] = useSearchParams();
  const initialModuleKey = searchParams.get('module') ?? undefined;
  return (
    <StudentPracticeGate enrollment={enrollment}>
      <div className="flex flex-col gap-5 practice-shell">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Cụm từ thực chiến
        </h1>
        <Suspense fallback={<LoadState />}>
          <PhraseStudio
            enrollmentId={enrollment.id}
            canSaveVocab={enrollment.status === 'active'}
            initialModuleKey={initialModuleKey}
          />
        </Suspense>
      </div>
    </StudentPracticeGate>
  );
}

export function StudentVideoShadowingPage({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams] = useSearchParams();
  const initialVideoKey = searchParams.get('clip') ?? undefined;
  return (
    <StudentPracticeGate enrollment={enrollment}>
      <div className="practice-shell flex flex-col gap-2.5">
        <h1 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
          Video &amp; Shadowing
        </h1>
        <Suspense fallback={<LoadState />}>
          <VideoShadowingStudio
            enrollmentId={enrollment.id}
            canSaveVocab={enrollment.status === 'active'}
            initialVideoKey={initialVideoKey}
          />
        </Suspense>
      </div>
    </StudentPracticeGate>
  );
}

export function StudentAiSpeakingPage({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams] = useSearchParams();
  const topicHint = (searchParams.get('chu-de') ?? '').trim().slice(0, 200);
  const consent = useAiConsent(enrollment.id);
  const consentAction = useAction();
  const recommendations = useLoad(
    `ai-speaking-recs:${enrollment.id}`,
    (signal) =>
      request<RecommendationsResponse>(
        '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollment.id),
        { signal },
      ),
    { retainOnReload: true },
  );

  const consentState = consent.result.state === 'ready' ? consent.result.data : undefined;

  function enableConsent(currentVersion: number) {
    void consentAction.run(
      async () => {
        await consentAction.send(
          `/enrollments/${encodeURIComponent(enrollment.id)}/ai-consent`,
          {
            method: 'PUT',
            body: { allowed: true, version: currentVersion },
          },
          true,
        );
        consent.reload();
        recommendations.reload();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          consent.reload();
          recommendations.reload();
        }
        return errorMessage(caught);
      },
    );
  }

  return (
    <StudentPracticeGate enrollment={enrollment}>
      <div className="flex flex-col gap-5 practice-shell">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Luyện nói với AI
          </h1>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="rounded-full"
            aria-label="Làm mới"
            title="Làm mới"
            onClick={() => {
              recommendations.reload();
              consent.reload();
            }}
          >
            <IconRefresh aria-hidden="true" />
          </Button>
        </div>

        {recommendations.result.state !== 'ready' ? (
          <LoadState
            {...(recommendations.result.state === 'error' && {
              message: recommendations.result.message,
              retry: recommendations.reload,
            })}
          />
        ) : (
          <>
            {consentState && !consentState.allowed && recommendations.result.data.ai_enabled && (
              <div className="flex flex-col gap-2">
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-2.5 text-sm text-status-warning-fg"
                  role="status"
                  data-testid="ai-consent-off-banner"
                >
                  <span>
                    Quyền đồng thuận AI đang tắt. Bật lại quyền AI để bắt đầu hội thoại luyện nói.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!consentState.can_update || consentAction.busy}
                    onClick={() => enableConsent(consentState.version)}
                  >
                    {consentAction.busy ? 'Đang cập nhật…' : 'Bật lại đồng thuận AI'}
                  </Button>
                </div>
                {consentAction.error && <Notice error>{consentAction.error}</Notice>}
              </div>
            )}

            <Suspense fallback={<LoadState />}>
              <PracticeConversationWorkspace
                enrollmentId={enrollment.id}
                aiEnabled={recommendations.result.data.ai_enabled}
                aiConsentAllowed={
                  consentState
                    ? consentState.allowed
                    : recommendations.result.data.ai_consent_allowed
                }
                audioMode={recommendations.result.data.audio_mode}
                initialTopicHint={topicHint}
                onCompleted={recommendations.reload}
              />
            </Suspense>
          </>
        )}
      </div>
    </StudentPracticeGate>
  );
}
