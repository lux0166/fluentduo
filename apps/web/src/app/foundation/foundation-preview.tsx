import { CheckCircle2 } from 'lucide-react';
import { FieldPreview } from '@/app/foundation/field-preview';
import { OverlayPreview } from '@/app/foundation/overlay-preview';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function FoundationPreview() {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only fixed top-4 left-4 z-50 rounded-lg bg-background p-3 focus:not-sr-only"
      >
        Đến nội dung chính
      </a>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="184" height="42" />
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex max-w-5xl flex-col gap-7 px-5 py-8 sm:py-12"
      >
        <h1 className="text-xl font-semibold">Bộ thành phần · Bản thử</h1>
        <section aria-labelledby="palette-heading" className="flex flex-col gap-4">
          <h2 id="palette-heading" className="text-lg font-semibold">
            Màu sắc
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ['Xanh nhận diện', 'bg-brand-navy', '#0D1C4D'],
              ['Cam nhận diện', 'bg-brand-coral', '#F04B2D'],
              ['Thao tác chính', 'bg-primary', '#C63D24'],
              ['Bề mặt', 'bg-card', '#FFFFFF'],
            ].map(([label, color, hex]) => (
              <div key={label} className="overflow-hidden rounded-lg border bg-card">
                <div className={`h-16 border-b ${color}`} aria-hidden="true" />
                <div className="flex flex-col gap-1 p-3 text-sm">
                  <span className="font-medium">{label}</span>
                  <code className="text-xs text-muted-foreground">{hex}</code>
                </div>
              </div>
            ))}
          </div>
        </section>
        <Separator />
        <section aria-labelledby="components-heading" className="flex flex-col gap-4">
          <h2 id="components-heading" className="text-lg font-semibold">
            Thành phần
          </h2>
          <Tabs defaultValue="actions">
            <TabsList aria-label="Nhóm component" className="h-11 max-w-full">
              <TabsTrigger value="actions">Thao tác</TabsTrigger>
              <TabsTrigger value="fields">Biểu mẫu</TabsTrigger>
              <TabsTrigger value="states">Trạng thái</TabsTrigger>
            </TabsList>
            <TabsContent value="actions" className="pt-5">
              <OverlayPreview />
            </TabsContent>
            <TabsContent value="fields" className="pt-5">
              <FieldPreview />
            </TabsContent>
            <TabsContent value="states" className="pt-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <Card>
                  <CardContent className="flex flex-col gap-4">
                    <Badge className="bg-success text-success-foreground">
                      <CheckCircle2 aria-hidden="true" />
                      Đã hoàn thành
                    </Badge>
                    <Badge className="bg-warning text-warning-foreground">Chờ nhận xét</Badge>
                    <Badge variant="destructive">Cần thử lại</Badge>
                    <div
                      role="group"
                      aria-busy="true"
                      aria-label="Đang tải"
                      className="flex flex-col gap-2"
                    >
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-4 w-1/2" />
                    </div>
                  </CardContent>
                </Card>
                <Empty className="border bg-card">
                  <EmptyHeader>
                    <EmptyTitle>Chưa có bài tập</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              </div>
            </TabsContent>
          </Tabs>
        </section>
      </main>
    </>
  );
}
