WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY kind, email
      ORDER BY
        CASE status WHEN 'needs_information' THEN 0 ELSE 1 END ASC,
        created_at DESC,
        id DESC
    ) AS rn
  FROM admission_requests
  WHERE status IN ('pending', 'needs_information')
)
UPDATE admission_requests ar
SET
  status = 'rejected',
  review_note = COALESCE(
    NULLIF(BTRIM(ar.review_note), ''),
    'Automatically closed duplicate active admission request during migration 0029.'
  ),
  reviewed_at = COALESCE(ar.reviewed_at, CURRENT_TIMESTAMP),
  version = ar.version + 1
FROM ranked
WHERE ar.id = ranked.id
  AND ranked.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS admission_requests_active_email_idx
  ON admission_requests (kind, email)
  WHERE status IN ('pending', 'needs_information');
