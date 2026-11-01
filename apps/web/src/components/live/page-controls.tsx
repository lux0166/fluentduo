import { Button } from '@/components/ui/button';
import type { usePageCursor } from '@/lib/http/use-page-cursor';

export function PageControls({
  page,
  nextCursor,
  loading,
}: {
  page: ReturnType<typeof usePageCursor>;
  nextCursor: string | null | undefined;
  loading: boolean;
}) {
  return (
    <nav aria-label="Phân trang" className="flex gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={loading || !page.hasPrevious}
        onClick={page.back}
      >
        Trang trước
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={loading || !nextCursor}
        onClick={() => {
          if (nextCursor) page.next(nextCursor);
        }}
      >
        Trang sau
      </Button>
    </nav>
  );
}
