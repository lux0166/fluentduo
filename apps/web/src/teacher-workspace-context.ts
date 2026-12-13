import { createContext, useContext } from 'react';
import type { Enrollment, Output } from './api';

export type TeacherRoster = Output<'/api/v1/teacher/roster'>;
export type TeacherRosterItem = TeacherRoster['items'][number];

export interface TeacherWorkspaceContextValue {
  inShell: boolean;
  loading: boolean;
  failed: boolean;
  roster: TeacherRoster | null;
  enrollments: readonly Enrollment[];
  studentNames: ReadonlyMap<string, string>;
  reloadEnrollments: () => void;
  avatarUrl: string | null;
  setAvatarUrl: (url: string | null) => void;
}

const emptyNames: ReadonlyMap<string, string> = new Map();

export const TeacherWorkspaceContext = createContext<TeacherWorkspaceContextValue>({
  inShell: false,
  loading: false,
  failed: false,
  roster: null,
  enrollments: [],
  studentNames: emptyNames,
  reloadEnrollments: () => {},
  avatarUrl: null,
  setAvatarUrl: () => {},
});

export function useTeacherWorkspace() {
  return useContext(TeacherWorkspaceContext);
}
