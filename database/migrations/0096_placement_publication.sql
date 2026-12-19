-- Existing plans stay unlinked. Only the opt-in pilot checks the decision at publish time.
ALTER TABLE curriculum_modules ADD COLUMN placement_decision_id UUID REFERENCES placement_decisions(id);
ALTER TABLE learning_plans ADD COLUMN placement_decision_id UUID REFERENCES placement_decisions(id);
ALTER TABLE placement_ratings
  ADD COLUMN evidence_ids TEXT[],
  ADD COLUMN next_task_id TEXT,
  ADD COLUMN prompt_version TEXT;
GRANT UPDATE (placement_decision_id) ON curriculum_modules,learning_plans TO app_writer;
