-- A pilot draft can precede its decision. Keep this distinction through flag changes.
-- Existing unlinked legacy content keeps its original publication workflow.
ALTER TABLE curriculum_modules ADD COLUMN placement_review_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE learning_plans ADD COLUMN placement_review_required BOOLEAN NOT NULL DEFAULT FALSE;
GRANT UPDATE (placement_review_required) ON curriculum_modules, learning_plans TO app_writer;
