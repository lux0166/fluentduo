import { AppError } from '../../shared/errors/app-error';
import type { ObservationInput, Profile } from './placement-verification.schemas';
import { skills } from './placement-verification.schemas';
import { scoreTask } from './placement-task.policy';

// Development forms. The listener records what was understood, including wrong details.
// A separate speaking card prevents a reading mistake from deciding the speaking result.
const forms = {
  'listening-v1': {
    prompt:
      'A quick update. The call on Monday has moved to Wednesday at eleven in the morning. Meet in room B and bring the invoice.',
    answers: {
      day: ['Wednesday', 'Thứ Tư'],
      time: ['11:00', '11:00 AM', '11 AM', '11'],
      room: ['B', 'Room B'],
      preparation: ['invoice', 'the invoice', 'hóa đơn', 'hoá đơn'],
    },
  },
  'listening-transfer-v1': {
    prompt:
      'We need to meet earlier on Friday. Please come to room D at half past eight in the morning, instead of ten. Bring the contract.',
    answers: {
      day: ['Friday', 'Thứ Sáu'],
      time: ['08:30', '8:30', '8:30 AM', '08:30 AM'],
      room: ['D', 'Room D'],
      preparation: ['contract', 'the contract', 'hợp đồng'],
    },
  },
  'reading-v1': {
    prompt:
      'The Wednesday review has moved to Thursday at 2:30 PM in Room B. Please bring the progress report.',
    answers: {
      day: ['Thursday', 'Thứ Năm'],
      time: ['14:30', '2:30 PM'],
      room: ['B', 'Room B'],
      preparation: ['progress report', 'the progress report'],
    },
  },
  'reading-transfer-v1': {
    prompt:
      'The Friday briefing has been moved to Monday at 9:15 AM in Room D. Please bring the agenda.',
    answers: {
      day: ['Monday', 'Thứ Hai'],
      time: ['09:15', '9:15', '9:15 AM'],
      room: ['D', 'Room D'],
      preparation: ['agenda', 'the agenda'],
    },
  },
  'speaking-v1': {
    prompt: 'Friday · 10:00 AM · Room C · budget',
    answers: {
      day: ['Friday', 'Thứ Sáu'],
      time: ['10:00', '10:00 AM'],
      room: ['C', 'Room C'],
      preparation: ['budget', 'the budget'],
    },
  },
  'speaking-transfer-v1': {
    prompt: 'Tuesday · 4:00 PM · Room A · invoice',
    answers: {
      day: ['Tuesday', 'Thứ Ba'],
      time: ['16:00', '4:00 PM'],
      room: ['A', 'Room A'],
      preparation: ['invoice', 'the invoice'],
    },
  },
  'reading-transfer-v2': {
    prompt:
      'If the supplier approves the samples by noon, meet on Thursday at 10:30 in Room E. Otherwise meet on Friday at 16:00 in Room F. Bring the order form in either case. It is now 13:00 and approval has not arrived.',
    answers: {
      day: ['Friday', 'Thứ Sáu'],
      time: ['16:00', '4:00 PM'],
      room: ['F', 'Room F'],
      preparation: ['order form', 'the order form'],
    },
  },
  'speaking-transfer-v2': {
    prompt:
      'Cancelled: Monday at 09:00 in Room G. New appointment: Tuesday at 15:45 in Room H. Bring the client brief. Tell your colleague the final arrangements and ask them to confirm.',
    answers: {
      day: ['Tuesday', 'Thứ Ba'],
      time: ['15:45', '3:45 PM'],
      room: ['H', 'Room H'],
      preparation: ['client brief', 'the client brief'],
    },
  },
};
type Skill = ObservationInput['skill'];
type Phase = ObservationInput['phase'];
function version(skill: Skill, phase: Phase, challenge: boolean): keyof typeof forms {
  if (skill === 'listening') return phase === 'transfer' ? 'listening-transfer-v1' : 'listening-v1';
  if (phase === 'transfer' && challenge) return `${skill}-transfer-v2`;
  return phase === 'transfer' ? `${skill}-transfer-v1` : `${skill}-v1`;
}
export function evaluate(input: ObservationInput, challenge = false) {
  if (input.task_version !== version(input.skill, input.phase, challenge))
    throw new AppError(422, 'VALIDATION_FAILED');
  return scoreTask(
    { answers: forms[input.task_version].answers, required: ['day', 'time'] },
    Object.fromEntries(
      Object.entries(input.fields).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    !!input.technical_issue,
  );
}
export function requirements(profile: Profile, requireTransfer: boolean) {
  const phases: Phase[] = requireTransfer ? ['independent', 'transfer'] : ['independent'];
  return skills.flatMap((skill) =>
    phases
      .filter((phase) => profile[skill]?.[phase]?.completed == null)
      .map((phase) => ({ skill, phase })),
  );
}
export function tasksFor(profile: Profile, challenge = false, includeListening = false) {
  const modes: Skill[] = includeListening ? [...skills, 'listening'] : [...skills];
  return modes.flatMap((skill) => {
    const phases: Phase[] =
      profile[skill]?.independent?.completed == null ? ['independent'] : ['assisted', 'transfer'];
    return phases
      .filter((phase) => profile[skill]?.[phase]?.completed == null)
      .map((phase) => {
        const task_version = version(skill, phase, challenge);
        const form = forms[task_version];
        return {
          skill,
          phase,
          task_version,
          prompt: form.prompt,
          fields: Object.keys(form.answers),
          instruction:
            skill === 'listening'
              ? 'Đọc thông báo một lần, không cho học viên xem chữ. Học viên có thể trả lời bằng tiếng Việt. Ghi lại điều họ nghe được.'
              : skill === 'reading'
                ? 'Ghi các chi tiết học viên đọc được từ thông báo.'
                : 'Cho học viên xem thẻ riêng và nhắn lại bằng tiếng Anh. Ghi các chi tiết người nghe hiểu được.',
        };
      });
  });
}
