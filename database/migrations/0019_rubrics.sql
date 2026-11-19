CREATE TABLE rubric_definitions (
    version TEXT PRIMARY KEY CHECK (LENGTH(BTRIM(version)) BETWEEN 1 AND 64),
    program TEXT NOT NULL CHECK (program IN ('legacy_internal', 'general_communication', 'ielts_academic')),
    title TEXT NOT NULL CHECK (LENGTH(BTRIM(title)) BETWEEN 1 AND 120),
    scale_min NUMERIC(5, 2) NOT NULL DEFAULT 0,
    scale_max NUMERIC(5, 2) NOT NULL,
    step NUMERIC(5, 2) NOT NULL,
    unit_label TEXT NOT NULL CHECK (LENGTH(BTRIM(unit_label)) BETWEEN 1 AND 32),
    aggregation_rule TEXT NOT NULL CHECK (aggregation_rule IN ('direct_skill', 'mean_integer', 'mean_half_band')),
    source_reference TEXT NOT NULL CHECK (LENGTH(BTRIM(source_reference)) BETWEEN 1 AND 300),
    review_status TEXT NOT NULL CHECK (review_status IN ('legacy', 'pending_specialist_review', 'approved')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (scale_max > scale_min),
    CHECK (
        step > 0
        AND MOD(ROUND((scale_max - scale_min) * 100)::BIGINT, ROUND(step * 100)::BIGINT) = 0
    )
);

INSERT INTO rubric_definitions (
    version,
    program,
    title,
    scale_min,
    scale_max,
    step,
    unit_label,
    aggregation_rule,
    source_reference,
    review_status,
    active
) VALUES
    (
        'historical-demo-v0',
        'legacy_internal',
        'Historical demo rubric',
        0,
        100,
        0.01,
        'điểm',
        'direct_skill',
        'Synthetic demo baseline',
        'legacy',
        FALSE
    ),
    (
        'internal-v1',
        'legacy_internal',
        'Internal holistic rubric v1',
        0,
        100,
        0.01,
        'điểm',
        'direct_skill',
        'FluentDuo internal baseline v1',
        'legacy',
        TRUE
    ),
    (
        'general-comm-v1',
        'general_communication',
        'General Communication v1',
        0,
        100,
        1,
        'điểm',
        'mean_integer',
        'FluentDuo General Communication analytic rubric (pending specialist review)',
        'pending_specialist_review',
        TRUE
    ),
    (
        'ielts-academic-v1',
        'ielts_academic',
        'IELTS Academic v1',
        0,
        9,
        0.5,
        'band',
        'mean_half_band',
        'IELTS Academic public band descriptors alignment (pending specialist review)',
        'pending_specialist_review',
        TRUE
    );

CREATE TABLE rubric_criteria (
    id UUID PRIMARY KEY,
    rubric_version TEXT NOT NULL REFERENCES rubric_definitions(version),
    skill TEXT NOT NULL CHECK (skill IN ('listening', 'speaking', 'reading', 'writing')),
    task_code TEXT NOT NULL CHECK (LENGTH(BTRIM(task_code)) BETWEEN 1 AND 64),
    criterion_code TEXT NOT NULL CHECK (LENGTH(BTRIM(criterion_code)) BETWEEN 1 AND 64),
    title TEXT NOT NULL CHECK (LENGTH(BTRIM(title)) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK (LENGTH(description) <= 2000),
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    weight NUMERIC(5, 4) NOT NULL DEFAULT 0.2500 CHECK (weight > 0 AND weight <= 1),
    UNIQUE (rubric_version, task_code, criterion_code),
    UNIQUE (rubric_version, task_code, display_order),
    UNIQUE (id, rubric_version)
);
CREATE INDEX rubric_criteria_rubric_skill_idx
    ON rubric_criteria(rubric_version, skill, task_code, display_order);

INSERT INTO rubric_criteria (
    id,
    rubric_version,
    skill,
    task_code,
    criterion_code,
    title,
    description,
    display_order,
    weight
) VALUES
    -- general-comm-v1: 4 criteria per skill
    ('00130001-0000-4000-8000-000000000101', 'general-comm-v1', 'listening', 'general_listening', 'main_idea_comprehension', 'Main Idea & Context Comprehension', 'Identifies central topic, situation, and speaker goals in everyday and workplace exchanges.', 1, 0.2500),
    ('00130001-0000-4000-8000-000000000102', 'general-comm-v1', 'listening', 'general_listening', 'detail_accuracy', 'Specific Detail Accuracy', 'Captures key facts, numbers, schedules, and explicit action items accurately.', 2, 0.2500),
    ('00130001-0000-4000-8000-000000000103', 'general-comm-v1', 'listening', 'general_listening', 'pragmatic_inference', 'Intent, Tone & Pragmatic Inference', 'Interprets speaker attitude, politeness level, and implied meaning.', 3, 0.2500),
    ('00130001-0000-4000-8000-000000000104', 'general-comm-v1', 'listening', 'general_listening', 'discourse_tracking', 'Connected Speech & Turn Tracking', 'Follows natural speech pace, clarifications, and transitions across turns.', 4, 0.2500),

    ('00130001-0000-4000-8000-000000000201', 'general-comm-v1', 'speaking', 'general_speaking', 'communicative_fluency', 'Communicative Fluency & Coherence', 'Maintains flow, connects ideas logically, and responds without disruptive hesitation.', 1, 0.2500),
    ('00130001-0000-4000-8000-000000000202', 'general-comm-v1', 'speaking', 'general_speaking', 'lexical_appropriacy', 'Lexical Range & Appropriacy', 'Uses relevant everyday and workplace vocabulary with natural collocations.', 2, 0.2500),
    ('00130001-0000-4000-8000-000000000203', 'general-comm-v1', 'speaking', 'general_speaking', 'grammatical_control', 'Grammatical Range & Control', 'Controls sentence structures and tense choices accurately enough for clear meaning.', 3, 0.2500),
    ('00130001-0000-4000-8000-000000000204', 'general-comm-v1', 'speaking', 'general_speaking', 'pronunciation_intelligibility', 'Pronunciation & Intelligibility', 'Articulates sounds, word stress, and intonation clearly for listeners.', 4, 0.2500),

    ('00130001-0000-4000-8000-000000000301', 'general-comm-v1', 'reading', 'general_reading', 'gist_structure', 'Gist & Text Structure Understanding', 'Grasps overall purpose and how sections or paragraphs organize information.', 1, 0.2500),
    ('00130001-0000-4000-8000-000000000302', 'general-comm-v1', 'reading', 'general_reading', 'detail_extraction', 'Key Information & Detail Extraction', 'Locates explicit requirements, constraints, and supporting facts efficiently.', 2, 0.2500),
    ('00130001-0000-4000-8000-000000000303', 'general-comm-v1', 'reading', 'general_reading', 'inference_purpose', 'Inference & Writer Purpose', 'Infers implicit intent, tone, and logical consequences from context.', 3, 0.2500),
    ('00130001-0000-4000-8000-000000000304', 'general-comm-v1', 'reading', 'general_reading', 'contextual_vocabulary', 'Vocabulary in Context', 'Determines meaning of idiomatic or workplace terms using surrounding clues.', 4, 0.2500),

    ('00130001-0000-4000-8000-000000000401', 'general-comm-v1', 'writing', 'general_writing', 'task_fulfillment', 'Message Clarity & Task Fulfillment', 'Addresses all prompt points clearly with appropriate supporting reasons or examples.', 1, 0.2500),
    ('00130001-0000-4000-8000-000000000402', 'general-comm-v1', 'writing', 'general_writing', 'organization_cohesion', 'Organization & Cohesion', 'Structures paragraphs logically using clear linking devices and referencing.', 2, 0.2500),
    ('00130001-0000-4000-8000-000000000403', 'general-comm-v1', 'writing', 'general_writing', 'vocabulary_register', 'Vocabulary & Register Appropriacy', 'Selects precise vocabulary and tone suited to the target audience.', 3, 0.2500),
    ('00130001-0000-4000-8000-000000000404', 'general-comm-v1', 'writing', 'general_writing', 'grammar_mechanics', 'Grammar Accuracy & Mechanics', 'Produces varied, accurate sentence structures with clean punctuation and spelling.', 4, 0.2500),

    -- ielts-academic-v1: task-specific criteria
    ('00130002-0000-4000-8000-000000000101', 'ielts-academic-v1', 'writing', 'ielts_writing_task1', 'task_achievement', 'Task Achievement', 'Presents a clear overview of main trends, differences, or stages with accurate data selection.', 1, 0.2500),
    ('00130002-0000-4000-8000-000000000102', 'ielts-academic-v1', 'writing', 'ielts_writing_task1', 'coherence_and_cohesion', 'Coherence and Cohesion', 'Organizes visual report logically with clear paragraphing and cohesive devices.', 2, 0.2500),
    ('00130002-0000-4000-8000-000000000103', 'ielts-academic-v1', 'writing', 'ielts_writing_task1', 'lexical_resource', 'Lexical Resource', 'Uses accurate comparative, trend, and process vocabulary with natural collocation.', 3, 0.2500),
    ('00130002-0000-4000-8000-000000000104', 'ielts-academic-v1', 'writing', 'ielts_writing_task1', 'grammatical_range_and_accuracy', 'Grammatical Range and Accuracy', 'Varies complex structures accurately when describing figures and comparisons.', 4, 0.2500),

    ('00130002-0000-4000-8000-000000000201', 'ielts-academic-v1', 'writing', 'ielts_writing_task2', 'task_response', 'Task Response', 'Addresses all parts of the prompt with a clear, well-developed, and supported position.', 1, 0.2500),
    ('00130002-0000-4000-8000-000000000202', 'ielts-academic-v1', 'writing', 'ielts_writing_task2', 'coherence_and_cohesion', 'Coherence and Cohesion', 'Maintains clear progression across essay paragraphs with effective referencing.', 2, 0.2500),
    ('00130002-0000-4000-8000-000000000203', 'ielts-academic-v1', 'writing', 'ielts_writing_task2', 'lexical_resource', 'Lexical Resource', 'Deploys precise academic vocabulary and less common items skillfully.', 3, 0.2500),
    ('00130002-0000-4000-8000-000000000204', 'ielts-academic-v1', 'writing', 'ielts_writing_task2', 'grammatical_range_and_accuracy', 'Grammatical Range and Accuracy', 'Controls complex clause structures and punctuation with minimal errors.', 4, 0.2500),

    ('00130002-0000-4000-8000-000000000301', 'ielts-academic-v1', 'speaking', 'ielts_speaking_full', 'fluency_and_coherence', 'Fluency and Coherence', 'Speaks at length across Parts 1-3 with logical discourse markers and minimal hesitation.', 1, 0.2500),
    ('00130002-0000-4000-8000-000000000302', 'ielts-academic-v1', 'speaking', 'ielts_speaking_full', 'lexical_resource', 'Lexical Resource', 'Uses idiomatic and abstract vocabulary flexibly with effective paraphrasing.', 2, 0.2500),
    ('00130002-0000-4000-8000-000000000303', 'ielts-academic-v1', 'speaking', 'ielts_speaking_full', 'grammatical_range_and_accuracy', 'Grammatical Range and Accuracy', 'Produces varied simple and complex spoken structures with consistent control.', 3, 0.2500),
    ('00130002-0000-4000-8000-000000000304', 'ielts-academic-v1', 'speaking', 'ielts_speaking_full', 'pronunciation', 'Pronunciation', 'Uses clear phonological features, stress, rhythm, and chunking throughout.', 4, 0.2500),

    ('00130002-0000-4000-8000-000000000401', 'ielts-academic-v1', 'listening', 'ielts_listening_academic', 'factual_detail_capture', 'Factual & Specific Detail Capture', 'Accurately captures exact details, numbers, and distractors in Sections 1-4.', 1, 0.2500),
    ('00130002-0000-4000-8000-000000000402', 'ielts-academic-v1', 'listening', 'ielts_listening_academic', 'main_idea_speaker_purpose', 'Main Ideas & Speaker Purpose', 'Identifies central claims and purpose in academic discussions and lectures.', 2, 0.2500),
    ('00130002-0000-4000-8000-000000000403', 'ielts-academic-v1', 'listening', 'ielts_listening_academic', 'attitude_opinion_tracking', 'Speaker Attitude & Opinion Tracking', 'Recognizes speaker agreement, qualification, and shifts in stance.', 3, 0.2500),
    ('00130002-0000-4000-8000-000000000404', 'ielts-academic-v1', 'listening', 'ielts_listening_academic', 'academic_discourse_following', 'Academic Argument & Signpost Tracking', 'Follows structured academic explanations, classification, and cause-effect links.', 4, 0.2500),

    ('00130002-0000-4000-8000-000000000501', 'ielts-academic-v1', 'reading', 'ielts_reading_academic', 'factual_information_locating', 'Factual Information & Detail Locating', 'Verifies explicit claims and locates supporting evidence efficiently under time constraints.', 1, 0.2500),
    ('00130002-0000-4000-8000-000000000502', 'ielts-academic-v1', 'reading', 'ielts_reading_academic', 'inference_writer_views', 'Inference & Writer Views/Claims', 'Distinguishes Yes/No/Not Given and infers writer stance accurately.', 2, 0.2500),
    ('00130002-0000-4000-8000-000000000503', 'ielts-academic-v1', 'reading', 'ielts_reading_academic', 'summary_structure_synthesis', 'Main Idea & Structural Synthesis', 'Matches headings and synthesizes multi-paragraph academic arguments.', 3, 0.2500),
    ('00130002-0000-4000-8000-000000000504', 'ielts-academic-v1', 'reading', 'ielts_reading_academic', 'academic_lexis_cohesion', 'Academic Lexis & Reference Tracking', 'Tracks paraphrased academic vocabulary and complex pronominal reference.', 4, 0.2500);

ALTER TABLE assessments
    ADD CONSTRAINT assessments_rubric_version_fkey
    FOREIGN KEY (rubric_version) REFERENCES rubric_definitions(version);

CREATE TABLE assessment_criterion_scores (
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    criterion_id UUID NOT NULL REFERENCES rubric_criteria(id),
    score NUMERIC(5, 2) NOT NULL CHECK (score >= 0 AND score <= 100),
    rationale TEXT NOT NULL DEFAULT '' CHECK (LENGTH(rationale) <= 2000),
    PRIMARY KEY (assessment_id, criterion_id)
);
CREATE INDEX assessment_criterion_scores_criterion_idx
    ON assessment_criterion_scores(criterion_id);

CREATE FUNCTION guard_assessment_rubric_bounds() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_rubric_version TEXT;
    v_criterion_rubric TEXT;
    v_min NUMERIC(5, 2);
    v_max NUMERIC(5, 2);
    v_step NUMERIC(5, 2);
    v_score_h BIGINT;
    v_min_h BIGINT;
    v_max_h BIGINT;
    v_step_h BIGINT;
BEGIN
    SELECT a.rubric_version INTO STRICT v_rubric_version
        FROM assessments a
        WHERE a.id = NEW.assessment_id
        FOR SHARE;

    IF TG_TABLE_NAME = 'assessment_criterion_scores' THEN
        SELECT c.rubric_version INTO STRICT v_criterion_rubric
            FROM rubric_criteria c
            WHERE c.id = NEW.criterion_id;
        IF v_criterion_rubric <> v_rubric_version THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Criterion does not belong to assessment rubric version';
        END IF;
    END IF;

    SELECT d.scale_min, d.scale_max, d.step INTO STRICT v_min, v_max, v_step
        FROM rubric_definitions d
        WHERE d.version = v_rubric_version;

    v_score_h := ROUND(NEW.score * 100)::BIGINT;
    v_min_h := ROUND(v_min * 100)::BIGINT;
    v_max_h := ROUND(v_max * 100)::BIGINT;
    v_step_h := ROUND(v_step * 100)::BIGINT;

    IF v_score_h < v_min_h OR v_score_h > v_max_h OR v_step_h <= 0
        OR MOD(v_score_h - v_min_h, v_step_h) <> 0 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Assessment score violates rubric bounds or step';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER assessment_scores_rubric_bounds_guard
    BEFORE INSERT OR UPDATE ON assessment_scores
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_rubric_bounds();

CREATE TRIGGER assessment_criterion_scores_rubric_bounds_guard
    BEFORE INSERT OR UPDATE ON assessment_criterion_scores
    FOR EACH ROW EXECUTE FUNCTION guard_assessment_rubric_bounds();

CREATE TABLE learning_goal_requirements (
    item_id UUID PRIMARY KEY REFERENCES learning_plan_items(id) ON DELETE CASCADE,
    min_evidence_count INTEGER NOT NULL CHECK (min_evidence_count BETWEEN 1 AND 100),
    required_attainment TEXT NOT NULL DEFAULT 'independent'
        CHECK (required_attainment IN ('with_support', 'independent')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION guard_learning_stage_progress() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    plan_status TEXT;
    required_evidence INTEGER;
    required_attainment_level TEXT;
    actual_evidence INTEGER;
BEGIN
    SELECT p.status INTO STRICT plan_status
        FROM learning_plans p
        JOIN learning_plan_items i ON i.plan_id = p.id
        WHERE i.id = NEW.item_id
        FOR SHARE OF p;
    IF plan_status <> 'published' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Progress requires a currently published plan';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.item_id IS DISTINCT FROM OLD.item_id OR NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION USING ERRCODE = '23514',
                MESSAGE = 'Progress identity/version conflict';
        END IF;
    ELSIF NEW.version <> 1 THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
            MESSAGE = 'Initial progress version must be one';
    END IF;
    IF NEW.status = 'completed' THEN
        SELECT r.min_evidence_count, r.required_attainment
            INTO required_evidence, required_attainment_level
            FROM learning_goal_requirements r
            WHERE r.item_id = NEW.item_id
            FOR SHARE;
        IF FOUND THEN
            WITH RECURSIVE lineage AS (
                SELECT NEW.item_id AS item_id
                UNION
                SELECT l.source_item_id
                    FROM lineage a
                    JOIN learning_item_lineage l ON l.item_id = a.item_id
            )
            SELECT COUNT(*)::INTEGER INTO actual_evidence
                FROM learning_goal_evidence e
                JOIN lineage a ON a.item_id = e.item_id
                WHERE (required_attainment_level = 'independent' AND e.attainment = 'independent')
                    OR (required_attainment_level = 'with_support' AND e.attainment IN ('with_support', 'independent'));
            IF actual_evidence < required_evidence THEN
                RAISE EXCEPTION USING ERRCODE = '23514',
                    MESSAGE = 'Goal completion requires minimum qualifying evidence across lineage';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

GRANT SELECT ON rubric_definitions, rubric_criteria, assessment_criterion_scores, learning_goal_requirements TO app_reader;
GRANT INSERT, UPDATE, DELETE ON assessment_criterion_scores, learning_goal_requirements TO app_writer;
REVOKE ALL ON FUNCTION guard_assessment_rubric_bounds(), guard_learning_stage_progress() FROM PUBLIC;
