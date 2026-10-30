import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ReviewPlan, ReviewProgress } from '@/features/learning/review/public';
import { staffStudents } from './staff-data';

export function TeacherStudentDetail() {
  const { studentId } = useParams();
  const student = staffStudents.find((item) => item.id === studentId && item.mentor === 'Ngọc Anh');
  if (!student)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Không tìm thấy học viên</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  const hasPlan = student.id === 'minh-anh';
  return (
    <div className="flex flex-col gap-7">
      <Link to="/preview/teacher/students" className="quiet-link">
        <ArrowLeft aria-hidden="true" />
        Học viên phụ trách
      </Link>
      <div>
        <h2 className="text-2xl font-semibold">{student.name}</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          {student.course} · Từ {student.enrolledAt}
        </p>
      </div>
      <Tabs defaultValue="plan">
        <TabsList aria-label="Hồ sơ học tập" className="h-11">
          <TabsTrigger value="plan">Lộ trình</TabsTrigger>
          <TabsTrigger value="progress">Tiến bộ</TabsTrigger>
          <TabsTrigger value="history">Lịch sử</TabsTrigger>
        </TabsList>
        <TabsContent value="plan" className="pt-7">
          {hasPlan ? (
            <ReviewPlan showActivities={false} />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Chưa có lộ trình được công bố</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </TabsContent>
        <TabsContent value="progress" className="pt-7">
          {hasPlan ? (
            <ReviewProgress />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Chưa có đánh giá</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </TabsContent>
        <TabsContent value="history" className="pt-7">
          {hasPlan ? (
            <ol className="learning-history">
              <li>
                <p className="font-medium">Công bố lộ trình · Bản 2</p>
                <p className="mt-2 text-sm text-muted-foreground">Ngọc Anh · 20/10/2026</p>
              </li>
              <li>
                <p className="font-medium">Ghi nhận đánh giá đầu vào</p>
                <p className="mt-2 text-sm text-muted-foreground">Ngọc Anh · 05/10/2026</p>
              </li>
            </ol>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Chưa có lịch sử học tập</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
