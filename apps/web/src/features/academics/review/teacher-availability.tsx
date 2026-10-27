import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PreviewSaveForm } from './staff-controls';

export function TeacherAvailability() {
  const [startsAt, setStartsAt] = useState('19:00');
  const [endsAt, setEndsAt] = useState('20:00');
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">Giờ Việt Nam</p>
        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <Plus data-icon="inline-start" />
              Thêm khung giờ
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Khung giờ rảnh</DialogTitle>
              <DialogDescription>Giờ Việt Nam · Bản thử</DialogDescription>
            </DialogHeader>
            <PreviewSaveForm>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="availability-date">Ngày</FieldLabel>
                  <Input id="availability-date" type="date" defaultValue="2026-10-28" required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="availability-start">Bắt đầu</FieldLabel>
                  <Input
                    id="availability-start"
                    type="time"
                    value={startsAt}
                    onChange={(event) => setStartsAt(event.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="availability-end">Kết thúc</FieldLabel>
                  <Input
                    id="availability-end"
                    type="time"
                    value={endsAt}
                    min={startsAt}
                    onChange={(event) => setEndsAt(event.target.value)}
                    ref={(element) => {
                      element?.setCustomValidity(
                        endsAt <= startsAt ? 'Giờ kết thúc phải sau giờ bắt đầu.' : '',
                      );
                    }}
                    required
                  />
                </Field>
              </FieldGroup>
            </PreviewSaveForm>
          </DialogContent>
        </Dialog>
      </div>
      <div className="availability-list">
        {[
          { day: '28/10/2026', time: '19:00–20:00' },
          { day: '30/10/2026', time: '19:00–20:00' },
        ].map((slot) => (
          <div className="availability-row" key={slot.day}>
            <p className="font-medium">{slot.day}</p>
            <p className="text-sm tabular-nums">{slot.time}</p>
            <Badge variant="outline">Còn trống</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
