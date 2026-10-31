import { ActionDialog } from '@/components/live/action-dialog';
import { TextField, SelectField, intValue, textValue } from '@/components/live/action-form';
import { useSession } from '@/lib/auth/session-context';
import type { Content } from '../live-model';

export function ContentRevisionActions({
  content,
  reload,
}: {
  content: Content;
  reload: () => void;
}) {
  const { user } = useSession();
  if (content.authorId !== user.id || !user.roles.includes('teacher')) return null;
  if (content.status === 'published')
    return (
      <ActionDialog
        title="Ngừng sử dụng bài luyện"
        description="Bài đã giao và kết quả được giữ lại. Bài này sẽ không được chọn cho đề xuất mới."
        onSuccess={reload}
        action={(_, send) =>
          send(
            'POST',
            `/learning-content/${content.id}/retirements`,
            { version: content.version },
            true,
          )
        }
      >
        <p>{content.title}</p>
      </ActionDialog>
    );
  if (content.status !== 'draft') return null;
  return (
    <ActionDialog
      title="Lưu bài luyện nháp"
      label="Sửa bài luyện nháp"
      description="Kiểm tra câu hỏi, các lựa chọn và đáp án trước khi công bố."
      onSuccess={reload}
      action={(form, send) => {
        const options = content.options.map((_, index) => textValue(form, `option_${index}`));
        if (new Set(options).size !== options.length)
          throw new Error('Các lựa chọn cần khác nhau.');
        return send('PATCH', `/learning-content/${content.id}`, {
          competency_code: content.code,
          title: textValue(form, 'title'),
          prompt: textValue(form, 'prompt'),
          options,
          correct_index: intValue(form, 'correct_index', 0, options.length - 1),
          explanation: textValue(form, 'explanation'),
          support_level: textValue(form, 'support_level'),
          estimated_minutes: intValue(form, 'estimated_minutes', 1, 60),
          version: content.version,
        });
      }}
    >
      <TextField name="title" label="Tên bài luyện" value={content.title} maxLength={250} />
      <TextField name="prompt" label="Câu hỏi" value={content.prompt} maxLength={10000} />
      {content.options.map((option, index) => (
        <TextField
          key={index}
          name={`option_${index}`}
          label={`Lựa chọn ${String.fromCharCode(65 + index)}`}
          value={option}
          maxLength={1000}
        />
      ))}
      <SelectField
        name="correct_index"
        label="Đáp án đúng"
        defaultValue={content.correctIndex === null ? '' : String(content.correctIndex)}
      >
        <option value="">Chọn đáp án</option>
        {content.options.map((_, index) => (
          <option key={index} value={index}>
            {String.fromCharCode(65 + index)}
          </option>
        ))}
      </SelectField>
      <TextField
        name="explanation"
        label="Giải thích sau khi làm bài"
        value={content.explanation ?? ''}
        maxLength={2000}
      />
      <SelectField name="support_level" label="Mức hỗ trợ" defaultValue={content.supportLevel}>
        <option value="guided">Có hướng dẫn</option>
        <option value="independent">Độc lập</option>
        <option value="diagnostic">Chẩn đoán</option>
      </SelectField>
      <TextField
        name="estimated_minutes"
        label="Thời lượng ước tính (phút)"
        type="number"
        value={String(content.estimatedMinutes)}
      />
    </ActionDialog>
  );
}
