import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

export function FieldPreview() {
  const [error, setError] = useState(false);
  const [message, setMessage] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get('preview_name');
    const isValid = typeof name === 'string' && name.trim().length > 0;
    setError(!isValid);
    setMessage(isValid ? 'Hợp lệ. Chưa lưu.' : '');
    if (!isValid) form.querySelector<HTMLInputElement>('#preview-name')?.focus();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex max-w-xl flex-col gap-5">
      <FieldGroup>
        <Field data-invalid={error}>
          <FieldLabel htmlFor="preview-name">Tên hiển thị (bắt buộc)</FieldLabel>
          <Input
            id="preview-name"
            name="preview_name"
            autoComplete="off"
            required
            aria-invalid={error}
            aria-describedby={error ? 'preview-name-error' : undefined}
            onChange={() => {
              setError(false);
              setMessage('');
            }}
          />
          {error && <FieldError id="preview-name-error">Nhập tên hiển thị.</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="preview-note">Ghi chú</FieldLabel>
          <Textarea
            id="preview-note"
            name="preview_note"
            rows={3}
            maxLength={200}
            aria-describedby="preview-note-help"
            onChange={() => setMessage('')}
          />
          <FieldDescription id="preview-note-help">Tối đa 200 ký tự.</FieldDescription>
        </Field>
      </FieldGroup>
      <Button type="submit" className="self-start">
        Kiểm tra
      </Button>
      <p role="status" className="min-h-6 text-sm text-muted-foreground">
        {message}
      </p>
    </form>
  );
}
