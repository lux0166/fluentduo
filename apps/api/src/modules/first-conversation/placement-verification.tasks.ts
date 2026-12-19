import { AppError } from '../../shared/errors/app-error';
import type { ObservationInput, Profile } from './placement-verification.schemas';
import { skills } from './placement-verification.schemas';
import { scoreTask } from './placement-task.policy';

// Development forms. The listener records what was understood, including wrong details.
// A separate speaking card prevents a reading mistake from deciding the speaking result.
const forms = {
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
};
type Skill = ObservationInput['skill'];
type Phase = ObservationInput['phase'];
function version(skill: Skill, phase: Phase): keyof typeof forms {
  return phase === 'transfer' ? `${skill}-transfer-v1` : `${skill}-v1`;
}
export function evaluate(input: ObservationInput) {
  if (input.task_version !== version(input.skill, input.phase))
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
export function requirements(profile: Profile, direct: boolean) {
  const phases: Phase[] = direct ? ['independent', 'transfer'] : ['independent'];
  return skills.flatMap((skill) =>
    phases
      .filter((phase) => profile[skill]?.[phase]?.completed == null)
      .map((phase) => ({ skill, phase })),
  );
}
export function tasksFor(profile: Profile) {
  return skills.flatMap((skill) => {
    const phases: Phase[] =
      profile[skill]?.independent?.completed == null ? ['independent'] : ['assisted', 'transfer'];
    return phases
      .filter((phase) => profile[skill]?.[phase]?.completed == null)
      .map((phase) => {
        const task_version = version(skill, phase);
        const form = forms[task_version];
        return {
          skill,
          phase,
          task_version,
          prompt: form.prompt,
          fields: Object.keys(form.answers),
          instruction:
            skill === 'reading'
              ? 'Ghi các chi tiết học viên đọc được từ thông báo.'
              : 'Cho học viên xem thẻ riêng và nhắn lại bằng tiếng Anh. Ghi các chi tiết người nghe hiểu được.',
        };
      });
  });
}
