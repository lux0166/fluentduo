import { createBrowserRouter, Link } from 'react-router';
import { ReviewLayout } from '@/app/review-layout';
import { LiveLayout } from '@/app/live-layout';
import { useSession } from '@/lib/auth/session-context';
import type { SessionUser } from '@/lib/auth/session-user';
import type { ComponentType } from 'react';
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
          <Link to="/learn">Về việc học</Link>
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

function livePage(load: () => Promise<ComponentType<{ user: SessionUser }>>) {
  return async () => {
    const Page = await load();
    return {
      Component: function SessionPage() {
        const { user } = useSession();
        return <Page user={user} />;
      },
    };
  };
}

export const router = createBrowserRouter([
  {
    path: '/',
    HydrateFallback: RouteLoading,
    errorElement: <RouteFailure />,
    lazy: async () => ({ Component: (await import('@/features/public/public-home')).PublicHome }),
  },
  {
    element: <LiveLayout />,
    HydrateFallback: RouteLoading,
    errorElement: <RouteFailure />,
    children: [
      { path: '/login', element: null },
      {
        path: '/students',
        lazy: async () => ({
          Component: (await import('@/features/learning/live/live-page')).LiveLearningPage,
        }),
      },
      {
        path: '/schedule',
        lazy: livePage(() =>
          import('@/features/scheduling/live/public').then((m) => m.SchedulingPage),
        ),
      },
      {
        path: '/availability',
        lazy: livePage(() =>
          import('@/features/scheduling/live/public').then((m) => m.AvailabilityPage),
        ),
      },
      {
        path: '/credits',
        lazy: livePage(() =>
          import('@/features/scheduling/live/public').then((m) => m.CreditsPage),
        ),
      },
      {
        path: '/profile',
        lazy: livePage(() => import('@/features/account/live/public').then((m) => m.ProfilePage)),
      },
      {
        path: '/notifications',
        lazy: livePage(() =>
          import('@/features/account/live/public').then((m) => m.NotificationsPage),
        ),
      },
      {
        path: '/admin/enrollments',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.AdminEnrollmentsPage),
        ),
      },
      {
        path: '/admin/users',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.AdminUsersPage),
        ),
      },
      {
        path: '/admin/courses',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.AdminCoursesPage),
        ),
      },
      {
        path: '/admin/payments',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.AdminPaymentsPage),
        ),
      },
      {
        path: '/admin/audit',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.AdminAuditPage),
        ),
      },
      {
        path: '/quality',
        lazy: livePage(() =>
          import('@/features/administration/live/public').then((m) => m.TeachingQualityPage),
        ),
      },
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
    ],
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
