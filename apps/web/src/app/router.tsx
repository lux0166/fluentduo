import { createBrowserRouter, Link, Navigate } from 'react-router';
import { ReviewLayout } from '@/app/review-layout';
import { Button } from '@/components/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';

function RouteLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Đang tải"
      className="mx-auto flex max-w-5xl flex-col gap-6 p-8"
    >
      <Skeleton className="h-12 w-48" />
      <Skeleton className="h-64 w-full" />
    </main>
  );
}

function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>Không tìm thấy trang</h1>
          </EmptyTitle>
        </EmptyHeader>
        <Button asChild>
          <Link to="/preview/student">Về việc học</Link>
        </Button>
      </Empty>
    </main>
  );
}

function RouteFailure() {
  return (
    <main className="grid min-h-screen place-items-center">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>Không mở được màn hình</h1>
          </EmptyTitle>
        </EmptyHeader>
        <Button onClick={() => window.location.reload()}>Thử lại</Button>
      </Empty>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/preview/student" replace /> },
  {
    path: '/learn',
    HydrateFallback: RouteLoading,
    errorElement: <RouteFailure />,
    lazy: async () => ({
      Component: (await import('@/features/learning/live/live-page')).LiveLearningPage,
    }),
  },
  {
    path: '/teach/:enrollmentId',
    HydrateFallback: RouteLoading,
    errorElement: <RouteFailure />,
    lazy: async () => ({
      Component: (await import('@/features/learning/live/live-page')).LiveLearningPage,
    }),
  },
  {
    path: '/components',
    HydrateFallback: RouteLoading,
    lazy: async () => ({
      Component: (await import('@/app/foundation/foundation-preview')).FoundationPreview,
    }),
  },
  {
    path: '/preview/student',
    HydrateFallback: RouteLoading,
    element: <ReviewLayout />,
    errorElement: <RouteFailure />,
    children: [
      {
        index: true,
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-overview')).ReviewOverview,
        }),
      },
      {
        path: 'schedule',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-schedule')).ReviewSchedule,
        }),
      },
      {
        path: 'assignments',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-assignments'))
            .ReviewAssignments,
        }),
      },
      {
        path: 'assignments/:assignmentId',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-assignments'))
            .ReviewAssignmentDetail,
        }),
      },
      {
        path: 'plan',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-plan')).ReviewPlan,
        }),
      },
      {
        path: 'progress',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-progress')).ReviewProgress,
        }),
      },
      {
        path: 'credits',
        lazy: async () => ({
          Component: (await import('@/features/learning/review/review-credits')).ReviewCredits,
        }),
      },
    ],
  },
  {
    path: '/preview/teacher',
    HydrateFallback: RouteLoading,
    element: <ReviewLayout workspaceKind="teacher" />,
    errorElement: <RouteFailure />,
    children: [
      {
        index: true,
        lazy: async () => ({
          Component: (await import('@/features/academics/review/teacher-schedule')).TeacherSchedule,
        }),
      },
      {
        path: 'students',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/teacher-students')).TeacherStudents,
        }),
      },
      {
        path: 'students/:studentId',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/teacher-student-detail'))
            .TeacherStudentDetail,
        }),
      },
      {
        path: 'availability',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/teacher-availability'))
            .TeacherAvailability,
        }),
      },
      {
        path: 'quality',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/teacher-quality')).TeacherQuality,
        }),
      },
    ],
  },
  {
    path: '/preview/admin',
    HydrateFallback: RouteLoading,
    element: <ReviewLayout workspaceKind="admin" />,
    errorElement: <RouteFailure />,
    children: [
      {
        index: true,
        lazy: async () => ({
          Component: (await import('@/features/academics/review/admin-students')).AdminStudents,
        }),
      },
      {
        path: 'teachers',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/admin-teachers')).AdminTeachers,
        }),
      },
      {
        path: 'courses',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/admin-courses')).AdminCourses,
        }),
      },
      {
        path: 'payments',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/admin-payments')).AdminPayments,
        }),
      },
      {
        path: 'audit',
        lazy: async () => ({
          Component: (await import('@/features/academics/review/admin-audit')).AdminAudit,
        }),
      },
    ],
  },
  { path: '*', element: <NotFound /> },
]);
