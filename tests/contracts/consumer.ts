import type { paths } from '@fluentduo/contracts';

export type BookLessonInput =
  paths['/api/v1/lessons']['post']['requestBody']['content']['application/json'];
export type BookLessonResponse =
  paths['/api/v1/lessons']['post']['responses'][201]['content']['application/json'];
export type CreditBalance = BookLessonResponse['credits'];
export type SessionResponse =
  paths['/api/v1/auth/sessions']['post']['responses'][201]['content']['application/json'];
export type ProgressResponse =
  paths['/api/v1/enrollments/{id}/progress']['get']['responses'][200]['content']['application/json'];
