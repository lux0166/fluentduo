import { useState } from 'react';
import { useLiveData } from '@/lib/http/use-api-data';
import { nullableString, number, record, string } from '@/lib/http/response';
import { DataStatus } from '@/components/live/data-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function parseProfile(input: unknown) {
  const row = record(input);
  return {
    name: string(row['display_name']),
    contact: nullableString(row['contact']),
    target: string(row['target_description']),
    timezone: string(row['timezone']),
    version: number(row['version']),
  };
}
export function LearnerProfile({ studentId, admin }: { studentId: string; admin: boolean }) {
  const [revision, setRevision] = useState(0);
  const data = useLiveData(`/students/${encodeURIComponent(studentId)}`, parseProfile, revision);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Hồ sơ học viên</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DataStatus {...data} reload={() => setRevision((n) => n + 1)} />
        {data.data && (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Họ tên</dt>
              <dd className="mt-1 font-medium">{data.data.name}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Múi giờ</dt>
              <dd className="mt-1">{data.data.timezone}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-sm text-muted-foreground">Mục tiêu tự khai</dt>
              <dd className="mt-1 whitespace-pre-wrap">{data.data.target || 'Chưa bổ sung'}</dd>
            </div>
            {admin && (
              <div>
                <dt className="text-sm text-muted-foreground">Thông tin liên hệ</dt>
                <dd className="mt-1">{data.data.contact || 'Chưa bổ sung'}</dd>
              </div>
            )}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
