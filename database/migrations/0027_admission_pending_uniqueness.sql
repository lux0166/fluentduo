CREATE UNIQUE INDEX IF NOT EXISTS admission_requests_active_email_idx
  ON admission_requests (kind, email)
  WHERE status IN ('pending', 'needs_information');
