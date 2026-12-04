import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

const origin = 'http://127.0.0.1:4173';

export default defineConfig(baseConfig, {
  testMatch: [
    '**/admin-dashboard.spec.ts',
    '**/admin-practice-bank.spec.ts',
    '**/audit-regressions.spec.ts',
    '**/auth-layout.spec.ts',
    '**/classroom.spec.ts',
    '**/first-purchase.spec.ts',
    '**/landing-motion.spec.ts',
    '**/landing.spec.ts',
    '**/password-reset.spec.ts',
    '**/payroll.spec.ts',
    '**/pce-release1.spec.ts',
    '**/pce-release2.spec.ts',
    '**/pce-release3.spec.ts',
    '**/production-core-flows.spec.ts',
    '**/public-catalog.spec.ts',
    '**/learner-kanban.spec.ts',
    '**/learner-study-loop.spec.ts',
    '**/messaging-support.spec.ts',
    '**/public-design.spec.ts',
    '**/quality-period.spec.ts',
    '**/remaining-workflows.spec.ts',
    '**/resubmit-and-refund.spec.ts',
    '**/sprint5-7-ui.spec.ts',
    '**/sprint8-audit-fixes.spec.ts',
    '**/teacher-workspace.spec.ts',
    '**/teacher-phase1-ops.spec.ts',
    '**/teacher-phase2-roster-grading.spec.ts',
    '**/teacher-phase3-live-workbench.spec.ts',
    '**/timetable-meeting-link.spec.ts',
    '**/today-states.spec.ts',
    '**/trial-lesson.spec.ts',
    '**/workspace-wcag.spec.ts',
  ],
  grepInvert: /@demo/,
  forbidOnly: true,
  workers: 2,
  expect: { timeout: 10_000 },
  reporter: process.env.GITHUB_ACTIONS ? [['line'], ['github']] : 'line',
  use: { baseURL: origin },
  webServer: {
    command:
      'node ../../node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',
    cwd: import.meta.dirname,
    url: origin,
    reuseExistingServer: false,
  },
});
