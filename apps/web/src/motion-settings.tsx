import { useEffect, useId, useRef, useState } from 'react';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useMotion } from './motion';
import type { MotionPreference } from './motion';

export function MotionSettings({ compact = false }: { compact?: boolean }) {
  const { preference, reduced, setPreference } = useMotion();
  const id = useId();
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && ref.current)
        ref.current.open = false;
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const control = (
    <div className="motion-control">
      <label htmlFor={id}>Chuyển động giao diện</label>
      <select
        id={id}
        value={preference}
        aria-describedby={id + '-help'}
        onChange={(event) => setPreference(event.target.value as MotionPreference)}
      >
        <option value="system">Theo thiết bị</option>
        <option value="on">Bật</option>
        <option value="off">Tắt</option>
      </select>
      <p id={id + '-help'}>
        {preference === 'system'
          ? reduced
            ? 'Thiết bị đang giảm chuyển động. Chọn Bật để xem hiệu ứng.'
            : 'Đang bật theo cài đặt thiết bị.'
          : preference === 'on'
            ? 'Luôn bật trên FluentDuo, kể cả khi thiết bị giảm chuyển động.'
            : 'Đã tắt hiệu ứng chuyển động trên FluentDuo.'}
      </p>
    </div>
  );
  if (!compact) return control;
  return (
    <details
      ref={ref}
      className="motion-settings"
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          event.currentTarget.open = false;
      }}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && ref.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          ref.current.open = false;
          ref.current.querySelector('summary')?.focus();
        }
      }}
    >
      <summary aria-label="Cài đặt chuyển động" title="Cài đặt chuyển động">
        <IconAdjustmentsHorizontal size={20} aria-hidden="true" />
      </summary>
      <div className="motion-settings-panel">{control}</div>
    </details>
  );
}
