import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

export function OverlayPreview() {
  return (
    <div className="flex flex-wrap gap-3">
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="outline">Thử hộp thoại</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hộp thoại</DialogTitle>
            <DialogDescription>Escape để đóng.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Đóng</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="secondary">Thử bảng bên</Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Bảng bên</SheetTitle>
            <SheetDescription>Escape để đóng.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
      <div className="flex flex-col gap-1">
        <Button disabled aria-describedby="disabled-help">
          Lưu
        </Button>
        <p id="disabled-help" className="text-xs text-muted-foreground">
          Bản thử, chưa lưu.
        </p>
      </div>
    </div>
  );
}
