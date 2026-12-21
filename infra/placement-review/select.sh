#!/bin/bash
set -euo pipefail
umask 077
student=$(cat /etc/fluentduo-review/student)
[[ "$student" =~ ^[0-9a-f-]{36}$ ]]
# Only the local read-only query runs with DB access. The model worker has no DB role.
cd /
runuser -u postgres -- psql -XqAt -v ON_ERROR_STOP=1 -d fluentduo -v learner="$student" <<'SQL' | runuser -u fdreview -- tee /run/fluentduo-review/input >/dev/null
BEGIN READ ONLY;
SET LOCAL ROLE app_reader;
SET LOCAL statement_timeout='2s';
SET LOCAL lock_timeout='300ms';
SELECT jsonb_build_object(
  'student',a.student_id,'attempt',a.ai_exam_snapshot->>'generation_id',
  'revision',a.evidence_revision,'tasks',a.ai_exam_snapshot->'writing_tasks','drafts',a.writing_drafts,
  'reading',(SELECT jsonb_agg(jsonb_build_object(
    'section',q->>'section','answered',a.responses ? (q->>'id'),
    'correct',coalesce((a.responses->>(q->>'id'))=(q->>'correct_answer'),false)
  ) ORDER BY ord) FROM jsonb_array_elements(a.ai_exam_snapshot->'questions') WITH ORDINALITY AS item(q,ord)
   WHERE q->>'section' IN ('reading_single','reading_double'))
)
FROM public.first_conversation_assessments a
JOIN public.users u ON u.id=a.student_id
WHERE a.student_id=:'learner'::uuid AND u.status='active'
  AND u.email='qa-dual-'||left(a.student_id::text,10)||'@example.invalid'
  AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role='student')
  AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id AND r.role<>'student')
  AND a.ai_exam_snapshot->>'version'='ai-placement-v2'
  AND a.submitted_at IS NOT NULL AND a.ai_evaluation IS NOT NULL;
COMMIT;
SQL
