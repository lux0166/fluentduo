import { useId, useState } from 'react';
import { IconCalendar, IconCheck, IconArrowRight } from '@tabler/icons-react';

const states = [
  {
    title: 'Buổi còn lại',
    text: 'Số buổi bạn có thể tiếp tục đặt lịch. Khi đặt một buổi, số này giảm một.',
    Icon: IconCalendar,
  },
  {
    title: 'Buổi đã giữ chỗ',
    text: 'Số buổi dành cho lịch đã đặt. Hủy trước giờ bắt đầu từ 12 giờ trở lên sẽ trả buổi về số còn lại.',
    Icon: IconCalendar,
  },
  {
    title: 'Buổi đã sử dụng',
    text: 'Buổi đã học, vắng mặt hoặc do bạn hủy khi còn dưới 12 giờ trước giờ học.',
    Icon: IconCheck,
  },
] as const;

export function CreditExplainer() {
  const [selected, setSelected] = useState(0);
  const id = useId();
  return (
    <div className="lp-credit-accordion" data-selected={selected}>
      {states.map(({ title, text, Icon }, index) => (
        <div className="lp-credit-slice" key={title} data-active={selected === index}>
          <button
            type="button"
            aria-expanded={selected === index}
            aria-controls={id + index}
            onClick={() => setSelected(index)}
            onPointerEnter={() => {
              if (matchMedia('(hover: hover) and (pointer: fine)').matches) setSelected(index);
            }}
          >
            <Icon size={24} stroke={1.5} aria-hidden="true" />
            <span>{title}</span>
            <IconArrowRight size={20} aria-hidden="true" />
          </button>
          <p id={id + index} hidden={selected !== index}>
            {text}
          </p>
        </div>
      ))}
    </div>
  );
}
