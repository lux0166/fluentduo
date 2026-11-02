import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { ArrowRight, BookOpen, CalendarDays, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function PublicHome() {
  const main = useRef<HTMLElement>(null);
  const location = useLocation();
  useEffect(() => {
    document.title = 'FluentDuo · Học tiếng Anh 1 kèm 1';
  }, []);
  return (
    <div className="min-h-screen bg-background">
      <Link
        className="skip-link"
        to={{ pathname: location.pathname, search: location.search, hash: '#public-main' }}
        onClick={() => main.current?.focus()}
      >
        Đến nội dung chính
      </Link>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link to="/" aria-label="FluentDuo — Trang chủ">
            <img
              src="/brand/fluentduo-logo.svg"
              alt="FluentDuo"
              width="168"
              height="38"
              className="w-32 sm:w-[168px]"
            />
          </Link>
          <nav aria-label="Điều hướng công khai">
            <Button asChild variant="outline">
              <Link to="/login">Vào tài khoản</Link>
            </Button>
          </nav>
        </div>
      </header>
      <main
        id="public-main"
        ref={main}
        tabIndex={-1}
        className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-20"
      >
        <div className="grid items-start gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-16">
          <section className="flex flex-col items-start gap-6" aria-labelledby="public-title">
            <h1
              id="public-title"
              className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl"
            >
              Theo dõi việc học tiếng Anh 1 kèm 1
            </h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              Mục tiêu, lộ trình, buổi học, bài tập, tiến bộ và số buổi còn lại trong cùng một nơi.
            </p>
            <Button asChild size="lg">
              <Link to="/login">
                Đăng nhập <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            <p className="text-sm text-muted-foreground">Tài khoản do trung tâm cấp.</p>
          </section>
          <section aria-label="Quy trình học tập" className="rounded-xl border bg-card px-6 py-2">
            {[
              {
                icon: BookOpen,
                title: 'Mục tiêu và lộ trình',
                detail: 'Xem nội dung cần luyện và lý do giáo viên giao bài.',
              },
              {
                icon: CalendarDays,
                title: 'Lịch học và chuẩn bị',
                detail: 'Đặt buổi học, ghi điểm vướng và xem nội dung giáo viên chuẩn bị.',
              },
              {
                icon: ClipboardCheck,
                title: 'Phản hồi và tiến bộ',
                detail: 'Nhận phản hồi, ôn lỗi cũ và xem bằng chứng học tập qua từng giai đoạn.',
              },
            ].map(({ icon: Icon, title, detail }) => (
              <div key={title} className="flex gap-4 border-b py-5 last:border-b-0">
                <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
                <div>
                  <h2 className="font-semibold">{title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>
                </div>
              </div>
            ))}
          </section>
        </div>
        <section
          aria-label="Dành cho học viên và giáo viên"
          className="mt-12 grid gap-5 sm:mt-16 sm:grid-cols-2"
        >
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Học viên</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed text-muted-foreground">
              Theo dõi lộ trình, nộp bài, xem phản hồi và biết việc cần học tiếp theo.
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Giáo viên</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-relaxed text-muted-foreground">
              Chuẩn bị buổi học, giao bài và theo dõi tiến bộ của học viên bằng bằng chứng.
            </CardContent>
          </Card>
        </section>
      </main>
      <footer className="border-t px-5 py-5 text-center text-sm text-muted-foreground">
        FluentDuo · Học tiếng Anh 1 kèm 1
      </footer>
    </div>
  );
}
