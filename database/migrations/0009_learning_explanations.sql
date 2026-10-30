-- Historical intent snapshots contain only approved educational references, never answers or contact details.
ALTER TABLE learning_recommendations ADD COLUMN evidence_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK(jsonb_typeof(evidence_snapshot)='array' AND jsonb_array_length(evidence_snapshot)<=100);
ALTER TABLE learning_recommendations ADD COLUMN proposed_items JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK(jsonb_typeof(proposed_items)='array' AND jsonb_array_length(proposed_items)<=20);
