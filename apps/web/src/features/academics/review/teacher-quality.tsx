import { useState } from 'react';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { reviewQualityReports } from './staff-data';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function TeacherQuality() {
  const [period, setPeriod] = useState('month');
  const report = period === 'week' ? reviewQualityReports.week : reviewQualityReports.month;
  const enoughData = !report.insufficientData;
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <Select value={period} onValueChange={setPeriod}>
        <SelectTrigger aria-label="Khoảng thời gian báo cáo" className="min-h-11 w-60">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="month">01/10–26/10/2026</SelectItem>
            <SelectItem value="week">19/10–26/10/2026</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <dl className="report-summary">
        <div>
          <dt>Buổi đã hoàn thành</dt>
          <dd>{report.completed}</dd>
        </div>
        <div>
          <dt>Phản hồi đã nhận</dt>
          <dd>{report.feedbackCount}</dd>
        </div>
      </dl>
      <section className="flex flex-col gap-5">
        <h2 className="text-lg font-semibold">Đánh giá từ học viên</h2>
        {enoughData ? (
          <dl className="report-summary">
            <div>
              <dt>Mức hài lòng</dt>
              <dd>
                {report.averageSatisfaction?.toLocaleString('vi-VN') ?? 'Chưa đủ dữ liệu'}
                <span className="text-base text-muted-foreground"> / 5</span>
              </dd>
            </div>
            <div>
              <dt>Nội dung phù hợp</dt>
              <dd>
                {report.averageContentFit?.toLocaleString('vi-VN') ?? 'Chưa đủ dữ liệu'}
                <span className="text-base text-muted-foreground"> / 5</span>
              </dd>
            </div>
          </dl>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>
                Chưa đủ {report.minimumFeedbackCount} phản hồi để hiển thị điểm
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        Cập nhật 26/10/2026 · Chỉ hiển thị số liệu tổng hợp.
      </p>
    </div>
  );
}
