import { Alert, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export function DataStatus({
  loading,
  error,
  reload,
}: {
  loading: boolean;
  error: string;
  reload: () => void;
}) {
  if (error)
    return (
      <Alert variant="destructive">
        <AlertTitle>{error}</AlertTitle>
        <Button type="button" variant="outline" className="mt-3" onClick={reload}>
          Tải lại dữ liệu
        </Button>
      </Alert>
    );
  return loading ? (
    <div role="status" aria-label="Đang tải dữ liệu">
      <Skeleton className="h-24 w-full" />
    </div>
  ) : null;
}
