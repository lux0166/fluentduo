import { Link, Navigate, useLocation } from 'react-router';
import { useLoad } from './api';
import { Button } from './components/ui/button';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import {
  firstConversationAssessmentPath,
  firstConversationPath,
  loadFirstConversation,
} from './first-conversation-data';

export function FirstConversationEntry({ userId }: { userId: string }) {
  const location = useLocation();
  const { result } = useLoad('first-conversation-entry:' + userId, loadFirstConversation);
  if (result.state !== 'ready' || result.data.available !== true) return null;

  const session = result.data;
  if (session.offer_pending && !location.state?.skipFirstConversationOffer) {
    return <Navigate to={firstConversationPath} replace />;
  }
  const hasProposal = session.step === 'proposal' || session.step === 'completed';
  const canAssess = session.assessment_enabled && (hasProposal || session.step === 'portrait');
  const hasProgress = session.step !== 'goal' || Boolean(session.answers.goal);
  return (
    <Card className="mb-5">
      <CardHeader className="items-center">
        <CardTitle>Cuộc trò chuyện đầu tiên</CardTitle>
        <CardDescription>
          {hasProposal
            ? 'Xem lại những hoạt động đề xuất cho tuần đầu tiên của bạn.'
            : 'Chia sẻ mục tiêu và thời gian bạn có thể dành cho tiếng Anh.'}
        </CardDescription>
        <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1">
          <Button asChild variant="outline">
            <Link to={firstConversationPath}>
              {hasProposal
                ? 'Xem đề xuất'
                : hasProgress
                  ? 'Tiếp tục trò chuyện'
                  : 'Bắt đầu trò chuyện'}
            </Link>
          </Button>
        </CardAction>
        {canAssess && (
          <Link
            className="text-sm font-medium underline underline-offset-4"
            to={firstConversationAssessmentPath}
          >
            {session.assessment_revision > 0
              ? 'Tiếp tục hoặc xem kết quả đánh giá'
              : 'Đánh giá đầu vào'}
          </Link>
        )}
      </CardHeader>
    </Card>
  );
}
