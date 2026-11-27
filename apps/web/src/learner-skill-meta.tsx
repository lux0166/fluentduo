import type { ReactNode } from 'react';
import { IconBook, IconHeadphones, IconMicrophone, IconPencil } from '@tabler/icons-react';
import type { Skill } from './assessment-data';

export interface SkillVisualTheme {
  strokeVar: string;
  chipClass: string;
  barClass: string;
  textClass: string;
  dotClass: string;
}

const FALLBACK_SKILL_THEME: SkillVisualTheme = {
  strokeVar: 'var(--muted-foreground)',
  chipClass: 'border-border bg-secondary text-foreground',
  barClass: 'bg-primary',
  textClass: 'text-foreground',
  dotClass: 'bg-muted-foreground',
};

export const LEARNER_SKILL_META: Record<Skill, SkillVisualTheme> = {
  listening: {
    strokeVar: 'var(--learner-dot-gold)',
    chipClass: 'border-transparent bg-status-warning-bg text-learner-highlight-accent',
    barClass: 'bg-learner-dot-gold',
    textClass: 'text-learner-highlight-accent',
    dotClass: 'bg-learner-dot-gold',
  },
  speaking: {
    strokeVar: 'var(--primary)',
    chipClass: 'border-transparent bg-secondary text-foreground',
    barClass: 'bg-primary',
    textClass: 'text-primary',
    dotClass: 'bg-primary',
  },
  reading: {
    strokeVar: 'var(--learner-dot-coral)',
    chipClass: 'border-transparent bg-learner-coral-soft text-status-danger-fg',
    barClass: 'bg-learner-dot-coral',
    textClass: 'text-status-danger-fg',
    dotClass: 'bg-learner-dot-coral',
  },
  writing: {
    strokeVar: 'var(--learner-dot-teal)',
    chipClass: 'border-transparent bg-learner-teal-soft text-learner-teal',
    barClass: 'bg-learner-dot-teal',
    textClass: 'text-learner-teal',
    dotClass: 'bg-learner-dot-teal',
  },
};

export function getLearnerSkillMeta(skill: string): SkillVisualTheme {
  return LEARNER_SKILL_META[skill as Skill] ?? FALLBACK_SKILL_THEME;
}

export function renderSkillIcon(skill: string, size = 14): ReactNode {
  if (skill === 'listening') return <IconHeadphones size={size} stroke={2} aria-hidden="true" />;
  if (skill === 'speaking') return <IconMicrophone size={size} stroke={2} aria-hidden="true" />;
  if (skill === 'reading' || skill === 'vocabulary') {
    return <IconBook size={size} stroke={2} aria-hidden="true" />;
  }
  return <IconPencil size={size} stroke={2} aria-hidden="true" />;
}
