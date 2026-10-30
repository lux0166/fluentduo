import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorText, mutateApi } from '@/lib/http/client';

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Send = (
  method: Method,
  path: string,
  body: unknown,
  idempotent?: boolean,
) => Promise<unknown>;
export function ActionForm({
  label,
  children,
  action,
  onSuccess,
  disabled = false,
  onPendingChange,
}: {
  label: string;
  children: ReactNode;
  action: (form: FormData, send: Send) => Promise<unknown>;
  onSuccess: () => void;
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [pending, setPending] = useState(false),
    [failure, setFailure] = useState(''),
    [done, setDone] = useState(false);
  const intent = useRef<{ signature: string; key: string } | null>(null);
  const busy = useRef(false);
  async function submit(form: HTMLFormElement) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    onPendingChange?.(true);
    setFailure('');
    setDone(false);
    const send: Send = (method, path, body, idempotent = false) => {
      const signature = JSON.stringify({ method, path, body });
      if (intent.current?.signature !== signature)
        intent.current = { signature, key: crypto.randomUUID() };
      return mutateApi(method, path, body, idempotent ? intent.current.key : undefined);
    };
    try {
      await action(new FormData(form), send);
      intent.current = null;
      setDone(true);
      onSuccess();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      busy.current = false;
      setPending(false);
      onPendingChange?.(false);
    }
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <fieldset className="flex min-w-0 flex-col gap-3" disabled={disabled || pending}>
        {children}
        <Button type="submit" className="self-start">
          {pending ? 'Đang lưu…' : label}
        </Button>
      </fieldset>
      {failure && (
        <p role="alert" className="break-words text-sm text-destructive">
          {failure}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm">
          Đã ghi nhận.
        </p>
      )}
    </form>
  );
}
export function TextField({
  name,
  label,
  type = 'text',
  value,
  required = true,
  maxLength = 2000,
  autoComplete,
}: {
  name: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'number' | 'datetime-local';
  value?: string | undefined;
  required?: boolean;
  maxLength?: number;
  autoComplete?: string;
}) {
  const inputId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <label htmlFor={inputId}>{label}</label>
      <Input
        id={inputId}
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        maxLength={maxLength}
        autoComplete={autoComplete}
      />
    </div>
  );
}
export function SelectField({
  name,
  label,
  children,
  defaultValue,
}: {
  name: string;
  label: string;
  children: ReactNode;
  defaultValue?: string;
}) {
  const selectId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <label htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        name={name}
        required
        defaultValue={defaultValue}
        className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-base font-normal"
      >
        {children}
      </select>
    </div>
  );
}
export function textValue(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== 'string' || !value.trim()) throw new Error('Vui lòng điền đủ thông tin.');
  return value.trim();
}
export function passwordValue(form: FormData, name: string): string {
  const value = form.get(name);
  if (typeof value !== 'string' || value.length === 0) throw new Error('Vui lòng nhập mật khẩu.');
  return value;
}
export function intValue(form: FormData, name: string, min: number, max: number): number {
  const value = Number(textValue(form, name));
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`Giá trị phải là số nguyên từ ${min} đến ${max}.`);
  return value;
}
export function instantValue(form: FormData, name: string): string {
  const local = textValue(form, name);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(local))
    throw new Error('Nhập ngày giờ Việt Nam hợp lệ.');
  const value = new Date(`${local}+07:00`);
  if (!Number.isFinite(value.getTime())) throw new Error('Thời điểm không hợp lệ.');
  return value.toISOString();
}
export function optionalTextValue(form: FormData, name: string): string {
  const value = form.get(name);
  if (value === null) return '';
  if (typeof value !== 'string') throw new Error('Thông tin văn bản không hợp lệ.');
  return value.trim();
}
