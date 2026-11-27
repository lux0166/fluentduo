import { useState } from 'react';
import { Link } from 'react-router';
import { request, useLoad } from './api';
import type { Output } from './api';
import { LoadState } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import './learning-cycles.css';

export function ReassessmentReminder({ role }: { role: 'teacher' | 'student' }) {
  const [cursor, setCursor] = useState('');
  const { result, reload } = useLoad(role + ':due-checkpoints:' + cursor, (signal) =>
    request<Output<'/api/v1/reassessment-checkpoints'>>(
      '/reassessment-checkpoints?limit=3&role=' +
        role +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  if (result.state === 'loading') return null;
  if (result.state === 'error')
    return (
      <div className="checkpoint-reminders">
        <LoadState message={result.message} retry={reload} />
      </div>
    );
  if (!result.data.items.length) return null;
  return (
    <Card className="section-gap" aria-label="Mốc tái đánh giá đến hạn">
      <CardContent className="checkpoint-reminders flex flex-col gap-3 p-5 sm:p-6">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          Đến mốc tái đánh giá
        </h2>
        {result.data.items.map((row) => (
          <div className="list-row" key={row.id}>
            <div className="row-copy">
              <strong>
                {role === 'teacher' ? row.student_name + ' · ' : ''}
                {row.reason}
              </strong>
              <span>{row.course_title}</span>
            </div>
            <Link
              className="text-link"
              to={
                (role === 'teacher' ? '/teacher/danh-gia' : '/student/nang-luc') +
                '?ho-so=' +
                encodeURIComponent(row.enrollment_id)
              }
            >
              Xem đánh giá
            </Link>
          </div>
        ))}
        {(result.data.next_cursor || cursor) && (
          <div className="flex flex-wrap gap-2">
            {result.data.next_cursor && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setCursor(result.data.next_cursor ?? '')}
              >
                Mốc đến hạn khác
              </Button>
            )}
            {cursor && (
              <Button type="button" variant="outline" onClick={() => setCursor('')}>
                Về các mốc đầu
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
