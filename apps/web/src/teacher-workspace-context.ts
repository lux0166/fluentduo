import { createContext, useContext } from 'react';
import type { Enrollment } from './api';

export interface TeacherWorkspaceContextValue {
  inShell: boolean;
  loading: boolean;
  failed: boolean;
  enrollments: readonly Enrollment[];
  studentNames: ReadonlyMap<string, string>;
  reloadEnrollments: () => void;
}

const emptyNames: ReadonlyMap<string, string> = new Map();

export const TeacherWorkspaceContext = createContext<TeacherWorkspaceContextValue>({
  inShell: false,
  loading: false,
  failed: false,
  enrollments: [],
  studentNames: emptyNames,
  reloadEnrollments: () => {},
});

export function useTeacherWorkspace() {
  return useContext(TeacherWorkspaceContext);
}
