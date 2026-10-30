import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getApi, errorText } from '@/lib/http/client';
import { ActionForm, intValue } from '@/components/live/action-form';
import { boolean, localTime, number, parsePractice, record, string } from './live-model';
import type { PracticeItem } from './live-model';

export function PracticePanel({
  itemId,
  canAnswer,
  onDone,
}: {
  itemId: string;
  canAnswer: boolean;
  onDone: () => void;
}) {
  const [item, setItem] = useState<PracticeItem | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    correct: boolean;
    explanation: string;
    nextDue: string;
    stage: number;
  } | null>(null);
  async function open() {
    setLoading(true);
    setError('');
    try {
      setItem(parsePractice(await getApi(`/practice-items/${itemId}`)));
    } catch (error) {
      setError(errorText(error));
    } finally {
      setLoading(false);
    }
  }
  return (
    <div
      id={`practice-${itemId}`}
      tabIndex={-1}
      className="flex scroll-mt-4 flex-col gap-3"
      data-practice-item-id={itemId}
    >
      {!item && (
        <Button
          variant="outline"
          disabled={loading}
          onClick={() => {
            void open();
          }}
        >
          {loading ? 'Đang mở…' : 'Mở bài luyện'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {item && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h3>{item.title}</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p className="whitespace-pre-wrap">{item.prompt}</p>
            {!item.sourceValid && (
              <p role="alert">
                Nguồn bài học đã thay đổi. Cần mentor kiểm tra lại trước khi luyện.
              </p>
            )}
            {item.latest && (
              <p className="text-sm text-muted-foreground">
                Lần gần nhất: {item.latest.correct ? 'Trả lời đúng' : 'Cần luyện lại'} ·{' '}
                {localTime(item.latest.createdAt)}
              </p>
            )}
            {canAnswer && item.sourceValid ? (
              <ActionForm
                label="Nộp câu trả lời"
                disabled={Boolean(result)}
                onSuccess={() => {}}
                action={async (form, send) => {
                  const row = record(
                    await send(
                      'POST',
                      `/practice-items/${itemId}/attempts`,
                      { answer_index: intValue(form, 'answer_index', 0, item.options.length - 1) },
                      true,
                    ),
                  );
                  setResult({
                    correct: boolean(row['correct']),
                    explanation: string(row['explanation']),
                    nextDue: string(row['next_due_at']),
                    stage: number(row['stage']),
                  });
                }}
              >
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 font-medium">Chọn một câu trả lời</legend>
                  {item.options.map((option, index) => (
                    <label
                      key={index}
                      className="flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2"
                    >
                      <input type="radio" name="answer_index" value={index} required />
                      <span>{option}</span>
                    </label>
                  ))}
                </fieldset>
              </ActionForm>
            ) : null}
            {result && (
              <div role="status" className="flex flex-col items-start gap-2 rounded-lg border p-3">
                <p className="font-medium">{result.correct ? 'Trả lời đúng' : 'Cần luyện lại'}</p>
                <p className="whitespace-pre-wrap">{result.explanation}</p>
                <p className="text-sm">Ôn tiếp: {localTime(result.nextDue)}</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setResult(null);
                    setItem(null);
                    onDone();
                  }}
                >
                  Đã xem, cập nhật lịch ôn
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
