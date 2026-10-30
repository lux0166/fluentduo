import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { reviewScores } from './review-data';

const scoreFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const changeFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

export function ReviewProgress() {
  return (
    <div className="flex max-w-4xl flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-lg font-semibold">Đánh giá kỹ năng</h2>
        <p className="text-sm text-muted-foreground">Thang điểm 10</p>
      </div>
      <Table>
        <caption className="sr-only">Điểm đầu vào và lần đánh giá ngày 24/10/2026</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Kỹ năng</TableHead>
            <TableHead className="text-right">Đầu vào · 05/10</TableHead>
            <TableHead className="text-right">Gần nhất · 24/10</TableHead>
            <TableHead className="text-right">Thay đổi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {reviewScores.map((score) => (
            <TableRow key={score.skill}>
              <TableCell className="font-medium">{score.skill}</TableCell>
              <TableCell className="text-right tabular-nums">
                {scoreFormatter.format(score.baseline)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {score.latest === null ? 'Chưa đánh giá' : scoreFormatter.format(score.latest)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {score.latest === null
                  ? '—'
                  : changeFormatter.format(score.latest - score.baseline)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <section className="teacher-feedback">
        <h2 className="text-lg font-semibold">Nhận xét của giáo viên</h2>
        <blockquote>
          Em đã trình bày ý rõ hơn và biết dùng câu hỏi để làm rõ yêu cầu. Buổi tới tập trung nối ý
          khi mô tả mục tiêu dự án và phát âm đuôi /s/.
        </blockquote>
        <p className="text-sm text-muted-foreground">Ngọc Anh · 24/10/2026</p>
      </section>
    </div>
  );
}
