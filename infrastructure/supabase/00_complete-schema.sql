-- =============================================================================
-- Rumi Platform - Complete Database Schema
-- Version: 2.0.0
-- Generated from production on 2026-02-17
-- Tables: 60 | Functions: 38 | Triggers: 27 | Indexes: 186+
-- =============================================================================
--
-- This file creates the complete Rumi Platform database schema.
-- It is safe to run on an empty database (uses IF NOT EXISTS / OR REPLACE).
--
-- Sections:
--   1. Extensions
--   2. Tables (organized by domain)
--   3. Unique Constraints
--   4. Foreign Key Constraints
--   5. Functions
--   6. Triggers
--   7. Indexes
--   8. PostgREST Reload
-- =============================================================================

-- =============================================================================
-- SECTION 1: Extensions
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA public;
CREATE EXTENSION IF NOT EXISTS "vector" SCHEMA public;


-- =============================================================================
-- SECTION 2: Tables
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Core User Management
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    phone_number VARCHAR(64) NOT NULL,  -- 64: also holds the 43-char merge tombstone 'merged:<uuid>' (V1.4.9)
    name VARCHAR(100),
    grades_taught VARCHAR(255),  -- 255: every grade id the registration form offers, as JSON (V1.6.10)
    registration_completed BOOLEAN DEFAULT false,
    registration_started_at TIMESTAMP,
    registration_completed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now(),
    school_name VARCHAR(200),
    subjects_taught JSONB DEFAULT '[]',
    source VARCHAR(50) DEFAULT 'direct',
    session_id VARCHAR(255),
    first_message_at TIMESTAMP,
    registered_at TIMESTAMP,
    registration_state TEXT DEFAULT 'unregistered',
    registration_state_updated_at TIMESTAMPTZ,
    preferred_language VARCHAR(10) DEFAULT 'en',
    portal_password_hash TEXT,
    portal_invite_token TEXT,
    portal_invite_expires_at TIMESTAMPTZ,
    portal_activated BOOLEAN DEFAULT false,
    portal_last_login TIMESTAMPTZ,
    password_reset_code VARCHAR(6),
    password_reset_expires_at TIMESTAMPTZ,
    language_locked BOOLEAN DEFAULT false,
    is_test_user BOOLEAN DEFAULT false,
    language_nudge_sent BOOLEAN DEFAULT false,
    registration_pending_name BOOLEAN DEFAULT false,
    country VARCHAR(100),
    region VARCHAR(100),
    organization VARCHAR(200),
    school_id UUID,              -- V1.0.7 — FK to schools(id), added below via ALTER
    role VARCHAR(32),            -- V1.0.7 — 'teacher' | 'principal' for NIETE org hierarchy
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS dashboard_users (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL,
    username VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255),
    role VARCHAR(20) NOT NULL DEFAULT 'viewer',
    invited_by UUID,
    invite_token VARCHAR(255),
    invite_expires_at TIMESTAMPTZ,
    password_reset_token VARCHAR(255),
    password_reset_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    last_login TIMESTAMPTZ,
    is_active BOOLEAN DEFAULT true,
    byof_role VARCHAR(20),
    organization_id UUID,
    invited_for_organization VARCHAR(255),
    access_scope_summary TEXT,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS portal_organizations (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    description TEXT,
    default_scope_type VARCHAR(20),
    default_scope_value JSONB,
    created_at TIMESTAMPTZ DEFAULT now(),
    created_by UUID,
    is_active BOOLEAN DEFAULT true,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS access_scopes (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    dashboard_user_id UUID NOT NULL,
    scope_type VARCHAR(20) NOT NULL,
    scope_value JSONB,
    created_at TIMESTAMPTZ DEFAULT now(),
    created_by UUID,
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS feature_permissions (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    role VARCHAR(20) NOT NULL,
    feature_key VARCHAR(50) NOT NULL,
    can_access BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS invitations (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL,
    scope_config JSONB NOT NULL,
    token VARCHAR(128) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    invited_by UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    created_user_id UUID,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID,
    last_sent_at TIMESTAMPTZ,
    send_count INTEGER DEFAULT 0,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS user_feature_first_use (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID,
    feature TEXT NOT NULL,
    video_shown_at TIMESTAMPTZ DEFAULT now(),
    feature_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    -- How many times this feature's intro was shown to this user: the transcript-quiz film rides
    -- the first TRANSCRIPT_QUIZ_INTRO_VIDEO_SHOWS offers, not just the first one. Mirrors
    -- bot/database/migrations/user_feature_intro_shown_count.sql.
    intro_shown_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Chat & Conversations
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS chat_sessions (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    started_at TIMESTAMP NOT NULL,
    last_activity_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP,
    message_count INTEGER DEFAULT 0,
    session_type VARCHAR(50),
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now(),
    turn_count INTEGER DEFAULT 0,
    registration_triggered BOOLEAN DEFAULT false,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS conversations (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    message_type VARCHAR(20),
    created_at TIMESTAMP DEFAULT now(),
    session_id UUID,
    input_format VARCHAR(10),
    input_language VARCHAR(10),
    output_format VARCHAR(10),
    output_language VARCHAR(10),
    current_state VARCHAR(50),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS chat_starts (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    phone_number VARCHAR(20) NOT NULL,
    session_id VARCHAR(255),
    utm_source VARCHAR(100),
    utm_medium VARCHAR(100),
    utm_campaign VARCHAR(100),
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS cta_clicks (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    session_id VARCHAR(255) NOT NULL,
    button_location VARCHAR(100),
    whatsapp_link TEXT,
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Coaching & Audio
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS coaching_sessions (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    session_id UUID,
    audio_url VARCHAR(500),
    audio_duration_seconds INTEGER,
    audio_format VARCHAR(20),
    audio_size_bytes BIGINT,
    transcript_text TEXT,
    transcript_language VARCHAR(10),
    diarization_data JSONB,
    diarization_confidence DOUBLE PRECISION,
    lesson_plan_url VARCHAR(500),
    lesson_plan_text TEXT,
    lesson_plan_format VARCHAR(20),
    has_lesson_plan BOOLEAN DEFAULT false,
    analysis_data JSONB,
    conversation_state JSONB,
    report_pdf_url VARCHAR(500),
    report_generated_at TIMESTAMPTZ,
    voice_debrief_url VARCHAR(500),
    voice_debrief_duration_seconds INTEGER,
    voice_debrief_language VARCHAR(10),
    status VARCHAR(50) DEFAULT 'initiated',
    last_successful_step VARCHAR(50),
    failed_step VARCHAR(50),
    error_message TEXT,
    can_resume BOOLEAN DEFAULT true,
    transcription_cost NUMERIC,
    analysis_cost NUMERIC,
    total_cost NUMERIC,
    gpt5_input_tokens INTEGER,
    gpt5_output_tokens INTEGER,
    gpt5_cached_tokens INTEGER,
    created_at TIMESTAMPTZ DEFAULT now(),
    confirmed_at TIMESTAMPTZ,
    transcription_started_at TIMESTAMPTZ,
    transcription_completed_at TIMESTAMPTZ,
    analysis_started_at TIMESTAMPTZ,
    analysis_completed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT now(),
    audio_id VARCHAR(255),
    report_gamma_url VARCHAR(500),
    lesson_plan_r2_key TEXT,
    lesson_plan_excerpt TEXT,
    lesson_plan_structured JSONB,
    lesson_plan_word_count INTEGER,
    lesson_plan_extraction_status VARCHAR(20),
    lesson_plan_extraction_error TEXT,
    reminder_sent_at TIMESTAMPTZ,
    tokens_raw JSONB,
    silence_markers JSONB,
    -- bd-7beiz — identical-resubmission dedupe. SHA-256 of the uploaded audio
    -- bytes, written on every session; `duplicate_of_session_id` records which
    -- prior session a deduped one reused its analysis from. Migration:
    -- bot/database/migrations/coaching_audio_hash.sql
    audio_hash CHAR(64),
    duplicate_of_session_id UUID REFERENCES coaching_sessions(id),
    -- Coach reports in the app (bot migration coach_report_notice.sql): the coach opened her debrief report / closed its Home card / the WhatsApp
    -- fallback claimed it. NULL = not yet. Served by idx_coaching_sessions_coach_report_waiting (below the table).
    coach_report_opened_at TIMESTAMPTZ,
    coach_report_seen_at TIMESTAMPTZ,
    coach_report_whatsapp_at TIMESTAMPTZ,
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_coaching_sessions_coach_report_waiting
  ON coaching_sessions (created_at)
  WHERE observation_type = 'leader_observation' AND debrief_status = 'done'
    AND coach_report_opened_at IS NULL AND coach_report_seen_at IS NULL AND coach_report_whatsapp_at IS NULL;

CREATE TABLE IF NOT EXISTS coaching_jobs (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    coaching_session_id UUID NOT NULL,
    job_type TEXT NOT NULL,
    payload JSONB DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    scheduled_for TIMESTAMPTZ DEFAULT now(),
    worker_id TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    error_message TEXT,
    error_stack TEXT,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS coaching_processing_queue (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    coaching_session_id UUID,
    job_type VARCHAR(50) NOT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    next_retry_at TIMESTAMPTZ,
    processing_worker_id TEXT,
    error_message TEXT,
    error_stack TEXT,
    payload JSONB,
    created_at TIMESTAMPTZ DEFAULT now(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    failed_at TIMESTAMPTZ,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS coaching_quality_metrics (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    coaching_session_id UUID,
    diarization_confidence DOUBLE PRECISION,
    processing_time_seconds INTEGER,
    transcription_time_seconds INTEGER,
    analysis_time_seconds INTEGER,
    report_generation_time_seconds INTEGER,
    user_satisfaction_rating INTEGER,
    user_feedback TEXT,
    worker_id TEXT,
    retry_count INTEGER DEFAULT 0,
    had_errors BOOLEAN DEFAULT false,
    session_cost NUMERIC,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS audio_sessions (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    audio_url VARCHAR(500),
    audio_duration_seconds INTEGER,
    transcript TEXT,
    analysis_report JSONB,
    voice_summary_url VARCHAR(500),
    pdf_report_url VARCHAR(500),
    status VARCHAR(20) DEFAULT 'processing',
    created_at TIMESTAMP DEFAULT now(),
    completed_at TIMESTAMP,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS teacher_progress (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    dimension VARCHAR(50),
    score DOUBLE PRECISION,
    evidence TEXT,
    session_id UUID,
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS teacher_facts (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    fact TEXT NOT NULL,
    category VARCHAR(50),
    confidence DOUBLE PRECISION,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Lesson Plans
-- ---------------------------------------------------------------------------

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: legacy generated plans, one row per request. Target: lesson files + events.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS lesson_plans (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    topic VARCHAR(200) NOT NULL,
    grade VARCHAR(20),
    subject VARCHAR(50),
    type VARCHAR(20),
    gamma_url VARCHAR(500),
    content JSONB,
    created_at TIMESTAMP DEFAULT now(),
    pdf_url TEXT,
    PRIMARY KEY (id)
);

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: request queue and log for generated plans. Target: the one events table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS lesson_plan_requests (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    phone_number VARCHAR(20) NOT NULL,
    topic VARCHAR(500) NOT NULL,
    full_message TEXT,
    language VARCHAR(10) DEFAULT 'en',
    content_type VARCHAR(20) DEFAULT 'lesson_plan',
    status VARCHAR(20) DEFAULT 'pending',
    gamma_generation_id VARCHAR(100),
    gamma_url TEXT,
    pdf_url TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    processing_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    error_message TEXT,
    retry_count INTEGER DEFAULT 0,
    last_retry_at TIMESTAMPTZ,
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Reading Assessments
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS reading_assessments (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    session_id UUID,
    student_identifier VARCHAR(100),
    student_number INTEGER,
    concurrent_session_count INTEGER DEFAULT 0,
    redis_session_key VARCHAR(255),
    grade_level INTEGER NOT NULL,
    language VARCHAR(5) NOT NULL,
    passage_type VARCHAR(20) NOT NULL,
    passage_text TEXT NOT NULL,
    passage_image_url TEXT,
    passage_generated_at TIMESTAMPTZ,
    passage_word_count INTEGER,
    audio_url TEXT,
    audio_duration_seconds DOUBLE PRECISION,
    audio_format VARCHAR(20),
    audio_size_bytes BIGINT,
    audio_uploaded_at TIMESTAMPTZ,
    num_speakers_detected INTEGER,
    detected_language VARCHAR(5),
    audio_quality_score DOUBLE PRECISION,
    audio_validation_warnings JSONB,
    transcript_text TEXT,
    transcript_confidence DOUBLE PRECISION,
    word_timestamps JSONB,
    total_words_in_passage INTEGER,
    words_read INTEGER,
    words_correct INTEGER,
    wcpm DOUBLE PRECISION,
    accuracy_percentage DOUBLE PRECISION,
    time_elapsed_seconds DOUBLE PRECISION,
    pronunciation_data JSONB,
    prosody_analysis JSONB,
    errors JSONB,
    self_corrections_count INTEGER DEFAULT 0,
    grade_benchmark_min INTEGER,
    grade_benchmark_max INTEGER,
    percentile_rank VARCHAR(20),
    on_track BOOLEAN,
    is_second_language BOOLEAN DEFAULT true,
    report_pdf_url TEXT,
    report_generated_at TIMESTAMPTZ,
    voice_feedback_url TEXT,
    voice_feedback_duration_seconds INTEGER,
    voice_feedback_language VARCHAR(10),
    diagnostic_summary TEXT,
    comprehension_requested BOOLEAN DEFAULT false,
    comprehension_questions JSONB,
    comprehension_answers JSONB,
    comprehension_analysis JSONB,
    comprehension_score DOUBLE PRECISION,
    status VARCHAR(50) DEFAULT 'pending',
    processing_started_at TIMESTAMPTZ,
    last_successful_step VARCHAR(50),
    failed_step VARCHAR(50),
    error_message TEXT,
    can_resume BOOLEAN DEFAULT true,
    parent_shared BOOLEAN DEFAULT false,
    parent_shared_at TIMESTAMPTZ,
    parent_message_generated TEXT,
    transcription_cost NUMERIC,
    pronunciation_cost NUMERIC,
    analysis_cost NUMERIC,
    report_cost NUMERIC,
    voice_feedback_cost NUMERIC,
    total_cost NUMERIC,
    gpt4_input_tokens INTEGER,
    gpt4_output_tokens INTEGER,
    azure_api_calls INTEGER,
    soniox_duration_seconds DOUBLE PRECISION,
    created_at TIMESTAMPTZ DEFAULT now(),
    confirmed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT now(),
    pronunciation_accuracy DOUBLE PRECISION,
    passage_title VARCHAR(200),
    assessment_mode VARCHAR(10) DEFAULT 'manual',
    starting_level VARCHAR(20),
    final_level VARCHAR(20),
    level_attempts JSONB DEFAULT '{}',
    auto_level_history JSONB DEFAULT '[]',
    current_level_attempt INTEGER DEFAULT 1,
    max_attempts_per_level INTEGER DEFAULT 2,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS lcpm_benchmarks (
    id INTEGER NOT NULL DEFAULT nextval('lcpm_benchmarks_id_seq'::regclass),
    grade_level INTEGER NOT NULL,
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    season VARCHAR(10) NOT NULL,
    percentile_5 INTEGER NOT NULL,
    percentile_10 INTEGER NOT NULL,
    percentile_25 INTEGER NOT NULL,
    percentile_50 INTEGER NOT NULL,
    percentile_75 INTEGER NOT NULL,
    percentile_90 INTEGER NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS wcpm_percentiles (
    id INTEGER NOT NULL DEFAULT nextval('wcpm_percentiles_id_seq'::regclass),
    grade_level INTEGER NOT NULL,
    language VARCHAR(5) NOT NULL DEFAULT 'en',
    season VARCHAR(10) NOT NULL,
    percentile INTEGER NOT NULL,
    wcpm_threshold INTEGER NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Student Management
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS student_lists (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    class_name VARCHAR(100) NOT NULL,
    section VARCHAR(20),
    academic_year VARCHAR(10) NOT NULL,
    attendance_frequency VARCHAR(10) DEFAULT 'once',
    student_count INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS students (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    list_id UUID,
    roll_number INTEGER,
    student_name VARCHAR(200) NOT NULL,
    father_name VARCHAR(200),
    student_name_urdu TEXT,
    father_name_urdu TEXT,
    -- Optional parent/guardian contact (E.164). Used by the quiz subsystem to
    -- deliver quizzes and by the edit-class flow's add/edit-student forms.
    parent_phone TEXT,
    is_active BOOLEAN DEFAULT true,
    -- bot/database/migrations/student_identity.sql: a typed child merged into a class-list child.
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','merged')),
    merged_into UUID REFERENCES students(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id),
    -- bot/database/migrations/students_merged_state_check.sql: a merged record names its target, and only a merged one does.
    CONSTRAINT students_merged_state_chk CHECK ((status = 'merged') = (merged_into IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS student_videos (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    grade VARCHAR(50) NOT NULL,
    subject VARCHAR(100) NOT NULL,
    topic VARCHAR(200) NOT NULL,
    subtopic VARCHAR(200),
    video_url TEXT NOT NULL,
    original_filename TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    search_vector TSVECTOR,
    PRIMARY KEY (id)
);

-- Post-delivery thumbs-up / thumbs-down micro-survey on Student Video Library
-- deliveries. One row per (user, video) button tap; reason_text is UPDATEd on
-- the same row when the teacher replies to the follow-up within the 10-min window.
CREATE TABLE IF NOT EXISTS student_video_feedback (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    video_id UUID REFERENCES student_videos(id) ON DELETE SET NULL,
    useful BOOLEAN NOT NULL,
    reason_text TEXT,
    reason_received_at TIMESTAMPTZ,
    reason_language TEXT,
    reason_polarity TEXT CHECK (reason_polarity IN ('liked', 'disliked', 'unknown')),
    -- Snapshot of the video context so feedback stays queryable if the
    -- student_videos row is later updated.
    grade VARCHAR(50),
    subject VARCHAR(100),
    topic VARCHAR(200),
    subtopic VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_video_feedback_user_time
    ON student_video_feedback (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_video_feedback_useful_time
    ON student_video_feedback (useful, created_at DESC);

-- Pre-rendered homework chapter PDFs (one row per grade × subject × chapter).
-- The homework request flow looks these up and the bundle worker pdf-lib-merges
-- the selected chapters' r2_key files into one document.
CREATE TABLE IF NOT EXISTS homework_chapters (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    grade INTEGER NOT NULL,
    subject VARCHAR(100) NOT NULL,
    chapter_number INTEGER NOT NULL,
    chapter_title VARCHAR(300),
    lang VARCHAR(20) DEFAULT 'en',
    r2_key TEXT NOT NULL,
    version VARCHAR(20) DEFAULT 'v7',
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_homework_chapters_lookup
    ON homework_chapters (grade, subject, version, chapter_number);

-- ---------------------------------------------------------------------------
-- Attendance
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS attendance_sessions (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    list_id UUID,
    session_date DATE NOT NULL,
    session_type VARCHAR(20) DEFAULT 'full_day',
    audio_url TEXT,
    transcript TEXT,
    transcript_confidence NUMERIC,
    excel_url TEXT,
    total_students INTEGER,
    present_count INTEGER,
    absent_count INTEGER,
    leave_count INTEGER DEFAULT 0,
    was_manually_edited BOOLEAN DEFAULT false,
    marking_method VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS attendance_records (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    session_id UUID,
    student_id UUID,
    student_name VARCHAR(200),
    status VARCHAR(20) NOT NULL,
    confidence NUMERIC DEFAULT 1.00,
    detected_response TEXT,
    was_manually_changed BOOLEAN DEFAULT false,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Exam Checker
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exam_check_sessions (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'collecting_images',
    subject VARCHAR(100),
    class_name VARCHAR(100),
    exam_date DATE DEFAULT CURRENT_DATE,
    board VARCHAR(50),
    original_images JSONB NOT NULL DEFAULT '[]',
    marking_scheme JSONB,
    detected_students TEXT[],
    confirmed_students TEXT[],
    detected_questions JSONB,
    ocr_provider VARCHAR(20),
    ocr_confidence NUMERIC,
    processing_started_at TIMESTAMPTZ,
    processing_completed_at TIMESTAMPTZ,
    error_message TEXT,
    retry_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS exam_templates (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    title VARCHAR(255) NOT NULL,
    subject VARCHAR(100),
    class_name VARCHAR(100),
    board VARCHAR(50),
    marking_scheme JSONB NOT NULL,
    total_marks NUMERIC,
    usage_count INTEGER DEFAULT 0,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS exam_submissions (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL,
    student_id UUID,
    student_name VARCHAR(255) NOT NULL,
    image_urls TEXT[] NOT NULL,
    page_numbers INTEGER[],
    extracted_text TEXT,
    extracted_answers JSONB,
    answer_positions JSONB,
    annotated_image_urls TEXT[],
    thumbnail_urls TEXT[],
    status VARCHAR(30) DEFAULT 'pending',
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS exam_grades (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL,
    question_id VARCHAR(50) NOT NULL,
    question_type VARCHAR(30) NOT NULL,
    max_marks NUMERIC NOT NULL,
    awarded_marks NUMERIC NOT NULL,
    is_correct BOOLEAN,
    is_partial BOOLEAN DEFAULT false,
    grading_rationale TEXT,
    confidence NUMERIC,
    feedback_up TEXT,
    feedback_back TEXT,
    feedback_forward TEXT,
    answer_bbox JSONB,
    original_marks NUMERIC,
    edited_by UUID,
    edited_at TIMESTAMPTZ,
    edit_reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS grade_audit_log (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    grade_id UUID NOT NULL,
    user_id UUID NOT NULL,
    old_value NUMERIC NOT NULL,
    new_value NUMERIC NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Image Analysis
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS image_analysis_requests (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    image_url TEXT NOT NULL,
    image_metadata JSONB DEFAULT '{}',
    status VARCHAR(20) DEFAULT 'pending',
    started_at TIMESTAMP,
    completed_at TIMESTAMP,
    retry_count INTEGER DEFAULT 0,
    last_error TEXT,
    analysis_result JSONB,
    tokens_used INTEGER,
    correlation_id VARCHAR(50),
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Video Generation
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS video_requests (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    session_id UUID,
    topic TEXT NOT NULL,
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    status VARCHAR(50) DEFAULT 'pending',
    current_step INTEGER DEFAULT 0,
    script_data JSONB,
    slide_urls TEXT[],
    video_segment_urls TEXT[],
    pdf_url TEXT,
    video_url TEXT,
    generation_time_seconds INTEGER,
    estimated_cost NUMERIC,
    error_message TEXT,
    retry_count INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT now(),
    started_at TIMESTAMP,
    completed_at TIMESTAMP,
    customization TEXT,
    style VARCHAR(20) DEFAULT 'infographic',
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS video_tasks (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    video_request_id UUID NOT NULL,
    filename TEXT NOT NULL,
    task_id TEXT NOT NULL,
    task_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'polling',
    result_url TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    completed_at TIMESTAMPTZ,
    ephemeral_url TEXT,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS videos (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    filename VARCHAR(200) NOT NULL,
    url VARCHAR(500) NOT NULL,
    grade VARCHAR(20),
    subject VARCHAR(50),
    topic VARCHAR(100),
    source VARCHAR(50),
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- A/B Testing
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ab_tests (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    test_name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'active',
    test_type TEXT DEFAULT 'bandit',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    completed_at TIMESTAMPTZ,
    winner_variant TEXT,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS ab_test_variants (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    test_id UUID,
    variant_name TEXT NOT NULL,
    variant_content JSONB,
    successes INTEGER DEFAULT 1,
    failures INTEGER DEFAULT 1,
    impressions INTEGER DEFAULT 0,
    conversions INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS ab_test_events (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    test_id UUID,
    variant_name TEXT NOT NULL,
    user_id UUID,
    phone_number TEXT,
    event_type TEXT NOT NULL,
    event_data JSONB,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- AMA (Ask Me Anything) Portal
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ama_conversations (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    title VARCHAR(255) DEFAULT 'New Conversation',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    message_count INTEGER DEFAULT 0,
    context_summary TEXT,
    is_archived BOOLEAN DEFAULT false,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS ama_messages (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    thinking_content TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    tokens_used INTEGER,
    model_used VARCHAR(50),
    response_time_ms INTEGER,
    sql_query TEXT,
    query_result JSONB,
    chart_type VARCHAR(50),
    chart_data JSONB,
    tracer_user_id UUID,
    tracer_report JSONB,
    chart_image_url TEXT,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS ama_query_audit (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    message_id UUID,
    user_id UUID NOT NULL,
    original_question TEXT NOT NULL,
    generated_sql TEXT NOT NULL,
    sql_validated BOOLEAN DEFAULT false,
    validation_errors TEXT[],
    execution_status VARCHAR(20),
    execution_time_ms INTEGER,
    row_count INTEGER,
    error_message TEXT,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- BYOF (Build Your Own Feature)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS byof_sessions (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    type VARCHAR(20) NOT NULL,
    title TEXT,
    status VARCHAR(20) DEFAULT 'active',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS byof_messages (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    attachments JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS byof_plans (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    affected_files TEXT[] DEFAULT '{}'::text[],
    summary_embedding vector,
    status VARCHAR(20) DEFAULT 'draft',
    pr_url TEXT,
    approved_by UUID,
    approved_at TIMESTAMPTZ,
    staging_merged_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS byof_approval_log (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    plan_id UUID NOT NULL,
    action VARCHAR(20) NOT NULL,
    performed_by UUID NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Broadcasts
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS broadcast_logs (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    admin_user_id UUID,
    admin_username TEXT NOT NULL,
    admin_ip_address TEXT,
    admin_user_agent TEXT,
    message_content TEXT NOT NULL,
    filters JSONB NOT NULL,
    template_id TEXT,
    template_name TEXT,
    template_status TEXT,
    template_rejected_reason TEXT,
    template_submitted_at TIMESTAMPTZ,
    total_recipients INTEGER NOT NULL,
    sent_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    delivered_count INTEGER DEFAULT 0,
    read_count INTEGER DEFAULT 0,
    replied_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'draft',
    created_at TIMESTAMPTZ DEFAULT now(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancelled_by TEXT,
    errors JSONB,
    error_message TEXT,
    audit_trail JSONB DEFAULT '[]',
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS broadcast_messages (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    broadcast_id UUID,
    user_id UUID,
    phone_number TEXT NOT NULL,
    message_id TEXT,
    status TEXT DEFAULT 'pending',
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    sent_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    replied_at TIMESTAMPTZ,
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- QA & Testing
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS qa_test_runs (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    run_number INTEGER NOT NULL DEFAULT nextval('qa_test_runs_run_number_seq'::regclass),
    trigger_type VARCHAR(50) NOT NULL,
    triggered_by VARCHAR(100),
    scenarios JSONB NOT NULL,
    results JSONB,
    status VARCHAR(20) DEFAULT 'running',
    error_message TEXT,
    started_at TIMESTAMPTZ DEFAULT now(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    evidence JSONB,
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS qa_analyst_proposals (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    title VARCHAR(200) NOT NULL,
    hypothesis TEXT,
    proposed_changes JSONB,
    expected_impact TEXT,
    data_points JSONB,
    status VARCHAR(30) DEFAULT 'pending',
    reviewed_by VARCHAR(100),
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT,
    implementation_pr VARCHAR(200),
    implemented_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS qa_bug_patterns (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    pattern_name VARCHAR(200) NOT NULL,
    error_signature TEXT NOT NULL,
    root_cause TEXT,
    resolution TEXT,
    affected_files TEXT[],
    severity VARCHAR(20) DEFAULT 'medium',
    is_resolved BOOLEAN DEFAULT false,
    times_seen INTEGER DEFAULT 1,
    last_seen_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Dashboard & Audit
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS dashboard_audit_log (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id UUID,
    action VARCHAR(100) NOT NULL,
    details JSONB,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    organization_id UUID,
    affected_user_id UUID,
    query_filters JSONB,
    resource_type VARCHAR(50),
    resource_id UUID,
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Feature Suggestions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS feature_suggestions (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID,
    suggested_feature TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    confidence_score NUMERIC,
    message_context TEXT,
    was_shown BOOLEAN DEFAULT true,
    was_clicked BOOLEAN DEFAULT false,
    led_to_feature_use BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- API & Operations
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS api_usage_log (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    service VARCHAR(50) NOT NULL,
    operation_type VARCHAR(50) NOT NULL,
    units_consumed NUMERIC,
    estimated_cost NUMERIC,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS failed_operations (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    user_id VARCHAR(20),
    operation VARCHAR(100),
    error_message TEXT,
    context JSONB,
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Release Management
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS release_notes (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    version VARCHAR(20) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    details TEXT,
    category VARCHAR(50) NOT NULL DEFAULT 'feature',
    environment VARCHAR(20) NOT NULL DEFAULT 'staging',
    icon VARCHAR(50) DEFAULT 'sparkles',
    is_highlighted BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    published_at TIMESTAMPTZ,
    created_by VARCHAR(100) DEFAULT 'release-notes-agent',
    PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS schema_versions (
    version VARCHAR(20) NOT NULL,
    applied_at TIMESTAMP DEFAULT now(),
    description TEXT,
    PRIMARY KEY (version)
);

-- ---------------------------------------------------------------------------
-- Website
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS website_visits (
    id UUID NOT NULL DEFAULT uuid_generate_v4(),
    session_id VARCHAR(255) NOT NULL,
    ip_hash VARCHAR(64),
    user_agent TEXT,
    referrer TEXT,
    landing_page TEXT,
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Migration & Utility
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS migration_test (
    id INTEGER NOT NULL DEFAULT nextval('migration_test_id_seq'::regclass),
    test_message TEXT,
    created_at TIMESTAMP DEFAULT now(),
    PRIMARY KEY (id)
);


-- =============================================================================
-- SECTION 3: Unique Constraints
-- =============================================================================

DO $$ BEGIN
    ALTER TABLE ab_test_variants ADD CONSTRAINT ab_test_variants_test_id_variant_name_key UNIQUE (variant_name, test_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ab_tests ADD CONSTRAINT ab_tests_test_name_key UNIQUE (test_name);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users ADD CONSTRAINT dashboard_users_email_key UNIQUE (email);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users ADD CONSTRAINT dashboard_users_invite_token_key UNIQUE (invite_token);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users ADD CONSTRAINT dashboard_users_password_reset_token_key UNIQUE (password_reset_token);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users ADD CONSTRAINT dashboard_users_username_key UNIQUE (username);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE invitations ADD CONSTRAINT invitations_token_key UNIQUE (token);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE lcpm_benchmarks ADD CONSTRAINT lcpm_benchmarks_grade_level_language_season_key UNIQUE (grade_level, season, language);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE portal_organizations ADD CONSTRAINT portal_organizations_name_key UNIQUE (name);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE teacher_facts ADD CONSTRAINT teacher_facts_user_id_fact_key UNIQUE (user_id, fact);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE feature_permissions ADD CONSTRAINT unique_role_feature UNIQUE (feature_key, role);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE access_scopes ADD CONSTRAINT unique_user_scope UNIQUE (dashboard_user_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE user_feature_first_use ADD CONSTRAINT user_feature_first_use_user_id_feature_key UNIQUE (user_id, feature);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE users ADD CONSTRAINT users_phone_number_key UNIQUE (phone_number);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE users ADD CONSTRAINT users_portal_invite_token_key UNIQUE (portal_invite_token);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE video_tasks ADD CONSTRAINT video_tasks_video_request_id_filename_key UNIQUE (video_request_id, filename);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE wcpm_percentiles ADD CONSTRAINT wcpm_percentiles_grade_level_language_season_percentile_key UNIQUE (season, language, grade_level, percentile);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE website_visits ADD CONSTRAINT website_visits_session_id_key UNIQUE (session_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- =============================================================================
-- SECTION 4: Foreign Key Constraints
-- =============================================================================

DO $$ BEGIN
    ALTER TABLE ab_test_events
        ADD CONSTRAINT ab_test_events_test_id_fkey
        FOREIGN KEY (test_id) REFERENCES ab_tests(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ab_test_events
        ADD CONSTRAINT ab_test_events_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ab_test_variants
        ADD CONSTRAINT ab_test_variants_test_id_fkey
        FOREIGN KEY (test_id) REFERENCES ab_tests(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE access_scopes
        ADD CONSTRAINT access_scopes_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE access_scopes
        ADD CONSTRAINT access_scopes_dashboard_user_id_fkey
        FOREIGN KEY (dashboard_user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ama_conversations
        ADD CONSTRAINT ama_conversations_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ama_messages
        ADD CONSTRAINT ama_messages_conversation_id_fkey
        FOREIGN KEY (conversation_id) REFERENCES ama_conversations(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ama_messages
        ADD CONSTRAINT ama_messages_tracer_user_id_fkey
        FOREIGN KEY (tracer_user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ama_query_audit
        ADD CONSTRAINT ama_query_audit_message_id_fkey
        FOREIGN KEY (message_id) REFERENCES ama_messages(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE ama_query_audit
        ADD CONSTRAINT ama_query_audit_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE attendance_records
        ADD CONSTRAINT attendance_records_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES attendance_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE attendance_records
        ADD CONSTRAINT attendance_records_student_id_fkey
        FOREIGN KEY (student_id) REFERENCES students(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE attendance_sessions
        ADD CONSTRAINT attendance_sessions_list_id_fkey
        FOREIGN KEY (list_id) REFERENCES student_lists(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE attendance_sessions
        ADD CONSTRAINT attendance_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE audio_sessions
        ADD CONSTRAINT audio_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE broadcast_logs
        ADD CONSTRAINT broadcast_logs_admin_user_id_fkey
        FOREIGN KEY (admin_user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE broadcast_messages
        ADD CONSTRAINT broadcast_messages_broadcast_id_fkey
        FOREIGN KEY (broadcast_id) REFERENCES broadcast_logs(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE broadcast_messages
        ADD CONSTRAINT broadcast_messages_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_approval_log
        ADD CONSTRAINT byof_approval_log_performed_by_fkey
        FOREIGN KEY (performed_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_approval_log
        ADD CONSTRAINT byof_approval_log_plan_id_fkey
        FOREIGN KEY (plan_id) REFERENCES byof_plans(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_messages
        ADD CONSTRAINT byof_messages_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES byof_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_plans
        ADD CONSTRAINT byof_plans_approved_by_fkey
        FOREIGN KEY (approved_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_plans
        ADD CONSTRAINT byof_plans_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES byof_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE byof_sessions
        ADD CONSTRAINT byof_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE chat_sessions
        ADD CONSTRAINT chat_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE chat_starts
        ADD CONSTRAINT chat_starts_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE coaching_jobs
        ADD CONSTRAINT coaching_jobs_coaching_session_id_fkey
        FOREIGN KEY (coaching_session_id) REFERENCES coaching_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE coaching_processing_queue
        ADD CONSTRAINT coaching_processing_queue_coaching_session_id_fkey
        FOREIGN KEY (coaching_session_id) REFERENCES coaching_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE coaching_quality_metrics
        ADD CONSTRAINT coaching_quality_metrics_coaching_session_id_fkey
        FOREIGN KEY (coaching_session_id) REFERENCES coaching_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE coaching_sessions
        ADD CONSTRAINT coaching_sessions_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES chat_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE coaching_sessions
        ADD CONSTRAINT coaching_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE conversations
        ADD CONSTRAINT conversations_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES chat_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE conversations
        ADD CONSTRAINT conversations_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_audit_log
        ADD CONSTRAINT dashboard_audit_log_organization_id_fkey
        FOREIGN KEY (organization_id) REFERENCES portal_organizations(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_audit_log
        ADD CONSTRAINT dashboard_audit_log_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users
        ADD CONSTRAINT dashboard_users_invited_by_fkey
        FOREIGN KEY (invited_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE dashboard_users
        ADD CONSTRAINT dashboard_users_organization_id_fkey
        FOREIGN KEY (organization_id) REFERENCES portal_organizations(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_check_sessions
        ADD CONSTRAINT exam_check_sessions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_grades
        ADD CONSTRAINT exam_grades_edited_by_fkey
        FOREIGN KEY (edited_by) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_grades
        ADD CONSTRAINT exam_grades_submission_id_fkey
        FOREIGN KEY (submission_id) REFERENCES exam_submissions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_submissions
        ADD CONSTRAINT exam_submissions_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES exam_check_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_submissions
        ADD CONSTRAINT exam_submissions_student_id_fkey
        FOREIGN KEY (student_id) REFERENCES students(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE exam_templates
        ADD CONSTRAINT exam_templates_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE feature_suggestions
        ADD CONSTRAINT feature_suggestions_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE grade_audit_log
        ADD CONSTRAINT grade_audit_log_grade_id_fkey
        FOREIGN KEY (grade_id) REFERENCES exam_grades(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE grade_audit_log
        ADD CONSTRAINT grade_audit_log_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE image_analysis_requests
        ADD CONSTRAINT image_analysis_requests_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE invitations
        ADD CONSTRAINT invitations_created_user_id_fkey
        FOREIGN KEY (created_user_id) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE invitations
        ADD CONSTRAINT invitations_invited_by_fkey
        FOREIGN KEY (invited_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE invitations
        ADD CONSTRAINT invitations_revoked_by_fkey
        FOREIGN KEY (revoked_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE lesson_plan_requests
        ADD CONSTRAINT lesson_plan_requests_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE lesson_plans
        ADD CONSTRAINT lesson_plans_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE portal_organizations
        ADD CONSTRAINT portal_organizations_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES dashboard_users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE reading_assessments
        ADD CONSTRAINT reading_assessments_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES chat_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE reading_assessments
        ADD CONSTRAINT reading_assessments_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE student_lists
        ADD CONSTRAINT student_lists_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE students
        ADD CONSTRAINT students_list_id_fkey
        FOREIGN KEY (list_id) REFERENCES student_lists(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE teacher_facts
        ADD CONSTRAINT teacher_facts_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE teacher_progress
        ADD CONSTRAINT teacher_progress_session_id_fkey
        FOREIGN KEY (session_id) REFERENCES audio_sessions(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE teacher_progress
        ADD CONSTRAINT teacher_progress_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE user_feature_first_use
        ADD CONSTRAINT user_feature_first_use_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE video_requests
        ADD CONSTRAINT video_requests_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE video_tasks
        ADD CONSTRAINT video_tasks_video_request_id_fkey
        FOREIGN KEY (video_request_id) REFERENCES video_requests(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- =============================================================================
-- SECTION 5: Functions
-- =============================================================================

-- Function: acquire_assessment_lock
CREATE OR REPLACE FUNCTION public.acquire_assessment_lock(p_assessment_id uuid, p_expected_status character varying)
 RETURNS TABLE(locked boolean, assessment_data jsonb, error_message text)
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_assessment RECORD;
  v_locked BOOLEAN := FALSE;
  v_data JSONB;
  v_error TEXT := NULL;
BEGIN
  -- Attempt to acquire row-level lock with SKIP LOCKED
  -- If another worker already holds the lock, this will return immediately
  SELECT * INTO v_assessment
  FROM reading_assessments
  WHERE id = p_assessment_id
    AND status = p_expected_status
  FOR UPDATE SKIP LOCKED;

  IF v_assessment.id IS NULL THEN
    -- Lock not acquired (either assessment doesn't exist, status changed, or already locked)

    -- Check if assessment exists at all
    SELECT status INTO v_assessment
    FROM reading_assessments
    WHERE id = p_assessment_id;

    IF v_assessment.status IS NULL THEN
      v_error := 'Assessment not found';
    ELSIF v_assessment.status != p_expected_status THEN
      v_error := format('Status mismatch: expected %s, found %s', p_expected_status, v_assessment.status);
    ELSE
      v_error := 'Assessment locked by another worker';
    END IF;

    locked := FALSE;
    assessment_data := NULL;
    error_message := v_error;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Lock acquired successfully
  -- Validate assessment age (reject if >30 minutes old)
  IF v_assessment.created_at < NOW() - INTERVAL '30 minutes' THEN
    v_error := format('Assessment too old: %s minutes',
                     EXTRACT(EPOCH FROM (NOW() - v_assessment.created_at)) / 60);
    locked := FALSE;
    assessment_data := NULL;
    error_message := v_error;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Convert assessment record to JSONB
  v_data := jsonb_build_object(
    'id', v_assessment.id,
    'user_id', v_assessment.user_id,
    'session_id', v_assessment.session_id,
    'student_identifier', v_assessment.student_identifier,
    'grade_level', v_assessment.grade_level,
    'language', v_assessment.language,
    'passage_text', v_assessment.passage_text,
    'passage_word_count', v_assessment.passage_word_count,
    'audio_url', v_assessment.audio_url,
    'audio_duration_seconds', v_assessment.audio_duration_seconds,
    'status', v_assessment.status,
    'created_at', v_assessment.created_at,
    'processing_started_at', v_assessment.processing_started_at
  );

  -- Return success
  locked := TRUE;
  assessment_data := v_data;
  error_message := NULL;
  RETURN NEXT;
END;
$function$
;

-- Function: acquire_broadcast_lock
CREATE OR REPLACE FUNCTION public.acquire_broadcast_lock(p_broadcast_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_advisory_lock(hashtext(p_broadcast_id::text));
  RETURN TRUE;
END;
$function$
;

-- Function: auto_title_conversation
CREATE OR REPLACE FUNCTION public.auto_title_conversation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_is_first_user_message BOOLEAN;
  v_conversation_title VARCHAR(255);
BEGIN
  -- Only process user messages
  IF NEW.role != 'user' THEN
    RETURN NEW;
  END IF;

  -- Check if this is the first user message in the conversation
  SELECT NOT EXISTS (
    SELECT 1 FROM ama_messages
    WHERE conversation_id = NEW.conversation_id
    AND role = 'user'
    AND id != NEW.id
  ) INTO v_is_first_user_message;

  IF v_is_first_user_message THEN
    -- Truncate content to create title (max 60 chars)
    v_conversation_title := CASE
      WHEN LENGTH(NEW.content) > 60 THEN LEFT(NEW.content, 57) || '...'
      ELSE NEW.content
    END;

    UPDATE ama_conversations
    SET title = v_conversation_title
    WHERE id = NEW.conversation_id;
  END IF;

  RETURN NEW;
END;
$function$
;

-- Function: backfill_chat_sessions
CREATE OR REPLACE FUNCTION public.backfill_chat_sessions(p_session_timeout_minutes integer DEFAULT 30)
 RETURNS TABLE(total_conversations bigint, sessions_created bigint, users_processed bigint)
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_user_record RECORD;
  v_conversation_record RECORD;
  v_current_session_id UUID;
  v_last_message_time TIMESTAMP;
  v_time_gap INTERVAL;
  v_sessions_created BIGINT := 0;
  v_conversations_processed BIGINT := 0;
  v_users_processed BIGINT := 0;
BEGIN
  -- Process each user
  FOR v_user_record IN
    SELECT DISTINCT user_id FROM conversations WHERE session_id IS NULL ORDER BY user_id
  LOOP
    v_users_processed := v_users_processed + 1;
    v_current_session_id := NULL;
    v_last_message_time := NULL;

    -- Process conversations for this user in chronological order
    FOR v_conversation_record IN
      SELECT id, created_at
      FROM conversations
      WHERE user_id = v_user_record.user_id AND session_id IS NULL
      ORDER BY created_at ASC
    LOOP
      -- Calculate time gap
      IF v_last_message_time IS NOT NULL THEN
        v_time_gap := v_conversation_record.created_at - v_last_message_time;
      END IF;

      -- Create new session if needed
      IF v_current_session_id IS NULL OR
         (v_time_gap IS NOT NULL AND v_time_gap > (p_session_timeout_minutes || ' minutes')::INTERVAL) THEN

        -- End previous session if exists
        IF v_current_session_id IS NOT NULL THEN
          UPDATE chat_sessions
          SET ended_at = v_last_message_time
          WHERE id = v_current_session_id;
        END IF;

        -- Create new session
        INSERT INTO chat_sessions (user_id, started_at, last_activity_at)
        VALUES (v_user_record.user_id, v_conversation_record.created_at, v_conversation_record.created_at)
        RETURNING id INTO v_current_session_id;

        v_sessions_created := v_sessions_created + 1;
      END IF;

      -- Assign conversation to current session
      UPDATE conversations
      SET session_id = v_current_session_id
      WHERE id = v_conversation_record.id;

      -- Update session's last_activity_at
      UPDATE chat_sessions
      SET last_activity_at = v_conversation_record.created_at,
          message_count = message_count + 1
      WHERE id = v_current_session_id;

      v_last_message_time := v_conversation_record.created_at;
      v_conversations_processed := v_conversations_processed + 1;
    END LOOP;

    -- Mark the last session as ended
    IF v_current_session_id IS NOT NULL THEN
      UPDATE chat_sessions
      SET ended_at = v_last_message_time
      WHERE id = v_current_session_id AND ended_at IS NULL;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_conversations_processed, v_sessions_created, v_users_processed;
END;
$function$
;

-- Function: calculate_attendance_percentage
CREATE OR REPLACE FUNCTION public.calculate_attendance_percentage(p_present_count integer, p_total_students integer)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  IF p_total_students <= 0 THEN
    RETURN 0;
  END IF;
  RETURN ROUND((p_present_count::DECIMAL / p_total_students * 100), 2);
END;
$function$
;

-- Function: calculate_retention
CREATE OR REPLACE FUNCTION public.calculate_retention(p_feature_type text DEFAULT 'overall'::text, p_start_date date DEFAULT (CURRENT_DATE - '84 days'::interval), p_end_date date DEFAULT CURRENT_DATE)
 RETURNS TABLE(cohort_week date, cohort_size bigint, day0_activation_pct numeric, week1_users bigint, week1_pct numeric, week2_users bigint, week2_pct numeric, week3_users bigint, week3_pct numeric, week4_users bigint, week4_pct numeric, week5_8_users bigint, week5_8_pct numeric, week9_12_users bigint, week9_12_pct numeric, has_week2_data boolean, has_week3_data boolean, has_week4_data boolean, has_week5_8_data boolean, has_week9_12_data boolean)
 LANGUAGE plpgsql
AS $function$
BEGIN
  RETURN QUERY
  WITH cohorts AS (
    -- Define weekly cohorts using created_at (ALL users)
    SELECT
      u.id as user_id,
      DATE_TRUNC('week', u.created_at)::DATE as cohort_week,
      u.created_at as user_start_date
    FROM users u
    WHERE u.created_at IS NOT NULL
      AND u.created_at >= p_start_date
      AND u.created_at <= p_end_date
  ),
  activity_timeline AS (
    -- Build activity timeline based on feature type
    SELECT
      user_id,
      created_at as activity_date,
      'coaching' as activity_type
    FROM coaching_sessions
    WHERE status = 'completed'
      AND (p_feature_type = 'overall' OR p_feature_type = 'coaching')

    UNION ALL

    SELECT
      user_id,
      created_at as activity_date,
      'lesson_plan' as activity_type
    FROM lesson_plans
    WHERE (p_feature_type = 'overall' OR p_feature_type = 'lesson_plans')

    UNION ALL

    SELECT
      user_id,
      created_at as activity_date,
      'reading_assessment' as activity_type
    FROM reading_assessments
    WHERE status = 'completed'
      AND (p_feature_type = 'overall' OR p_feature_type = 'reading')

    UNION ALL

    -- Include conversations for overall activity tracking
    SELECT
      user_id,
      created_at as activity_date,
      'conversation' as activity_type
    FROM conversations
    WHERE p_feature_type = 'overall'
  ),
  retention_buckets AS (
    SELECT
      c.cohort_week,
      c.user_id,

      -- Day 0 (registration day) activity
      BOOL_OR(CASE
        WHEN a.activity_date::DATE = c.user_start_date::DATE
        THEN true ELSE false
      END) as active_day0,

      -- Week 1 (days 1-7) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '1 day'
          AND a.activity_date < c.user_start_date + INTERVAL '8 days'
        THEN true ELSE false
      END) as active_week1,

      -- Week 2 (days 8-14) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '8 days'
          AND a.activity_date < c.user_start_date + INTERVAL '15 days'
        THEN true ELSE false
      END) as active_week2,

      -- Week 3 (days 15-21) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '15 days'
          AND a.activity_date < c.user_start_date + INTERVAL '22 days'
        THEN true ELSE false
      END) as active_week3,

      -- Week 4 (days 22-28) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '22 days'
          AND a.activity_date < c.user_start_date + INTERVAL '29 days'
        THEN true ELSE false
      END) as active_week4,

      -- Week 5-8 (days 29-56) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '29 days'
          AND a.activity_date < c.user_start_date + INTERVAL '57 days'
        THEN true ELSE false
      END) as active_week5_8,

      -- Week 9-12 (days 57-84) activity
      BOOL_OR(CASE
        WHEN a.activity_date >= c.user_start_date + INTERVAL '57 days'
          AND a.activity_date < c.user_start_date + INTERVAL '85 days'
        THEN true ELSE false
      END) as active_week9_12

    FROM cohorts c
    LEFT JOIN activity_timeline a ON c.user_id = a.user_id
    GROUP BY c.cohort_week, c.user_id
  )
  SELECT
    rb.cohort_week,
    COUNT(DISTINCT rb.user_id) as cohort_size,

    -- Day 0 activation percentage (feature usage on registration day)
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_day0) / COUNT(DISTINCT rb.user_id), 1) as day0_activation_pct,

    -- Week 1 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week1) as week1_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week1) / COUNT(DISTINCT rb.user_id), 1) as week1_pct,

    -- Week 2 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week2) as week2_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week2) / COUNT(DISTINCT rb.user_id), 1) as week2_pct,

    -- Week 3 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week3) as week3_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week3) / COUNT(DISTINCT rb.user_id), 1) as week3_pct,

    -- Week 4 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week4) as week4_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week4) / COUNT(DISTINCT rb.user_id), 1) as week4_pct,

    -- Week 5-8 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week5_8) as week5_8_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week5_8) / COUNT(DISTINCT rb.user_id), 1) as week5_8_pct,

    -- Week 9-12 retention
    COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week9_12) as week9_12_users,
    ROUND(100.0 * COUNT(DISTINCT rb.user_id) FILTER (WHERE rb.active_week9_12) / COUNT(DISTINCT rb.user_id), 1) as week9_12_pct,

    -- Maturity flags (is cohort old enough for this time bucket?)
    (CURRENT_DATE >= rb.cohort_week + INTERVAL '14 days') as has_week2_data,
    (CURRENT_DATE >= rb.cohort_week + INTERVAL '21 days') as has_week3_data,
    (CURRENT_DATE >= rb.cohort_week + INTERVAL '28 days') as has_week4_data,
    (CURRENT_DATE >= rb.cohort_week + INTERVAL '56 days') as has_week5_8_data,
    (CURRENT_DATE >= rb.cohort_week + INTERVAL '84 days') as has_week9_12_data

  FROM retention_buckets rb
  GROUP BY rb.cohort_week
  ORDER BY rb.cohort_week DESC;
END;
$function$
;

-- Function: calculate_wcpm
CREATE OR REPLACE FUNCTION public.calculate_wcpm(p_words_correct integer, p_time_seconds double precision)
 RETURNS double precision
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  IF p_time_seconds <= 0 THEN
    RETURN 0;
  END IF;

  RETURN ROUND((p_words_correct::FLOAT / p_time_seconds * 60)::NUMERIC, 2);
END;
$function$
;

-- Function: check_benchmark_status
CREATE OR REPLACE FUNCTION public.check_benchmark_status(p_wcpm double precision, p_grade integer, p_language character varying DEFAULT 'en'::character varying, p_is_l2 boolean DEFAULT true)
 RETURNS TABLE(benchmark_min integer, benchmark_max integer, on_track boolean, percentile_rank integer)
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_season VARCHAR(10);
  v_language VARCHAR(5);
  v_wcpm INTEGER;
  v_percentile INTEGER;
  v_min INTEGER;
  v_max INTEGER;
  v_on_track BOOLEAN;
BEGIN
  -- Determine season based on current month (approximate)
  -- Fall: Aug-Nov, Winter: Dec-Feb, Spring: Mar-Jun
  CASE EXTRACT(MONTH FROM CURRENT_DATE)
    WHEN 8, 9, 10, 11 THEN v_season := 'fall';
    WHEN 12, 1, 2 THEN v_season := 'winter';
    ELSE v_season := 'spring';
  END CASE;

  -- Adjust language for lookup (Urdu uses L2-adjusted norms)
  IF p_language = 'ur' AND p_is_l2 THEN
    v_language := 'ur';
  ELSE
    v_language := 'en';
  END IF;

  -- Round WCPM for lookup
  v_wcpm := ROUND(p_wcpm);

  -- Get benchmark range (25th and 75th percentile)
  SELECT
    p25.wcpm_threshold,
    p75.wcpm_threshold
  INTO v_min, v_max
  FROM wcpm_percentiles p25
  CROSS JOIN wcpm_percentiles p75
  WHERE p25.grade_level = p_grade
    AND p25.language = v_language
    AND p25.season = v_season
    AND p25.percentile = 25
    AND p75.grade_level = p_grade
    AND p75.language = v_language
    AND p75.season = v_season
    AND p75.percentile = 75;

  -- If no data found, use fallback benchmarks
  IF v_min IS NULL THEN
    CASE p_grade
      WHEN 1 THEN v_min := 12; v_max := 34;
      WHEN 2 THEN v_min := 51; v_max := 89;
      WHEN 3 THEN v_min := 71; v_max := 107;
      ELSE v_min := 50; v_max := 100;
    END CASE;

    -- Adjust for Urdu L2
    IF v_language = 'ur' THEN
      v_min := ROUND(v_min * 0.70);
      v_max := ROUND(v_max * 0.70);
    END IF;
  END IF;

  -- Determine on-track status (25th percentile or above)
  v_on_track := v_wcpm >= v_min;

  -- Calculate percentile using lookup table
  -- Find highest percentile where student meets/exceeds threshold
  SELECT COALESCE(MAX(percentile), 10)
  INTO v_percentile
  FROM wcpm_percentiles
  WHERE grade_level = p_grade
    AND language = v_language
    AND season = v_season
    AND wcpm_threshold <= v_wcpm;

  -- Handle edge cases
  IF v_wcpm = 0 THEN
    v_percentile := 1;
  ELSIF v_percentile < 10 THEN
    v_percentile := 10;
  END IF;

  -- Return results
  benchmark_min := v_min;
  benchmark_max := v_max;
  on_track := v_on_track;
  percentile_rank := v_percentile;

  RETURN NEXT;
END;
$function$
;

-- Function: check_lcpm_benchmark_status
CREATE OR REPLACE FUNCTION public.check_lcpm_benchmark_status(p_lcpm double precision, p_grade integer, p_language character varying)
 RETURNS TABLE(benchmark_min integer, benchmark_max integer, on_track boolean, percentile_rank integer, metric_name character varying, metric_display_name character varying)
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_benchmarks lcpm_benchmarks%ROWTYPE;
  v_percentile INTEGER;
BEGIN
  -- Get fall benchmarks (conservative, start of year)
  SELECT * INTO v_benchmarks
  FROM lcpm_benchmarks
  WHERE grade_level = p_grade
    AND language = COALESCE(p_language, 'en')
    AND season = 'fall'
  LIMIT 1;

  -- If no benchmark found, use defaults
  IF v_benchmarks IS NULL THEN
    benchmark_min := 20;
    benchmark_max := 60;
    on_track := p_lcpm >= 20;
    percentile_rank := 50;
    metric_name := 'LCPM';
    metric_display_name := 'Letters Correct Per Minute';
    RETURN NEXT;
    RETURN;
  END IF;

  -- Calculate percentile
  IF p_lcpm < v_benchmarks.percentile_5 THEN
    v_percentile := 5;
  ELSIF p_lcpm < v_benchmarks.percentile_10 THEN
    v_percentile := 10;
  ELSIF p_lcpm < v_benchmarks.percentile_25 THEN
    v_percentile := 25;
  ELSIF p_lcpm < v_benchmarks.percentile_50 THEN
    v_percentile := 50;
  ELSIF p_lcpm < v_benchmarks.percentile_75 THEN
    v_percentile := 75;
  ELSIF p_lcpm < v_benchmarks.percentile_90 THEN
    v_percentile := 90;
  ELSE
    v_percentile := 95;
  END IF;

  -- Return results
  benchmark_min := v_benchmarks.percentile_25;  -- 25th percentile as minimum target
  benchmark_max := v_benchmarks.percentile_75;  -- 75th percentile as stretch goal
  on_track := p_lcpm >= v_benchmarks.percentile_25;  -- On track if above 25th percentile
  percentile_rank := v_percentile;
  metric_name := 'LCPM';
  metric_display_name := 'Letters Correct Per Minute';

  RETURN NEXT;
END;
$function$
;

-- Function: claim_next_coaching_job
CREATE OR REPLACE FUNCTION public.claim_next_coaching_job(p_worker_id text, p_max_attempts integer DEFAULT 3)
 RETURNS TABLE(id uuid, coaching_session_id uuid, job_type text, payload jsonb, status text, attempts integer, max_attempts integer, created_at timestamp with time zone)
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_job_id UUID;
BEGIN
  -- Find and claim next available job using SELECT FOR UPDATE SKIP LOCKED
  -- This prevents race conditions in distributed worker environments
  SELECT cj.id INTO v_job_id
  FROM coaching_jobs cj
  WHERE cj.status = 'pending'
    AND cj.scheduled_for <= now()
    AND cj.attempts < p_max_attempts
  ORDER BY cj.created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  -- If no job found, return empty
  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  -- Update job status to processing
  UPDATE coaching_jobs
  SET
    status = 'processing',
    started_at = now(),
    worker_id = p_worker_id,
    attempts = coaching_jobs.attempts + 1
  WHERE coaching_jobs.id = v_job_id;

  -- Return the claimed job
  RETURN QUERY
  SELECT
    cj.id,
    cj.coaching_session_id,
    cj.job_type,
    cj.payload,
    cj.status,
    cj.attempts,
    cj.max_attempts,
    cj.created_at
  FROM coaching_jobs cj
  WHERE cj.id = v_job_id;
END;
$function$
;

-- Function: cleanup_old_coaching_jobs
CREATE OR REPLACE FUNCTION public.cleanup_old_coaching_jobs(p_days_old integer DEFAULT 30)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_deleted_count INTEGER;
BEGIN
  DELETE FROM coaching_jobs
  WHERE status IN ('completed', 'failed')
    AND completed_at < now() - (p_days_old || ' days')::interval;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  RETURN v_deleted_count;
END;
$function$
;

-- Function: complete_coaching_job
CREATE OR REPLACE FUNCTION public.complete_coaching_job(p_job_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE coaching_jobs
  SET
    status = 'completed',
    completed_at = now()
  WHERE id = p_job_id;
END;
$function$
;

-- Function: fail_coaching_job
CREATE OR REPLACE FUNCTION public.fail_coaching_job(p_job_id uuid, p_error_message text, p_error_stack text DEFAULT NULL::text, p_retry_delay_seconds integer DEFAULT 60)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_attempts INTEGER;
  v_max_attempts INTEGER;
BEGIN
  -- Get current attempt count
  SELECT attempts, max_attempts INTO v_attempts, v_max_attempts
  FROM coaching_jobs
  WHERE id = p_job_id;

  -- Check if we should retry
  IF v_attempts < v_max_attempts THEN
    -- Retry: Set back to pending with delay
    UPDATE coaching_jobs
    SET
      status = 'pending',
      error_message = p_error_message,
      error_stack = p_error_stack,
      scheduled_for = now() + (p_retry_delay_seconds || ' seconds')::interval
    WHERE id = p_job_id;
  ELSE
    -- Max attempts reached: Mark as permanently failed
    UPDATE coaching_jobs
    SET
      status = 'failed',
      completed_at = now(),
      error_message = p_error_message,
      error_stack = p_error_stack
    WHERE id = p_job_id;
  END IF;
END;
$function$
;

-- Function: get_attendance_summary
CREATE OR REPLACE FUNCTION public.get_attendance_summary(p_list_id uuid, p_start_date date, p_end_date date)
 RETURNS TABLE(total_sessions integer, avg_attendance_percentage numeric, total_present integer, total_absent integer)
 LANGUAGE plpgsql
 STABLE
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    COUNT(*)::INTEGER as total_sessions,
    ROUND(AVG(
      CASE WHEN total_students > 0
        THEN (present_count::DECIMAL / total_students * 100)
        ELSE 0
      END
    ), 2) as avg_attendance_percentage,
    SUM(present_count)::INTEGER as total_present,
    SUM(absent_count)::INTEGER as total_absent
  FROM attendance_sessions
  WHERE list_id = p_list_id
    AND session_date BETWEEN p_start_date AND p_end_date;
END;
$function$
;

-- Function: get_broadcast_counts
CREATE OR REPLACE FUNCTION public.get_broadcast_counts(p_broadcast_id uuid)
 RETURNS TABLE(delivered_count integer, read_count integer, failed_count integer, replied_count integer)
 LANGUAGE plpgsql
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    COUNT(*) FILTER (WHERE status IN ('delivered', 'read'))::INT AS delivered_count,
    COUNT(*) FILTER (WHERE status = 'read')::INT AS read_count,
    COUNT(*) FILTER (WHERE status = 'failed')::INT AS failed_count,
    COUNT(*) FILTER (WHERE replied_at IS NOT NULL)::INT AS replied_count
  FROM broadcast_messages
  WHERE broadcast_id = p_broadcast_id;
END;
$function$
;

-- Function: get_or_create_session
CREATE OR REPLACE FUNCTION public.get_or_create_session(p_user_id uuid, p_session_timeout_minutes integer DEFAULT 30)
 RETURNS uuid
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_session_id UUID;
  v_last_activity TIMESTAMP;
  v_time_since_last_activity INTERVAL;
BEGIN
  -- Get the most recent session for this user
  SELECT id, last_activity_at INTO v_session_id, v_last_activity
  FROM chat_sessions
  WHERE user_id = p_user_id
    AND ended_at IS NULL
  ORDER BY last_activity_at DESC
  LIMIT 1;

  -- Calculate time since last activity
  IF v_last_activity IS NOT NULL THEN
    v_time_since_last_activity := NOW() - v_last_activity;
  END IF;

  -- If no session exists or session timed out, create new session
  IF v_session_id IS NULL OR v_time_since_last_activity > (p_session_timeout_minutes || ' minutes')::INTERVAL THEN
    -- End the old session if it exists
    IF v_session_id IS NOT NULL THEN
      UPDATE chat_sessions
      SET ended_at = v_last_activity
      WHERE id = v_session_id;
    END IF;

    -- Create new session
    INSERT INTO chat_sessions (user_id, started_at, last_activity_at)
    VALUES (p_user_id, NOW(), NOW())
    RETURNING id INTO v_session_id;
  ELSE
    -- Update last_activity_at for existing session
    UPDATE chat_sessions
    SET last_activity_at = NOW()
    WHERE id = v_session_id;
  END IF;

  RETURN v_session_id;
END;
$function$
;

-- Function: get_portal_users
CREATE OR REPLACE FUNCTION public.get_portal_users(p_portal_user_id uuid)
 RETURNS TABLE(id uuid, phone_number text, name text, school_name text)
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Set the context
  PERFORM set_config('app.portal_user_id', p_portal_user_id::text, true);
  
  -- Query will respect RLS policy because we're not using service_role privileges here
  RETURN QUERY
  SELECT 
    u.id,
    u.phone_number::text,
    u.name::text,
    u.school_name::text
  FROM users u;
END;
$function$
;

-- Function: get_users_with_last_activity
CREATE OR REPLACE FUNCTION public.get_users_with_last_activity(p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, phone_number text, name text, registration_completed boolean, registration_state text, registration_started_at timestamp with time zone, registration_completed_at timestamp with time zone, registration_state_updated_at timestamp with time zone, created_at timestamp with time zone, last_conversation_at timestamp with time zone)
 LANGUAGE sql
 STABLE
AS $function$
  SELECT
    u.id,
    u.phone_number,
    u.name,
    u.registration_completed,
    u.registration_state,
    u.registration_started_at,
    u.registration_completed_at,
    u.registration_state_updated_at,
    u.created_at,
    MAX(c.created_at) as last_conversation_at
  FROM users u
  LEFT JOIN conversations c ON c.user_id = u.id
  GROUP BY
    u.id,
    u.phone_number,
    u.name,
    u.registration_completed,
    u.registration_state,
    u.registration_started_at,
    u.registration_completed_at,
    u.registration_state_updated_at,
    u.created_at
  ORDER BY
    -- Users with conversations sorted by most recent conversation
    -- Users without conversations sorted by account creation
    COALESCE(MAX(c.created_at), u.created_at) DESC
  LIMIT p_limit
  OFFSET p_offset;
$function$
;

-- Function: increment_broadcast_count
CREATE OR REPLACE FUNCTION public.increment_broadcast_count(p_broadcast_id uuid, p_column_name text)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Only allow specific column names for security
  IF p_column_name NOT IN ('sent_count', 'delivered_count', 'read_count', 'failed_count', 'replied_count') THEN
    RAISE EXCEPTION 'Invalid column name: %', p_column_name;
  END IF;

  EXECUTE format('UPDATE broadcast_logs SET %I = %I + 1 WHERE id = $1', p_column_name, p_column_name)
    USING p_broadcast_id;
END;
$function$
;

-- Function: increment_replied_count
CREATE OR REPLACE FUNCTION public.increment_replied_count(p_broadcast_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE broadcast_logs
  SET replied_count = replied_count + 1
  WHERE id = p_broadcast_id;
END;
$function$
;

-- Function: increment_turn_count
CREATE OR REPLACE FUNCTION public.increment_turn_count()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Only increment turn count when assistant responds (completing a turn)
  IF NEW.role = 'assistant' AND NEW.session_id IS NOT NULL THEN
    UPDATE chat_sessions
    SET turn_count = turn_count + 1
    WHERE id = NEW.session_id;
  END IF;

  RETURN NEW;
END;
$function$
;

-- Function: is_invitation_valid
CREATE OR REPLACE FUNCTION public.is_invitation_valid(p_token character varying)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_status VARCHAR;
  v_expires_at TIMESTAMPTZ;
BEGIN
  SELECT status, expires_at
  INTO v_status, v_expires_at
  FROM invitations
  WHERE token = p_token;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_status != 'pending' THEN
    RETURN FALSE;
  END IF;

  IF v_expires_at < NOW() THEN
    RETURN FALSE;
  END IF;

  RETURN TRUE;
END;
$function$
;

-- Function: log_broadcast_changes
CREATE OR REPLACE FUNCTION public.log_broadcast_changes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Only log status changes
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.audit_trail = COALESCE(OLD.audit_trail, '[]'::JSONB) ||
      jsonb_build_object(
        'timestamp', NOW(),
        'old_status', OLD.status,
        'new_status', NEW.status
      );
  END IF;
  RETURN NEW;
END;
$function$
;

-- Function: queue_coaching_job
CREATE OR REPLACE FUNCTION public.queue_coaching_job(p_session_id uuid, p_job_type text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_job_id UUID;
BEGIN
  -- Insert job
  INSERT INTO coaching_jobs (
    coaching_session_id,
    job_type,
    payload,
    status,
    created_at,
    scheduled_for
  ) VALUES (
    p_session_id,
    p_job_type,
    p_payload,
    'pending',
    now(),
    now()
  )
  RETURNING id INTO v_job_id;

  RETURN v_job_id;
END;
$function$
;

-- Function: refresh_dashboard_views
CREATE OR REPLACE FUNCTION public.refresh_dashboard_views()
 RETURNS TABLE(view_name text, refresh_status text, duration_ms integer)
 LANGUAGE plpgsql
AS $function$
DECLARE
  start_time TIMESTAMP;
  end_time TIMESTAMP;
BEGIN
  -- Refresh mv_dashboard_stats
  start_time := clock_timestamp();
  BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_dashboard_stats;
    end_time := clock_timestamp();
    RETURN QUERY SELECT 'mv_dashboard_stats'::TEXT, 'success'::TEXT,
      EXTRACT(MILLISECONDS FROM (end_time - start_time))::INTEGER;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT 'mv_dashboard_stats'::TEXT, SQLERRM::TEXT, 0;
  END;

  -- Refresh mv_users_activity
  start_time := clock_timestamp();
  BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_users_activity;
    end_time := clock_timestamp();
    RETURN QUERY SELECT 'mv_users_activity'::TEXT, 'success'::TEXT,
      EXTRACT(MILLISECONDS FROM (end_time - start_time))::INTEGER;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT 'mv_users_activity'::TEXT, SQLERRM::TEXT, 0;
  END;

  -- Refresh mv_retention_cohorts
  start_time := clock_timestamp();
  BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_retention_cohorts;
    end_time := clock_timestamp();
    RETURN QUERY SELECT 'mv_retention_cohorts'::TEXT, 'success'::TEXT,
      EXTRACT(MILLISECONDS FROM (end_time - start_time))::INTEGER;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT 'mv_retention_cohorts'::TEXT, SQLERRM::TEXT, 0;
  END;

  -- Refresh status view last
  start_time := clock_timestamp();
  BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY mv_view_refresh_status;
    end_time := clock_timestamp();
    RETURN QUERY SELECT 'mv_view_refresh_status'::TEXT, 'success'::TEXT,
      EXTRACT(MILLISECONDS FROM (end_time - start_time))::INTEGER;
  EXCEPTION WHEN OTHERS THEN
    RETURN QUERY SELECT 'mv_view_refresh_status'::TEXT, SQLERRM::TEXT, 0;
  END;
END;
$function$
;

-- Function: release_broadcast_lock
CREATE OR REPLACE FUNCTION public.release_broadcast_lock(p_broadcast_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_advisory_unlock(hashtext(p_broadcast_id::text));
END;
$function$
;

-- Function: set_portal_user_context
CREATE OR REPLACE FUNCTION public.set_portal_user_context(p_portal_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF p_portal_user_id IS NULL THEN
    -- Clear the context
    PERFORM set_config('app.portal_user_id', '', false);
  ELSE
    PERFORM set_config('app.portal_user_id', p_portal_user_id::text, false);
  END IF;
END;
$function$
;

-- Function: update_access_scopes_updated_at
CREATE OR REPLACE FUNCTION public.update_access_scopes_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;

-- Function: update_assessment_status
CREATE OR REPLACE FUNCTION public.update_assessment_status(p_assessment_id uuid, p_new_status character varying, p_error_message text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_updated BOOLEAN;
BEGIN
  UPDATE reading_assessments
  SET
    status = p_new_status,
    processing_started_at = CASE
      WHEN p_new_status = 'processing' THEN NOW()
      WHEN p_new_status IN ('completed', 'failed') THEN processing_started_at -- Preserve original
      ELSE processing_started_at
    END,
    completed_at = CASE
      WHEN p_new_status = 'completed' THEN NOW()
      ELSE completed_at
    END,
    error_message = p_error_message,
    updated_at = NOW()
  WHERE id = p_assessment_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$function$
;

-- Function: update_byof_session_timestamp
CREATE OR REPLACE FUNCTION public.update_byof_session_timestamp()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;

-- Function: update_conversation_on_message
CREATE OR REPLACE FUNCTION public.update_conversation_on_message()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE ama_conversations
  SET
    updated_at = NOW(),
    message_count = message_count + 1
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$function$
;

-- Function: update_exam_checker_updated_at
CREATE OR REPLACE FUNCTION public.update_exam_checker_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$
;

-- Function: update_qa_updated_at
CREATE OR REPLACE FUNCTION public.update_qa_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;

-- Function: update_session_message_count
CREATE OR REPLACE FUNCTION public.update_session_message_count()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Increment message count for the session
  IF NEW.session_id IS NOT NULL THEN
    UPDATE chat_sessions
    SET message_count = message_count + 1
    WHERE id = NEW.session_id;
  END IF;

  RETURN NEW;
END;
$function$
;

-- Function: update_student_count
CREATE OR REPLACE FUNCTION public.update_student_count()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    UPDATE student_lists
    SET student_count = (
      SELECT COUNT(*) FROM students
      WHERE list_id = NEW.list_id AND is_active = TRUE
    )
    WHERE id = NEW.list_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE student_lists
    SET student_count = (
      SELECT COUNT(*) FROM students
      WHERE list_id = OLD.list_id AND is_active = TRUE
    )
    WHERE id = OLD.list_id;
    RETURN OLD;
  END IF;
END;
$function$
;

-- Function: update_student_videos_search_vector
CREATE OR REPLACE FUNCTION public.update_student_videos_search_vector()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', COALESCE(NEW.grade, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.subject, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.topic, '')), 'B') ||
    setweight(to_tsvector('english', COALESCE(NEW.subtopic, '')), 'C') ||
    setweight(to_tsvector('english', COALESCE(NEW.notes, '')), 'D');
  RETURN NEW;
END;
$function$
;

-- Function: update_updated_at_column
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$
;


-- =============================================================================
-- SECTION 6: Triggers
-- =============================================================================

DROP TRIGGER IF EXISTS access_scopes_updated_at_trigger ON access_scopes;
CREATE TRIGGER access_scopes_updated_at_trigger
    BEFORE UPDATE ON access_scopes
    FOR EACH ROW
    EXECUTE FUNCTION update_access_scopes_updated_at();

DROP TRIGGER IF EXISTS broadcast_audit_trigger ON broadcast_logs;
CREATE TRIGGER broadcast_audit_trigger
    BEFORE UPDATE ON broadcast_logs
    FOR EACH ROW
    EXECUTE FUNCTION log_broadcast_changes();

DROP TRIGGER IF EXISTS exam_sessions_updated_at ON exam_check_sessions;
CREATE TRIGGER exam_sessions_updated_at
    BEFORE UPDATE ON exam_check_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_exam_checker_updated_at();

DROP TRIGGER IF EXISTS exam_submissions_updated_at ON exam_submissions;
CREATE TRIGGER exam_submissions_updated_at
    BEFORE UPDATE ON exam_submissions
    FOR EACH ROW
    EXECUTE FUNCTION update_exam_checker_updated_at();

DROP TRIGGER IF EXISTS exam_templates_updated_at ON exam_templates;
CREATE TRIGGER exam_templates_updated_at
    BEFORE UPDATE ON exam_templates
    FOR EACH ROW
    EXECUTE FUNCTION update_exam_checker_updated_at();

DROP TRIGGER IF EXISTS increment_session_turn_count ON conversations;
CREATE TRIGGER increment_session_turn_count
    AFTER INSERT ON conversations
    FOR EACH ROW
    EXECUTE FUNCTION increment_turn_count();

DROP TRIGGER IF EXISTS qa_analyst_proposals_updated_at ON qa_analyst_proposals;
CREATE TRIGGER qa_analyst_proposals_updated_at
    BEFORE UPDATE ON qa_analyst_proposals
    FOR EACH ROW
    EXECUTE FUNCTION update_qa_updated_at();

DROP TRIGGER IF EXISTS qa_bug_patterns_updated_at ON qa_bug_patterns;
CREATE TRIGGER qa_bug_patterns_updated_at
    BEFORE UPDATE ON qa_bug_patterns
    FOR EACH ROW
    EXECUTE FUNCTION update_qa_updated_at();

DROP TRIGGER IF EXISTS qa_test_runs_updated_at ON qa_test_runs;
CREATE TRIGGER qa_test_runs_updated_at
    BEFORE UPDATE ON qa_test_runs
    FOR EACH ROW
    EXECUTE FUNCTION update_qa_updated_at();

DROP TRIGGER IF EXISTS trigger_auto_title_conversation ON ama_messages;
CREATE TRIGGER trigger_auto_title_conversation
    AFTER INSERT ON ama_messages
    FOR EACH ROW
    EXECUTE FUNCTION auto_title_conversation();

DROP TRIGGER IF EXISTS trigger_update_byof_session_timestamp ON byof_sessions;
CREATE TRIGGER trigger_update_byof_session_timestamp
    BEFORE UPDATE ON byof_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_byof_session_timestamp();

DROP TRIGGER IF EXISTS trigger_update_conversation_on_message ON ama_messages;
CREATE TRIGGER trigger_update_conversation_on_message
    AFTER INSERT ON ama_messages
    FOR EACH ROW
    EXECUTE FUNCTION update_conversation_on_message();

DROP TRIGGER IF EXISTS trigger_update_student_count ON students;
CREATE TRIGGER trigger_update_student_count
    AFTER INSERT ON students
    FOR EACH ROW
    EXECUTE FUNCTION update_student_count();

DROP TRIGGER IF EXISTS trigger_update_student_count ON students;
CREATE TRIGGER trigger_update_student_count
    AFTER DELETE ON students
    FOR EACH ROW
    EXECUTE FUNCTION update_student_count();

DROP TRIGGER IF EXISTS trigger_update_student_count ON students;
CREATE TRIGGER trigger_update_student_count
    AFTER UPDATE ON students
    FOR EACH ROW
    EXECUTE FUNCTION update_student_count();

DROP TRIGGER IF EXISTS trigger_update_student_videos_search_vector ON student_videos;
CREATE TRIGGER trigger_update_student_videos_search_vector
    BEFORE INSERT ON student_videos
    FOR EACH ROW
    EXECUTE FUNCTION update_student_videos_search_vector();

DROP TRIGGER IF EXISTS trigger_update_student_videos_search_vector ON student_videos;
CREATE TRIGGER trigger_update_student_videos_search_vector
    BEFORE UPDATE ON student_videos
    FOR EACH ROW
    EXECUTE FUNCTION update_student_videos_search_vector();

DROP TRIGGER IF EXISTS trigger_update_student_videos_updated_at ON student_videos;
CREATE TRIGGER trigger_update_student_videos_updated_at
    BEFORE UPDATE ON student_videos
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_chat_sessions_updated_at ON chat_sessions;
CREATE TRIGGER update_chat_sessions_updated_at
    BEFORE UPDATE ON chat_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_coaching_sessions_updated_at ON coaching_sessions;
CREATE TRIGGER update_coaching_sessions_updated_at
    BEFORE UPDATE ON coaching_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_image_requests_updated_at ON image_analysis_requests;
CREATE TRIGGER update_image_requests_updated_at
    BEFORE UPDATE ON image_analysis_requests
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_reading_assessments_updated_at ON reading_assessments;
CREATE TRIGGER update_reading_assessments_updated_at
    BEFORE UPDATE ON reading_assessments
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_session_count_on_message_insert ON conversations;
CREATE TRIGGER update_session_count_on_message_insert
    AFTER INSERT ON conversations
    FOR EACH ROW
    EXECUTE FUNCTION update_session_message_count();

DROP TRIGGER IF EXISTS update_student_lists_updated_at ON student_lists;
CREATE TRIGGER update_student_lists_updated_at
    BEFORE UPDATE ON student_lists
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_students_updated_at ON students;
CREATE TRIGGER update_students_updated_at
    BEFORE UPDATE ON students
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_teacher_facts_updated_at ON teacher_facts;
CREATE TRIGGER update_teacher_facts_updated_at
    BEFORE UPDATE ON teacher_facts
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_users_updated_at ON users;
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();


-- =============================================================================
-- SECTION 7: Indexes
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_ab_test_events_date ON ab_test_events USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_ab_test_events_test ON ab_test_events USING btree (test_id);
CREATE INDEX IF NOT EXISTS idx_ab_test_events_user ON ab_test_events USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_ab_test_variants_test ON ab_test_variants USING btree (test_id);
CREATE INDEX IF NOT EXISTS idx_ab_tests_status ON ab_tests USING btree (status);
CREATE INDEX IF NOT EXISTS idx_access_scopes_type ON access_scopes USING btree (scope_type);
CREATE INDEX IF NOT EXISTS idx_access_scopes_user ON access_scopes USING btree (dashboard_user_id);
CREATE INDEX IF NOT EXISTS idx_access_scopes_value ON access_scopes USING gin (scope_value);
CREATE UNIQUE INDEX IF NOT EXISTS unique_user_scope ON access_scopes USING btree (dashboard_user_id);
CREATE INDEX IF NOT EXISTS idx_ama_conversations_updated_at ON ama_conversations USING btree (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ama_conversations_user_archived ON ama_conversations USING btree (user_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_ama_conversations_user_id ON ama_conversations USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_ama_messages_conversation_id ON ama_messages USING btree (conversation_id);
CREATE INDEX IF NOT EXISTS idx_ama_messages_created_at ON ama_messages USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_ama_query_audit_created_at ON ama_query_audit USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ama_query_audit_status ON ama_query_audit USING btree (execution_status);
CREATE INDEX IF NOT EXISTS idx_ama_query_audit_user_id ON ama_query_audit USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_service_date ON api_usage_log USING btree (service, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_records_session ON attendance_records USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_student ON attendance_records USING btree (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_date ON attendance_sessions USING btree (session_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_list_date ON attendance_sessions USING btree (list_id, session_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_sessions_unique ON attendance_sessions USING btree (list_id, session_date, session_type);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_user ON attendance_sessions USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_attendance_sessions_user_date ON attendance_sessions USING btree (user_id, session_date DESC);
CREATE INDEX IF NOT EXISTS idx_audio_sessions_user_created ON audio_sessions USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcast_logs_admin ON broadcast_logs USING btree (admin_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcast_logs_created ON broadcast_logs USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcast_logs_status ON broadcast_logs USING btree (status);
CREATE INDEX IF NOT EXISTS idx_broadcast_messages_broadcast_id ON broadcast_messages USING btree (broadcast_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_messages_broadcast_user ON broadcast_messages USING btree (broadcast_id, user_id);
CREATE INDEX IF NOT EXISTS idx_broadcast_messages_message_id ON broadcast_messages USING btree (message_id);
CREATE INDEX IF NOT EXISTS idx_broadcast_messages_status ON broadcast_messages USING btree (status);
CREATE INDEX IF NOT EXISTS idx_broadcast_messages_user_sent ON broadcast_messages USING btree (user_id, sent_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_broadcast_messages_wamid ON broadcast_messages USING btree (message_id) WHERE (message_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_byof_approval_log_plan ON byof_approval_log USING btree (plan_id);
CREATE INDEX IF NOT EXISTS idx_byof_messages_created ON byof_messages USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_byof_messages_session ON byof_messages USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_byof_plans_pr ON byof_plans USING btree (pr_url) WHERE (pr_url IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_byof_plans_session ON byof_plans USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_byof_plans_status ON byof_plans USING btree (status);
CREATE INDEX IF NOT EXISTS idx_byof_sessions_status ON byof_sessions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_byof_sessions_user ON byof_sessions USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_active ON chat_sessions USING btree (user_id, last_activity_at DESC) WHERE (ended_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_started ON chat_sessions USING btree (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_starts_created_at ON chat_starts USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_starts_phone_number ON chat_starts USING btree (phone_number);
CREATE INDEX IF NOT EXISTS idx_chat_starts_session_id ON chat_starts USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_chat_starts_user_id ON chat_starts USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_coaching_jobs_created ON coaching_jobs USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coaching_jobs_scheduled ON coaching_jobs USING btree (scheduled_for) WHERE (status = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_coaching_jobs_session ON coaching_jobs USING btree (coaching_session_id);
CREATE INDEX IF NOT EXISTS idx_coaching_jobs_status ON coaching_jobs USING btree (status);
CREATE INDEX IF NOT EXISTS idx_queue_pending_jobs ON coaching_processing_queue USING btree (status, next_retry_at, created_at) WHERE ((status)::text = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_queue_processing ON coaching_processing_queue USING btree (status, processing_worker_id) WHERE ((status)::text = 'processing'::text);
CREATE INDEX IF NOT EXISTS idx_queue_session ON coaching_processing_queue USING btree (coaching_session_id);
CREATE INDEX IF NOT EXISTS idx_quality_metrics_created ON coaching_quality_metrics USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quality_metrics_session ON coaching_quality_metrics USING btree (coaching_session_id);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_audio_id ON coaching_sessions USING btree (audio_id);
-- bd-7beiz — matches the dedupe lookup exactly (same user, same hash, completed, newest first).
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_user_audio_hash ON coaching_sessions USING btree (user_id, audio_hash, created_at DESC) WHERE (audio_hash IS NOT NULL AND (status)::text = 'completed'::text);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_created_at ON coaching_sessions USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_gamma_url ON coaching_sessions USING btree (report_gamma_url) WHERE (report_gamma_url IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_lesson_plan_structured ON coaching_sessions USING gin (lesson_plan_structured);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_stale ON coaching_sessions USING btree (status, created_at) WHERE ((status)::text = 'conducting_conversation'::text);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_status ON coaching_sessions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_user_id ON coaching_sessions USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_user_status ON coaching_sessions USING btree (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coaching_user_created ON coaching_sessions USING btree (user_id, created_at, status);
CREATE INDEX IF NOT EXISTS idx_conversations_current_state ON conversations USING btree (current_state) WHERE (current_state IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_conversations_format_language ON conversations USING btree (input_format, input_language, output_format, output_language);
CREATE INDEX IF NOT EXISTS idx_conversations_session ON conversations USING btree (session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversations_user_created ON conversations USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_user_role_created ON conversations USING btree (user_id, role, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cta_clicks_created_at ON cta_clicks USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cta_clicks_session_id ON cta_clicks USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_affected_user ON dashboard_audit_log USING btree (affected_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON dashboard_audit_log USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_org ON dashboard_audit_log USING btree (organization_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_resource ON dashboard_audit_log USING btree (resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON dashboard_audit_log USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_byof_role ON dashboard_users USING btree (byof_role) WHERE (byof_role IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_email ON dashboard_users USING btree (email);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_invite_token ON dashboard_users USING btree (invite_token);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_org ON dashboard_users USING btree (organization_id);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_role ON dashboard_users USING btree (role);
CREATE INDEX IF NOT EXISTS idx_dashboard_users_username ON dashboard_users USING btree (username);
CREATE INDEX IF NOT EXISTS idx_exam_sessions_status ON exam_check_sessions USING btree (status) WHERE ((status)::text <> ALL ((ARRAY['completed'::character varying, 'cancelled'::character varying, 'error'::character varying])::text[]));
CREATE INDEX IF NOT EXISTS idx_exam_sessions_user ON exam_check_sessions USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_grades_submission ON exam_grades USING btree (submission_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_grades_unique ON exam_grades USING btree (submission_id, question_id);
CREATE INDEX IF NOT EXISTS idx_exam_submissions_session ON exam_submissions USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_exam_submissions_student ON exam_submissions USING btree (student_id) WHERE (student_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_exam_templates_user ON exam_templates USING btree (user_id, last_used_at DESC);
CREATE INDEX IF NOT EXISTS idx_failed_operations_created ON failed_operations USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feature_permissions_feature ON feature_permissions USING btree (feature_key);
CREATE INDEX IF NOT EXISTS idx_feature_permissions_role ON feature_permissions USING btree (role);
CREATE UNIQUE INDEX IF NOT EXISTS unique_role_feature ON feature_permissions USING btree (role, feature_key);
CREATE INDEX IF NOT EXISTS idx_feature_suggestions_date ON feature_suggestions USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_feature_suggestions_feature ON feature_suggestions USING btree (suggested_feature);
CREATE INDEX IF NOT EXISTS idx_feature_suggestions_trigger ON feature_suggestions USING btree (trigger_type);
CREATE INDEX IF NOT EXISTS idx_feature_suggestions_user ON feature_suggestions USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_grade_audit_grade ON grade_audit_log USING btree (grade_id);
CREATE INDEX IF NOT EXISTS idx_image_requests_status_started ON image_analysis_requests USING btree (status, started_at) WHERE ((status)::text = 'processing'::text);
CREATE INDEX IF NOT EXISTS idx_image_requests_user ON image_analysis_requests USING btree (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invitations_created_at ON invitations USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON invitations USING btree (email);
CREATE INDEX IF NOT EXISTS idx_invitations_expires_at ON invitations USING btree (expires_at);
CREATE INDEX IF NOT EXISTS idx_invitations_invited_by ON invitations USING btree (invited_by);
CREATE INDEX IF NOT EXISTS idx_invitations_status ON invitations USING btree (status);
CREATE INDEX IF NOT EXISTS idx_invitations_status_expires ON invitations USING btree (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_invitations_token ON invitations USING btree (token);
CREATE INDEX IF NOT EXISTS idx_lcpm_benchmarks_lookup ON lcpm_benchmarks USING btree (grade_level, language, season);
CREATE INDEX IF NOT EXISTS idx_lp_requests_status ON lesson_plan_requests USING btree (status, created_at);
CREATE INDEX IF NOT EXISTS idx_lp_requests_user ON lesson_plan_requests USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_lesson_plans_pdf_url ON lesson_plans USING btree (pdf_url) WHERE (pdf_url IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_lesson_plans_user_created ON lesson_plans USING btree (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_dashboard_stats_unique ON mv_dashboard_stats USING btree ((1));
CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_dashboard_stats_by_country_pk ON mv_dashboard_stats_by_country USING btree (country_code);
CREATE INDEX IF NOT EXISTS idx_mv_retention_cohorts_feature ON mv_retention_cohorts USING btree (feature_type);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_retention_cohorts_unique ON mv_retention_cohorts USING btree (cohort_week, feature_type);
CREATE INDEX IF NOT EXISTS idx_mv_users_activity_country ON mv_users_activity USING btree (country_code) WHERE (is_test_user = false);
CREATE INDEX IF NOT EXISTS idx_mv_users_activity_created ON mv_users_activity USING btree (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_users_activity_id ON mv_users_activity USING btree (id);
CREATE INDEX IF NOT EXISTS idx_mv_users_activity_last_activity ON mv_users_activity USING btree (last_activity DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_mv_users_activity_phone ON mv_users_activity USING btree (phone_number);
CREATE INDEX IF NOT EXISTS idx_mv_users_activity_school ON mv_users_activity USING btree (school_name_lower) WHERE ((is_test_user = false) AND (school_name_lower <> ''::text));
CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_view_refresh_status_pk ON mv_view_refresh_status USING btree (view_name);
CREATE INDEX IF NOT EXISTS idx_portal_orgs_active ON portal_organizations USING btree (is_active);
CREATE INDEX IF NOT EXISTS idx_portal_orgs_name ON portal_organizations USING btree (name);
CREATE INDEX IF NOT EXISTS idx_qa_proposals_created ON qa_analyst_proposals USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qa_proposals_status ON qa_analyst_proposals USING btree (status);
CREATE INDEX IF NOT EXISTS idx_qa_bug_patterns_resolved ON qa_bug_patterns USING btree (is_resolved);
CREATE INDEX IF NOT EXISTS idx_qa_bug_patterns_severity ON qa_bug_patterns USING btree (severity);
CREATE INDEX IF NOT EXISTS idx_qa_bug_patterns_signature ON qa_bug_patterns USING gin (to_tsvector('english'::regconfig, error_signature));
CREATE INDEX IF NOT EXISTS idx_qa_test_runs_started ON qa_test_runs USING btree (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_qa_test_runs_status ON qa_test_runs USING btree (status);
CREATE INDEX IF NOT EXISTS idx_qa_test_runs_trigger ON qa_test_runs USING btree (trigger_type);
CREATE INDEX IF NOT EXISTS idx_reading_assessments_created_at ON reading_assessments USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reading_assessments_lock_query ON reading_assessments USING btree (id, status) WHERE ((status)::text = ANY ((ARRAY['passage_generated'::character varying, 'audio_received'::character varying, 'processing'::character varying])::text[]));
CREATE INDEX IF NOT EXISTS idx_reading_assessments_status ON reading_assessments USING btree (status);
CREATE INDEX IF NOT EXISTS idx_reading_assessments_user_id ON reading_assessments USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_reading_assessments_user_status ON reading_assessments USING btree (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reading_assessments_user_student ON reading_assessments USING btree (user_id, student_identifier);
CREATE INDEX IF NOT EXISTS idx_reading_concurrent ON reading_assessments USING btree (user_id, status) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying])::text[]));
CREATE INDEX IF NOT EXISTS idx_reading_grade_lang ON reading_assessments USING btree (grade_level, language, created_at DESC) WHERE ((status)::text = 'completed'::text);
CREATE INDEX IF NOT EXISTS idx_reading_stuck_jobs ON reading_assessments USING btree (status, processing_started_at) WHERE ((status)::text = 'processing'::text);
CREATE INDEX IF NOT EXISTS idx_reading_user_created ON reading_assessments USING btree (user_id, created_at, status);
CREATE INDEX IF NOT EXISTS idx_release_notes_category ON release_notes USING btree (category);
CREATE INDEX IF NOT EXISTS idx_release_notes_env_date ON release_notes USING btree (environment, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_lists_active ON student_lists USING btree (user_id, is_active) WHERE (is_active = true);
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_lists_unique_class ON student_lists USING btree (user_id, lower((class_name)::text), academic_year) WHERE (is_active = true);
CREATE INDEX IF NOT EXISTS idx_student_lists_user ON student_lists USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_student_videos_grade ON student_videos USING btree (grade);
CREATE INDEX IF NOT EXISTS idx_student_videos_grade_subject ON student_videos USING btree (grade, subject);
CREATE INDEX IF NOT EXISTS idx_student_videos_search ON student_videos USING gin (search_vector);
CREATE INDEX IF NOT EXISTS idx_student_videos_subject ON student_videos USING btree (subject);
CREATE INDEX IF NOT EXISTS idx_student_videos_topic ON student_videos USING btree (topic);
CREATE INDEX IF NOT EXISTS idx_students_list ON students USING btree (list_id) WHERE (is_active = true);
CREATE INDEX IF NOT EXISTS idx_students_list_roll ON students USING btree (list_id, roll_number) WHERE (is_active = true);
CREATE INDEX IF NOT EXISTS idx_teacher_facts_user ON teacher_facts USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_teacher_progress_user_dimension ON teacher_progress USING btree (user_id, dimension, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_feature_first_use_lookup ON user_feature_first_use USING btree (user_id, feature);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users USING btree (created_at);
CREATE INDEX IF NOT EXISTS idx_users_is_test ON users USING btree (is_test_user) WHERE (is_test_user = true);
CREATE INDEX IF NOT EXISTS idx_users_is_test_user ON users USING btree (is_test_user) WHERE (is_test_user = true);
CREATE INDEX IF NOT EXISTS idx_users_language_locked ON users USING btree (language_locked);
CREATE INDEX IF NOT EXISTS idx_users_language_nudge ON users USING btree (language_nudge_sent, updated_at);
CREATE INDEX IF NOT EXISTS idx_users_password_reset ON users USING btree (password_reset_code, password_reset_expires_at) WHERE (password_reset_code IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users USING btree (phone_number);
CREATE INDEX IF NOT EXISTS idx_users_phone_number_prefix ON users USING btree ("left"((phone_number)::text, 4));
CREATE INDEX IF NOT EXISTS idx_users_portal_invite_token ON users USING btree (portal_invite_token) WHERE (portal_invite_token IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_users_portal_login ON users USING btree (phone_number, portal_activated) WHERE (portal_activated = true);
CREATE INDEX IF NOT EXISTS idx_users_preferred_language ON users USING btree (preferred_language);
CREATE INDEX IF NOT EXISTS idx_users_registration_completed ON users USING btree (registration_completed_at) WHERE (registration_completed_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_users_registration_state ON users USING btree (registration_state);
CREATE INDEX IF NOT EXISTS idx_users_school_name_lower ON users USING btree (lower((school_name)::text));
CREATE INDEX IF NOT EXISTS idx_users_session_id ON users USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_users_source ON users USING btree (source);
CREATE INDEX IF NOT EXISTS idx_video_requests_created_at ON video_requests USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_requests_status ON video_requests USING btree (status);
CREATE INDEX IF NOT EXISTS idx_video_requests_user_id ON video_requests USING btree (user_id);
CREATE INDEX IF NOT EXISTS idx_video_tasks_request_id ON video_tasks USING btree (video_request_id);
CREATE INDEX IF NOT EXISTS idx_video_tasks_status ON video_tasks USING btree (status);
CREATE INDEX IF NOT EXISTS idx_videos_grade_subject ON videos USING btree (grade, subject);
CREATE INDEX IF NOT EXISTS idx_wcpm_percentiles_lookup ON wcpm_percentiles USING btree (grade_level, language, season, percentile);
CREATE INDEX IF NOT EXISTS idx_website_visits_created_at ON website_visits USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_website_visits_session_id ON website_visits USING btree (session_id);


-- =============================================================================
-- SECTION 8: Reload PostgREST Schema Cache
-- =============================================================================

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- Schema creation complete.
-- =============================================================================
-- ============================================================================
-- Curriculum Lesson Plans + Region Gating (Phase 4A)
-- Self-contained curriculum-LP path: OCR'd textbooks -> pre-generated LPs
-- looked up by region/grade/chapter and served from R2. Region gating is
-- DB-driven via region_features (no hardcoded regions). The external on-demand
-- UG_LP service is intentionally NOT part of this schema.
-- ============================================================================

CREATE TABLE IF NOT EXISTS textbooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    province TEXT,
    curriculum TEXT,
    grade INTEGER CHECK (grade BETWEEN 1 AND 12),
    subject TEXT,
    filename TEXT,
    r2_key TEXT,
    total_pages INTEGER,
    pdf_page_offset INTEGER DEFAULT 0,
    ocr_status TEXT DEFAULT 'pending',
    ocr_completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    meta JSONB NOT NULL DEFAULT '{}'::jsonb,  -- V1.8.11: G6-12 corpus import provenance
    UNIQUE (province, grade, subject)
);

CREATE TABLE IF NOT EXISTS textbook_pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    textbook_id UUID NOT NULL REFERENCES textbooks(id) ON DELETE CASCADE,
    pdf_page_index INTEGER,
    textbook_page_number INTEGER,
    page_content TEXT,
    page_images JSONB DEFAULT '[]',
    learning_outcomes JSONB DEFAULT '[]',
    exercises JSONB DEFAULT '[]',
    teaching_points JSONB DEFAULT '[]',
    has_tables BOOLEAN DEFAULT false,
    has_math BOOLEAN DEFAULT false,
    has_urdu BOOLEAN DEFAULT false,
    content_length INTEGER,
    ocr_confidence DOUBLE PRECISION,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (textbook_id, pdf_page_index)
);
CREATE INDEX IF NOT EXISTS idx_textbook_pages_lookup ON textbook_pages USING btree (textbook_id, textbook_page_number) WHERE page_content IS NOT NULL;

CREATE TABLE IF NOT EXISTS textbook_toc (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    textbook_id UUID REFERENCES textbooks(id) ON DELETE CASCADE,
    chapter_number INTEGER,
    chapter_title TEXT NOT NULL,
    page_start INTEGER,
    page_end INTEGER,
    topic_keywords TEXT[] DEFAULT '{}',
    learning_outcomes TEXT[] DEFAULT '{}',
    estimated_days INTEGER DEFAULT 5,
    is_manual_override BOOLEAN DEFAULT false,
    curriculum TEXT,
    grade INTEGER,
    subject TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_textbook_toc_keywords ON textbook_toc USING gin (topic_keywords);
CREATE INDEX IF NOT EXISTS idx_textbook_toc_lookup ON textbook_toc USING btree (curriculum, grade, subject);

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: pre-generated chapter PDFs per textbook. Target: the one lesson-files table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS pre_generated_lps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    textbook_id UUID REFERENCES textbooks(id) ON DELETE SET NULL,
    chapter_title TEXT,
    chapter_number INTEGER,
    page_start INTEGER,
    page_end INTEGER,
    days INTEGER DEFAULT 5,
    gamma_url_en TEXT,
    gamma_url_ur TEXT,
    pdf_r2_key_en TEXT,
    pdf_r2_key_ur TEXT,
    subject TEXT,
    curriculum TEXT,
    grade INTEGER,
    prompt_version TEXT DEFAULT 'v1',
    is_current BOOLEAN DEFAULT true,
    generation_status TEXT DEFAULT 'pending' CHECK (generation_status IN ('pending','generating','completed','failed')),
    generated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pregen_lps_lookup ON pre_generated_lps USING btree (curriculum, grade, chapter_number) WHERE is_current = true;

-- Standardized region gating: a region's features turn on by config, not code.
CREATE TABLE IF NOT EXISTS region_features (
    region TEXT PRIMARY KEY,
    curriculum_key TEXT,
    supported_subjects TEXT[] DEFAULT '{}',
    has_textbooks BOOLEAN DEFAULT false,
    curriculum_lp_enabled BOOLEAN DEFAULT false,
    pic_lp_enabled BOOLEAN DEFAULT true,
    gamma_lp_enabled BOOLEAN DEFAULT true,
    default_framework TEXT DEFAULT 'oecd',
    supported_languages JSONB DEFAULT '["en"]',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    -- V1.8.8 region registry (bd-97daxo.2): owner (users.organization of the region's teachers), the
    -- region as schools.region spells it, dashboard order, and a retire switch. NULL organization = not a region.
    organization TEXT,
    display_name TEXT,
    sort_order INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT true,
    -- V1.9.2 (bd-97daxo.4): the Grade 1-5 books this region's teachers use, as lp_catalog.json book keys.
    -- NULL = the default ICT list (every catalog book not marked opt_in).
    book_keys TEXT[]
);

-- Key/value application settings — feature flags + A/B toggles read by the bot
-- (e.g. pic_lp_backend_ab routes the pic-to-LP backend between Kie.ai and
-- Gamma). `value` is JSONB so a toggle can store either a scalar or a split map.
CREATE TABLE IF NOT EXISTS app_settings (
    key         TEXT PRIMARY KEY,
    value       JSONB,
    description TEXT,
    created_at  TIMESTAMPTZ DEFAULT now(),
    updated_at  TIMESTAMPTZ DEFAULT now()
);

DROP TRIGGER IF EXISTS update_app_settings_updated_at ON app_settings;
CREATE TRIGGER update_app_settings_updated_at
    BEFORE UPDATE ON app_settings
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Pic-to-LP: tracks the multi-turn conversation when a teacher photographs
-- textbook page(s) and asks Rumi to generate a lesson plan from them. Mirrors
-- the coaching_sessions shape (status state machine, JSONB pages array,
-- correlation_id threading). expires_at carries the per-status TTL invariant
-- (set in pic-lp-session.service.js) so the stale-session sweeper can expire
-- abandoned non-terminal rows.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: photo-to-plan conversation state. Target: the one events table, or retire.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS pic_lp_sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status          TEXT NOT NULL CHECK (status IN (
                        'awaiting_intent',
                        'collecting_pages',
                        'awaiting_form_submit',
                        'generating',
                        'handed_off',
                        'cancelled',
                        'timed_out',
                        'failed'
                    )),
    pages           JSONB NOT NULL DEFAULT '[]'::jsonb,
    caption         TEXT,
    detected        JSONB,
    flow_token      TEXT,
    lp_request_id   UUID,
    correlation_id  TEXT,
    last_error      TEXT,
    expires_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Hot lookup: "does this user have an active pic-LP session?" — partial index
-- keeps it cheap (one active row per user max while they're mid-flow).
CREATE INDEX IF NOT EXISTS idx_pic_lp_sessions_user_active
    ON pic_lp_sessions (user_id, created_at DESC)
    WHERE status IN ('awaiting_intent','collecting_pages','awaiting_form_submit','generating');

CREATE INDEX IF NOT EXISTS idx_pic_lp_sessions_flow_token
    ON pic_lp_sessions (flow_token)
    WHERE flow_token IS NOT NULL;

-- Cheap "is this session past its TTL?" lookup for the stale-session worker.
-- Partial because terminal rows never need to be visited.
CREATE INDEX IF NOT EXISTS idx_pic_lp_sessions_expires_at_active
    ON pic_lp_sessions (expires_at)
    WHERE status IN ('awaiting_intent','collecting_pages','awaiting_form_submit','generating');

DROP TRIGGER IF EXISTS update_pic_lp_sessions_updated_at ON pic_lp_sessions;
CREATE TRIGGER update_pic_lp_sessions_updated_at
    BEFORE UPDATE ON pic_lp_sessions
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- QUIZ SUBSYSTEM
-- ============================================================================
-- Adaptive multiple-choice quizzes: a teacher sends a quiz to parents/students
-- over WhatsApp; answers are collected, scored, and a PDF report + post-quiz
-- AI chat + follow-up lesson-plan are offered. Four tables consolidated to
-- their final shape (status enums, distractor misconceptions, and report
-- columns all folded in).
--
-- NOTE: the related `students.parent_phone` column and the `lesson_plans`
-- quiz tracking columns (quiz_nudge_sent, quiz_id) are owned by those tables'
-- own definitions; the deferred-job queue (`scheduled_jobs`) and the
-- `increment_quiz_completions` RPC are out of scope for this set.

-- 1. quizzes — master quiz record per class
CREATE TABLE IF NOT EXISTS quizzes (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_plan_id           UUID REFERENCES lesson_plans(id) ON DELETE SET NULL,
    list_id                  UUID REFERENCES student_lists(id) ON DELETE SET NULL,
    quiz_source              TEXT NOT NULL DEFAULT 'lesson_plan',
    topic                    TEXT NOT NULL,
    grade                    TEXT,
    subject                  TEXT,
    source_content           TEXT,
    status                   TEXT NOT NULL DEFAULT 'generating'
                             CHECK (status = ANY (ARRAY['generating','ready','sent','report_sent','failed','cancelled'])),
    total_students_sent      INTEGER DEFAULT 0,
    total_students_completed INTEGER,
    report_scheduled_at      TIMESTAMPTZ,
    report_sent_at           TIMESTAMPTZ,
    report_pdf_url           TEXT,
    created_at               TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quizzes_teacher_id ON quizzes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_quizzes_status ON quizzes(status);

-- 2. quiz_questions — MCQ bank per quiz
CREATE TABLE IF NOT EXISTS quiz_questions (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id                   UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    question_text             TEXT NOT NULL,
    option_a                  TEXT NOT NULL,
    option_b                  TEXT NOT NULL,
    option_c                  TEXT NOT NULL,
    correct_option            TEXT NOT NULL CHECK (correct_option IN ('A', 'B', 'C')),
    explanation               TEXT,
    misconception_feedback    TEXT,
    distractor_misconceptions JSONB
                              CHECK (distractor_misconceptions IS NULL
                                     OR jsonb_typeof(distractor_misconceptions) = 'object'),
    difficulty_level          INTEGER NOT NULL DEFAULT 3 CHECK (difficulty_level BETWEEN 1 AND 5),
    sort_order                INTEGER DEFAULT 0,
    created_at                TIMESTAMPTZ DEFAULT now()
);

-- distractor_misconceptions: JSONB object {A?, B?, C?} mapping each wrong-option
-- letter to a 1-sentence label of the misconception it encodes. Only the wrong
-- options appear as keys. Generated by the quiz LLM; null on legacy rows.

CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_id ON quiz_questions(quiz_id);
CREATE INDEX IF NOT EXISTS idx_quiz_questions_difficulty ON quiz_questions(quiz_id, difficulty_level);

-- 3. quiz_sessions — one per student per quiz delivery
CREATE TABLE IF NOT EXISTS quiz_sessions (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quiz_id                  UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    student_id               UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    parent_phone             TEXT NOT NULL,
    status                   TEXT NOT NULL DEFAULT 'invited'
                             CHECK (status IN ('invited', 'active', 'completed', 'incomplete', 'expired', 'cancelled')),
    current_difficulty       INTEGER DEFAULT 3 CHECK (current_difficulty BETWEEN 1 AND 5),
    total_questions_answered INTEGER DEFAULT 0,
    correct_answers          INTEGER DEFAULT 0,
    mastery_percentage       INTEGER,
    mastery_level            TEXT CHECK (mastery_level IN ('mastered', 'developing', 'needs_practice')),
    expires_at               TIMESTAMPTZ NOT NULL,
    completed_at             TIMESTAMPTZ,
    created_at               TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quiz_sessions_quiz_id ON quiz_sessions(quiz_id);
CREATE INDEX IF NOT EXISTS idx_quiz_sessions_parent_phone ON quiz_sessions(parent_phone);
CREATE INDEX IF NOT EXISTS idx_quiz_sessions_status ON quiz_sessions(status);

-- 4. quiz_answers — individual student answers
CREATE TABLE IF NOT EXISTS quiz_answers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id            UUID NOT NULL REFERENCES quiz_sessions(id) ON DELETE CASCADE,
    question_id           UUID NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    selected_option       TEXT NOT NULL CHECK (selected_option IN ('A', 'B', 'C')),
    is_correct            BOOLEAN NOT NULL,
    difficulty_at_time    INTEGER,
    response_time_seconds INTEGER,
    created_at            TIMESTAMPTZ DEFAULT now(),
    UNIQUE(session_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_answers_session_id ON quiz_answers(session_id);

-- ---------------------------------------------------------------------------
-- Teacher Training (added 2026-07-12 — see docs/adr/0001-training-domain-model-programs.md)
--
-- Domain model: generic multi-vendor training platform. Teachers connect to
-- reusable Programs (curated bundles of Vendor content), not to Vendors
-- directly. Phase 1 has one Vendor (TALEEMABAD) and one Program (niete_standard);
-- schema supports arbitrary future Vendors and Programs without migration.
-- See NIETE-Rumi/CONTEXT.md for the canonical vocabulary.
-- ---------------------------------------------------------------------------

-- Content authorities. Rules (passing %, cooldown, cert prefix) live here per ADR-0001.
CREATE TABLE IF NOT EXISTS training_vendors (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key                  VARCHAR(32) NOT NULL UNIQUE,        -- 'TALEEMABAD', 'BEACONHOUSE', ...
    name                 VARCHAR(200) NOT NULL,
    passing_pct          INTEGER NOT NULL,
    cooldown_hours       INTEGER NOT NULL DEFAULT 24,
    has_grand_quiz       BOOLEAN NOT NULL DEFAULT TRUE,
    has_diagnostic       BOOLEAN NOT NULL DEFAULT FALSE,
    cert_code_prefix     VARCHAR(8) NOT NULL,
    unlock_logic         VARCHAR(16) NOT NULL DEFAULT 'chain',
    -- Marks a single written (CRQ/capstone) answer is worth for this vendor.
    -- NULL for vendors whose written work is not separately weighted; I-SAPS
    -- marks each CRQ out of 10 (their process document, §5.1).
    capstone_points_per_question INTEGER,
    -- I-SAPS formative quizzes carry no minimum score: the unit check is a
    -- learning tool, and the certificate composite is the only bar that
    -- gates anything (V1.5.0).
    module_quiz_ungated  BOOLEAN NOT NULL DEFAULT FALSE,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Curriculum tree
CREATE TABLE IF NOT EXISTS training_levels (
    id                   BIGSERIAL PRIMARY KEY,
    vendor_id            UUID NOT NULL REFERENCES training_vendors(id),
    source_level_id      BIGINT,                              -- id from source system (Taleemabad) for re-import matching
    name                 VARCHAR(200) NOT NULL,
    order_index          INTEGER NOT NULL,
    cpd_level            INTEGER,                             -- NULL for Aspiring Teacher; 1/2/3 for Emerging/Skilled/Teacher Leader
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (vendor_id, order_index)
);

CREATE TABLE IF NOT EXISTS training_courses (
    id                   BIGSERIAL PRIMARY KEY,
    level_id             BIGINT NOT NULL REFERENCES training_levels(id),
    source_course_id     BIGINT,
    title                VARCHAR(500) NOT NULL,
    course_type          VARCHAR(64),                         -- 'CONTENT_EXPERTISE', 'PEDAGOGICAL_PRACTICE', ...
    order_index          INTEGER NOT NULL,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_training_courses_level ON training_courses(level_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS training_modules (
    id                   BIGSERIAL PRIMARY KEY,
    course_id            BIGINT NOT NULL REFERENCES training_courses(id),
    source_module_id     BIGINT,
    title                VARCHAR(500) NOT NULL,
    content_html         TEXT,
    audio_url            TEXT,                                 -- R2 URL for WhatsApp voice-note delivery
    video_url            TEXT,                                 -- R2 URL if video module
    source_media_url     TEXT,                                 -- original Taleemabad URL, retained until re-hosted
    duration_seconds     INTEGER,
    order_index          INTEGER NOT NULL,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_training_modules_course ON training_modules(course_id) WHERE is_active;

-- Assessments
CREATE TABLE IF NOT EXISTS training_grand_quizzes (
    id                   BIGSERIAL PRIMARY KEY,
    level_id             BIGINT NOT NULL REFERENCES training_levels(id),
    source_quiz_id       BIGINT,
    quiz_type            VARCHAR(32) NOT NULL DEFAULT 'grand_quiz',   -- 'grand_quiz' | 'diagnostic'
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (level_id, quiz_type)
);

CREATE TABLE IF NOT EXISTS training_questions (
    id                   BIGSERIAL PRIMARY KEY,
    grand_quiz_id        BIGINT REFERENCES training_grand_quizzes(id),
    training_module_id   BIGINT REFERENCES training_modules(id),
    source_question_id   BIGINT,
    question_text        TEXT NOT NULL,
    question_urdu        TEXT,
    options              JSONB NOT NULL,                       -- [{key: '1', text: 'A', urdu: '...'}, ...]
    correct_option       VARCHAR(16) NOT NULL,
    bloom_level          VARCHAR(32),
    -- One image URL per option, positionally aligned with `options`, for
    -- questions whose answers ARE pictures rather than text. NULL for the
    -- ordinary text-option case.
    option_images        TEXT[],
    order_index          INTEGER NOT NULL,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK ((grand_quiz_id IS NOT NULL) OR (training_module_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_training_questions_grand_quiz ON training_questions(grand_quiz_id) WHERE grand_quiz_id IS NOT NULL AND is_active;
CREATE INDEX IF NOT EXISTS idx_training_questions_module ON training_questions(training_module_id) WHERE training_module_id IS NOT NULL AND is_active;

-- Programs: reusable access bundles (ADR-0001)
CREATE TABLE IF NOT EXISTS training_programs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key                  VARCHAR(64) NOT NULL UNIQUE,          -- 'niete_standard', 'bh_ai_v1', ...
    name                 VARCHAR(200) NOT NULL,
    description          TEXT,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS training_program_scopes (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id           UUID NOT NULL REFERENCES training_programs(id) ON DELETE CASCADE,
    vendor_id            UUID NOT NULL REFERENCES training_vendors(id),
    level_ids            BIGINT[],                             -- NULL = all levels of this vendor
    course_ids           BIGINT[],                             -- NULL = all courses at those levels
    module_ids           BIGINT[]                              -- NULL = all modules in those courses
);
CREATE INDEX IF NOT EXISTS idx_training_program_scopes_program ON training_program_scopes(program_id);

-- Teacher <-> Program assignments (Q2/Q3 explicit assignment)
CREATE TABLE IF NOT EXISTS teacher_training_assignments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL REFERENCES users(id),
    program_id           UUID NOT NULL REFERENCES training_programs(id),
    assigned_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    assigned_by          VARCHAR(64) NOT NULL,                 -- 'migration_seed' | 'admin_csv' | 'registration'
    is_active            BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_tta_user_program_active
    ON teacher_training_assignments(user_id, program_id) WHERE is_active;

-- Progress (per-module completion, INSERT-only)
CREATE TABLE IF NOT EXISTS teacher_training_progress (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL REFERENCES users(id),
    module_id            BIGINT NOT NULL REFERENCES training_modules(id),
    completed_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, module_id)
);

-- Assessment attempts (Q8: two-table design)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'training_attempt_status') THEN
        CREATE TYPE training_attempt_status AS ENUM ('in_progress', 'passed', 'failed', 'abandoned');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS training_assessment_attempts (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                   UUID NOT NULL REFERENCES users(id),
    program_id                UUID NOT NULL REFERENCES training_programs(id),
    grand_quiz_id             BIGINT NOT NULL REFERENCES training_grand_quizzes(id),
    level_id                  BIGINT NOT NULL REFERENCES training_levels(id),
    started_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_activity_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_question_index    INTEGER NOT NULL DEFAULT 0,
    total_questions           INTEGER NOT NULL,
    status                    training_attempt_status NOT NULL DEFAULT 'in_progress',
    score                     INTEGER,
    total_score               INTEGER NOT NULL,
    is_passed                 BOOLEAN,
    completed_at              TIMESTAMPTZ,
    cooldown_until            TIMESTAMPTZ                       -- set only on 'failed'
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_taa_one_active_per_quiz
    ON training_assessment_attempts(user_id, grand_quiz_id) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_taa_abandon_sweep
    ON training_assessment_attempts(last_activity_at) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_taa_user ON training_assessment_attempts(user_id);

CREATE TABLE IF NOT EXISTS training_assessment_answers (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id                UUID NOT NULL REFERENCES training_assessment_attempts(id) ON DELETE CASCADE,
    question_index            INTEGER NOT NULL,
    question_id               BIGINT NOT NULL REFERENCES training_questions(id),
    -- chosen_option/is_correct are MCQ-specific and NULLABLE. A
    -- capstone answer is free text graded 0-5, with no chosen option and no
    -- binary correctness. They were NOT NULL until 2026-08-02, which rejected
    -- every capstone answer row ever written: the first real attempt scored
    -- 2/40 because none of its eight answers persisted. Placeholders were
    -- considered and rejected — is_correct=false on a 5/5 written answer is
    -- untrue, and gradeAttempt counts is_correct for MCQ scoring.
    chosen_option             VARCHAR(32),
    is_correct                BOOLEAN,
    -- Written-answer columns (added to prod by 2026-07-21-capstone-import.sql
    -- and only folded in here on 2026-08-02 — a fresh bootstrap had no capstone
    -- storage at all until now).
    answer_text               TEXT,
    answer_score              SMALLINT,
    feedback_text             TEXT,
    answered_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (attempt_id, question_index)
);
CREATE INDEX IF NOT EXISTS idx_taans_question ON training_assessment_answers(question_id);

-- Certificates (durable — legacy platform never persisted these)
CREATE TABLE IF NOT EXISTS training_certificates (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL REFERENCES users(id),
    program_id           UUID NOT NULL REFERENCES training_programs(id),
    level_id             BIGINT NOT NULL REFERENCES training_levels(id),
    attempt_id           UUID NOT NULL REFERENCES training_assessment_attempts(id),
    certificate_code     VARCHAR(64) NOT NULL UNIQUE,           -- e.g. 'NIETE-20260712-A3F9E1'
    teacher_name_snapshot VARCHAR(200) NOT NULL,
    level_name_snapshot  VARCHAR(200) NOT NULL,
    issued_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    pdf_r2_key           VARCHAR(500),                           -- 'certs/{user_id}/{cert_code}.pdf'; null until PDF generated
    teacher_name_issued  VARCHAR(200),                           -- V1.10.20: name first issued with, kept when a corrected account name is re-rendered; NULL = never corrected
    teacher_name_corrected_at TIMESTAMPTZ,                       -- V1.10.20: when that first correction happened
    -- an earlier change — ONE certificate per level. Without this the bot minted a new
    -- certificate on every re-pass of an already-certified level (3,113 surplus
    -- rows across 830 teachers in production, worst level holding 56). See
    -- migrations/V1.1.2__one_certificate_per_user_level.sql for the backfill.
    CONSTRAINT training_certificates_user_level_uniq UNIQUE (user_id, level_id)
);
CREATE INDEX IF NOT EXISTS idx_training_certificates_user ON training_certificates(user_id);

-- Content change audit (Q5: one-shot fork + tracked edits)
CREATE TABLE IF NOT EXISTS training_content_change_events (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type          VARCHAR(64) NOT NULL,                   -- 'module' | 'question' | 'course' | 'level' | 'vendor'
    entity_id            VARCHAR(64) NOT NULL,
    origin               VARCHAR(32) NOT NULL,                   -- 'vendor_reimport' | 'niete_edit' | 'migration_seed'
    actor                VARCHAR(200),
    before_json          JSONB,
    after_json           JSONB,
    occurred_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tcce_entity ON training_content_change_events(entity_type, entity_id);

-- =============================================================================
-- Column reconcile (Phase 5) — columns the bot code writes/reads that the base
-- table definitions above predate. Idempotent (ADD COLUMN IF NOT EXISTS) so a
-- fresh install applies them right after table creation and re-runs are no-ops.
-- Types are prod-authoritative. A clone without these hits "column does not
-- exist" at runtime (pic-to-LP insert, quiz-nudge scheduler, settings flow,
-- coaching card/photo writes, reading-assessment abandon path).
-- =============================================================================

-- lesson_plans: status/quiz_id/quiz_nudge_sent (quiz-nudge scheduler) +
-- pic-to-LP delivery metadata (pic-lp-kieai.worker insert).
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'completed';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS quiz_id UUID;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS quiz_nudge_sent BOOLEAN DEFAULT FALSE;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS lp_variant TEXT;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'gamma_standard';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS delivery_time_ms INTEGER;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(8,4);
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS pic_lp_session_id UUID;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS textbook_metadata JSONB;

-- coaching_sessions: coaching-card action, classroom photos, LP linkage, error trace.
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS prioritized_action JSONB;
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS classroom_photos JSONB DEFAULT '[]';
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS linked_lesson_plan_id UUID;
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS lesson_plan_link_method VARCHAR(20);
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS error_stack TEXT;
-- Framework provenance (an earlier change / V1.0.8) — which framework key scored this
-- session AND why the selector chose it. Nullable — pre-migration rows stay
-- NULL. See V1.0.8__coaching_framework_provenance.sql for full documentation
-- of the reason values.
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS framework TEXT;
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS framework_selection_reason TEXT;

-- users: settings flow stores language + observation framework in a preferences JSONB.
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}';

-- quiz_sessions: idle-reminder cron flag.
ALTER TABLE quiz_sessions ADD COLUMN IF NOT EXISTS idle_reminder_sent BOOLEAN DEFAULT FALSE;

-- reading_assessments: abandon-path timestamp.
ALTER TABLE reading_assessments ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ;

-- quiz_answers: answer timestamp (selected/ordered by quiz-session.service).
ALTER TABLE quiz_answers ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ DEFAULT now();

-- conversations: last-touch timestamp (prod parity).
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT now();

-- chat_sessions: per-turn state-machine flags (AWAITING_VIDEO_TOPIC,
-- AWAITING_CLASSROOM_AUDIO, etc.). Read at whatsapp-bot.js / text-message and
-- voice-message handlers; cleared at end-of-flow. Column predated the consolidated
-- schema. (Was previously written via a typo'd `.from('sessions')` call to a
-- nonexistent table; the handler call sites now target chat_sessions.)
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS conversation_state JSONB;

-- byof_plans: the BYOF approval workflow (dashboard/services/byof.service.js)
-- updates plans on every state transition (.update({ status, updated_at })) and
-- orders plan lists by updated_at. The column predated the consolidated schema
-- (byof_sessions had updated_at + a trigger; byof_plans did not), so every
-- approve/reject/markStaging/markComplete/linkPR bailed on a "column does not
-- exist" error.
ALTER TABLE byof_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
DROP TRIGGER IF EXISTS byof_plans_updated_at ON byof_plans;
CREATE TRIGGER byof_plans_updated_at
    BEFORE UPDATE ON byof_plans
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- dashboard_users: byof.service.getApproversForNotification() selects
-- phone_number to WhatsApp-notify approvers; the column was never defined, so
-- the approver-notification fetch errored.
ALTER TABLE dashboard_users ADD COLUMN IF NOT EXISTS phone_number VARCHAR(20);

-- users.last_message_at: timestamp of the user's most recent INBOUND message.
-- Feeds the WhatsApp 24-hour customer-service-window check
-- (dashboard/services/whatsapp-broadcast.service.js isWithinServiceWindow) that
-- decides free-form vs template broadcast sends. No existing column carried this
-- meaning (first_message_at is the opposite end; updated_at changes on any
-- profile edit). The broadcast user-fetch SELECTed it and threw on the missing
-- column. Populated on every inbound by bot-helpers.getOrCreateUser.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ;

-- training_vendors: per-vendor QUIZ SERVING policy. How many questions an
-- attempt is asked, and in what option order, is a property of the content
-- authority — imported banks differ wildly in size and tagging — so it is
-- configuration, not code. Defaults reproduce the original behaviour exactly
-- (serve every question, in order_index order, options unshuffled), which is
-- also the fail-open fallback when the vendor row cannot be resolved.
--   * module_quiz_strategy — 'all' | 'one_per_bloom'. one_per_bloom serves one
--                            question per distinct training_questions.bloom_level
--                            on the module (floor of 2), turning a 9-question
--                            median check into a 3-question one.
--   * exam_question_cap    — max questions in a level exam, chosen at random per
--                            attempt. NULL = no cap. Imported exams run to 72.
--   * shuffle_options      — permute MCQ option order per (attempt, question),
--                            so a re-sit does not present identical lettering.
-- Display only: chosen_option stays canonical.
ALTER TABLE training_vendors ADD COLUMN IF NOT EXISTS module_quiz_strategy VARCHAR(32) NOT NULL DEFAULT 'all';
ALTER TABLE training_vendors ADD COLUMN IF NOT EXISTS exam_question_cap INTEGER;
ALTER TABLE training_vendors ADD COLUMN IF NOT EXISTS shuffle_options BOOLEAN NOT NULL DEFAULT FALSE;
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'training_vendors_module_quiz_strategy_ck'
    ) THEN
        ALTER TABLE training_vendors
            ADD CONSTRAINT training_vendors_module_quiz_strategy_ck
            CHECK (module_quiz_strategy IN ('all', 'one_per_bloom'));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'training_vendors_exam_question_cap_ck'
    ) THEN
        ALTER TABLE training_vendors
            ADD CONSTRAINT training_vendors_exam_question_cap_ck
            CHECK (exam_question_cap IS NULL OR exam_question_cap > 0);
    END IF;
END $$;

-- training_assessment_attempts: extend to support per-module (training) quizzes
-- in addition to per-level grand quizzes. Grand quizzes are blocking + 100%
-- pass + 24h cooldown; training-module quizzes are non-blocking, feedback-only,
-- no cooldown, and fire after every module that has questions.
--   * quiz_kind        — 'grand' (default), 'training_module', or 'capstone'
--   * training_module_id — populated only for kind='training_module'
--   * grand_quiz_id      — NOT NULL relaxed so training-module attempts can
--                          leave it null (the CHECK constraint below enforces
--                          exactly one discriminator is set)
ALTER TABLE training_assessment_attempts ADD COLUMN IF NOT EXISTS quiz_kind VARCHAR(32) NOT NULL DEFAULT 'grand';
ALTER TABLE training_assessment_attempts ADD COLUMN IF NOT EXISTS training_module_id BIGINT REFERENCES training_modules(id);
ALTER TABLE training_assessment_attempts ALTER COLUMN grand_quiz_id DROP NOT NULL;
ALTER TABLE training_assessment_attempts ALTER COLUMN level_id DROP NOT NULL;
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'training_assessment_attempts_kind_target_ck'
    ) THEN
        ALTER TABLE training_assessment_attempts
            ADD CONSTRAINT training_assessment_attempts_kind_target_ck
            CHECK (
                (quiz_kind = 'grand' AND grand_quiz_id IS NOT NULL AND training_module_id IS NULL)
                OR
                (quiz_kind = 'training_module' AND training_module_id IS NOT NULL)
                OR
                -- the Beacon House capstone. Its questions hang off a
                -- training_grand_quizzes row (quiz_type='capstone'), so it carries
                -- a grand_quiz_id and no module, exactly like a grand quiz.
                -- Omitting this made EVERY capstone insert fail: zero attempts
                -- existed across 17,656 rows because the feature could not write.
                (quiz_kind = 'capstone' AND grand_quiz_id IS NOT NULL AND training_module_id IS NULL)
            );
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ux_taa_one_active_per_module
    ON training_assessment_attempts(user_id, training_module_id)
    WHERE status = 'in_progress' AND quiz_kind = 'training_module';
CREATE INDEX IF NOT EXISTS idx_taa_kind ON training_assessment_attempts(quiz_kind);

-- =============================================================================
-- Function reconcile (Phase 5) — RPCs the bot invokes via supabase.rpc() that the
-- consolidated schema predated. CREATE OR REPLACE keeps it idempotent. (get_column_info
-- is intentionally omitted — it is referenced only from a test, never production code.)
-- =============================================================================

-- Quiz completion counter (quiz-session.service).
CREATE OR REPLACE FUNCTION public.increment_quiz_completions(quiz_id_param uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE quizzes
  SET total_students_sent = COALESCE(total_students_sent, 0) + 1
  WHERE id = quiz_id_param;
END;
$function$;

-- A/B bandit impression counter (bandit.service). Falls back to a manual update
-- in code if absent, but defining it keeps the increment atomic.
CREATE OR REPLACE FUNCTION public.increment_variant_impressions(p_test_id uuid, p_variant_name text)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE ab_test_variants
  SET impressions = COALESCE(impressions, 0) + 1,
      updated_at = now()
  WHERE test_id = p_test_id AND variant_name = p_variant_name;
END;
$function$;

-- Lesson-plan delivery-latency p50/p90 for the dynamic pic-to-LP wait message
-- (pic-lp-latency.service). Reads lesson_plans.delivery_time_ms/source (added in
-- the column reconcile above); returns sample_size so callers fall back to baked
-- defaults when too few samples.
CREATE OR REPLACE FUNCTION public.lp_latency_stats(p_source text, p_lookback_hours int DEFAULT 168)
 RETURNS TABLE(p50_ms int, p90_ms int, sample_size int)
 LANGUAGE plpgsql
 STABLE
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    COALESCE(PERCENTILE_DISC(0.5) WITHIN GROUP (ORDER BY delivery_time_ms), 0)::int AS p50_ms,
    COALESCE(PERCENTILE_DISC(0.9) WITHIN GROUP (ORDER BY delivery_time_ms), 0)::int AS p90_ms,
    COUNT(*)::int AS sample_size
  FROM lesson_plans
  WHERE source = p_source
    AND delivery_time_ms IS NOT NULL
    AND delivery_time_ms > 0
    AND created_at > NOW() - (p_lookback_hours || ' hours')::INTERVAL;
END;
$function$;

-- users: teacher-training identity columns imported from Taleemabad (2026-07-12).
-- users.teacher_uuid is the durable identity ported from users_teacherprofile.uuid.
ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_uuid UUID;

-- users.teacher_level: the ONE place a teacher's band (PRIMARY / MIDDLE / HIGH) lives, and the
-- teacher's OWN statement of it, chosen on the bot or portal. TRAINING SCOPING ONLY: it maps to
-- training_programs and must NEVER gate lesson plans or any other feature (a teacher picking
-- "Middle" to reach the Beacon House training must not thereby change their lesson-plan content).
-- The schools analytics lists resolve the RDF's Primary and 6-12 teachers against it.
--
-- V1.4.5 renamed this from training_bands (V1.1.8) and DROPPED users.levels and users.grade.
-- `levels` had 8,708 rows and not one reader or writer, and it disagreed with the live column for
-- 233 teachers — the role-backfill heuristic that once justified keeping it now reads teacher_level
-- instead. Read this column only through teacherLevelOf() (bot/shared/utils/teacher-level.js):
-- one column, no fallback, every band rather than the first.
ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_level VARCHAR(16)[];
-- When the teacher last CHANGED teacher_level themselves (V1.4.5 renamed it from
-- training_bands_updated_at, values kept). NULL = never self-selected, so a first choice is always
-- allowed and an imported band does not start a teacher inside the 48h change cooldown.
ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_level_updated_at TIMESTAMPTZ;
-- The old names are deliberately not declared: nothing reads or writes them, and V1.4.5's closing
-- check refuses a database that still has them. Only the NIETE sandbox database does: its dump
-- (supabase/baseline/schema.sql, 2026-10-14) has training_bands and training_bands_updated_at
-- again, added back after the rename, beside these two.
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_teacher_uuid ON users(teacher_uuid) WHERE teacher_uuid IS NOT NULL;

-- V1.1.1 — the ONE home for active conversational state, keyed on the teacher.
-- Replaces conversations.current_state (a message-log row), the never-existing
-- conversations.conversation_state, and the no-op clear on chat_sessions.
-- Mirrors the registration_state / registration_state_updated_at pair above it;
-- see migrations/V1.1.1__conversation_state.sql for the Rule-15 reasoning.
ALTER TABLE users ADD COLUMN IF NOT EXISTS conversation_state JSONB;
ALTER TABLE users ADD COLUMN IF NOT EXISTS conversation_state_expires_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_conversation_state_expiry
  ON users (conversation_state_expires_at)
  WHERE conversation_state IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Curriculum LP AST (added 2026-07-12 — see docs/migration/01-lesson-plans.md)
--
-- Pre-rendered LP corpus: JSON step arrays imported from taleemabad-core
-- (NBF + Taleemabad publishers). The Gamma-grounded LP path in
-- shared/handlers/lesson-plan-v2.handler.js consumes these rows to produce
-- teacher-facing PDFs, cached back into pdf_r2_key_{en|ur}.
-- ---------------------------------------------------------------------------

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: imported JSON step corpus. Target: the one lessons table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS curriculum_lp_ast (
  id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_lp_uuid                UUID NOT NULL,
  source_book_id                BIGINT NOT NULL,
  source_chapter_id             BIGINT NOT NULL,
  source_join_id                BIGINT NOT NULL,
  publisher                     TEXT NOT NULL CHECK (publisher IN ('NBF','Taleemabad')),
  curriculum_key                TEXT NOT NULL,
  grade                         INT NOT NULL,
  grade_label                   TEXT NOT NULL,
  subject                       TEXT NOT NULL,
  subject_label                 TEXT NOT NULL,
  chapter_number                INT NOT NULL,
  chapter_title                 TEXT NOT NULL,
  lp_index                      INT NOT NULL,
  topic                         TEXT NOT NULL,
  lp_type                       TEXT,
  lp_source                     TEXT,
  lp_category                   TEXT,
  opening_steps                 JSONB NOT NULL,
  practice_steps                JSONB NOT NULL,
  explain_steps                 JSONB NOT NULL,
  independent_practice_steps    JSONB,
  conclusion_steps              JSONB,
  classroom_setup_instructions  JSONB,
  homework_instructions         JSONB,
  videos                        TEXT[] NOT NULL DEFAULT '{}',
  lp_slo                        TEXT[] NOT NULL DEFAULT '{}',
  contains_video                BOOLEAN NOT NULL DEFAULT false,
  opening_time                  INT,
  explain_time                  INT,
  practice_time                 INT,
  independent_practice_time     INT,
  conclusion_time               INT,
  pdf_r2_key_en                 TEXT,
  pdf_r2_key_ur                 TEXT,
  rendered_at                   TIMESTAMPTZ,
  is_enabled                    BOOLEAN NOT NULL DEFAULT true,
  source_hash                   TEXT NOT NULL,
  imported_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_chapter_id, source_lp_uuid)
);

CREATE INDEX IF NOT EXISTS idx_curriculum_lp_ast_source_lp_uuid
  ON curriculum_lp_ast (source_lp_uuid);
CREATE INDEX IF NOT EXISTS idx_curriculum_lp_ast_lookup
  ON curriculum_lp_ast (curriculum_key, grade, subject, chapter_number)
  WHERE is_enabled = true;
CREATE INDEX IF NOT EXISTS idx_curriculum_lp_ast_topic_fts
  ON curriculum_lp_ast USING GIN (to_tsvector('english', topic));
CREATE INDEX IF NOT EXISTS idx_curriculum_lp_ast_publisher
  ON curriculum_lp_ast (publisher, is_enabled);

-- ─── lp_feedback (migration 017) ─────────────────────────────────────────
-- Post-delivery "Was this useful?" survey. One row per (user, lesson_plan)
-- button tap. reason_text is UPDATEd when the teacher replies to the follow-up
-- "Tell us why?" prompt within the 10-min Redis window.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: 'Was this useful?' answers. Target: the one events table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS lp_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  lesson_plan_id UUID REFERENCES lesson_plans(id) ON DELETE SET NULL,
  useful BOOLEAN NOT NULL,
  reason_text TEXT,
  reason_received_at TIMESTAMPTZ,
  reason_language TEXT,
  reason_polarity TEXT NOT NULL DEFAULT 'unknown'
    CHECK (reason_polarity IN ('liked', 'disliked', 'unknown')),
  lp_variant TEXT,
  grade INTEGER,
  subject TEXT,
  chapter_number INTEGER,
  segment_number INTEGER,
  topic TEXT,
  trigger_mode TEXT CHECK (trigger_mode IN ('after_voice_note', 'after_pdf_only', 'in_app')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lp_feedback_user_time
  ON lp_feedback (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lp_feedback_has_reason
  ON lp_feedback (created_at DESC)
  WHERE reason_text IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lp_feedback_useful_time
  ON lp_feedback (useful, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lp_feedback_polarity_time
  ON lp_feedback (reason_polarity, created_at DESC)
  WHERE reason_text IS NOT NULL;
COMMENT ON COLUMN lp_feedback.trigger_mode IS
  '[Internal] where the survey was asked: after_voice_note / after_pdf_only (WhatsApp) or in_app (the teacher app)';

-- Replica check (migration V1.10.4): true on a read replica (in recovery), false on the primary. A scheduled job that
-- must only read a replica calls it first and refuses to run on false. Reads nothing; service_role only.
CREATE OR REPLACE FUNCTION public.db_is_replica() RETURNS boolean
  LANGUAGE sql STABLE SECURITY INVOKER
  AS $$ SELECT pg_is_in_recovery() $$;
COMMENT ON FUNCTION public.db_is_replica() IS
  'true on a read replica (in recovery), false on the primary. Called first by jobs that must only read a replica.';
REVOKE ALL ON FUNCTION public.db_is_replica() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.db_is_replica() TO service_role;

-- Teacher activity reads (migration V1.10.5): the twice-a-day job behind Home's "Last 30 days", My journey and the
-- team view runs these on the read replica (docs/teacher-activity-store.md). Read only; service_role only.
CREATE OR REPLACE FUNCTION public.teacher_activity_teachers() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY INVOKER SET statement_timeout = '20s'
  AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'name', u.name, 'school', coalesce(s.name, u.school_name),
           'region', u.region, 'school_region', s.region, 'source', u.source,
           'level', to_jsonb(u.teacher_level), 'grades', u.grades_taught) ORDER BY u.id), '[]'::jsonb)
    FROM users u
    LEFT JOIN schools s ON s.id = u.school_id
   WHERE u.role = 'teacher' AND u.deleted_at IS NULL
     AND (u.last_message_at >= now() - interval '60 days'
       OR u.portal_last_login >= now() - interval '60 days'
       OR EXISTS (SELECT 1 FROM niete_lp_opens o WHERE o.user_id = u.id AND o.opened_at >= now() - interval '60 days'))
$$;
COMMENT ON FUNCTION public.teacher_activity_teachers() IS
  'The active teachers the twice-a-day activity job counts (docs/teacher-activity-store.md). Read only; service_role.';
REVOKE ALL ON FUNCTION public.teacher_activity_teachers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_activity_teachers() TO service_role;

CREATE OR REPLACE FUNCTION public.teacher_activity_batch(p_user_ids uuid[])
  RETURNS TABLE (user_id uuid, tiles jsonb, journey jsonb, reports jsonb, latest jsonb)
  LANGUAGE sql STABLE SECURITY INVOKER SET statement_timeout = '20s'
  AS $$
  WITH w AS (
    SELECT ((today - 29)::timestamp AT TIME ZONE 'Asia/Karachi') AS now_from,
           ((today - 59)::timestamp AT TIME ZONE 'Asia/Karachi') AS prev_from,
           ((today - 89)::timestamp AT TIME ZONE 'Asia/Karachi') AS trend_from
      FROM (SELECT (now() AT TIME ZONE 'Asia/Karachi')::date AS today) d
  ),
  t AS (SELECT DISTINCT unnest(p_user_ids) AS uid)
  SELECT t.uid,
         jsonb_build_object(
           'plans_opened', jsonb_build_object('now', plans.now_n, 'prev', plans.prev_n),
           'taught', jsonb_build_object('now', taught.now_n, 'prev', taught.prev_n),
           'coached', jsonb_build_object('now', listed.now_n, 'prev', listed.prev_n),
           'quizzes', jsonb_build_object('now', quizzes.now_n, 'prev', quizzes.prev_n),
           'exams', jsonb_build_object('now', exams.now_n, 'prev', exams.prev_n)),
         coalesce(steps.list, '[]'::jsonb),
         coalesce(reps.list, '[]'::jsonb),
         last_report.obj
    FROM t CROSS JOIN w
    -- the lesson plans she used: opened in the app, or received on WhatsApp (lp-history's union), one per plan
    LEFT JOIN LATERAL (
      WITH uses AS (
        SELECT o.plan_kind AS kind, o.plan_ref AS ref, o.opened_at AS at, 'portal' AS via
          FROM niete_lp_opens o WHERE o.user_id = t.uid AND o.opened_at >= w.prev_from
        UNION ALL
        SELECT 'k5', d.lesson_id, d.created_at, 'whatsapp'
          FROM niete_lp_downloads d WHERE d.user_id = t.uid AND d.status = 'sent' AND d.created_at >= w.prev_from
        UNION ALL
        SELECT 'g612', g.segment_id, g.delivered_at, 'whatsapp'
          FROM niete_lp612_deliveries g WHERE g.user_id = t.uid AND g.surface <> 'portal' AND g.delivered_at >= w.prev_from
      )
      SELECT (SELECT count(DISTINCT kind || ':' || ref) FROM uses WHERE at >= w.now_from) AS now_n,
             (SELECT count(DISTINCT kind || ':' || ref) FROM uses WHERE at < w.now_from) AS prev_n,
             (SELECT jsonb_agg(jsonb_build_object('kind', 'plan_opened', 'at', p.at, 'ref_id', p.ref,
                       'meta', jsonb_build_object('plan_kind', p.kind, 'via', p.via)))
                FROM (SELECT DISTINCT ON (kind, ref) kind, ref, at, via FROM uses ORDER BY kind, ref, at DESC) p) AS steps
    ) plans ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE f.created_at >= w.now_from) AS now_n,
             count(*) FILTER (WHERE f.created_at < w.now_from) AS prev_n,
             jsonb_agg(jsonb_build_object('kind', 'taught', 'at', f.created_at, 'ref_id', f.id,
               'meta', jsonb_strip_nulls(jsonb_build_object(
                 'plan_kind', CASE WHEN f.lp612_segment_id IS NOT NULL THEN 'g612' WHEN lp.id IS NOT NULL THEN 'k5' END,
                 'plan_ref', coalesce(f.lp612_segment_id, lp.content -> 'v8' ->> 'lesson_id'),
                 'grade', f.grade, 'subject', f.subject, 'topic', left(f.topic, 120))))) AS steps
        FROM lp_feedback f
        LEFT JOIN lesson_plans lp ON lp.id = f.lesson_plan_id
       WHERE f.user_id = t.uid AND f.used_in_class = 'taught' AND f.created_at >= w.prev_from
    ) taught ON true
    -- her own Digital Coach observations (countsFor's rule, by completed_at); each gives a step, its report a step
    -- (when scored) and its tip a step (when it has one)
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE c.completed_at >= w.now_from) AS now_n,
             count(*) FILTER (WHERE c.completed_at < w.now_from) AS prev_n,
             coalesce(jsonb_agg(jsonb_build_object('kind', 'coached', 'at', c.completed_at, 'ref_id', c.id,
               'meta', jsonb_strip_nulls(jsonb_build_object('topic', left(c.analysis_data ->> 'topic', 120),
                 'subject', c.analysis_data ->> 'subject')))), '[]'::jsonb)
             || coalesce(jsonb_agg(jsonb_build_object('kind', 'report',
               'at', coalesce(c.report_generated_at, c.analysis_completed_at, c.completed_at), 'ref_id', c.id,
               'meta', jsonb_strip_nulls(jsonb_build_object('topic', left(c.analysis_data ->> 'topic', 120),
                 'pct', c.analysis_data -> 'scores' -> 'overall_percentage', 'opened_at', c.coach_report_opened_at))))
               FILTER (WHERE jsonb_typeof(c.analysis_data -> 'scores' -> 'overall_percentage') = 'number'), '[]'::jsonb)
             || coalesce(jsonb_agg(jsonb_build_object('kind', 'tip',
               'at', coalesce(c.report_generated_at, c.analysis_completed_at, c.completed_at), 'ref_id', c.id,
               'meta', jsonb_build_object('text', left(coalesce(c.prioritized_action -> 'thing_to_try' ->> 'text',
                 c.prioritized_action ->> 'action'), 200))))
               FILTER (WHERE coalesce(c.prioritized_action -> 'thing_to_try' ->> 'text', c.prioritized_action ->> 'action', '') <> ''),
               '[]'::jsonb) AS steps
        FROM coaching_sessions c
       WHERE c.user_id = t.uid AND c.status = 'completed' AND c.observation_type IS NULL AND c.completed_at >= w.prev_from
    ) coached ON true
    -- the Coached tile counts what the list it opens shows ("All DC observations", teacher-coaching.service
    -- HISTORY_SQL): every lesson she sent that was not stopped, by created_at (bd-96f69c.11). Steps above keep the
    -- completed rule.
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE c.created_at >= w.now_from) AS now_n,
             count(*) FILTER (WHERE c.created_at < w.now_from) AS prev_n
        FROM coaching_sessions c
       WHERE c.user_id = t.uid AND c.observation_type IS NULL AND c.created_at >= w.prev_from
         AND (c.status NOT IN ('failed', 'cancelled', 'abandoned') OR (c.status = 'cancelled' AND c.failed_step = 'not_a_class_no_answer'))
         AND c.status NOT IN ('initiated', 'pending')
    ) listed ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE q.created_at >= w.now_from) AS now_n,
             count(*) FILTER (WHERE q.created_at < w.now_from) AS prev_n,
             jsonb_agg(jsonb_build_object('kind', 'quiz', 'at', q.created_at, 'ref_id', q.id,
               'meta', jsonb_strip_nulls(jsonb_build_object('topic', left(q.topic, 120), 'grade', q.grade,
                 'subject', q.subject, 'played', q.total_students_completed)))) AS steps
        FROM quizzes q
       WHERE q.teacher_id = t.uid AND q.status IN ('sent', 'report_sent') AND q.created_at >= w.prev_from
    ) quizzes ON true
    -- her papers (the Assessment Generator): one per request that reached a ready root paper, never an edit
    -- (progress.service's rule), dated by the paper
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE e.created_at >= w.now_from) AS now_n,
             count(*) FILTER (WHERE e.created_at < w.now_from) AS prev_n,
             jsonb_agg(jsonb_build_object('kind', 'exam', 'at', e.created_at, 'ref_id', e.id,
               'meta', jsonb_strip_nulls(jsonb_build_object('grade', e.grade_code, 'subject', e.subject_code,
                 'chapter', e.chapter_number)))) AS steps
        FROM (SELECT DISTINCT ON (r.id) p.id, p.created_at, r.grade_code, r.subject_code, r.chapter_number
                FROM assessment_requests r
                JOIN assessment_papers p ON p.request_id = r.id
               WHERE r.user_id = t.uid AND p.status = 'ready' AND p.edited_from IS NULL AND p.created_at >= w.prev_from
               ORDER BY r.id, p.created_at DESC) e
    ) exams ON true
    -- every step in one list, newest first, capped at 200
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(x.step ORDER BY x.at DESC) AS list
        FROM (SELECT s.step, s.at
                FROM (SELECT a.step, (a.step ->> 'at')::timestamptz AS at
                        FROM jsonb_array_elements(coalesce(plans.steps, '[]'::jsonb) || coalesce(taught.steps, '[]'::jsonb)
                               || coached.steps || coalesce(quizzes.steps, '[]'::jsonb)
                               || coalesce(exams.steps, '[]'::jsonb)) a(step)) s
               ORDER BY s.at DESC LIMIT 200) x
    ) steps ON true
    -- her own scored reports in 90 days, newest first: each applicable indicator's 0-2 score (the trend's input)
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(r.obj ORDER BY r.at DESC) AS list
        FROM (SELECT c.completed_at AS at, jsonb_build_object('session_id', c.id, 'at', c.completed_at,
                       'framework', coalesce(c.analysis_data ->> 'framework', c.framework),
                       'indicators', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.value ->> 'id',
                                        'name', i.value ->> 'name', 'score', i.value -> 'score')), '[]'::jsonb)
                                        FROM jsonb_each(c.analysis_data -> 'domains') d,
                                             jsonb_array_elements(CASE WHEN jsonb_typeof(d.value -> 'indicators') = 'array'
                                               THEN d.value -> 'indicators' ELSE '[]'::jsonb END) i
                                       WHERE jsonb_typeof(i.value -> 'score') = 'number'
                                         AND coalesce(i.value ->> 'applicable', 'true') <> 'false')) AS obj
                FROM coaching_sessions c
               WHERE c.user_id = t.uid AND c.status = 'completed' AND c.observation_type IS NULL
                 AND c.completed_at >= w.trend_from AND jsonb_typeof(c.analysis_data -> 'domains') = 'object'
               ORDER BY c.completed_at DESC LIMIT 6) r
    ) reps ON true
    -- her latest own report (any score shape): the "Try next class" tip's source
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object('session_id', c.id, 'at', c.completed_at,
               'tip', left(coalesce(c.prioritized_action -> 'thing_to_try' ->> 'text', c.prioritized_action ->> 'action'), 600)) AS obj
        FROM coaching_sessions c
       WHERE c.user_id = t.uid AND c.status = 'completed' AND c.observation_type IS NULL AND c.completed_at >= w.trend_from
       ORDER BY c.completed_at DESC LIMIT 1
    ) last_report ON true
$$;
COMMENT ON FUNCTION public.teacher_activity_batch(uuid[]) IS
  'One row per teacher: Home tiles, journey steps, report indicator scores and the latest tip source, for the twice-a-day activity job (docs/teacher-activity-store.md). Read only; service_role.';
REVOKE ALL ON FUNCTION public.teacher_activity_batch(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_activity_batch(uuid[]) TO service_role;

-- =============================================================================
-- EXAM GENERATOR (design: docs/migration/05-exam-generator.md)
-- Teacher generates a printable Word-doc exam paper via WhatsApp Flow. Question
-- pool imported from taleemabad-core question_bank_question (D5 filter:
-- ONPROD only). Composition is bank-selection + Bloom/Skills blueprint (D9,
-- from taleemabad-core question_bank_assessment). No LLM. v1 delivers paper
-- only — no answer key (D12; snapshots retained for a v2 answer-key render).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- exam_question_groups — passage text + shared metadata for grouped questions
-- (comprehension passages, match-the-columns, choice blocks). Referenced from
-- exam_question_bank.group_ref. Small table (~hundreds of rows) so kept
-- separately rather than denormalising title/media onto every question row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_question_groups (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  taleemabad_uuid   UUID UNIQUE NOT NULL,
  title_text        TEXT,                            -- passage text, section instruction, etc.
  media             JSONB NOT NULL DEFAULT '[]'::jsonb,
  group_type        TEXT NOT NULL,                   -- 'comprehension' | 'match-the-columns' | 'choice' | 'words-meanings' | ...
  imported_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- exam_question_bank — imported vetted question pool
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_question_bank (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  taleemabad_uuid     UUID UNIQUE NOT NULL,          -- lineage anchor for idempotent re-import
  grade               TEXT NOT NULL,
  subject             TEXT NOT NULL,
  language            TEXT NOT NULL,                 -- 'en' | 'ur'
  chapter_index       INTEGER NOT NULL,
  chapter_title       TEXT NOT NULL,
  question_statement  TEXT NOT NULL,
  question_media      JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ url, type }]
  question_format     TEXT NOT NULL,                 -- 'statement' | 'image' | 'statement-image'
  type                TEXT NOT NULL,                 -- taleemabad's granular type (MCQs, FTB, ...)
  sub_type            TEXT,
  score               REAL NOT NULL CHECK (score >= 0),  -- 0.5, 0.25 exist for sub-questions in groups
  marking_scheme      TEXT,
  category            TEXT NOT NULL CHECK (category IN ('SEEN', 'UNSEEN')),
  answer_options      JSONB NOT NULL DEFAULT '[]'::jsonb, -- MCQ: [{ statement, is_correct, ... }]
  correct_answer      TEXT,                          -- freeform correct answer / model answer
  bloom_tags          TEXT[] NOT NULL DEFAULT '{}',  -- ['REMEMBER','UNDERSTAND','APPLY']
  ncp_slo_ref         TEXT,                          -- flattened NCPSLO
  book_chapter_slo    JSONB,                         -- keep as-is from source (LP SLO metadata)
  group_ref           UUID REFERENCES exam_question_groups(id),  -- passage / group metadata
  group_type          TEXT,                          -- denormalised copy for query convenience
  index_in_chapter    INTEGER NOT NULL DEFAULT 1,
  imported_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exam_bank_grade_subject_lang_chapter
  ON exam_question_bank (grade, subject, language, chapter_index);
CREATE INDEX IF NOT EXISTS idx_exam_bank_bloom_tags
  ON exam_question_bank USING GIN (bloom_tags);
CREATE INDEX IF NOT EXISTS idx_exam_bank_group_ref
  ON exam_question_bank (group_ref)
  WHERE group_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_exam_bank_category
  ON exam_question_bank (grade, subject, language, chapter_index, category);

-- ---------------------------------------------------------------------------
-- exams — a teacher-generated exam instance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by_user_id  UUID NOT NULL REFERENCES users(id),
  type                TEXT NOT NULL CHECK (type IN ('WEEKLY', 'TERM')),
  grade               TEXT NOT NULL,
  subject             TEXT NOT NULL,
  language            TEXT NOT NULL,
  chapters            INTEGER[] NOT NULL,            -- chapter_index values, e.g. {1,2}
  total_questions     INTEGER NOT NULL,
  total_marks         INTEGER NOT NULL,              -- SUM(picked.score) at compose time
  duration_minutes    INTEGER NOT NULL,              -- from blueprint
  status              TEXT NOT NULL DEFAULT 'composing'
                        CHECK (status IN ('composing', 'ready', 'failed')),
  paper_docx_url      TEXT,                          -- R2 URL of the rendered .docx
  error_reason        TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ready_at            TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_exams_user_time
  ON exams (created_by_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exams_status_time
  ON exams (status, created_at DESC)
  WHERE status <> 'ready';

-- ---------------------------------------------------------------------------
-- exam_questions — snapshot of picked questions (immune to future bank edits)
-- correct_answer_snapshot + marking_scheme_snapshot retained for v2 answer key.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_questions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id                  UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  order_index              INTEGER NOT NULL,
  source_bank_id           UUID NOT NULL REFERENCES exam_question_bank(id),
  section                  TEXT NOT NULL CHECK (section IN ('objective', 'subjective')),
  question_format          TEXT NOT NULL,
  statement_snapshot       TEXT NOT NULL,
  options_snapshot         JSONB NOT NULL DEFAULT '[]'::jsonb,
  correct_answer_snapshot  TEXT,
  marking_scheme_snapshot  TEXT,
  media_snapshot           JSONB NOT NULL DEFAULT '[]'::jsonb,
  score                    REAL NOT NULL,
  bloom_tags               TEXT[] NOT NULL DEFAULT '{}',
  group_ref                UUID,
  UNIQUE (exam_id, order_index)
);
CREATE INDEX IF NOT EXISTS idx_exam_questions_exam
  ON exam_questions (exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_questions_source_bank
  ON exam_questions (source_bank_id);

-- ---------------------------------------------------------------------------
-- Distinct-values views for the exam-generator Flow dropdowns.
-- Supabase's PostgREST hard-caps every response at 1000 rows regardless of
-- `.limit()` / `Range:` header, so a naive client-side DISTINCT dedup on
-- the raw bank returned only whichever grade dominated the first 1000
-- rows (Grade Five here). These views pre-compute the distinct sets so
-- the endpoint gets the full list every time.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_exam_bank_grades AS
  SELECT DISTINCT grade FROM exam_question_bank ORDER BY grade;

CREATE OR REPLACE VIEW v_exam_bank_subjects AS
  SELECT DISTINCT subject FROM exam_question_bank ORDER BY subject;

CREATE OR REPLACE VIEW v_exam_bank_chapters AS
  SELECT DISTINCT grade, subject, language, chapter_index, chapter_title
  FROM exam_question_bank
  ORDER BY grade, subject, language, chapter_index;

-- ---------------------------------------------------------------------------
-- Human Coach Platform (HCP) — visit schedules, coaching actions, feedback
-- deliveries. Backs /api/portal/hcp/* endpoints. See migration V1.0.6.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hcp_visit_schedules (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    coach_id             UUID NOT NULL REFERENCES dashboard_users(id),
    teacher_id           UUID NOT NULL REFERENCES users(id),
    scheduled_at         TIMESTAMPTZ NOT NULL,
    observation_tool     VARCHAR(32) NOT NULL,
    notes                TEXT,
    status               VARCHAR(32) NOT NULL DEFAULT 'upcoming',
    confirmed_at         TIMESTAMPTZ,
    teacher_wa_msg_id    VARCHAR(255),
    principal_wa_msg_id  VARCHAR(255),
    rm_wa_msg_id         VARCHAR(255),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hcp_visit_schedules_teacher ON hcp_visit_schedules(teacher_id);
CREATE INDEX IF NOT EXISTS idx_hcp_visit_schedules_coach   ON hcp_visit_schedules(coach_id);
CREATE INDEX IF NOT EXISTS idx_hcp_visit_schedules_status_time
    ON hcp_visit_schedules(status, scheduled_at);

CREATE TABLE IF NOT EXISTS hcp_coaching_actions (
    id                   BIGSERIAL PRIMARY KEY,
    indicator_code       VARCHAR(32) NOT NULL,
    action_text          TEXT NOT NULL,
    priority_order       INTEGER NOT NULL DEFAULT 0,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (indicator_code, priority_order)
);
CREATE INDEX IF NOT EXISTS idx_hcp_coaching_actions_indicator
    ON hcp_coaching_actions(indicator_code);

CREATE TABLE IF NOT EXISTS hcp_feedback_deliveries (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    coaching_session_id  UUID REFERENCES coaching_sessions(id),
    teacher_id           UUID NOT NULL REFERENCES users(id),
    coach_id             UUID REFERENCES dashboard_users(id),
    language             VARCHAR(16) NOT NULL DEFAULT 'english',
    feedback_json        JSONB NOT NULL,
    feedback_audio_url   TEXT,
    wa_text_msg_id       VARCHAR(255),
    wa_audio_msg_id      VARCHAR(255),
    version              INTEGER NOT NULL DEFAULT 1,
    prompt_used          TEXT,
    generated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_hcp_feedback_deliveries_teacher
    ON hcp_feedback_deliveries(teacher_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_hcp_feedback_deliveries_session
    ON hcp_feedback_deliveries(coaching_session_id) WHERE coaching_session_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- V1.0.7 — Teacher Attendance (NIETE STEPS-P: Teacher Presence)
-- Mirror of migrations/V1.0.7__teacher_attendance.sql. See that file for
-- the design notes + anti-sprawl justification. Kept in sync so fresh
-- installs from 00_complete-schema.sql get the same shape as a migrated DB.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS schools (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                 VARCHAR(255) NOT NULL,
    region               VARCHAR(64),
    principal_user_id    UUID REFERENCES users(id),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (name, region)
);
CREATE INDEX IF NOT EXISTS idx_schools_region ON schools(region);
CREATE INDEX IF NOT EXISTS idx_schools_principal ON schools(principal_user_id)
    WHERE principal_user_id IS NOT NULL;

-- Backfill the FK on users now that schools exists.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'users_school_id_fkey' AND table_name = 'users'
    ) THEN
        ALTER TABLE users ADD CONSTRAINT users_school_id_fkey
            FOREIGN KEY (school_id) REFERENCES schools(id);
    END IF;
END$$;
CREATE INDEX IF NOT EXISTS idx_users_school_id ON users(school_id) WHERE school_id IS NOT NULL;

-- bot/database/migrations/student_identity.sql: the child's school (backfilled from the class, else the list owner's school).
ALTER TABLE students ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id);
CREATE INDEX IF NOT EXISTS idx_students_school ON students (school_id) WHERE school_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_role      ON users(role)      WHERE role IS NOT NULL;

CREATE TABLE IF NOT EXISTS teacher_attendance_records (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id           UUID NOT NULL REFERENCES users(id),
    school_id            UUID NOT NULL REFERENCES schools(id),
    date                 DATE NOT NULL,
    status               VARCHAR(16) NOT NULL,
    leave_type           VARCHAR(16),
    marked_by_user_id    UUID NOT NULL REFERENCES users(id),
    marked_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (teacher_id, date),
    CONSTRAINT teacher_attendance_status_valid
        CHECK (status IN ('present', 'absent', 'leave')),
    CONSTRAINT teacher_attendance_leave_type_valid
        CHECK (
            (status = 'leave'  AND leave_type IN ('casual', 'sick', 'official'))
            OR
            (status <> 'leave' AND leave_type IS NULL)
        )
);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_school_date
    ON teacher_attendance_records(school_id, date);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_teacher_date
    ON teacher_attendance_records(teacher_id, date DESC);

ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_attendance_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS schools_read_all ON schools;
CREATE POLICY schools_read_all ON schools FOR SELECT USING (true);

DROP POLICY IF EXISTS teacher_attendance_read_own ON teacher_attendance_records;
CREATE POLICY teacher_attendance_read_own ON teacher_attendance_records
    FOR SELECT USING (
        teacher_id = auth.uid()
        OR
        school_id IN (
            SELECT id FROM schools WHERE principal_user_id = auth.uid()
        )
    );

-- ---------------------------------------------------------------------------
-- Classes as a first-level entity (V1.1.3)
--
-- A class belongs to a SCHOOL, sits for a SESSION, is at one GRADE, and is
-- taught by one-or-more TEACHERS across one-or-more SUBJECTS — at most one of
-- whom is the prime-responsible class teacher. Students are ENROLLED into it
-- rather than being rows inside it, which is what makes session rollover
-- (promotion / retention) a close+open of an enrollment instead of a duplicated
-- child.
--
-- Supersedes the shape of `student_lists` (a teacher-owned, free-text roster the
-- attendance feature created for itself). `student_lists` is deliberately left
-- in place and untouched here — features move across in later, sequenced PRs.
--
-- Labels are NOT stored here: grade/subject display copy lives in
-- bot/shared/config/ux-strings.js keyed by these codes, so the WhatsApp field-cap
-- audit (which scans source) can measure it. See the language-protocol skill.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS academic_sessions (
    code        TEXT PRIMARY KEY,
    kind        TEXT NOT NULL DEFAULT 'annual'
                CHECK (kind IN ('annual', 'semester', 'term')),
    starts_on   DATE NOT NULL,
    ends_on     DATE NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT academic_sessions_span CHECK (ends_on > starts_on)
);
CREATE INDEX IF NOT EXISTS idx_academic_sessions_span
    ON academic_sessions (starts_on, ends_on) WHERE is_active;

CREATE TABLE IF NOT EXISTS grade_levels (
    code       TEXT PRIMARY KEY,
    ordinal    SMALLINT NOT NULL UNIQUE,
    band       TEXT NOT NULL
               CHECK (band IN ('early_years', 'primary', 'middle', 'high',
                               'higher_secondary')),
    aliases    TEXT[] NOT NULL DEFAULT '{}',
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_grade_levels_band ON grade_levels (band) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_grade_levels_aliases ON grade_levels USING GIN (aliases);

CREATE TABLE IF NOT EXISTS subjects (
    code        TEXT PRIMARY KEY,
    parent_code TEXT REFERENCES subjects(code),
    aliases     TEXT[] NOT NULL DEFAULT '{}',
    sort_order  SMALLINT NOT NULL DEFAULT 0,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_subjects_aliases ON subjects USING GIN (aliases);

CREATE TABLE IF NOT EXISTS sections (
    code       TEXT PRIMARY KEY,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS shifts (
    code       TEXT PRIMARY KEY,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS classes (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id          UUID NOT NULL REFERENCES schools(id),
    grade_code         TEXT NOT NULL REFERENCES grade_levels(code),
    -- Closed vocabulary (A-E as seeded); support adds a row for a school that
    -- needs another, which a CHECK would have turned into a deploy.
    section            TEXT REFERENCES sections(code),
    -- Morning and evening are DIFFERENT classes with different students and
    -- teachers, so this is part of the identity below. NOT NULL because a
    -- nullable shift is an "unspecified" third value that merges with neither.
    shift_code         TEXT NOT NULL DEFAULT 'morning' REFERENCES shifts(code),
    session_code       TEXT NOT NULL REFERENCES academic_sessions(code),
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_user_id UUID REFERENCES users(id),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- COALESCE is load-bearing: a plain UNIQUE would let unlimited "Grade 4, no
-- section" rows coexist, because NULLs do not conflict.
CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_identity
    ON classes (school_id, grade_code, COALESCE(section, ''), shift_code, session_code)
    WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_classes_shift ON classes (shift_code) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_classes_school  ON classes (school_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_classes_session ON classes (session_code) WHERE is_active;

CREATE TABLE IF NOT EXISTS class_teachers (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id         UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    teacher_user_id  UUID NOT NULL REFERENCES users(id),
    is_class_teacher BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_on      DATE,
    ended_on         DATE,
    is_active        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_teachers_unique
    ON class_teachers (class_id, teacher_user_id) WHERE is_active;
-- At most one prime-responsible teacher per class (not "exactly one" — a class
-- may legitimately have none yet).
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_class_teacher_per_class
    ON class_teachers (class_id) WHERE is_class_teacher AND is_active;
CREATE INDEX IF NOT EXISTS idx_class_teachers_teacher
    ON class_teachers (teacher_user_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS class_teacher_subjects (
    class_teacher_id UUID NOT NULL REFERENCES class_teachers(id) ON DELETE CASCADE,
    subject_code     TEXT NOT NULL REFERENCES subjects(code),
    -- Denormalised from class_teachers so the unique index below can span
    -- (class, subject): one teacher per subject per class. CONSEQUENCE: ending an
    -- assignment must DELETE its subject rows, or the subject stays locked to a
    -- teacher who no longer teaches the class.
    class_id         UUID REFERENCES classes(id) ON DELETE CASCADE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (class_teacher_id, subject_code)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_teacher_per_class_subject
    ON class_teacher_subjects (class_id, subject_code)
    WHERE class_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_class_teacher_subjects_subject
    ON class_teacher_subjects (subject_code);

CREATE TABLE IF NOT EXISTS class_enrollments (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student_id   UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    roll_number  INTEGER,
    enrolled_on  DATE,
    left_on      DATE,
    outcome      TEXT CHECK (outcome IN ('promoted', 'retained', 'transferred',
                                         'left', 'completed', 'roster_correction')),
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT class_enrollments_span CHECK (left_on IS NULL OR enrolled_on IS NULL
                                             OR left_on >= enrolled_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_enrollments_unique
    ON class_enrollments (class_id, student_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_class_enrollments_class
    ON class_enrollments (class_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_class_enrollments_student
    ON class_enrollments (student_id);

-- TEMPORARY BRIDGE. The new class CRUD mirrors each class into a `student_lists`
-- row so attendance and the existing quizzes keep working unchanged; this column
-- links the two so the later cutover can find each legacy row's replacement
-- instead of matching on free text. Removed together with the mirror write.
ALTER TABLE student_lists
    ADD COLUMN IF NOT EXISTS class_id UUID REFERENCES classes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_student_lists_class
    ON student_lists (class_id) WHERE class_id IS NOT NULL;



-- ============================================================
-- K-5 v8 lesson-plan assets + download tracking (migration 018)
-- Mirrors bot/database/migrations/018_niete_lp_assets_and_downloads.sql.
-- Kept here so the canonical schema stays complete; both are idempotent.
-- ============================================================


-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: K-5 v8/v9 PDF and card versions. Target: the one lesson-files table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_assets (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- {book_stem}_ch{N}_seg{M} — identical in the catalog, the render MANIFEST,
  -- the PDF filename and the R2 key. One id, end to end.
  lesson_id        TEXT        NOT NULL,
  catalog_version  TEXT        NOT NULL DEFAULT 'v8',

  -- Human-readable stamp from the render MANIFEST, e.g. 'v8-20260816T1650'
  version_stamp    TEXT        NOT NULL,
  -- sha1 of the DELIVERED (post-compression) bytes, first 12 hex chars
  content_hash     TEXT        NOT NULL,
  -- lp-cache/v8/<lesson_id>/<content_hash>.pdf — NEW prefix; the old prod LP
  -- cache is never written to by this feature.
  r2_key           TEXT        NOT NULL,

  bytes            BIGINT      NOT NULL,   -- delivered size
  source_bytes     BIGINT,                 -- pre-compression size (audit the saving)
  source_sha1      TEXT,                   -- MANIFEST pdf_sha1 — provenance back to the render
  prompt_layer_sha TEXT,                   -- MANIFEST prompt_layer_sha_at_render
  rendered_at      TIMESTAMPTZ,            -- MANIFEST rendered_at

  asset_kind       TEXT        NOT NULL DEFAULT 'lesson'
                   CHECK (asset_kind IN ('lesson', 'answer_key', 'card')),  -- card: V1.6.6

  is_current       BOOLEAN     NOT NULL DEFAULT TRUE,
  superseded_at    TIMESTAMPTZ,

  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Same bytes for the same lesson = the same row. Makes the uploader idempotent
-- at the DB level, not just in its own bookkeeping.
CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_assets_identity
  ON niete_lp_assets (lesson_id, asset_kind, content_hash);

-- Exactly one current asset per (lesson, kind). Without this a half-failed
-- uploader run could leave two rows claiming to be current and the endpoint
-- would serve whichever the planner happened to return first.
CREATE UNIQUE INDEX IF NOT EXISTS idx_lp_assets_one_current
  ON niete_lp_assets (lesson_id, asset_kind)
  WHERE is_current;

-- The endpoint's hot path: "which lessons in this chapter are servable?"
CREATE INDEX IF NOT EXISTS idx_lp_assets_current_lookup
  ON niete_lp_assets (catalog_version, lesson_id)
  WHERE is_current;

COMMENT ON TABLE niete_lp_assets IS
  'Version controller for the K-5 v8 lesson-plan corpus. One row per '
  '(lesson_id, asset_kind, content_hash); is_current marks the served version. '
  'Superseded rows are RETAINED so previously delivered links keep resolving.';

-- ── Download tracking (also the ✓/○ tick) ───────────────────────────────────

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: K-5 PDF sends. Target: the one events table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_downloads (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID REFERENCES users(id) ON DELETE CASCADE,

  lesson_id      TEXT        NOT NULL,
  -- SET NULL, not CASCADE: the delivery record must outlive the asset row.
  asset_id       UUID REFERENCES niete_lp_assets(id) ON DELETE SET NULL,
  -- Denormalised so "which version did she get?" survives asset_id going null.
  version_stamp  TEXT,
  content_hash   TEXT,

  phone          TEXT,
  -- EVERY attempt is recorded, not just the wins. A silent failure that leaves
  -- no row is the bug class that ate a NIETE field test.
  status         TEXT        NOT NULL CHECK (status IN ('sent', 'failed')),
  error_text     TEXT,

  -- Snapshot context so analytics never has to join back to the catalog file.
  grade          INTEGER,
  subject        TEXT,
  chapter_number INTEGER,
  segment_index  INTEGER,

  correlation_id TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The tick query: has this teacher already received this lesson, any version?
CREATE INDEX IF NOT EXISTS idx_lp_downloads_tick
  ON niete_lp_downloads (user_id, lesson_id)
  WHERE status = 'sent';

CREATE INDEX IF NOT EXISTS idx_lp_downloads_user_time
  ON niete_lp_downloads (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lp_downloads_lesson_time
  ON niete_lp_downloads (lesson_id, created_at DESC);

COMMENT ON TABLE niete_lp_downloads IS
  'One row per LP delivery ATTEMPT (sent or failed). Drives the ✓/○ resume tick '
  'on the LP Flow lesson screen and records which asset version each teacher got.';

-- ============================================================
-- COACH ALLOCATIONS + OBSERVATION SCHEDULING
-- ============================================================
-- These three tables shipped as migrations (V1.0.9, V1.0.10, V1.1.7) and were
-- never added here, so `npm run bootstrap:db` produced a database without them.
-- The bot then failed silently: leaderHasAssignment() catches every error and
-- returns false, so visit planning simply never appeared. Defined here so a
-- fresh clone and a migrated database end up with the same shape.
--
-- school_id is the identity going forward. school_ext_id ('niete:<EMIS>') came
-- from the coach roster sheet and is kept as a record of what the sheet said.
-- Both columns are present on purpose during the transition; see
-- docs/leader-schools-school-id-migration.md.
--
-- RLS: deliberately NOT enabled on these three, which matches the live databases
-- but differs from schools and the other 69 tables in 01_rls-policies.sql.
-- leader_teachers holds teacher names and phone numbers, so this is a real gap
-- and not a considered exemption. It is called out here rather than quietly
-- reproduced in every new clone. Settling it is its own change, because turning
-- RLS on without a policy would cut off any anon or authenticated read that the
-- portal currently depends on.

CREATE TABLE IF NOT EXISTS leader_schools (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source             text NOT NULL CHECK (source IN ('niete_ict')),
  school_ext_id      text,
  school_id          uuid REFERENCES schools(id),
  school_name        text NOT NULL,
  emis               text,
  name_match_quality text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (leader_user_id, source, school_ext_id)
);

CREATE INDEX IF NOT EXISTS idx_leader_schools_leader
  ON leader_schools (leader_user_id);
CREATE INDEX IF NOT EXISTS idx_leader_schools_school_id
  ON leader_schools (school_id);

-- DEPRECATED (V1.2.4) — do not read, do not add callers.
--
-- Stored one row per (coach, school, teacher). It answered "who does this coach
-- coach?" and, because no school->teacher roster table was ever built, also
-- "who teaches at this school?" — DISTINCT teachers at a school_ext_id across
-- whoever held it. A coach-assignment table doing duty as institutional record.
--
-- Both questions are now derived:  leader_schools x users.school_id.
-- The stored answer and the schools disagreed on 230 production rows; a join
-- cannot disagree with itself.
--
-- Still WRITTEN by the school add/remove path, which is also the only thing
-- that reads the rows back. Populated, indexed, and deciding nothing — which is
-- precisely why the deprecation is stated here and on the table itself, rather
-- than left to be inferred from 7,954 healthy-looking rows.
--
-- Delete when coach observation has run on the derived patch long enough to
-- trust it, leader_roster_audit carries real coach-driven rows, and the 7
-- teachers held by a coach with no users.school_id have been given one.
-- Ratchet: bot/tests/observe/leader-teachers-deprecated.test.js
CREATE TABLE IF NOT EXISTS leader_teachers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source             text NOT NULL CHECK (source IN ('niete_ict')),
  school_ext_id      text,
  school_id          uuid REFERENCES schools(id),
  teacher_ext_id     text,
  teacher_name       text NOT NULL,
  teacher_phone      text,
  teacher_phone_e164 text,
  level              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- Soft delete (019). A coach taking a teacher off a school tombstones the
  -- row; her users row, coaching_sessions and completed observations survive.
  -- deleted_by is who PERFORMED it, which is not leader_user_id: a removal
  -- from a school reaches every coach holding that teacher there.
  deleted_at         timestamptz,
  deleted_by         uuid REFERENCES users(id)
);

-- Partial, not a plain UNIQUE: a tombstone must not block re-adding the same
-- teacher to the same school (23505 against a row the coach cannot see).
CREATE UNIQUE INDEX IF NOT EXISTS leader_teachers_live_assignment_key
  ON leader_teachers (leader_user_id, source, school_ext_id, teacher_ext_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_leader_teachers_live
  ON leader_teachers (leader_user_id, school_ext_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_leader_teachers_leader_school
  ON leader_teachers (leader_user_id, school_ext_id);
CREATE INDEX IF NOT EXISTS idx_leader_teachers_phone_e164
  ON leader_teachers (teacher_phone_e164);
-- Append-only history of coach-driven roster changes (019). ONE ROW PER
-- AFFECTED COACH: a move that reaches 4 coaches writes 4 rows, so each of them
-- can be told why a teacher left their list.
--
-- Deliberately not dashboard_audit_log: that table's user_id is FK'd to
-- dashboard_users, and the actor here is a coach in `users`.
CREATE TABLE IF NOT EXISTS leader_roster_audit (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The list V1.4.7 and V1.4.9 widened this CHECK to: roster changes, then field edits.
  action                  text NOT NULL CHECK (action IN ('add', 'remove', 'move',
                            'edit_name', 'edit_level', 'edit_phone', 'edit_role',
                            'edit_phone_escalated')),
  actor_user_id           uuid NOT NULL REFERENCES users(id),
  affected_leader_user_id uuid REFERENCES users(id),
  -- The teacher is denormalised on purpose: she may have no users row at all,
  -- and an audit row must stay readable after the roster row it describes.
  teacher_ext_id          text,
  teacher_phone_e164      text,
  teacher_name            text,
  -- NULL from_ = an add. NULL to_ = a removal. Both set = a move.
  from_school_ext_id      text,
  to_school_ext_id        text,
  detail                  jsonb,
  created_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_roster_audit_teacher
  ON leader_roster_audit (teacher_phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_roster_audit_actor
  ON leader_roster_audit (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_roster_audit_affected
  ON leader_roster_audit (affected_leader_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leader_teachers_school_id
  ON leader_teachers (school_id);

CREATE TABLE IF NOT EXISTS observation_schedules (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_ext_id     text NOT NULL,
  school_id         uuid REFERENCES schools(id),
  teacher_ext_id    text NOT NULL,
  teacher_name      text,
  school_name       text,
  scheduled_for     date NOT NULL,
  scheduled_slot    text,
  status            text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','done','cancelled')),
  session_id        uuid,
  calendar_event_id text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_obs_sched_leader_status
  ON observation_schedules (leader_user_id, status, scheduled_for);
CREATE UNIQUE INDEX IF NOT EXISTS uq_obs_sched_active
  ON observation_schedules (leader_user_id, school_ext_id, teacher_ext_id)
  WHERE status = 'upcoming';

-- ── lp_feedback: reserve the voicenote follow-up column ─────────────────────
-- Voicenotes are NOT live for NIETE, so the post-LP quiz asks about the lesson
-- plan only. This column is the one piece of schema the later voicenote
-- follow-up needs, added now so shipping it is code-only.

ALTER TABLE lp_feedback
  ADD COLUMN IF NOT EXISTS useful_component TEXT
  CHECK (useful_component IN ('lp_only', 'voicenote_only', 'both'));

COMMENT ON COLUMN lp_feedback.useful_component IS
  'Reserved: which half the teacher found more useful once voicenotes '
  'ship alongside the PDF. NULL for every after_pdf_only row.';

-- ── schools: the five columns production grew out of band ───────────────────
-- The table definition above declares six columns. Production carries eleven: emis,
-- source_school_id, source_system, is_active and is_probable_test were added
-- straight to the database and never written down here or in a migration.
--
-- So production works and anything built from this file does not. Staging has
-- exactly the declared six, which is why the portal's leader school-add path
-- fails there on its FIRST query -- 'niete:' || emis against schools, 42703
-- column "emis" does not exist -- and why that whole feature has never had a
-- pre-prod test route. A DR rebuild from this file would have reproduced the
-- same break on production.
--
-- All five are declared, not just the two the code reads today. Leaving three
-- undeclared keeps the drift alive for whoever hits it next.

ALTER TABLE schools ADD COLUMN IF NOT EXISTS emis             TEXT;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS source_school_id BIGINT;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS source_system    TEXT;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS is_active        BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS is_probable_test BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN schools.emis IS
  'Official EMIS number. The coach roster keys a school as ''niete:'' || emis, '
  'so the portal school lookup cannot resolve anything without this column.';
COMMENT ON COLUMN schools.is_active IS
  'Soft delete. School search reads WHERE is_active IS NOT FALSE.';

-- V1.10.2 (bd-97daxo.33): a school's district, so a region can be split into areas on the analytics dashboard
-- (dashboard/config/gb-areas.json maps districts to areas). Access never reads it; schools.region does.
ALTER TABLE schools ADD COLUMN IF NOT EXISTS district TEXT;
COMMENT ON COLUMN schools.district IS
  '[Internal] The school''s district as its programme records it (e.g. Skardu, Gilgit). NULL = not on record. '
  'The dashboard groups districts into areas from dashboard/config/gb-areas.json; access never reads it '
  '(schools.region does). bd-97daxo.33.';

-- ---------------------------------------------------------------------------
-- 6-12 runtime lesson plans (V1.2.8).
--
-- niete_lp612_segments is the menu tree: one row per teaching day, produced by
-- the segmentation fleet and loaded idempotently by
-- bot/scripts/import-lp612-segments.js. niete_lp612_renders is the R2 cache
-- ledger, keyed (segment_id, lang, template_version) -- a UNIQUE constraint
-- rather than a convention, because it doubles as the lock that stops two
-- teachers tapping the same lesson from authoring it twice.
--
-- Full rationale, column by column, lives in the migration:
-- infrastructure/supabase/migrations/V1.2.8__lp612_runtime_lesson_plans.sql
-- ---------------------------------------------------------------------------

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: 6-12 + GB menu tree, book-scoped. Target: the one lessons table (nearest shape).
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp612_segments (
  segment_id            TEXT PRIMARY KEY,
  book_stem             TEXT    NOT NULL,
  grade                 INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 12),  -- 1-5: GB NBF books (V1.9.0)
  subject               TEXT    NOT NULL,
  medium                TEXT,
  language              TEXT    NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ur')),
  chapter_number        INTEGER,
  chapter_title         TEXT,
  chapter_key           TEXT    NOT NULL,
  part                  TEXT,
  part_index            INTEGER,
  subtopic_title        TEXT    NOT NULL,
  menu_title            TEXT    NOT NULL,
  section_ref           TEXT,
  printed_page_start    INTEGER NOT NULL,
  printed_page_end      INTEGER NOT NULL,
  pages_covered         INTEGER[] NOT NULL DEFAULT '{}',
  order_index           INTEGER NOT NULL,
  day_number            INTEGER,
  segment_index         INTEGER,
  lp_type               TEXT    NOT NULL DEFAULT 'content'
                          CHECK (lp_type IN ('content', 'exercise_review', 'assessment',
                                             'practical', 'revision')),
  skill_type            TEXT,
  slo_text              TEXT,

  -- The deterministic SLO/section enrichment pass (V1.3.0). 100% coverage on the
  -- 5,482-segment corpus; the curriculum spine the authoring brief quotes from.
  -- Native arrays match this table's pages_covered / revision_source_segments.
  -- Extra years this same segment is taught in — the Grade 9-10 shared practicals book. ONE row,
  -- one segment_id, one cached render, listed in two menus. Menu reads filter
  -- `grade = N OR also_grades @> {N}`; the column alone leaves the book invisible. (V1.3.1)
  also_grades           INTEGER[] NOT NULL DEFAULT '{}',

  slo_codes             TEXT[] NOT NULL DEFAULT '{}',
  slo_descriptions      TEXT[] NOT NULL DEFAULT '{}',
  slo_source            TEXT,
  -- `section` is the human label (every segment has one); `section_ref` above is
  -- the PRINTED section number and is null for ~68% of the corpus.
  section               TEXT,
  revision_source_segments TEXT[] NOT NULL DEFAULT '{}',
  prev_segment_id       TEXT,
  next_segment_id       TEXT,
  yt                    JSONB,
  is_religious          BOOLEAN NOT NULL DEFAULT FALSE,
  notes                 TEXT,
  corpus_version        TEXT    NOT NULL DEFAULT 'v1',
  is_current            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Whose book (V1.8.6, bd-97daxo.5): a teacher gets her region's curriculum segments for a grade+subject
  -- where any exist, ICT's otherwise. A non-ICT book_stem starts with its curriculum (nbf_snc_...).
  curriculum            TEXT    NOT NULL DEFAULT 'ict'
);

CREATE INDEX IF NOT EXISTS idx_lp612_segments_menu
  ON niete_lp612_segments (grade, subject, chapter_number, order_index)
  WHERE is_current;
CREATE INDEX IF NOT EXISTS idx_lp612_segments_book
  ON niete_lp612_segments (book_stem, chapter_key, order_index);

COMMENT ON COLUMN niete_lp612_segments.is_religious IS
  'Operator hold: Islamiat + seerah segments are never served on demand unless '
  'LP_612_RELIGIOUS_ENABLED is on, which is separate from the feature flag so '
  'that enabling the feature cannot enable these by accident.';

-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: 6-12 generated PDFs (cache + lock). Target: the one lesson-files table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp612_renders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  segment_id        TEXT NOT NULL REFERENCES niete_lp612_segments(segment_id),
  lang              TEXT NOT NULL CHECK (lang IN ('en', 'ur')),
  template_version  TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'authoring'
                      CHECK (status IN ('authoring', 'ready', 'failed')),
  r2_key            TEXT,
  page_count        INTEGER,
  model_used        TEXT,
  rounds_used       INTEGER,
  lint_clean        BOOLEAN,
  lint_fails        JSONB,

  -- The authored one_screen body (150-260 words), sent as the WhatsApp message
  -- beside the PDF. Stored rather than re-derived because every teacher after
  -- the first is served entirely from this row. Nullable: renders cached before
  -- V1.2.9 have none and serve the document alone. (V1.2.9)
  one_screen        TEXT,

  -- True when an Urdu render of an EN-medium book lost its ur_overlay — the
  -- document is essentially English in RTL chrome, and every delivery from this
  -- row appends the honest Urdu caption line instead of silently labelling it
  -- Urdu. Not a status value: the render IS ready; it is served honestly. (V1.3.3)
  overlay_dropped   BOOLEAN NOT NULL DEFAULT FALSE,

  -- True when this lesson was DELIVERED while a part ran past its hard page cap.
  -- Page-count overflow stopped being a delivery failure on 2026-09-04 (bd-vjk68) — a document
  -- refused ONLY for length is sent at whatever length it is, because the PDF already exists by
  -- the time the renderer reports the defect. Not a status value and never an error_code: the
  -- row IS ready and the teacher HAS it (bd-7yxsu — status and error code may never disagree).
  -- The per-part pages and the caps they were measured against ride the
  -- `lp612.deliver.over_cap` event; this column is the filter that makes them findable. (V1.3.7)
  over_cap          BOOLEAN NOT NULL DEFAULT FALSE,
  error_code        TEXT,
  error_detail      TEXT,
  waiters           JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_by      UUID REFERENCES users(id),
  correlation_id    TEXT,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- When a WORKER actually took the job off the queue. THE SECOND CLOCK (V1.3.6).
  -- `started_at` above is the INSERT's own DEFAULT NOW() — it records when the teacher asked, i.e.
  -- when the job was ENQUEUED. The stranded-render reaper measured a run's age from it and so
  -- condemned jobs still waiting in the queue, unattempted, at ~17 minutes. NULL means "queued, not
  -- yet attempted", which is a state this table previously could not express. (V1.3.6)
  picked_up_at      TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT niete_lp612_renders_cache_key UNIQUE (segment_id, lang, template_version)
);

CREATE INDEX IF NOT EXISTS idx_lp612_renders_lookup
  ON niete_lp612_renders (segment_id, lang, template_version, status);
CREATE INDEX IF NOT EXISTS idx_lp612_renders_inflight
  ON niete_lp612_renders (started_at)
  WHERE status = 'authoring';

-- ---------------------------------------------------------------------------
-- The two functions that make `waiters` safe under concurrency.
--
-- THEY BELONG IN THIS FILE, and one of them was missing from it. `lp612_join_waiters` shipped in
-- migrations/V1.3.2 and nowhere else, so a fresh clone bootstrapped with `npm run bootstrap:db`
-- got the tables WITHOUT the function: every joinWaiters() call returned 'error' and every
-- waiting teacher was dropped, silently, on a system that looked correctly installed. The
-- schema↔code guard that exists to catch exactly this could not see the reference, because its
-- name-matching pattern accepted no digits (fixed in tests/setup/schema-completeness.test.js).
--
-- `waiters` is a JSONB list on the render row, and both of its dangerous operations are
-- read-modify-writes. Each is therefore ONE statement under the row lock rather than a
-- client-side round trip. See migrations/V1.3.2 and V1.3.4 for the measurements behind them.
-- ---------------------------------------------------------------------------

-- Append one waiter atomically. Returns joined | duplicate | not_authoring | missing.
-- Replaces a client-side read-modify-write that dropped 90% of waiters in a 20-way stampede.
CREATE OR REPLACE FUNCTION lp612_join_waiters(p_render_id UUID, p_entry JSONB)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_updated INTEGER;
  v_status  TEXT;
BEGIN
  -- ONE statement. The row lock serialises concurrent callers and `waiters` is re-read under it,
  -- so an append can never be computed from a stale copy.
  UPDATE niete_lp612_renders
     SET waiters    = waiters || jsonb_build_array(p_entry),
         updated_at = NOW()
   WHERE id = p_render_id
     AND status = 'authoring'
     -- Tapping twice must not mean being sent the lesson twice. With a phone, de-duplicate on phone
     -- (what WhatsApp delivery uses). Without one (portal), on (user_id, surface): phone NULL must never
     -- match another phone NULL, or every portal teacher after the first is silently dropped (bd-2ibyoi).
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(waiters) AS w
        WHERE CASE
                WHEN p_entry->>'phone' IS NOT NULL THEN w->>'phone' = p_entry->>'phone'
                ELSE w->>'phone' IS NULL
                 AND w->>'user_id' IS NOT DISTINCT FROM p_entry->>'user_id'
                 AND COALESCE(w->>'surface', 'whatsapp') = COALESCE(p_entry->>'surface', 'whatsapp')
              END
     );
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    RETURN 'joined';
  END IF;
  SELECT status INTO v_status FROM niete_lp612_renders WHERE id = p_render_id;
  IF v_status IS NULL       THEN RETURN 'missing';       END IF;
  IF v_status <> 'authoring' THEN RETURN 'not_authoring'; END IF;
  RETURN 'duplicate';
END;
$$;

COMMENT ON FUNCTION lp612_join_waiters(UUID, JSONB) IS
  'Atomically append one waiter to niete_lp612_renders.waiters. Returns joined | duplicate | not_authoring | missing. Replaces a client-side read-modify-write that dropped 90% of waiters in a 20-way stampede.';

-- Return the delivery audience and empty it, under one row lock. Called by the authoring worker
-- AFTER it writes the terminal status, so a concurrent join is either included in what comes back
-- or refused by the `status = 'authoring'` guard above and re-decided into a cache hit.
CREATE OR REPLACE FUNCTION lp612_claim_waiters(p_render_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_waiters JSONB;
BEGIN
  -- Take the row lock FIRST and read under it. A concurrent lp612_join_waiters() blocks here
  -- until this transaction commits, so no append can slip between the read and the clear.
  SELECT waiters INTO v_waiters
    FROM niete_lp612_renders
   WHERE id = p_render_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN '[]'::jsonb;
  END IF;

  UPDATE niete_lp612_renders
     SET waiters    = '[]'::jsonb,
         updated_at = NOW()
   WHERE id = p_render_id;

  RETURN COALESCE(v_waiters, '[]'::jsonb);
END;
$$;

COMMENT ON FUNCTION lp612_claim_waiters(UUID) IS
  'Atomically return niete_lp612_renders.waiters and empty it, under one row lock. The delivery audience for a finished (or failed) authoring run. Call it AFTER writing the terminal status, so a concurrent lp612_join_waiters is either included here or refused with not_authoring.';

-- GB (nbf_snc) lesson-plan cache: GB's own lane beside niete_lp612_renders, never mixed with it.
-- Mirrors migrations/V1.9.3 (bd-rj6w0n.14.16).
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: a copy of niete_lp612_renders (same FK, same UNIQUE (segment_id, lang, template_version);
-- segment_id is already book-scoped). Target: merge back into niete_lp612_renders first.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_gb_lp_renders (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  segment_id        TEXT NOT NULL REFERENCES niete_lp612_segments(segment_id),
  lang              TEXT NOT NULL CHECK (lang IN ('en', 'ur')),
  template_version  TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'authoring' CHECK (status IN ('authoring', 'ready', 'failed')),
  r2_key            TEXT CHECK (r2_key IS NULL OR r2_key LIKE 'gb-lp/%'),
  page_count        INTEGER,
  model_used        TEXT,
  lint_clean        BOOLEAN,
  lint_fails        JSONB,
  timings           JSONB,
  error_code        TEXT,
  error_detail      TEXT,
  waiters           JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_by      UUID REFERENCES users(id),
  correlation_id    TEXT,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  picked_up_at      TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT niete_gb_lp_renders_key UNIQUE (segment_id, lang, template_version)
);

CREATE INDEX IF NOT EXISTS idx_gb_lp_renders_inflight
  ON niete_gb_lp_renders (status, started_at) WHERE status = 'authoring';

-- V1.10.8 (bd-snkn32.59): Make my own, a whole unit: her day-by-day outline; no plan bodies (day plans are
-- niete_lp612_own_plans rows with answers.unit). Asked first per docs/lesson-plan-data-model-debt.md.
CREATE TABLE IF NOT EXISTS niete_lp_own_units (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id),
  class_id         UUID REFERENCES classes(id),
  book_stem        TEXT,
  grade            SMALLINT NOT NULL CHECK (grade BETWEEN 1 AND 12),
  subject          TEXT NOT NULL,
  start_kind       TEXT NOT NULL CHECK (start_kind IN ('book', 'goals')),
  chapter_from     SMALLINT,
  chapter_to       SMALLINT,
  goals            TEXT[],
  period_minutes   SMALLINT NOT NULL CHECK (period_minutes BETWEEN 20 AND 90),
  pace             TEXT NOT NULL CHECK (pace IN ('recommended', 'slower', 'faster')),
  outline          JSONB NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'archived')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT niete_lp_own_units_book_range CHECK (start_kind <> 'book' OR (chapter_from IS NOT NULL AND chapter_to >= chapter_from)),
  -- V1.10.9 (bd-snkn32.59.4): a goal unit is her goals' words with no book; a book unit names its book.
  CONSTRAINT niete_lp_own_units_goals CHECK (start_kind <> 'goals' OR (cardinality(goals) BETWEEN 2 AND 8 AND book_stem IS NULL AND chapter_from IS NULL)),
  CONSTRAINT niete_lp_own_units_book CHECK (start_kind <> 'book' OR book_stem IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_lp_own_units_user
  ON niete_lp_own_units (user_id, updated_at DESC);

ALTER TABLE niete_lp_own_units ENABLE ROW LEVEL SECURITY;

-- V1.9.6 (bd-snkn32): Make my own lesson plans, a teacher's fork of a 6-12 plan.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: a teacher's own edited 6-12 plan. Target: lesson files, owned by a teacher.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp612_own_plans (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id),
  segment_id        TEXT REFERENCES niete_lp612_segments(segment_id),
  lesson_id         TEXT,  -- V1.9.7: a grades 1-5 day (bd-snkn32.4); exactly one of segment_id / lesson_id
  parent_own_id     UUID REFERENCES niete_lp612_own_plans(id),  -- V1.9.8: change this plan (bd-snkn32.15); the root plan
  edit_round        SMALLINT,  -- V1.9.8: 1 or 2
  edit_request      JSONB,     -- V1.9.8: {part, text}
  lang              TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ur')),
  template_version  TEXT NOT NULL,
  answers           JSONB NOT NULL,
  edit_hash         TEXT,
  status            TEXT NOT NULL DEFAULT 'authoring' CHECK (status IN ('authoring', 'ready', 'failed')),
  r2_key            TEXT CHECK (r2_key IS NULL OR r2_key LIKE 'lp612/%'),
  model_used        TEXT,
  error_code        TEXT,
  error_detail      TEXT,
  correlation_id    TEXT,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- V1.9.9: the AI reviewer's gate v2 verdict, for shared-library eligibility only
  review_score      NUMERIC(4,1) CONSTRAINT niete_lp612_own_plans_review_score_range
                      CHECK (review_score IS NULL OR (review_score >= 0 AND review_score <= 100)),
  review_pass       BOOLEAN,
  review_items      JSONB,
  review_model      TEXT,
  reviewed_at       TIMESTAMPTZ,
  library_eligible  BOOLEAN NOT NULL DEFAULT false,
  -- V1.10.1: a person's check before listing (bd-snkn32.42); listed only when eligible AND approved
  library_decision  TEXT CONSTRAINT niete_lp612_own_plans_library_decision_values
                      CHECK (library_decision IS NULL OR library_decision IN ('approved', 'rejected')),
  library_decided_by UUID REFERENCES users(id),
  library_decided_at TIMESTAMPTZ,
  library_reject_reason TEXT,
  -- V1.10.3: her own rating of her own plan (bd-snkn32.11)
  teacher_rating    SMALLINT CONSTRAINT niete_lp612_own_plans_teacher_rating_range
                      CHECK (teacher_rating IS NULL OR teacher_rating BETWEEN 1 AND 5),
  teacher_confusing TEXT,
  teacher_rated_at  TIMESTAMPTZ,
  CONSTRAINT niete_lp612_own_plans_teacher_confusing CHECK (
    teacher_confusing IS NULL OR (teacher_rating IS NOT NULL AND char_length(teacher_confusing) <= 300)
  ),
  CONSTRAINT niete_lp612_own_plans_teacher_rated_when CHECK ((teacher_rating IS NULL) = (teacher_rated_at IS NULL)),
  CONSTRAINT niete_lp612_own_plans_library_decision_who CHECK (
    (library_decision IS NULL) = (library_decided_at IS NULL) AND (library_decision IS NULL) = (library_decided_by IS NULL)
  ),
  CONSTRAINT niete_lp612_own_plans_library_reason CHECK (library_reject_reason IS NULL OR library_decision = 'rejected'),
  -- V1.10.9 (bd-snkn32.59.4): a goal-unit day names neither (no textbook).
  CONSTRAINT niete_lp612_own_plans_one_parent CHECK (
    num_nonnulls(segment_id, lesson_id) = 1 OR (segment_id IS NULL AND lesson_id IS NULL AND answers->'unit'->>'start' = 'goals')
  ),
  CONSTRAINT niete_lp612_own_plans_edit_round CHECK (
    (parent_own_id IS NULL AND edit_round IS NULL AND edit_request IS NULL)
    OR (parent_own_id IS NOT NULL AND edit_round IN (1, 2) AND edit_request IS NOT NULL)
  ),
  CONSTRAINT niete_lp612_own_plans_library_needs_pass CHECK (NOT library_eligible OR review_pass IS TRUE)
);

CREATE INDEX IF NOT EXISTS idx_lp612_own_plans_user
  ON niete_lp612_own_plans (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lp612_own_plans_inflight
  ON niete_lp612_own_plans (status, started_at) WHERE status = 'authoring';

CREATE UNIQUE INDEX IF NOT EXISTS uq_lp612_own_plans_round
  ON niete_lp612_own_plans (parent_own_id, edit_round) WHERE status <> 'failed';

CREATE INDEX IF NOT EXISTS idx_lp612_own_plans_library
  ON niete_lp612_own_plans (reviewed_at DESC) WHERE library_eligible;

CREATE INDEX IF NOT EXISTS idx_lp612_own_plans_shelf
  ON niete_lp612_own_plans (segment_id, lesson_id) WHERE library_decision = 'approved';

CREATE INDEX IF NOT EXISTS idx_lp612_own_plans_review_queue
  ON niete_lp612_own_plans (reviewed_at) WHERE library_eligible AND library_decision IS NULL;

ALTER TABLE niete_lp612_own_plans ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE niete_lp612_own_plans IS
  'Make my own: a teacher''s fork of a 6-12 lesson plan, rewritten from her class answers. One row per request. r2_key is always under lp612/ (the edits/ path). Never written into niete_lp612_renders.';

ALTER TABLE niete_gb_lp_renders ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE niete_gb_lp_renders IS
  'GB (nbf_snc) runtime lesson plans: one row per (segment, lang, template_version). r2_key is always under gb-lp/. Never mixed with niete_lp612_renders.';

-- Same contract as lp612_join_waiters (V1.3.2): joined | duplicate | not_authoring | missing.
CREATE OR REPLACE FUNCTION gb_lp_join_waiters(p_render_id UUID, p_entry JSONB)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_updated INTEGER;
  v_status  TEXT;
BEGIN
  UPDATE niete_gb_lp_renders
     SET waiters    = waiters || jsonb_build_array(p_entry),
         updated_at = NOW()
   WHERE id = p_render_id
     AND status = 'authoring'
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(waiters) AS w
        WHERE w->>'phone' IS NOT DISTINCT FROM p_entry->>'phone'
     );
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN RETURN 'joined'; END IF;
  SELECT status INTO v_status FROM niete_gb_lp_renders WHERE id = p_render_id;
  IF v_status IS NULL        THEN RETURN 'missing';       END IF;
  IF v_status <> 'authoring' THEN RETURN 'not_authoring'; END IF;
  RETURN 'duplicate';
END;
$$;

-- Same contract as lp612_claim_waiters (V1.3.4): call AFTER the terminal status is written.
CREATE OR REPLACE FUNCTION gb_lp_claim_waiters(p_render_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_waiters JSONB;
BEGIN
  SELECT waiters INTO v_waiters FROM niete_gb_lp_renders WHERE id = p_render_id FOR UPDATE;
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;
  UPDATE niete_gb_lp_renders SET waiters = '[]'::jsonb, updated_at = NOW() WHERE id = p_render_id;
  RETURN COALESCE(v_waiters, '[]'::jsonb);
END;
$$;

-- Reload PostgREST's schema cache last, so the reconciled columns + functions
-- above are immediately visible to the REST API (the earlier NOTIFY predates these DDLs).
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Assessment Generator — what a teacher asked for, and what came
-- back. Two tables because the request is fully known at submit time and the
-- paper is not known until a worker has run a model, rendered a document and
-- uploaded it. See migrations/V1.2.6__assessment_generator.sql.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- assessment_requests — what she asked for. Nothing here is nullable because it
-- is unknown; a column is nullable only when the answer is genuinely "none".
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assessment_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id),

  -- Where she asked from. 'api' is here so an internal tool or a future surface
  -- does not need a migration to exist.
  surface           TEXT NOT NULL DEFAULT 'whatsapp'
                      CHECK (surface IN ('whatsapp', 'portal', 'api')),

  -- Foreign keys, not strings. The lookups carry alias arrays, so "Maths" and
  -- "Mathematics" resolve at the boundary and only one of them is ever stored —
  -- a paper cannot end up filed under two spellings of one subject.
  grade_code        TEXT NOT NULL REFERENCES grade_levels(code),
  subject_code      TEXT NOT NULL REFERENCES subjects(code),
  textbook_id       UUID NOT NULL REFERENCES textbooks(id),

  -- How she chose what to cover. She picked a chapter, or she typed pages, and
  -- the CHECK below is that it was one of the two. When she picked a chapter we
  -- resolve it to pages and store both, so the row says what it covers without
  -- re-reading a contents page that a re-import can change underneath it.
  -- page_ranges stays null only for a chapter the contents page never paginated.
  chapter_number    INTEGER,
  page_ranges       TEXT,
  CONSTRAINT assessment_requests_has_coverage
    CHECK (chapter_number IS NOT NULL OR page_ranges IS NOT NULL),

  content_source    TEXT NOT NULL DEFAULT 'unseen'
                      CHECK (content_source IN ('seen', 'unseen', 'both')),
  question_count    INTEGER NOT NULL CHECK (question_count BETWEEN 1 AND 100),  -- V1.7.5
  question_types    JSONB NOT NULL DEFAULT '[]'::jsonb,   -- empty = we chose
  has_answer_key    BOOLEAN NOT NULL DEFAULT FALSE,
  has_answer_lines  BOOLEAN NOT NULL DEFAULT TRUE,
  output_format     TEXT NOT NULL DEFAULT 'pdf' CHECK (output_format IN ('pdf', 'docx')),

  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Teacher app v2 "ready" notices (migration V1.6.2): when she closed the ready banner for this paper with its X
  -- (a banner that ran out untouched leaves it NULL), and when she opened it (or, for a failed one, tapped it).
  -- NULL = not yet; each written once.
  notice_seen_at    TIMESTAMPTZ,
  notice_opened_at  TIMESTAMPTZ,
  -- Migration V1.6.3: when the ready-notice fallback claimed this paper to message her on WhatsApp (never retried).
  notice_whatsapp_at TIMESTAMPTZ,
  -- Migration V1.6.18: what the paper was built from — a whole 'chapter', a 'topic' selection, or a 'pattern'.
  paper_kind        TEXT NOT NULL DEFAULT 'chapter'
                      CHECK (paper_kind IN ('chapter', 'topic', 'pattern')),
  -- Migration V1.7.6: which door the request came through — 'report' = the Class Quiz Traffic Light report's button;
  -- NULL = any other.
  origin            TEXT CHECK (origin IN ('report'))
);

CREATE INDEX IF NOT EXISTS idx_assessment_requests_user_time
  ON assessment_requests (user_id, created_at DESC);
-- Migration V1.6.3: the fallback sweep's "waiting" set — portal items nobody has seen, opened or messaged about.
CREATE INDEX IF NOT EXISTS idx_assessment_requests_notice_waiting
  ON assessment_requests (created_at)
  WHERE surface = 'portal' AND notice_seen_at IS NULL AND notice_opened_at IS NULL AND notice_whatsapp_at IS NULL;

-- ---------------------------------------------------------------------------
-- assessment_papers — what came back. Nullable throughout, honestly so.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assessment_papers (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id            UUID NOT NULL REFERENCES assessment_requests(id) ON DELETE CASCADE,
  attempt               SMALLINT NOT NULL DEFAULT 1,

  status                TEXT NOT NULL DEFAULT 'queued'
                          CHECK (status IN ('queued', 'generating', 'ready', 'failed')),

  -- The living document. Edits write back here, which is what makes the review
  -- step a re-render rather than a regeneration.
  exam_json             JSONB,
  -- The model's first answer, frozen. The gap between this and exam_json is the
  -- only unprompted signal we will ever get on whether the prompts are good.
  original_exam_json    JSONB,
  -- Her ticks, as path ids into exam_json. NULL means not chosen yet, so all of
  -- them; '[]' means she genuinely unticked every one. The distinction matters.
  selected_question_ids JSONB,

  question_count        INTEGER,
  total_marks           INTEGER,
  file_r2_key           TEXT,
  -- V1.4.2. NULL when she did not ask for a key, or when the paper
  -- predates the column. Absence means "we cannot hand it over", never "it was
  -- not generated".
  answer_key_r2_key     TEXT,

  error_code            TEXT,     -- NO_CONTENT | BAD_JSON | TRUNCATED | RENDER_FAILED | …
  error_detail          TEXT,

  model                 TEXT,
  input_tokens          INTEGER,
  output_tokens         INTEGER,

  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ready_at              TIMESTAMPTZ,
  edited_at             TIMESTAMPTZ,

  -- V1.5.6. The version this row was edited from; NULL = generated (version 1).
  -- A version keeps its parent's request_id and attempt, so request_id groups
  -- the family and the version number is derived, never stored.
  edited_from           UUID REFERENCES assessment_papers(id),

  -- V1.6.18. Mirrors assessment_requests.paper_kind.
  paper_kind            TEXT NOT NULL DEFAULT 'chapter'
                          CHECK (paper_kind IN ('chapter', 'topic', 'pattern')),

  CONSTRAINT assessment_papers_edited_from_not_self
    CHECK (edited_from IS NULL OR edited_from <> id)
);

-- V1.5.6: uniqueness covers generated rows only — a version inherits its
-- parent's attempt.
CREATE UNIQUE INDEX IF NOT EXISTS uq_assessment_papers_request_attempt_generated
  ON assessment_papers (request_id, attempt) WHERE edited_from IS NULL;

CREATE INDEX IF NOT EXISTS idx_assessment_papers_edited_from
  ON assessment_papers (edited_from) WHERE edited_from IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_assessment_papers_request
  ON assessment_papers (request_id, attempt DESC);

-- The watchdog's index: jobs still in flight, oldest first. Partial, because the
-- rows it looks for are a handful and the ready ones are all of them.
CREATE INDEX IF NOT EXISTS idx_assessment_papers_inflight
  ON assessment_papers (created_at)
  WHERE status IN ('queued', 'generating');

COMMENT ON TABLE assessment_requests IS
  'One row per assessment a teacher asked us to build. Owner: NIETE bot team.';
COMMENT ON TABLE assessment_papers IS
  'One row per attempt at building it. A retry is a new row, so a failure stays '
  'visible. Owner: NIETE bot team.';
COMMENT ON COLUMN assessment_papers.selected_question_ids IS
  'Internal. Path ids into exam_json. NULL = not chosen yet (all questions kept); '
  '[] = she unticked every one.';
COMMENT ON COLUMN assessment_papers.error_detail IS
  'Internal. Never write a name, phone number or CNIC here.';
COMMENT ON COLUMN assessment_papers.edited_from IS
  'Internal. The version this one was edited from (NULL = generated, i.e. version 1). '
  'A version keeps its parent''s request_id and attempt. exam_json of a ready row is '
  'never rewritten; removed questions stay in it flagged "removed": true.';

-- =============================================================================
-- assessment_topics: the topics inside a chapter, for topic-wise papers (migration V1.6.18; RLS V1.6.19)
-- Loaded from the curriculum matrix by the topic importer. Curriculum metadata only, no personal data.
-- The bot reads it with the service role; RLS is on with no policies.
-- =============================================================================
CREATE TABLE IF NOT EXISTS assessment_topics (
  topic_id          TEXT PRIMARY KEY,
  grade             INTEGER,
  subject           TEXT,
  chapter_number    INTEGER,
  chapter_title     TEXT,
  name              TEXT,
  heading           TEXT,
  heading_order     INTEGER,
  sort_order        INTEGER,
  pages             INTEGER[],
  slo_codes         TEXT[],
  slo_descriptions  TEXT[],
  days              INTEGER[],
  is_current        BOOLEAN NOT NULL DEFAULT true,
  matrix_version    TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Whose book these topics belong to (V1.8.6, bd-97daxo.4). A non-ICT topic_id starts with its curriculum (nbf_snc_...).
  curriculum        TEXT NOT NULL DEFAULT 'ict'
);

CREATE INDEX IF NOT EXISTS idx_assessment_topics_current
  ON assessment_topics (grade, subject, chapter_number)
  WHERE is_current;

ALTER TABLE assessment_topics ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- lp_feedback: the 6-12 lane's lesson identity (migration V1.3.5)
--
-- HERE, at the end, and not inside the `lp_feedback` table definition several
-- thousand lines above: the foreign key points at `niete_lp612_segments`, which
-- is declared later in this file. Adding it to the table body would make a fresh
-- `npm run bootstrap:db` fail on a table that does not exist yet.
-- (Wording note: this comment deliberately avoids the two-word DDL phrase — the
--  schema-production-parity guard greps the whole file for it, prose included.)
--
-- Anti-sprawl (rule 15): ONE nullable column on a table that already holds
-- exactly this shape, rather than a second feedback table. The full list of what
-- was ruled out lives in the migration:
-- infrastructure/supabase/migrations/V1.3.5__lp612_teacher_feedback.sql
--
-- This block is the reason bd-pfest existed: a column that ships only in a
-- migration is invisible to bootstrap, and a fresh clone then runs code that
-- inserts a column its database has never heard of.
-- =============================================================================

ALTER TABLE lp_feedback
  ADD COLUMN IF NOT EXISTS lp612_segment_id TEXT
  REFERENCES niete_lp612_segments(segment_id) ON DELETE SET NULL;

COMMENT ON COLUMN lp_feedback.lp612_segment_id IS
  'The 6-12 lesson this verdict is about (niete_lp612_segments.segment_id). NULL for every K-5 '
  'row, where lesson_plan_id carries the identity instead. Set together with '
  'lp_variant = ''lp612_en'' | ''lp612_ur'', which is the lane + document-language discriminator.';

CREATE INDEX IF NOT EXISTS idx_lp_feedback_lp612_segment
  ON lp_feedback (lp612_segment_id, created_at DESC)
  WHERE lp612_segment_id IS NOT NULL;

-- Survey Q2 — what she DID with the lesson. Mirrors
-- bot/database/migrations/add_lp_feedback_used_in_class.sql (bd-vw0aj); lives here too because
-- `npm run bootstrap:db` applies THIS file and never reads that directory, so without these lines
-- a fresh clone runs code that writes a column its database does not have (the bd-pfest class).
-- One line on purpose: tests/setup/column-completeness.test.js matches
-- `ALTER TABLE <t> ADD COLUMN` on a single line, so a wrapped one is invisible to it and the
-- column reads as missing from the schema even though it is right here.
ALTER TABLE lp_feedback ADD COLUMN IF NOT EXISTS used_in_class TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'lp_feedback_used_in_class_chk'
  ) THEN
    ALTER TABLE lp_feedback
      ADD CONSTRAINT lp_feedback_used_in_class_chk
      CHECK (used_in_class IS NULL OR used_in_class IN ('taught', 'planned', 'not_yet'));
  END IF;
END $$;

COMMENT ON COLUMN lp_feedback.used_in_class IS
  'Survey Q2: taught | planned | not_yet. Asked on a thumbs-up in BOTH lanes — the voicenote '
  'bundle (bd-vw0aj) and the PDF-only 6-12 lane (bd-b708h). NULL = she tapped a thumbs-down, or '
  'has not answered yet. The only column separating "an artefact was produced" from "a lesson was '
  'taught", and the only delivery signal the 6-12 lane has at all.';

-- The assessment survey (V1.9.4): which paper a verdict is about. One line for the
-- column-completeness guard, as above.
ALTER TABLE lp_feedback ADD COLUMN IF NOT EXISTS assessment_paper_id UUID REFERENCES assessment_papers(id) ON DELETE SET NULL;

COMMENT ON COLUMN lp_feedback.assessment_paper_id IS
  'The assessment paper this verdict is about (assessment_papers.id). NULL for every lesson-plan row. Set '
  'together with lp_variant = ''assessment_en'' | ''assessment_ur'', the lane + language discriminator.';

CREATE INDEX IF NOT EXISTS idx_lp_feedback_assessment_paper
  ON lp_feedback (assessment_paper_id, created_at DESC)
  WHERE assessment_paper_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';


-- =============================================================================
-- Transcript quiz (post-coaching quiz written from the lesson recording).
-- Additive reconcile on `quizzes`: the coaching session a quiz was written
-- from, the language its questions are in, and a jsonb bag for the lesson
-- digest / model / cost / PDF key. Three new lifecycle statuses (offered,
-- declined, skipped). One transcript quiz per coaching session, enforced by a
-- unique partial index that is also the pipeline's idempotency anchor.
-- Mirrors bot/database/migrations/transcript_quiz.sql (applied to staging
-- 2026-09-05); lives here too so a fresh bootstrap sees the columns.
-- =============================================================================

ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS coaching_session_id UUID REFERENCES coaching_sessions(id) ON DELETE SET NULL;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE quizzes DROP CONSTRAINT IF EXISTS quizzes_status_check;
ALTER TABLE quizzes ADD CONSTRAINT quizzes_status_check CHECK (
  status = ANY (ARRAY['generating','ready','sent','report_sent','failed','cancelled',
                      'offered','declined','skipped'])
);

CREATE UNIQUE INDEX IF NOT EXISTS quizzes_one_transcript_quiz_per_session
  ON quizzes (coaching_session_id) WHERE quiz_source = 'transcript';

CREATE INDEX IF NOT EXISTS quizzes_teacher_recent
  ON quizzes (teacher_id, created_at DESC);

COMMENT ON COLUMN quizzes.coaching_session_id IS
  'The self-coaching session this quiz was written from (quiz_source = ''transcript''). NULL for lesson_plan and video quizzes.';
COMMENT ON COLUMN quizzes.language IS
  'Language of the QUESTIONS (''ur'' | ''en''), decided by the subject rule in code, never by the market default.';
COMMENT ON COLUMN quizzes.meta IS
  'Transcript-quiz state that is not a column: the lesson digest (SLOs, taught level, key terms), resolved grade + source, model + cost, share code, PDF R2 key, offer/decline/nudge timestamps.';


-- =============================================================================
-- /roster hand-over: name the class teacher of a saved class from the roster view
-- Mirrors bot/database/migrations/roster_hand_over_class.sql (the applied form).
-- Kept here so the canonical schema stays complete; both are idempotent.
-- =============================================================================

-- roster_hand_over_class — a coach names the class teacher of a class that is
-- already saved, from the saved-roster view of /roster.
--
-- WHY THIS EXISTS. A scan where the coach chose "Not listed" writes no
-- class_teachers row, and /class and /attendance list only classes a teacher is
-- assigned to — so the class is invisible to everyone. Measured on production
-- (15 Sep 2026): 19 such classes, 727 children. The only repair was to
-- photograph the register again. This function is the repair without the photo.
--
-- WHAT ONE HAND-OVER IS — all of it, or none of it, in ONE transaction:
--   1. her class_teachers row, is_class_teacher = true (the previous holder of
--      the role, if any, keeps their assignment but loses the flag: the partial
--      unique index allows one prime-responsible teacher per class);
--   2. her legacy attendance mirror (student_lists) — ADOPTED when she already
--      has an active list of the same name in the same year (the unique index
--      on (user_id, lower(class_name), academic_year) WHERE is_active would
--      otherwise refuse the insert), else written, and linked by class_id;
--   3. every child actively enrolled in the class repointed to HER list
--      (students.list_id is a single FK; attendance reads exactly that);
--   4. the fallback mirrors retired: the coach's/principal's (any leader role),
--      and the outgoing class teacher's. Attendance history keys on list_id and
--      the rows are deactivated, never deleted.
--
-- SCOPE. The class must be active and, when p_school_id is given, belong to
-- that school — the caller passes the school it is currently working in, so a
-- class id that arrived in a Flow payload cannot reach another school's roster.
-- The teacher must be a users row that is not a leader: a coach cannot be made
-- a class teacher through here.
--
-- LOCK. The SAME per-class advisory key as roster_import_students and
-- roster_apply_edits, so a hand-over cannot interleave with a save or an edit
-- of the same class.
--
-- LEDGER. `p_actor` is the acting user. It is set into `app.actor` for this
-- transaction so the row-history triggers (record_history.actor) attribute every
-- row this function changes to a real person rather than to the service role.
-- No audit table of its own: the ledger is record_history.
--
-- Errors are VALUES ('unknown_class', 'wrong_school', 'unknown_teacher',
-- 'not_a_teacher', 'unknown_grade') — the caller is a Flow endpoint that turns
-- them into a sentence on a screen.

CREATE OR REPLACE FUNCTION public.roster_hand_over_class(
  p_class_id uuid,
  p_school_id uuid,
  p_teacher_user_id uuid,
  p_actor uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_ordinal int;
  v_label text;
  v_role text;
  v_prev uuid;
  v_assignment uuid;
  v_list uuid;
  v_adopted boolean := false;
  v_adopted_from uuid;
  v_repointed int := 0;
  v_retired int := 0;
  v_already boolean := false;
BEGIN
  IF p_class_id IS NULL OR p_teacher_user_id IS NULL OR p_actor IS NULL THEN
    RAISE EXCEPTION 'roster_hand_over_class: p_class_id, p_teacher_user_id and p_actor are required';
  END IF;

  -- Who is doing this, for the row-history ledger (transaction-local).
  PERFORM set_config('app.actor', p_actor::text, true);

  PERFORM set_config('lock_timeout', '5000', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('roster_import:' || p_class_id::text, 0));

  SELECT * INTO v_class FROM classes WHERE id = p_class_id AND is_active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'unknown_class');
  END IF;
  IF p_school_id IS NOT NULL AND v_class.school_id <> p_school_id THEN
    RETURN jsonb_build_object('error', 'wrong_school');
  END IF;

  SELECT role INTO v_role FROM users WHERE id = p_teacher_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'unknown_teacher');
  END IF;
  IF v_role IN ('school_leader', 'supervisor', 'coach', 'principal', 'aeo') THEN
    RETURN jsonb_build_object('error', 'not_a_teacher');
  END IF;

  SELECT ordinal INTO v_ordinal FROM grade_levels WHERE code = v_class.grade_code;
  IF v_ordinal IS NULL THEN
    RETURN jsonb_build_object('error', 'unknown_grade');
  END IF;

  -- The legacy list name, exactly as ClassService.mirrorLabel writes it.
  v_label := CASE WHEN v_ordinal = 0 THEN 'Early Years' ELSE 'Grade ' || v_ordinal END;
  IF v_class.section IS NOT NULL THEN v_label := v_label || ' - ' || v_class.section; END IF;
  IF v_class.shift_code <> 'morning' THEN v_label := v_label || ' (' || v_class.shift_code || ')'; END IF;

  -- 1. The role. Whoever held it before keeps their assignment, loses the flag.
  SELECT teacher_user_id INTO v_prev FROM class_teachers
  WHERE class_id = p_class_id AND is_active AND is_class_teacher
    AND teacher_user_id <> p_teacher_user_id
  LIMIT 1;
  IF v_prev IS NOT NULL THEN
    UPDATE class_teachers SET is_class_teacher = false, updated_at = now()
    WHERE class_id = p_class_id AND teacher_user_id = v_prev AND is_active;
  END IF;

  SELECT id, is_class_teacher INTO v_assignment, v_already FROM class_teachers
  WHERE class_id = p_class_id AND teacher_user_id = p_teacher_user_id AND is_active
  LIMIT 1;
  IF v_assignment IS NULL THEN
    INSERT INTO class_teachers (class_id, teacher_user_id, is_class_teacher, assigned_on, is_active)
    VALUES (p_class_id, p_teacher_user_id, true, current_date, true)
    RETURNING id INTO v_assignment;
    v_already := false;
  ELSIF NOT v_already THEN
    UPDATE class_teachers SET is_class_teacher = true, updated_at = now() WHERE id = v_assignment;
  END IF;

  -- 2. Her mirror: linked already → same-name list adopted → else written.
  SELECT id INTO v_list FROM student_lists
  WHERE user_id = p_teacher_user_id AND class_id = p_class_id AND is_active
  ORDER BY created_at LIMIT 1;
  IF v_list IS NULL THEN
    SELECT id, class_id INTO v_list, v_adopted_from FROM student_lists
    WHERE user_id = p_teacher_user_id AND is_active
      AND academic_year = v_class.session_code
      AND lower(class_name) = lower(v_label)
    ORDER BY created_at LIMIT 1;
    IF v_list IS NOT NULL THEN
      UPDATE student_lists SET class_id = p_class_id, updated_at = now() WHERE id = v_list;
      v_adopted := true;
    ELSE
      INSERT INTO student_lists (user_id, class_name, section, academic_year, class_id, is_active)
      VALUES (p_teacher_user_id, v_label, v_class.section, v_class.session_code, p_class_id, true)
      RETURNING id INTO v_list;
    END IF;
  END IF;

  -- 3. The children follow her list.
  UPDATE students s
  SET list_id = v_list, updated_at = now()
  FROM class_enrollments e
  WHERE e.class_id = p_class_id AND e.is_active AND e.student_id = s.id
    AND s.list_id IS DISTINCT FROM v_list;
  GET DIAGNOSTICS v_repointed = ROW_COUNT;

  -- 4. The fallback mirrors retire: any leader's, and the outgoing class teacher's.
  UPDATE student_lists l
  SET is_active = false, updated_at = now()
  FROM users u
  WHERE l.class_id = p_class_id AND l.is_active AND l.id <> v_list
    AND u.id = l.user_id
    AND (u.role IN ('school_leader', 'supervisor', 'coach', 'principal', 'aeo')
         OR (v_prev IS NOT NULL AND u.id = v_prev));
  GET DIAGNOSTICS v_retired = ROW_COUNT;

  -- Counts from truth, on every list this touched.
  UPDATE student_lists l
  SET student_count = (SELECT count(*) FROM students WHERE list_id = l.id AND is_active),
      updated_at = now()
  WHERE l.id = v_list OR l.class_id = p_class_id;

  RETURN jsonb_build_object(
    'class_id', p_class_id,
    'teacher_user_id', p_teacher_user_id,
    'assignment_id', v_assignment,
    'already_class_teacher', v_already,
    'previous_class_teacher_user_id', v_prev,
    'list_id', v_list,
    'list_adopted', v_adopted,
    'list_adopted_from_class_id', v_adopted_from,
    'repointed', v_repointed,
    'retired_mirrors', v_retired,
    'label', v_label);
END;
$$;

REVOKE ALL ON FUNCTION public.roster_hand_over_class(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.roster_hand_over_class(uuid, uuid, uuid, uuid)
  TO service_role;


-- =============================================================================
-- /roster change class details: grade / section / shift edit with the twin-class
-- refuse-or-merge. Mirrors bot/database/migrations/roster_change_class_details.sql
-- (the applied form). Adds classes.merged_into_class_id (nullable, no index).
-- =============================================================================

-- roster_change_class_details — a coach changes a saved class's grade, section
-- or shift from the saved-roster view of /roster, with the twin-class
-- refuse-or-merge.
--
-- WHY. Grade, section and shift ARE the class identity: classes is unique on
-- (school, grade, COALESCE(section,''), shift, session) WHERE is_active. A change
-- is therefore one of two things:
--
--   RENAME IN PLACE — the target identity is free. The row is updated and nothing
--   else moves, because children (class_enrollments), attendance history (via the
--   legacy list's class_id) and class_teachers all key on the class id. The legacy
--   mirrors' class_name is renamed to match, where the owner's unique name index
--   allows it.
--
--   COLLISION — an active class with the target identity already exists (13 such
--   twins are known on production: the same class scanned twice under two
--   spellings). This is NEVER merged silently. Without p_merge the function writes
--   nothing and answers 'collision' with the existing class id, its child count and
--   this class's count, so the screen can name it and ask. With p_merge it moves
--   every ACTIVE enrolment of the source into the existing class (a child already
--   in the target has her source enrolment CLOSED as a roster_correction — she is
--   the same child scanned twice, and closing is what the edit screen would do), a
--   roll the target already holds is dropped from the moved row rather than
--   refusing the child, the source's teachers keep a foothold on the target (never
--   as class teacher when the target has one), the source's mirrors are retired
--   (or, when the target has none, ONE of them is re-linked so attendance keeps a
--   list), and the source class is CLOSED with a reason: is_active = false and
--   merged_into_class_id = the target. Nothing is deleted anywhere.
--
-- SCHEMA (rule 15, live schema read on the sandbox before writing this): classes
-- has no column that can say "this class was folded into that one". The ledger
-- records who and when, but not into what — and a merged class with no pointer is
-- the twin problem in a new shape. ONE nullable column, no index, same pattern as
-- students.merged_into: merged_into_class_id.
--
-- LOCK. The SAME per-class advisory key as roster_import_students /
-- roster_apply_edits / roster_hand_over_class, taken on BOTH classes in id order
-- when merging so two coaches merging twins into each other cannot deadlock.
--
-- LEDGER. p_actor is the acting user, set into app.actor for the transaction so
-- record_history attributes every row this function changes to a real person.
--
-- Errors are VALUES: unknown_class, wrong_school, unknown_grade, unknown_section,
-- unknown_shift, missing_actor.

ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS merged_into_class_id uuid REFERENCES public.classes(id);
COMMENT ON COLUMN public.classes.merged_into_class_id IS
  'Set when this class was closed by folding it into another (twin-class merge from /roster). '
  'is_active is false on such a row; its enrolments moved to the class named here. Never deleted.';

CREATE OR REPLACE FUNCTION public.roster_change_class_details(
  p_class_id uuid,
  p_school_id uuid,
  p_grade_code text,
  p_section text,
  p_shift_code text,
  p_actor uuid,
  p_merge boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_target classes%ROWTYPE;
  v_section text;
  v_shift text;
  v_ordinal int;
  v_label text;
  v_target_label text;
  v_source_count int;
  v_target_count int;
  v_mirrors int := 0;
  v_moved int := 0;
  v_closed int := 0;
  v_teachers int := 0;
  v_target_list uuid;
  v_target_ct uuid;
  v_first uuid;
  v_second uuid;
BEGIN
  IF p_class_id IS NULL OR p_actor IS NULL THEN
    RAISE EXCEPTION 'roster_change_class_details: p_class_id and p_actor are required';
  END IF;

  PERFORM set_config('app.actor', p_actor::text, true);
  PERFORM set_config('lock_timeout', '5000', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('roster_import:' || p_class_id::text, 0));

  SELECT * INTO v_class FROM classes WHERE id = p_class_id AND is_active;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'unknown_class'); END IF;
  IF p_school_id IS NOT NULL AND v_class.school_id <> p_school_id THEN
    RETURN jsonb_build_object('error', 'wrong_school');
  END IF;

  -- Vocabulary, exactly as createClass checks it: seeded grade, seeded section
  -- (normalised: upper, trimmed, NULL when blank), seeded shift.
  SELECT ordinal INTO v_ordinal FROM grade_levels WHERE code = p_grade_code AND is_active;
  IF v_ordinal IS NULL THEN RETURN jsonb_build_object('error', 'unknown_grade'); END IF;
  v_section := nullif(upper(btrim(coalesce(p_section, ''))), '');
  IF v_section IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sections WHERE code = v_section AND is_active) THEN
    RETURN jsonb_build_object('error', 'unknown_section');
  END IF;
  v_shift := coalesce(nullif(btrim(coalesce(p_shift_code, '')), ''), 'morning');
  IF NOT EXISTS (SELECT 1 FROM shifts WHERE code = v_shift AND is_active) THEN
    RETURN jsonb_build_object('error', 'unknown_shift');
  END IF;

  v_label := CASE WHEN v_ordinal = 0 THEN 'Early Years' ELSE 'Grade ' || v_ordinal END;
  IF v_section IS NOT NULL THEN v_label := v_label || ' - ' || v_section; END IF;
  IF v_shift <> 'morning' THEN v_label := v_label || ' (' || v_shift || ')'; END IF;

  IF v_class.grade_code = p_grade_code
     AND coalesce(v_class.section, '') = coalesce(v_section, '')
     AND v_class.shift_code = v_shift THEN
    RETURN jsonb_build_object('action', 'unchanged', 'class_id', p_class_id, 'label', v_label);
  END IF;

  SELECT count(*) INTO v_source_count FROM class_enrollments WHERE class_id = p_class_id AND is_active;

  SELECT * INTO v_target FROM classes
  WHERE school_id = v_class.school_id AND grade_code = p_grade_code
    AND coalesce(section, '') = coalesce(v_section, '')
    AND shift_code = v_shift AND session_code = v_class.session_code
    AND is_active AND id <> p_class_id
  LIMIT 1;

  -- ---------------------------------------------------------------- rename
  IF v_target.id IS NULL THEN
    UPDATE classes
    SET grade_code = p_grade_code, section = v_section, shift_code = v_shift, updated_at = now()
    WHERE id = p_class_id;

    -- The legacy lists follow the name, unless the owner already has an active
    -- list of that name in that year (the unique index would refuse it).
    UPDATE student_lists l
    SET class_name = v_label, section = v_section, updated_at = now()
    WHERE l.class_id = p_class_id AND l.is_active
      AND NOT EXISTS (SELECT 1 FROM student_lists o
                      WHERE o.user_id = l.user_id AND o.is_active AND o.id <> l.id
                        AND o.academic_year = l.academic_year
                        AND lower(o.class_name) = lower(v_label));
    GET DIAGNOSTICS v_mirrors = ROW_COUNT;

    RETURN jsonb_build_object('action', 'renamed', 'class_id', p_class_id, 'label', v_label,
      'mirrors_renamed', v_mirrors, 'source_count', v_source_count);
  END IF;

  -- ------------------------------------------------------------- collision
  SELECT count(*) INTO v_target_count FROM class_enrollments WHERE class_id = v_target.id AND is_active;
  v_target_label := v_label;

  IF NOT p_merge THEN
    RETURN jsonb_build_object('action', 'collision', 'class_id', p_class_id,
      'existing_class_id', v_target.id, 'existing_label', v_target_label,
      'existing_count', v_target_count, 'source_count', v_source_count);
  END IF;

  -- ----------------------------------------------------------------- merge
  -- Both classes locked, smaller id first, so two merges cannot deadlock.
  IF v_target.id < p_class_id THEN v_first := v_target.id; v_second := p_class_id;
  ELSE v_first := p_class_id; v_second := v_target.id; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('roster_import:' || v_first::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('roster_import:' || v_second::text, 0));

  -- A child already in the target: her source enrolment closes. She was scanned
  -- twice; closing is the correction, and it says so.
  UPDATE class_enrollments s
  SET is_active = false, left_on = current_date, outcome = 'roster_correction', updated_at = now()
  WHERE s.class_id = p_class_id AND s.is_active
    AND EXISTS (SELECT 1 FROM class_enrollments t
                WHERE t.class_id = v_target.id AND t.student_id = s.student_id AND t.is_active);
  GET DIAGNOSTICS v_closed = ROW_COUNT;

  -- Everyone else moves. A roll the target already holds is dropped, not the child.
  UPDATE class_enrollments s
  SET class_id = v_target.id,
      roll_number = CASE WHEN s.roll_number IS NOT NULL AND EXISTS (
                      SELECT 1 FROM class_enrollments t
                      WHERE t.class_id = v_target.id AND t.is_active AND t.roll_number = s.roll_number)
                    THEN NULL ELSE s.roll_number END,
      updated_at = now()
  WHERE s.class_id = p_class_id AND s.is_active;
  GET DIAGNOSTICS v_moved = ROW_COUNT;

  -- The target's attendance list: its class teacher's, else any active one, else
  -- ONE of the source's is re-linked so the children keep a register.
  SELECT teacher_user_id INTO v_target_ct FROM class_teachers
  WHERE class_id = v_target.id AND is_active AND is_class_teacher LIMIT 1;
  SELECT id INTO v_target_list FROM student_lists
  WHERE class_id = v_target.id AND is_active
  ORDER BY (user_id = v_target_ct) DESC NULLS LAST, created_at
  LIMIT 1;
  IF v_target_list IS NULL THEN
    SELECT id INTO v_target_list FROM student_lists
    WHERE class_id = p_class_id AND is_active ORDER BY created_at LIMIT 1;
    IF v_target_list IS NOT NULL THEN
      UPDATE student_lists SET class_id = v_target.id, class_name = v_target_label, section = v_section, updated_at = now()
      WHERE id = v_target_list;
    END IF;
  END IF;

  -- The source's children follow the target's list; the source's other mirrors retire.
  IF v_target_list IS NOT NULL THEN
    UPDATE students st
    SET list_id = v_target_list, updated_at = now()
    FROM class_enrollments e
    WHERE e.class_id = v_target.id AND e.is_active AND e.student_id = st.id
      AND (st.list_id IS NULL OR st.list_id IN (SELECT id FROM student_lists WHERE class_id = p_class_id));
  END IF;
  UPDATE student_lists SET is_active = false, updated_at = now()
  WHERE class_id = p_class_id AND is_active AND id IS DISTINCT FROM v_target_list;
  UPDATE student_lists l
  SET student_count = (SELECT count(*) FROM students WHERE list_id = l.id AND is_active), updated_at = now()
  WHERE l.class_id IN (p_class_id, v_target.id) OR l.id = v_target_list;

  -- Teachers: a foothold on the target for each, never the class-teacher role
  -- when the target already has one; the source assignments close.
  INSERT INTO class_teachers (class_id, teacher_user_id, is_class_teacher, assigned_on, is_active)
  SELECT v_target.id, s.teacher_user_id,
         (v_target_ct IS NULL AND s.is_class_teacher), current_date, true
  FROM class_teachers s
  WHERE s.class_id = p_class_id AND s.is_active
    AND NOT EXISTS (SELECT 1 FROM class_teachers t
                    WHERE t.class_id = v_target.id AND t.teacher_user_id = s.teacher_user_id AND t.is_active);
  GET DIAGNOSTICS v_teachers = ROW_COUNT;
  UPDATE class_teachers
  SET is_active = false, is_class_teacher = false, ended_on = current_date, updated_at = now()
  WHERE class_id = p_class_id AND is_active;

  -- The source closes, and says where it went.
  UPDATE classes
  SET is_active = false, merged_into_class_id = v_target.id, updated_at = now()
  WHERE id = p_class_id;

  SELECT count(*) INTO v_target_count FROM class_enrollments WHERE class_id = v_target.id AND is_active;

  RETURN jsonb_build_object('action', 'merged', 'class_id', p_class_id,
    'target_class_id', v_target.id, 'label', v_target_label,
    'moved', v_moved, 'closed_duplicates', v_closed, 'teachers_moved', v_teachers,
    'target_count', v_target_count, 'target_list_id', v_target_list);
END;
$$;

REVOKE ALL ON FUNCTION public.roster_change_class_details(uuid, uuid, text, text, text, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.roster_change_class_details(uuid, uuid, text, text, text, uuid, boolean)
  TO service_role;


-- And the cache reload LAST, per infrastructure/CLAUDE.md: the NOTIFY several hundred lines above
-- predates this DDL, so without one here a fresh bootstrap would create the column and leave
-- PostgREST unable to see it — which is a 400 on the first insert, not an obvious schema error.
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- roster_class_timeline — one class's history from record_history, with the acting
-- person resolved. Mirrors bot/database/migrations/row_history_actor.sql (the applied form).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.roster_class_timeline(p_class_id uuid)
RETURNS TABLE (
  changed_at   timestamptz,
  txid         bigint,
  table_name   text,
  row_id       text,
  op           text,
  changed_cols text[],
  old_vals     jsonb,
  new_vals     jsonb,
  actor        text,
  actor_source text,
  actor_name   text,
  actor_role   text,
  subject      text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH cid AS (SELECT p_class_id::text AS t),
  keys AS (
    SELECT 'classes'::text AS table_name, p_class_id::text AS row_id
    UNION ALL SELECT 'class_teachers',    ct.id::text FROM class_teachers ct    WHERE ct.class_id = p_class_id
    UNION ALL SELECT 'class_enrollments', ce.id::text FROM class_enrollments ce WHERE ce.class_id = p_class_id
    UNION ALL SELECT 'student_lists',     sl.id::text FROM student_lists sl     WHERE sl.class_id = p_class_id
    UNION ALL SELECT 'students',          ce.student_id::text FROM class_enrollments ce WHERE ce.class_id = p_class_id
  ),
  hits AS (
    SELECT h.* FROM record_history h JOIN keys k ON k.table_name = h.table_name AND k.row_id = h.row_id
    UNION
    SELECT h.* FROM record_history h, cid
     WHERE h.table_name IN ('class_teachers','class_enrollments','student_lists')
       AND (h.new_vals ->> 'class_id' = cid.t OR h.old_vals ->> 'class_id' = cid.t)
  )
  SELECT
    h.changed_at, h.txid, h.table_name, h.row_id, h.op, h.changed_cols, h.old_vals, h.new_vals,
    h.actor, h.actor_source,
    u.name AS actor_name, u.role AS actor_role,
    CASE h.table_name
      WHEN 'students'          THEN (SELECT s.student_name FROM students s WHERE s.id::text = h.row_id)
      WHEN 'class_enrollments' THEN (SELECT s.student_name FROM class_enrollments ce JOIN students s ON s.id = ce.student_id WHERE ce.id::text = h.row_id)
      WHEN 'class_teachers'    THEN (SELECT tu.name FROM class_teachers ct JOIN users tu ON tu.id = ct.teacher_user_id WHERE ct.id::text = h.row_id)
      WHEN 'student_lists'     THEN (SELECT lu.name FROM student_lists sl JOIN users lu ON lu.id = sl.user_id WHERE sl.id::text = h.row_id)
      ELSE NULL
    END AS subject
  FROM hits h
  -- CASE, not AND: the planner may evaluate the cast before the regex guard and
  -- fail on 'authenticator'. CASE guarantees the order.
  LEFT JOIN users u
    ON u.id = CASE WHEN h.actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   THEN h.actor::uuid END
  ORDER BY h.changed_at, h.id
$$;

REVOKE ALL ON FUNCTION public.roster_class_timeline(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.roster_class_timeline(uuid) TO service_role;

-- ─── users soft delete (migration V1.4.6) — the one retirement convention ────
-- Mirrors infrastructure/supabase/migrations/V1.4.6__soft_delete_convention.sql: the
-- add_soft_delete(table) helper, and what it does to `users`. The three columns are
-- spelled out rather than left to the helper call, so a fresh install and the
-- text-based conformance guards both see them; the statements are exactly the ones
-- add_soft_delete('users') executes, so either order is a no-op on the other.
CREATE OR REPLACE FUNCTION add_soft_delete(p_table text)
RETURNS void
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = p_table
  ) THEN
    RAISE EXCEPTION 'add_soft_delete: no such table %', p_table;
  END IF;

  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_at timestamptz', p_table);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_reason text', p_table);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_by text', p_table);

  -- Partial: almost every row is live, so the index only carries tombstones.
  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS %I ON %I (deleted_at) WHERE deleted_at IS NOT NULL',
    'idx_' || p_table || '_deleted_at', p_table);

  EXECUTE format(
    'COMMENT ON COLUMN %I.deleted_at IS %L', p_table,
    'Soft delete: when this row was retired. NULL = live. Read it through '
    'bot/shared/utils/soft-delete.js (isDeleted/liveOnly), never by hand.');
  EXECUTE format(
    'COMMENT ON COLUMN %I.deleted_reason IS %L', p_table,
    'Soft delete: why, as a short machine token (e.g. phone_change_merge).');
  EXECUTE format(
    'COMMENT ON COLUMN %I.deleted_by IS %L', p_table,
    'Soft delete: who (actor id) or what (process name) retired it.');
END;
$fn$;

COMMENT ON FUNCTION add_soft_delete(text) IS
  'Add the three-column soft-delete convention to a table. One line per table: '
  'SELECT add_soft_delete(''schools'');

ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_reason text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_by text;
-- Partial: almost every row is live, so the index only carries tombstones.
CREATE INDEX IF NOT EXISTS idx_users_deleted_at ON users (deleted_at) WHERE deleted_at IS NOT NULL;
COMMENT ON COLUMN users.deleted_at IS
  'Soft delete: when this row was retired. NULL = live. Read it through bot/shared/utils/soft-delete.js (isDeleted/liveOnly), never by hand.';
COMMENT ON COLUMN users.deleted_reason IS
  'Soft delete: why, as a short machine token (e.g. phone_change_merge).';
COMMENT ON COLUMN users.deleted_by IS
  'Soft delete: who (actor id) or what (process name) retired it.';

-- ─── niete_lp_asset_sources (migration V1.5.2) — the served lesson's slide script ──
-- Mirrors infrastructure/supabase/migrations/V1.5.2__lp_asset_sources.sql so a clone
-- bootstrapped from this file has the table the LP-born quiz reads its source from.
-- One row per lesson asset; the version triple is the upsert key, and `verified` says
-- how the script is known to belong to that PDF.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: the slide script behind a K-5 asset. Target: the one lesson-files table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_asset_sources (
  asset_id      uuid PRIMARY KEY REFERENCES niete_lp_assets(id) ON DELETE CASCADE,
  lesson_id     text NOT NULL,
  version_stamp text NOT NULL,
  content_hash  text NOT NULL,
  slide_script  jsonb NOT NULL,
  source_url    text,
  verified      text NOT NULL,            -- 'upload' | 'backfill:link' | 'backfill:link+ocr'
  ingested_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT niete_lp_asset_sources_version_uniq UNIQUE (lesson_id, version_stamp, content_hash)
);

CREATE INDEX IF NOT EXISTS idx_niete_lp_asset_sources_lesson ON niete_lp_asset_sources (lesson_id);

-- ─── teacher_nudges (migration V1.5.3) — scheduled teacher asks ─────────────
-- Mirrors infrastructure/supabase/migrations/V1.5.3__teacher_nudges.sql so a
-- clone bootstrapped from this file has the table the nudge sweeper reads.
CREATE TABLE IF NOT EXISTS teacher_nudges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nudge_date    date NOT NULL,                       -- PKT calendar date
  -- weekly_usage_report: V1.6.12; topic_end_nudge: V1.8.4; coach_weekly_report: V1.8.12. A new kind is a migration on purpose.
  kind          text NOT NULL CHECK (kind IN ('coaching_after_lp','lp_quiz_offer','weekly_usage_report','topic_end_nudge','coach_weekly_report')),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','sending','sent','failed','skipped','expired')),
  scheduled_at  timestamptz NOT NULL,
  sent_at       timestamptz,
  answered_at   timestamptz,
  choice        text,                                -- 'yes' | 'no' | 'ignored' | 'class:<key>'
  context       jsonb NOT NULL DEFAULT '{}'::jsonb,  -- lessons, class groups, skip reason, message ids
  quiz_id       uuid REFERENCES quizzes(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_nudges_one_per_day UNIQUE (user_id, nudge_date, kind)
);

-- The sweeper's due-scan. PARTIAL on status = 'pending' because that is the only
-- state it ever selects, and the partial index stays small as sent rows pile up.
CREATE INDEX IF NOT EXISTS teacher_nudges_due ON teacher_nudges (scheduled_at) WHERE status = 'pending';

-- The per-teacher reads: this week's asks (the weekly cap), yesterday's answer
-- (the declined streak), today's row of the other kind (the "no offer on a day
-- they said yes" rule).
CREATE INDEX IF NOT EXISTS teacher_nudges_user_recent ON teacher_nudges (user_id, nudge_date DESC);

COMMENT ON TABLE teacher_nudges IS
  'One scheduled ask per teacher, per PKT calendar day, per kind. The UNIQUE (user_id, nudge_date, kind) makes cohort building idempotent across worker replicas; the pending -> sending claim makes sending single-flight.';
COMMENT ON COLUMN teacher_nudges.context IS
  'jsonb sidecar: the lessons the ask is about, the class groups offered, skip_reason when status = skipped, error when status = failed, and the WhatsApp message ids once sent. Merged, never replaced, by the services that write it.';
COMMENT ON COLUMN teacher_nudges.choice IS
  'What the teacher tapped: yes | no | ignored | class:<grade>_<subject>. A stable token, never the button title (button copy is translated and changes).';

-- ─── teacher_reminder_optouts (mirror of bot/database/migrations/teacher_reminder_optouts.sql) ─────────────
-- A teacher who replied STOP to the quiz reminder template is never sent it again. Owner notify-org; steward the
-- NIETE bot team. Service role only (RLS on, no policy). Retention: kept while the user exists; deleted with the user.
CREATE TABLE IF NOT EXISTS public.teacher_reminder_optouts (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind          text        NOT NULL CHECK (kind IN ('quiz_reminder_template')),
  opted_out_at  timestamptz NOT NULL DEFAULT now(),
  source        text        NOT NULL CHECK (source IN ('stop_reply')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_reminder_optouts_one_per_kind UNIQUE (user_id, kind)
);
COMMENT ON COLUMN public.teacher_reminder_optouts.user_id IS 'PII: the teacher (users.id) who opted out';
ALTER TABLE public.teacher_reminder_optouts ENABLE ROW LEVEL SECURITY;   -- no policy: service role only


-- ── coaching_sessions: observe (HITL) columns — V1.5.4; live on every database since the HITL port ──
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS observation_type       VARCHAR(30);
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS observer_user_id       UUID;
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS autofill_analysis_data JSONB;
ALTER TABLE coaching_sessions ADD COLUMN IF NOT EXISTS debrief_status         VARCHAR(20);
CREATE INDEX IF NOT EXISTS idx_coaching_sessions_observer_pending
  ON coaching_sessions (observer_user_id, created_at DESC) WHERE observation_type = 'leader_observation';

-- ── quiz_sessions.source: which quiz engine runs a session — from
-- bot/database/migrations/create_video_quiz_tables.sql §5, live on every database
-- that runs video quizzes (same definition and CHECK). 'roster' is the adaptive
-- parent quiz; 'video_solo' / 'share_link' the video engine that runs video,
-- transcript and lesson-plan quizzes. The adaptive engine's state recovery reads
-- only its own ('roster') sessions. ──
ALTER TABLE quiz_sessions ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'roster';
ALTER TABLE quiz_sessions DROP CONSTRAINT IF EXISTS quiz_sessions_source_check;
ALTER TABLE quiz_sessions ADD CONSTRAINT quiz_sessions_source_check
  CHECK (source IN ('roster', 'video_solo', 'share_link'));

-- ── quiz_sessions for the web child quiz — from bot/database/migrations/web_quiz_v1.sql.
-- device_ref: a server-random per-browser id (NULL = a WhatsApp session); a web session
-- has no phone, so parent_phone is nullable. ──
ALTER TABLE quiz_sessions ADD COLUMN IF NOT EXISTS device_ref TEXT;
ALTER TABLE quiz_sessions ALTER COLUMN parent_phone DROP NOT NULL;

-- ── quiz_share_codes — the class link a teacher hands out (from bot/database/migrations/
-- create_video_quiz_tables.sql), with class_id from web_quiz_v2_identity.sql: the class a
-- hand-out was for (NULL = resolved at read time). A child's challenge code is a row whose
-- parent_share_code_id is the teacher's code. ──
CREATE TABLE IF NOT EXISTS quiz_share_codes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT NOT NULL UNIQUE,
  quiz_id         UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  teacher_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id        UUID REFERENCES student_videos(id) ON DELETE SET NULL,
  teacher_name    TEXT,
  topic           TEXT,
  language        TEXT NOT NULL DEFAULT 'en',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  uses_count      INTEGER NOT NULL DEFAULT 0,
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  report_sent_at  TIMESTAMPTZ,
  invited_by_student_id UUID REFERENCES students(id),
  parent_share_code_id  UUID REFERENCES quiz_share_codes(id),
  class_id        uuid REFERENCES classes(id)
);
ALTER TABLE quiz_share_codes ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES classes(id);
CREATE INDEX IF NOT EXISTS idx_quiz_share_codes_teacher ON quiz_share_codes(teacher_user_id);
CREATE INDEX IF NOT EXISTS idx_quiz_share_codes_quiz    ON quiz_share_codes(quiz_id);
CREATE INDEX IF NOT EXISTS idx_quiz_share_codes_report_pending
  ON quiz_share_codes (created_at) WHERE report_sent_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_quiz_share_codes_class ON quiz_share_codes (class_id) WHERE class_id IS NOT NULL;

-- =============================================================================
-- Tables and columns that migrations create and this file had not declared. A clone is
-- bootstrapped from this file alone, so each is mirrored from its migration here;
-- tests/setup/schema-mirrors-migrations.test.js keeps the two in step.
-- (The V1.0.5 nietemigrated_* legacy-import landing tables are deliberately NOT here: only
-- the one-off import from the retired source system writes them and no runtime code reads
-- them.)
-- =============================================================================

-- ─── lesson_plan_catalog (V1.0.4): lesson plans imported from the legacy system ───
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: plans imported from the legacy system. Target: the one lessons table, or retire.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS lesson_plan_catalog (
    id                   BIGSERIAL PRIMARY KEY,
    source               VARCHAR(32) NOT NULL,
    source_row_id        BIGINT NOT NULL,
    source_uuid          UUID,
    grade                TEXT,
    subject              TEXT,
    chapter_title        TEXT,
    content_html         TEXT,
    description          TEXT,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    source_created_at    TIMESTAMPTZ,
    source_modified_at   TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source, source_row_id)
);
CREATE INDEX IF NOT EXISTS idx_lesson_plan_catalog_source ON lesson_plan_catalog(source) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_lesson_plan_catalog_grade_subject ON lesson_plan_catalog(grade, subject) WHERE is_active;

-- ─── supervisor remarks (V1.1.0): a principal's cycle remark on a teacher ─────
-- The cycle overlap guard is an exclusion constraint over a tstzrange, which needs btree_gist.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS evaluation_cycles (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(120) NOT NULL,
    starts_at     TIMESTAMPTZ NOT NULL,
    ends_at       TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT evaluation_cycles_name_unique UNIQUE (name),
    CONSTRAINT evaluation_cycles_range_sane  CHECK (ends_at > starts_at),
    CONSTRAINT evaluation_cycles_no_overlap
        EXCLUDE USING gist (tstzrange(starts_at, ends_at, '[)') WITH &&)
);
CREATE INDEX IF NOT EXISTS idx_evaluation_cycles_window
    ON evaluation_cycles (starts_at, ends_at);

CREATE TABLE IF NOT EXISTS supervisor_remarks (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cycle_id              UUID NOT NULL REFERENCES evaluation_cycles(id),
    teacher_id            UUID NOT NULL REFERENCES users(id),
    principal_user_id     UUID NOT NULL REFERENCES users(id),
    school_id             UUID REFERENCES schools(id),
    comment_text          TEXT,
    comment_audio_id      VARCHAR(128),
    comment_language      VARCHAR(8),
    submitted_at          TIMESTAMPTZ,
    narrative_text        TEXT,
    narrative_generated_at TIMESTAMPTZ,
    narrative_sent_at     TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT supervisor_remarks_teacher_cycle_unique UNIQUE (teacher_id, cycle_id),
    CONSTRAINT supervisor_remarks_no_self CHECK (teacher_id <> principal_user_id)
);
CREATE INDEX IF NOT EXISTS idx_supervisor_remarks_principal_cycle
    ON supervisor_remarks (principal_user_id, cycle_id);
CREATE INDEX IF NOT EXISTS idx_supervisor_remarks_teacher_cycle
    ON supervisor_remarks (teacher_id, cycle_id);
CREATE INDEX IF NOT EXISTS idx_supervisor_remarks_cycle_pending
    ON supervisor_remarks (cycle_id, principal_user_id)
    WHERE submitted_at IS NULL;

CREATE TABLE IF NOT EXISTS supervisor_remark_scores (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    remark_id          UUID NOT NULL REFERENCES supervisor_remarks(id) ON DELETE CASCADE,
    indicator_ordinal  SMALLINT NOT NULL,
    score              SMALLINT NOT NULL,
    answered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT supervisor_remark_scores_unique UNIQUE (remark_id, indicator_ordinal),
    CONSTRAINT supervisor_remark_scores_ordinal_valid CHECK (indicator_ordinal BETWEEN 1 AND 5),
    CONSTRAINT supervisor_remark_scores_score_valid   CHECK (score BETWEEN 1 AND 4)
);
CREATE INDEX IF NOT EXISTS idx_supervisor_remark_scores_remark
    ON supervisor_remark_scores (remark_id);

ALTER TABLE evaluation_cycles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE supervisor_remarks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE supervisor_remark_scores   ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS evaluation_cycles_read_all ON evaluation_cycles;
CREATE POLICY evaluation_cycles_read_all ON evaluation_cycles FOR SELECT USING (true);
DROP POLICY IF EXISTS supervisor_remarks_read_scoped ON supervisor_remarks;
CREATE POLICY supervisor_remarks_read_scoped ON supervisor_remarks
    FOR SELECT USING (
        principal_user_id = auth.uid()
        OR teacher_id = auth.uid()
    );
DROP POLICY IF EXISTS supervisor_remark_scores_read_principal ON supervisor_remark_scores;
CREATE POLICY supervisor_remark_scores_read_principal ON supervisor_remark_scores
    FOR SELECT USING (
        remark_id IN (
            SELECT id FROM supervisor_remarks WHERE principal_user_id = auth.uid()
        )
    );

-- The ONE definition of the S score: only submitted, fully-answered (5/5) remarks appear.
CREATE OR REPLACE VIEW v_supervisor_remark_scores AS
SELECT
    r.id                AS remark_id,
    r.cycle_id,
    r.teacher_id,
    r.principal_user_id,
    r.school_id,
    r.submitted_at,
    MAX(s.score) FILTER (WHERE s.indicator_ordinal = 1) AS score_growth,
    MAX(s.score) FILTER (WHERE s.indicator_ordinal = 2) AS score_collaboration,
    MAX(s.score) FILTER (WHERE s.indicator_ordinal = 3) AS score_leadership,
    MAX(s.score) FILTER (WHERE s.indicator_ordinal = 4) AS score_student_support,
    MAX(s.score) FILTER (WHERE s.indicator_ordinal = 5) AS score_parents,
    SUM(s.score)::INT                                   AS s_score,
    ROUND((SUM(s.score)::NUMERIC / 20) * 100, 1)        AS s_pct
FROM supervisor_remarks r
JOIN supervisor_remark_scores s ON s.remark_id = r.id
WHERE r.submitted_at IS NOT NULL
GROUP BY r.id, r.cycle_id, r.teacher_id, r.principal_user_id, r.school_id, r.submitted_at
HAVING COUNT(s.id) = 5;

-- ─── coach_directory (V1.1.6): a coach's work identity, matched to their user row ───
CREATE TABLE IF NOT EXISTS coach_directory (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name       text NOT NULL,
  work_email      text NOT NULL,
  hrmis_user_id   integer,
  match_method    text NOT NULL DEFAULT 'exact'
                    CHECK (match_method IN ('exact', 'confirmed', 'manual')),
  confirmed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coach_directory_leader_user_id_key UNIQUE (leader_user_id),
  CONSTRAINT coach_directory_confirmed_requires_timestamp
    CHECK (match_method <> 'confirmed' OR confirmed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_coach_directory_leader ON coach_directory (leader_user_id);

-- ─── niete_lp_fidelity_moves (V1.1.9): a lesson plan decomposed into gradeable moves ───
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: a K-5 plan split into gradeable moves. Target: keyed by the one lesson id.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_fidelity_moves (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id      text NOT NULL,
  catalog_version text,
  version_stamp  text,
  content_hash   text,
  brief_sha      text,
  template       text,
  total_minutes  integer,
  moves          jsonb NOT NULL,
  n_moves        integer,
  model          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT niete_lp_fidelity_moves_version_uniq UNIQUE (lesson_id, version_stamp, content_hash)
);
CREATE INDEX IF NOT EXISTS idx_niete_lp_fidelity_moves_lesson ON niete_lp_fidelity_moves (lesson_id);

-- ─── columns (V1.2.5, V1.3.8, V1.3.9, V1.4.0) ──────────────────────────────────
ALTER TABLE training_questions ADD COLUMN IF NOT EXISTS rubric jsonb;
COMMENT ON COLUMN training_questions.rubric IS
  'Per-question CRQ marking rubric (criteria + band descriptions), verbatim from the partner source. NULL for MCQs.';
CREATE INDEX IF NOT EXISTS idx_training_questions_rubric
  ON training_questions (id) WHERE rubric IS NOT NULL;

ALTER TABLE niete_lp612_renders ADD COLUMN IF NOT EXISTS over_time BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN niete_lp612_renders.over_time IS
  'True when this lesson was delivered off the author-timeout recovery path: the revision ladder ran out of clock while holding a deliverable document, so that was drawn and sent instead of failing the row.';
ALTER TABLE niete_lp612_renders ADD COLUMN IF NOT EXISTS checkpoint JSONB;
COMMENT ON COLUMN niete_lp612_renders.checkpoint IS
  'The authoring ladder''s best-so-far document, persisted each accepted round so a process that dies mid-run costs one round, not the lesson. NULLed on the terminal write.';
ALTER TABLE niete_lp612_renders ADD COLUMN IF NOT EXISTS render_degraded BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN niete_lp612_renders.render_degraded IS
  'True when this lesson was delivered carrying a renderer defect that leaves the document whole (a small figure, type under the phone floor, a crowded page). Distinct from over_cap (long) and over_time (late).';

-- ─── niete_lp612_deliveries (migration V1.5.5) — the 6-12 lessons each teacher received ──
-- Mirrors infrastructure/supabase/migrations/V1.5.5__lp612_deliveries.sql (the table and its
-- index; the migration's one-off backfill from niete_lp612_renders.requested_by is not repeated
-- here — a fresh install has no renders to copy). Written by lp612-serving.deliverRender after a
-- confirmed send; read by the lp612 /quiz lesson provider.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: 6-12 plans each teacher received. Target: the one events table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp612_deliveries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  render_id         uuid REFERENCES niete_lp612_renders(id) ON DELETE SET NULL,
  segment_id        text NOT NULL REFERENCES niete_lp612_segments(segment_id),
  lang              text NOT NULL CHECK (lang IN ('en', 'ur')),
  template_version  text NOT NULL,
  surface           text NOT NULL DEFAULT 'whatsapp' CHECK (surface IN ('whatsapp', 'portal', 'backfill')),
  delivered_at      timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- Teacher app v2 "ready" notices (migration V1.6.2); portal rows only. NULL = not yet; each written once.
  notice_seen_at    timestamptz,
  notice_opened_at  timestamptz,
  -- Migration V1.6.3: when the ready-notice fallback claimed this plan to message her on WhatsApp (never retried).
  notice_whatsapp_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_lp612_deliveries_user_recent
  ON niete_lp612_deliveries (user_id, delivered_at DESC);
-- Migration V1.6.3: the fallback sweep's "waiting" set — portal rows nobody has seen, opened or messaged about.
CREATE INDEX IF NOT EXISTS idx_lp612_deliveries_notice_waiting
  ON niete_lp612_deliveries (delivered_at)
  WHERE surface = 'portal' AND notice_seen_at IS NULL AND notice_opened_at IS NULL AND notice_whatsapp_at IS NULL;
COMMENT ON TABLE niete_lp612_deliveries IS
  'One row per Grades 6-12 lesson a teacher received (append-only; written by lp612-serving.deliverRender after a confirmed send). Read by the lp612 /quiz lesson provider. Ids and the version triple only — no phone, name or message text.';

-- ─── observation_field_forms (migration V1.5.7) — one row per /observe2 coach visit ──
-- Mirrors infrastructure/supabase/migrations/V1.5.7__observation_field_forms.sql: the coach's live
-- field form (sealed before anything from Rumi is shown), Rumi's moments and levels, and the coach's
-- evidence review. Written by the /observe2 endpoints and the capture link.
CREATE TABLE IF NOT EXISTS observation_field_forms (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  observer_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- SET NULL, not CASCADE: the coach's record outlives the teacher's account and the session row.
  teacher_user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  coaching_session_id  uuid REFERENCES coaching_sessions(id) ON DELETE SET NULL,
  rubric_version       text NOT NULL,
  period_minutes       smallint CHECK (period_minutes BETWEEN 20 AND 90),
  visit_context        jsonb NOT NULL DEFAULT '{}'::jsonb,
  answers              jsonb NOT NULL DEFAULT '{}'::jsonb,
  photos               jsonb NOT NULL DEFAULT '[]'::jsonb,
  opened_at            timestamptz,
  part1_done_at        timestamptz,
  part2_done_at        timestamptz,
  sealed_at            timestamptz,
  rumi_moments         jsonb,
  rumi_levels          jsonb,
  moments_ready_at     timestamptz,
  evidence_review      jsonb NOT NULL DEFAULT '{}'::jsonb,
  final_levels         jsonb,
  checked_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- The coach's open form (the capture link and the resume), newest first.
CREATE INDEX IF NOT EXISTS idx_observation_field_forms_observer_recent
  ON observation_field_forms (observer_user_id, created_at DESC);
-- One form per session; the lookup from the analysis branch.
CREATE UNIQUE INDEX IF NOT EXISTS uq_observation_field_forms_session
  ON observation_field_forms (coaching_session_id) WHERE coaching_session_id IS NOT NULL;
-- The teacher's foreign key.
CREATE INDEX IF NOT EXISTS idx_observation_field_forms_teacher
  ON observation_field_forms (teacher_user_id) WHERE teacher_user_id IS NOT NULL;

DROP TRIGGER IF EXISTS update_observation_field_forms_updated_at ON observation_field_forms;
CREATE TRIGGER update_observation_field_forms_updated_at
  BEFORE UPDATE ON observation_field_forms
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- What the coach sealed cannot change afterwards, whoever writes. Photos are left out on purpose:
-- their storage keys arrive after the seal, when the uploaded pictures have been copied across.
CREATE OR REPLACE FUNCTION observation_field_forms_keep_seal() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.sealed_at IS NOT NULL AND (
       NEW.sealed_at IS DISTINCT FROM OLD.sealed_at
    OR NEW.answers IS DISTINCT FROM OLD.answers
    OR NEW.period_minutes IS DISTINCT FROM OLD.period_minutes
    OR NEW.part1_done_at IS DISTINCT FROM OLD.part1_done_at
    OR NEW.part2_done_at IS DISTINCT FROM OLD.part2_done_at
    OR NEW.observer_user_id IS DISTINCT FROM OLD.observer_user_id
  ) THEN
    RAISE EXCEPTION 'observation_field_forms %: a sealed record cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS observation_field_forms_keep_seal ON observation_field_forms;
CREATE TRIGGER observation_field_forms_keep_seal
  BEFORE UPDATE ON observation_field_forms
  FOR EACH ROW
  EXECUTE FUNCTION observation_field_forms_keep_seal();

COMMENT ON TABLE observation_field_forms IS
  'Internal. One row per /observe2 coach visit: the coach''s live field form (sealed before anything from Rumi is shown), Rumi''s moments and levels (never shown to the coach), and the coach''s evidence review and final levels. Owner: Digital Coach team.';
COMMENT ON COLUMN observation_field_forms.id IS 'Internal. Primary key; the record id in both /observe2 flow tokens.';
COMMENT ON COLUMN observation_field_forms.observer_user_id IS 'Internal. The coach (users.id).';
COMMENT ON COLUMN observation_field_forms.teacher_user_id IS 'Internal. The observed teacher (users.id), when known at Start.';
COMMENT ON COLUMN observation_field_forms.coaching_session_id IS 'Internal. The coaching_sessions row of the lesson recording, linked when the recording arrives.';
COMMENT ON COLUMN observation_field_forms.rubric_version IS 'Internal. The FICO ICT rubric version the form and the rule were built from.';
COMMENT ON COLUMN observation_field_forms.period_minutes IS 'Internal. The period length the coach chose; its halves are Part 1 and Part 2.';
COMMENT ON COLUMN observation_field_forms.visit_context IS 'Internal. Ids from the visit planner (teacher_ext_id, school_ext_id); no names.';
COMMENT ON COLUMN observation_field_forms.answers IS 'PII. The coach''s answers per part and at the seal; the free-text notes may name a child.';
COMMENT ON COLUMN observation_field_forms.photos IS 'Confidential. Storage keys of the photos taken with the form (boards, notebooks; never faces).';
COMMENT ON COLUMN observation_field_forms.opened_at IS 'Internal. When the coach first opened the form (server time).';
COMMENT ON COLUMN observation_field_forms.part1_done_at IS 'Internal. When Part 1 was saved: the halfway mark (server time).';
COMMENT ON COLUMN observation_field_forms.part2_done_at IS 'Internal. When Part 2 was saved (server time).';
COMMENT ON COLUMN observation_field_forms.sealed_at IS 'Internal. When the coach sealed the record (server time); set once, never changed.';
COMMENT ON COLUMN observation_field_forms.rumi_moments IS 'PII. The moments Rumi found in the recording, with the minute and the words; may name a child.';
COMMENT ON COLUMN observation_field_forms.rumi_levels IS 'Internal. Rumi''s own levels on the 17, from all its moments; never shown to the coach.';
COMMENT ON COLUMN observation_field_forms.moments_ready_at IS 'Internal. When Rumi''s moments were stored.';
COMMENT ON COLUMN observation_field_forms.evidence_review IS 'PII. The coach''s yes/no on each moment, the levels chosen and why; the reason may name a child.';
COMMENT ON COLUMN observation_field_forms.final_levels IS 'Internal. The final level on each of the 17 after the coach''s check.';
COMMENT ON COLUMN observation_field_forms.checked_at IS 'Internal. When the coach submitted the check (server time).';
COMMENT ON COLUMN observation_field_forms.created_at IS 'Internal. Row creation (UTC).';
COMMENT ON COLUMN observation_field_forms.updated_at IS 'Internal. Last change (UTC), by trigger.';

-- Cache reload LAST (infrastructure/CLAUDE.md): the blocks above were appended after the
-- previous NOTIFY, and PostgREST cannot see a column it has not reloaded.
NOTIFY pgrst, 'reload schema';

-- ─── niete_lp_ab_assignment (migration V1.5.8) — ICT G1-5 ch3-10 LP A/B group per school ──
-- Mirrors infrastructure/supabase/migrations/V1.5.8__niete_lp_ab_assignment.sql: written once at
-- the draw; A = August v8 PDF, B = current v9. Transitional, dropped when the test is promoted.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: K-5 A/B group per school (transitional). Target: drop when the test ends.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_ab_assignment (
  school_id  UUID PRIMARY KEY REFERENCES schools (id),
  ab_group   TEXT NOT NULL CHECK (ab_group IN ('A', 'B')),
  block      TEXT,
  seed       TEXT NOT NULL,
  drawn_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── child_test_draws / child_test_sessions / child_test_blocks (migration V1.5.9) ──
-- Mirrors infrastructure/supabase/migrations/V1.5.9__child_test.sql: the ICT coach-run child
-- test (EGRA/EGMA, Grades 3 and 5). draws = the seeded per-class-per-cycle frame and every listing
-- and outcome; sessions = one per child tested; blocks = recording keys, the AI's marks (written
-- once, trigger) and the coach's marks next to them (submitted once). RLS on, service role only.
-- Folded in below: V1.6.20 (a self-administered battery, the child alone with the phone), V1.6.21
-- (how each subtask was answered) and V1.7.3 (every grade 1-5).
CREATE TABLE IF NOT EXISTS child_test_draws (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id              text NOT NULL CHECK (cycle_id ~ '^[A-Z]+-[0-9]{4}-Q[1-4]$'),
  region                text NOT NULL,
  school_id             uuid NOT NULL REFERENCES schools(id),
  class_id              uuid NOT NULL REFERENCES classes(id),
  grade                 smallint NOT NULL CHECK (grade BETWEEN 1 AND 5),  -- V1.7.3 (was 3 and 5)
  student_id            uuid NOT NULL REFERENCES students(id),
  roll_number           integer,
  frame_size            integer NOT NULL CHECK (frame_size > 0),
  draw_rank             integer NOT NULL CHECK (draw_rank > 0),
  seed_digest           text NOT NULL,
  algo_version          text NOT NULL,
  sample_role           text NOT NULL DEFAULT 'new' CHECK (sample_role IN ('new', 'returning')),
  form                  text NOT NULL CHECK (form IN ('A', 'B')),
  status                text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'listed', 'tested', 'absent', 'refused', 'absent_final')),
  list_slot             text CHECK (list_slot IN ('main', 'alternate')),
  attempts              smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- SET NULL: the draw is the sampling record and outlives a deleted visit.
  last_listed_visit_id  uuid REFERENCES observation_field_forms(id) ON DELETE SET NULL,
  visit_key             text,                         -- V1.6.0: the visit when it has no field form
  outcome_at            timestamptz,
  outcome_note          text,
  tested_at             timestamptz,
  source_draw_id        uuid REFERENCES child_test_draws(id),
  history               jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (sample_role = 'new' OR source_draw_id IS NOT NULL),
  CHECK (status <> 'tested' OR tested_at IS NOT NULL)
);

-- A class's frame is written once per cycle: two racing first draws cannot both write ranks.
CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_draws_rank
  ON child_test_draws (cycle_id, class_id, draw_rank) WHERE sample_role = 'new';
-- A child is drawn at most once as new and once as returning per cycle.
CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_draws_student
  ON child_test_draws (cycle_id, student_id, sample_role);
-- The one read todaysList makes.
CREATE INDEX IF NOT EXISTS idx_child_test_draws_school_cycle
  ON child_test_draws (school_id, cycle_id);
-- Reopening a visit's list.
CREATE INDEX IF NOT EXISTS idx_child_test_draws_visit
  ON child_test_draws (last_listed_visit_id) WHERE last_listed_visit_id IS NOT NULL;
-- The returning rule: earliest-tested child in the school and grade.
CREATE INDEX IF NOT EXISTS idx_child_test_draws_tested
  ON child_test_draws (school_id, grade, tested_at) WHERE status = 'tested';

CREATE TABLE IF NOT EXISTS child_test_sessions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draw_id            uuid NOT NULL REFERENCES child_test_draws(id),
  coach_user_id      uuid NOT NULL REFERENCES users(id),
  visit_id           uuid REFERENCES observation_field_forms(id) ON DELETE SET NULL,
  visit_key          text,                            -- V1.6.0: the visit when it has no field form
  school_id          uuid NOT NULL REFERENCES schools(id),
  class_id           uuid NOT NULL REFERENCES classes(id),
  grade              smallint NOT NULL CHECK (grade BETWEEN 1 AND 5),  -- V1.7.3 (was 3 and 5)
  student_id         uuid NOT NULL REFERENCES students(id),
  form               text NOT NULL CHECK (form IN ('A', 'B')),
  -- V1.6.20: 'web' is the in-app browser; 'self' is a game-run draw.
  channel            text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'app', 'web')),
  selection_method   text NOT NULL DEFAULT 'random_draw' CHECK (selection_method IN ('random_draw', 'manual', 'self')),
  frame_size         integer NOT NULL CHECK (frame_size > 0),
  item_bank_version  text,
  status             text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  started_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz,
  timings            jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- V1.6.20: how the battery was administered, and the device's own clock and sync state.
  admin_mode         text CHECK (admin_mode IS NULL OR admin_mode IN ('self_run', 'teacher_present', 'coach_present')),
  client_session_id  uuid,
  client_started_at  timestamptz,
  client_finished_at timestamptz,
  synced_at          timestamptz,
  device             jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_sessions_draw ON child_test_sessions (draw_id);
CREATE INDEX IF NOT EXISTS idx_child_test_sessions_visit
  ON child_test_sessions (visit_id) WHERE visit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_child_test_sessions_coach_recent
  ON child_test_sessions (coach_user_id, started_at DESC);
-- The device's idempotency key for offline sync is unique (V1.6.20).
CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_sessions_client
  ON child_test_sessions (client_session_id) WHERE client_session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS child_test_blocks (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id         uuid NOT NULL REFERENCES child_test_sessions(id) ON DELETE CASCADE,
  -- v1/v2 blocks and the v3 task ids (V1.6.1; tasks.BLOCK_NAMES); V1.6.20 widens it below the table
  block              text NOT NULL
                     CONSTRAINT child_test_blocks_block_check CHECK (block IN ('urdu', 'english', 'maths', 'ur.listening', 'ur.letters', 'ur.nonwords', 'ur.words', 'ur.story', 'en.listening', 'en.letters', 'en.nonwords', 'en.words', 'en.story', 'ma.number_id', 'ma.discrimination', 'ma.missing', 'ma.add1', 'ma.sub1', 'ma.add2', 'ma.sub2', 'ma.word_problems')),
  audio_r2_key       text,
  photo_r2_key       text,
  transcript         jsonb,
  ai_marks           jsonb,
  ai_status          text NOT NULL DEFAULT 'pending'
                     CHECK (ai_status IN ('pending', 'scoring', 'scored', 'partial', 'failed')),
  ai_reason          text,
  ai_model_versions  jsonb,
  ai_scored_at       timestamptz,
  coach_marks        jsonb,
  coach_edits        jsonb,
  checked_at         timestamptz,
  -- V1.6.20: the device's raw per-item evidence, one clip per item and the prompts' language;
  -- V1.6.21: how the child answered (NULL = the coach-recorded test).
  responses          jsonb CONSTRAINT child_test_blocks_responses_shape
                     CHECK (responses IS NULL OR jsonb_typeof(responses) = 'array'),
  audio_r2_keys      jsonb CONSTRAINT child_test_blocks_audio_keys_shape
                     CHECK (audio_r2_keys IS NULL OR jsonb_typeof(audio_r2_keys) = 'array'),
  lang               text CHECK (lang IS NULL OR lang IN ('ur', 'en')),
  response_mode      text CHECK (response_mode IS NULL OR response_mode IN ('tap', 'keypad', 'keyboard', 'record', 'oral')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (ai_marks IS NULL OR ai_status IN ('scored', 'partial'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_blocks_session_block
  ON child_test_blocks (session_id, block);

-- V1.6.20 widens the block name from the v3 ids above to any '<subject>.<task>' id, so every battery
-- subtask has its own row. The inline list stays as V1.6.1 wrote it (tests/child-test/L39/
-- migration-v1.6.1.test.js pins it); this replaces that CHECK by name, as the migration does.
ALTER TABLE child_test_blocks DROP CONSTRAINT IF EXISTS child_test_blocks_block_check;
ALTER TABLE child_test_blocks ADD CONSTRAINT child_test_blocks_block_check
  CHECK (block IN ('urdu', 'english', 'maths') OR block ~ '^[a-z]{2}\.[a-z0-9_]{1,40}$');

DROP TRIGGER IF EXISTS update_child_test_draws_updated_at ON child_test_draws;
CREATE TRIGGER update_child_test_draws_updated_at
  BEFORE UPDATE ON child_test_draws FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_child_test_sessions_updated_at ON child_test_sessions;
CREATE TRIGGER update_child_test_sessions_updated_at
  BEFORE UPDATE ON child_test_sessions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_child_test_blocks_updated_at ON child_test_blocks;
CREATE TRIGGER update_child_test_blocks_updated_at
  BEFORE UPDATE ON child_test_blocks FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- The draw's ranks and frame are fixed once written: no redraw by UPDATE.
CREATE OR REPLACE FUNCTION child_test_draws_keep_rank() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.draw_rank IS DISTINCT FROM OLD.draw_rank
    OR NEW.frame_size IS DISTINCT FROM OLD.frame_size
    OR NEW.seed_digest IS DISTINCT FROM OLD.seed_digest
    OR NEW.algo_version IS DISTINCT FROM OLD.algo_version
    OR NEW.student_id IS DISTINCT FROM OLD.student_id
    OR NEW.class_id IS DISTINCT FROM OLD.class_id
    OR NEW.cycle_id IS DISTINCT FROM OLD.cycle_id
    OR NEW.sample_role IS DISTINCT FROM OLD.sample_role
    OR NEW.form IS DISTINCT FROM OLD.form THEN
    RAISE EXCEPTION 'child_test_draws %: a drawn rank cannot change', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS child_test_draws_keep_rank ON child_test_draws;
CREATE TRIGGER child_test_draws_keep_rank
  BEFORE UPDATE ON child_test_draws FOR EACH ROW EXECUTE FUNCTION child_test_draws_keep_rank();

-- The AI's first mark is the constant ruler; the coach's check is submitted once. Since V1.6.20 the
-- device's evidence (responses, audio_r2_keys) is frozen with the marks.
CREATE OR REPLACE FUNCTION child_test_blocks_keep_marks() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ai_marks IS NOT NULL AND (
       NEW.ai_marks IS DISTINCT FROM OLD.ai_marks
    OR NEW.ai_status IS DISTINCT FROM OLD.ai_status
    OR NEW.ai_model_versions IS DISTINCT FROM OLD.ai_model_versions
    OR NEW.ai_scored_at IS DISTINCT FROM OLD.ai_scored_at
    OR NEW.transcript IS DISTINCT FROM OLD.transcript
    OR NEW.audio_r2_key IS DISTINCT FROM OLD.audio_r2_key
    OR NEW.photo_r2_key IS DISTINCT FROM OLD.photo_r2_key
    OR NEW.responses IS DISTINCT FROM OLD.responses
    OR NEW.audio_r2_keys IS DISTINCT FROM OLD.audio_r2_keys
  ) THEN
    RAISE EXCEPTION 'child_test_blocks %: the AI marks are written once', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.checked_at IS NOT NULL AND (
       NEW.checked_at IS DISTINCT FROM OLD.checked_at
    OR NEW.coach_marks IS DISTINCT FROM OLD.coach_marks
    OR NEW.coach_edits IS DISTINCT FROM OLD.coach_edits
  ) THEN
    RAISE EXCEPTION 'child_test_blocks %: the coach check is submitted once', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS child_test_blocks_keep_marks ON child_test_blocks;
CREATE TRIGGER child_test_blocks_keep_marks
  BEFORE UPDATE ON child_test_blocks FOR EACH ROW EXECUTE FUNCTION child_test_blocks_keep_marks();

ALTER TABLE child_test_draws ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_test_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_test_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON child_test_draws, child_test_sessions, child_test_blocks FROM anon, authenticated;

COMMENT ON TABLE child_test_draws IS
  'Internal. Child test (ICT EGRA/EGMA): one row per child in a class frame per cycle, with the seeded rank, the sampling role (new/returning), the form, and every listing and outcome. Ranks are fixed once written (trigger). Owner: Digital Coach team.';
COMMENT ON COLUMN child_test_draws.cycle_id IS 'Internal. Measurement window, e.g. ICT-2026-Q4 (calendar quarter).';
COMMENT ON COLUMN child_test_draws.frame_size IS 'Internal. Active children in the class at the cycle''s first draw; the selection weight.';
COMMENT ON COLUMN child_test_draws.draw_rank IS 'Internal. 1..frame_size, from the seeded shuffle; children are listed in this order.';
COMMENT ON COLUMN child_test_draws.seed_digest IS 'Internal. SHA-256 of the per-class-per-cycle seed (HMAC of the server secret); the secret itself is never stored.';
COMMENT ON COLUMN child_test_draws.algo_version IS 'Internal. The shuffle algorithm that produced draw_rank.';
COMMENT ON COLUMN child_test_draws.roll_number IS 'Internal. The roll number at the draw (snapshot).';
COMMENT ON COLUMN child_test_draws.status IS 'Internal. pending / listed / tested / absent / refused (back in the queue) / absent_final (two tries).';
COMMENT ON COLUMN child_test_draws.list_slot IS 'Internal. main or alternate on the visit list named by last_listed_visit_id.';
COMMENT ON COLUMN child_test_draws.history IS 'Internal. Every listing, outcome and promotion: {event, visit_id, at, ...}; ids only.';
COMMENT ON COLUMN child_test_draws.outcome_note IS 'PII. The coach''s note on an absence or refusal; may name a child.';
COMMENT ON COLUMN child_test_draws.source_draw_id IS 'Internal. For a returning child, the draw row of their first test.';
COMMENT ON TABLE child_test_sessions IS
  'Internal. Child test: one row per child tested (one per draw), with the visit, the coach, the form and the timings. Owner: Digital Coach team.';
COMMENT ON COLUMN child_test_sessions.frame_size IS 'Internal. Copied from the draw: class size at the draw, for weighting.';
COMMENT ON COLUMN child_test_sessions.timings IS 'Internal. {"<block>.<event>": iso time}; first write of a key wins.';
COMMENT ON COLUMN child_test_sessions.admin_mode IS
  'Internal. self_run (child alone, game) | teacher_present | coach_present (proctored). NULL = the coach-recorded test.';
COMMENT ON COLUMN child_test_sessions.client_session_id IS 'Internal. Device-generated idempotency key for offline sync.';
COMMENT ON COLUMN child_test_sessions.client_started_at IS 'Internal. Device clock; compare with started_at for skew.';
COMMENT ON COLUMN child_test_sessions.synced_at IS 'Internal. When the server last received a batch from the device.';
COMMENT ON COLUMN child_test_sessions.device IS 'Internal. {ua, bundle_v, offline, skew_ms, last_seq}; no phone numbers, no names.';
COMMENT ON TABLE child_test_blocks IS
  'PII. Child test: one row per block (urdu/english/maths) of a session: storage keys of the recording and the maths photo, the transcript, the AI''s marks (written once, trigger) and the coach''s marks and edits (submitted once). Owner: Digital Coach team.';
COMMENT ON COLUMN child_test_blocks.transcript IS 'PII. What the child said (speech-to-text with timestamps).';
COMMENT ON COLUMN child_test_blocks.ai_marks IS 'Internal. ai-marks-v1; written once and never changed — the constant ruler.';
COMMENT ON COLUMN child_test_blocks.coach_marks IS 'Internal. The coach''s confirmed marks, same shape as ai_marks.';
COMMENT ON COLUMN child_test_blocks.coach_edits IS 'Internal. [{path, ai, coach}] for every field the coach changed.';
COMMENT ON COLUMN child_test_blocks.responses IS
  'PII-adjacent. Device capture: [{kind:result,...}, {kind:answer, ...per item}]. Frozen with ai_marks.';
COMMENT ON COLUMN child_test_blocks.audio_r2_keys IS 'Internal. Per-item clips [{i, key}] under child-test/{env}/...; frozen with ai_marks.';
COMMENT ON COLUMN child_test_blocks.lang IS 'Internal. Language of the prompts and audio for this subtask.';
COMMENT ON COLUMN child_test_blocks.response_mode IS
  'Internal. How the child answered: tap | keypad | keyboard | record | oral. NULL = the coach-recorded test. A tap/keypad score is the SA scale.';

-- ─── child_test visit_key (migration V1.6.0) ──
-- Mirrors infrastructure/supabase/migrations/V1.6.0__child_test_visit_key.sql: a child-test list
-- with no observe2 field form names its visit by key — cs:<coaching_session_id> (classic /observe)
-- or day:<coach>:<school>:<YYYY-MM-DD PKT> (/egra with no visit). The columns are declared in the
-- CREATE TABLEs above; the ADD COLUMNs keep this file re-runnable on a database made before V1.6.0.
-- The two format CHECKs are the widened ones: V1.6.20 adds sa:<draw>:<YYYY-MM-DD> (a game run, no
-- adult visit) and V1.7.3 an optional :g<N> on a day: key (one list per grade per day).

ALTER TABLE child_test_draws ADD COLUMN IF NOT EXISTS visit_key text;
ALTER TABLE child_test_sessions ADD COLUMN IF NOT EXISTS visit_key text;

ALTER TABLE child_test_draws DROP CONSTRAINT IF EXISTS child_test_draws_visit_key_format;
ALTER TABLE child_test_draws ADD CONSTRAINT child_test_draws_visit_key_format CHECK (
  visit_key IS NULL OR visit_key ~ '^(cs:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|day:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9]{4}-[0-9]{2}-[0-9]{2}(:g[1-5])?|sa:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9]{4}-[0-9]{2}-[0-9]{2})$'
);
ALTER TABLE child_test_draws DROP CONSTRAINT IF EXISTS child_test_draws_one_visit;
ALTER TABLE child_test_draws ADD CONSTRAINT child_test_draws_one_visit
  CHECK (num_nonnulls(last_listed_visit_id, visit_key) <= 1);

ALTER TABLE child_test_sessions DROP CONSTRAINT IF EXISTS child_test_sessions_visit_key_format;
ALTER TABLE child_test_sessions ADD CONSTRAINT child_test_sessions_visit_key_format CHECK (
  visit_key IS NULL OR visit_key ~ '^(cs:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|day:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9]{4}-[0-9]{2}-[0-9]{2}(:g[1-5])?|sa:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9]{4}-[0-9]{2}-[0-9]{2})$'
);
ALTER TABLE child_test_sessions DROP CONSTRAINT IF EXISTS child_test_sessions_one_visit;
ALTER TABLE child_test_sessions ADD CONSTRAINT child_test_sessions_one_visit
  CHECK (num_nonnulls(visit_id, visit_key) <= 1);

-- Reopening a visit's list by key; a visit's sessions by key.
CREATE INDEX IF NOT EXISTS idx_child_test_draws_visit_key
  ON child_test_draws (visit_key) WHERE visit_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_child_test_sessions_visit_key
  ON child_test_sessions (visit_key) WHERE visit_key IS NOT NULL;

-- A listed draw names the visit it is listed at.
CREATE OR REPLACE FUNCTION child_test_draws_name_visit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.list_slot IS NOT NULL AND NEW.status = 'listed'
    AND num_nonnulls(NEW.last_listed_visit_id, NEW.visit_key) = 0 THEN
    RAISE EXCEPTION 'child_test_draws %: a listed child must name its visit (last_listed_visit_id or visit_key)', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS child_test_draws_name_visit ON child_test_draws;
CREATE TRIGGER child_test_draws_name_visit
  BEFORE INSERT OR UPDATE OF list_slot, status, visit_key ON child_test_draws
  FOR EACH ROW EXECUTE FUNCTION child_test_draws_name_visit();

-- A session is started at a visit.
CREATE OR REPLACE FUNCTION child_test_sessions_name_visit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF num_nonnulls(NEW.visit_id, NEW.visit_key) = 0 THEN
    RAISE EXCEPTION 'child_test_sessions: a session must name its visit (visit_id or visit_key)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS child_test_sessions_name_visit ON child_test_sessions;
CREATE TRIGGER child_test_sessions_name_visit
  BEFORE INSERT ON child_test_sessions
  FOR EACH ROW EXECUTE FUNCTION child_test_sessions_name_visit();

COMMENT ON COLUMN child_test_draws.visit_key IS
  'Internal. The visit the row is listed at when that visit has no observe2 field form: cs:<coaching_session_id> (classic /observe) or day:<coach>:<school>:<YYYY-MM-DD PKT> (/egra with no visit). Never set together with last_listed_visit_id.';
COMMENT ON COLUMN child_test_sessions.visit_key IS
  'Internal. The visit key (see child_test_draws.visit_key) when the visit has no observe2 field form. Never set together with visit_id.';

-- ─── child_test_sa_item_reviews (migration V1.7.4) — a reviewer's mark per item of a self-run session ──
-- Mirrors infrastructure/supabase/migrations/V1.7.4__child_test_sa_item_reviews.sql: one row per
-- (session, task, item) — the scoring agents' marks for the item (marks and numbers only, never what the
-- child said) and the reviewer's own ear. The app's marks stay on child_test_blocks.ai_marks. RLS on, no
-- policies: the service role only, like every child_test table.
CREATE TABLE IF NOT EXISTS child_test_sa_item_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES child_test_sessions (id) ON DELETE CASCADE,
  task_id text NOT NULL,
  item_key text NOT NULL,
  agents jsonb,
  agents_run_at timestamptz,
  mark text,
  note text,
  reviewed_by uuid REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE child_test_sa_item_reviews DROP CONSTRAINT IF EXISTS child_test_sa_item_reviews_task_check;
ALTER TABLE child_test_sa_item_reviews ADD CONSTRAINT child_test_sa_item_reviews_task_check
  CHECK (task_id ~ '^[a-z]{2}\.[a-z0-9_]{1,40}$');
ALTER TABLE child_test_sa_item_reviews DROP CONSTRAINT IF EXISTS child_test_sa_item_reviews_item_check;
ALTER TABLE child_test_sa_item_reviews ADD CONSTRAINT child_test_sa_item_reviews_item_check
  CHECK (item_key ~ '^[0-9]{1,3}$');
ALTER TABLE child_test_sa_item_reviews DROP CONSTRAINT IF EXISTS child_test_sa_item_reviews_mark_check;
ALTER TABLE child_test_sa_item_reviews ADD CONSTRAINT child_test_sa_item_reviews_mark_check
  CHECK (mark IS NULL OR mark IN ('correct', 'wrong', 'unclear'));
ALTER TABLE child_test_sa_item_reviews DROP CONSTRAINT IF EXISTS child_test_sa_item_reviews_note_check;
ALTER TABLE child_test_sa_item_reviews ADD CONSTRAINT child_test_sa_item_reviews_note_check
  CHECK (note IS NULL OR char_length(note) <= 500);
ALTER TABLE child_test_sa_item_reviews DROP CONSTRAINT IF EXISTS child_test_sa_item_reviews_reviewed_check;
ALTER TABLE child_test_sa_item_reviews ADD CONSTRAINT child_test_sa_item_reviews_reviewed_check
  CHECK ((mark IS NULL AND note IS NULL) OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL));

CREATE UNIQUE INDEX IF NOT EXISTS uq_child_test_sa_item_reviews_item
  ON child_test_sa_item_reviews (session_id, task_id, item_key);

ALTER TABLE child_test_sa_item_reviews ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE child_test_sa_item_reviews IS
  'Child data (linked to a child''s session). Owner: child-test service. One row per item of a self-administered session: the scoring agents'' marks and a reviewer''s own mark. Never a name or a transcript.';
COMMENT ON COLUMN child_test_sa_item_reviews.agents IS
  'The scoring agents'' marks for the item: consensus, flash, pro, stt (c|w|n|s), confidence, no_speech, disputed, low_trust. No transcript.';
COMMENT ON COLUMN child_test_sa_item_reviews.mark IS 'The reviewer''s ear: correct | wrong | unclear.';
COMMENT ON COLUMN child_test_sa_item_reviews.note IS 'Free text, at most 500 characters; the page asks never to type a child''s name.';


-- ─── niete_coaching_ab_assignment (migration V1.6.5) — v10 coaching test group per school ──
-- Mirrors infrastructure/supabase/migrations/V1.6.5__niete_coaching_ab_assignment.sql: written once at
-- the draw; A = v9 + today's report, B = v10 card + today's, C = v9 + new, D = card + new. Transitional.
CREATE TABLE IF NOT EXISTS niete_coaching_ab_assignment (
  school_id  UUID PRIMARY KEY REFERENCES schools (id),
  ab_group   TEXT NOT NULL CHECK (ab_group IN ('A', 'B', 'C', 'D')),
  block      TEXT,
  seed       TEXT NOT NULL,
  drawn_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── niete_topic_nudge_ab_assignment (migration V1.8.4) — topic paper A/B group per school ──
-- Mirrors infrastructure/supabase/migrations/V1.8.4__topic_end_nudge.sql: written once at the draw;
-- B = the topic-end "Make my paper" nudge (teacher_nudges kind topic_end_nudge), A = no nudge.
-- Transitional: dropped when the test ends. Its switch, topic_end_nudge_enabled, is an app_settings row.
CREATE TABLE IF NOT EXISTS niete_topic_nudge_ab_assignment (
  school_id  UUID PRIMARY KEY REFERENCES schools (id),
  ab_group   TEXT NOT NULL CHECK (ab_group IN ('A', 'B')),
  block      TEXT,
  seed       TEXT,
  drawn_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE niete_topic_nudge_ab_assignment IS
  'Topic paper A/B: school -> group. B = the topic-end Make my paper nudge, A = no nudge. '
  'Written once at the draw; never updated during the test.';

-- ─── coach_visit_requests (migration V1.6.7) — a C/D teacher asked her coach to observe ──
-- Mirrors infrastructure/supabase/migrations/V1.6.7__coach_visit_requests.sql: one row per report;
-- status pending -> sent | failed, or no_coach; visited once the coach marks it (V1.6.9). Transitional.
-- Read by the 30-day voice-note sweep (coach-voice-note-retention.service.js).
CREATE TABLE IF NOT EXISTS coach_visit_requests (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coaching_session_id  UUID NOT NULL UNIQUE REFERENCES coaching_sessions (id),
  teacher_user_id      UUID NOT NULL REFERENCES users (id),
  coach_user_id        UUID REFERENCES users (id),
  school_id            UUID REFERENCES schools (id),
  ab_group             TEXT NOT NULL CHECK (ab_group IN ('C', 'D')),
  status               TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'no_coach', 'visited')),
  wa_message_id        TEXT,
  reasons              TEXT[],
  voice_note_key       TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE coach_visit_requests ENABLE ROW LEVEL SECURITY;

-- ─── niete_lp_opens (migration V1.6.1) — lesson plans a teacher opened in the portal ──
-- Mirrors infrastructure/supabase/migrations/V1.6.1__niete_lp_opens.sql. One row per portal open
-- (same teacher + plan + lang within 5 minutes stored once). Written by the portal service after the
-- open succeeded; read for "last opened", recent lesson plans and the Home's lesson-plans-used count.
-- KNOWN DESIGN DEBT (Nov 2026): one of ~20 lesson-plan tables, one set per product generation.
-- This table: plans opened in the portal. Target: the one events table.
-- Do NOT add another per-region or per-generation LP table: extend this one with the book as the
-- separator, say so in the PR, and ask the operator (Hataf) first.
-- Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
CREATE TABLE IF NOT EXISTS niete_lp_opens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_kind   text NOT NULL CHECK (plan_kind IN ('k5', 'g612', 'fln')),
  plan_ref    text NOT NULL CHECK (length(plan_ref) BETWEEN 1 AND 200),
  lang        text CHECK (lang IN ('en', 'ur')),
  source      text NOT NULL CHECK (source IN ('viewer', 'external')),
  opened_at   timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lp_opens_user_recent
  ON niete_lp_opens (user_id, opened_at DESC);
ALTER TABLE niete_lp_opens ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE niete_lp_opens IS
  'Internal. One row per lesson plan a teacher opened in the portal (append-only; same teacher + plan + lang within 5 minutes is stored once). Written by the portal service after the open succeeded; read for "last opened", recent lesson plans and the Home''s lesson-plans-used count. Ids only — no phone, name or message text. Owner: Digital Coach team.';
-- V1.10.11 (bd-chz35n.26): an FLN open's lesson + skill key, as served (bot/shared/services/fln-lesson-key.js).
ALTER TABLE niete_lp_opens ADD COLUMN IF NOT EXISTS lesson_key TEXT;
COMMENT ON COLUMN niete_lp_opens.lesson_key IS
  '[Internal] FLN opens only: the plan''s lesson + skill key, fln1:<book>:<strand>:u<unit>:l<lesson>:<skill|none>:p<plan_id>, as served. NULL for k5/g612 and for FLN opens not yet keyed. bd-chz35n.26.';
COMMENT ON COLUMN niete_lp_opens.plan_kind IS
  'Internal. k5 = grades 1-5 (plan_ref is a catalogue lesson_id); g612 = grades 6-12 (plan_ref is a niete_lp612_segments.segment_id).';
COMMENT ON COLUMN niete_lp_opens.plan_ref IS
  'Internal. The plan within its kind: a K-5 catalogue lesson_id or a 6-12 segment_id. With plan_kind, the stable plan key <kind>:<ref>.';
COMMENT ON COLUMN niete_lp_opens.lang IS
  'Internal. The 6-12 document language (en | ur); NULL for K-5.';
COMMENT ON COLUMN niete_lp_opens.source IS
  'Internal. viewer = the portal''s own PDF viewer; external = handed to another app by a presigned link.';

-- ─── niete_fln_events (migration V1.6.15) — Reading Hour / Numeracy (FLN) sharing events ──
-- Mirrors infrastructure/supabase/migrations/V1.6.15__niete_lp_opens_fln.sql, which also widens
-- niete_lp_opens.plan_kind to admit 'fln' (above). Append-only leader sharing actions: share, link
-- copy, open-link and a leader-to-teacher send. Keyed ids only; audio telemetry goes to the logs.
CREATE TABLE IF NOT EXISTS niete_fln_events (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_key    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('share', 'link_copy', 'open_link', 'send')),
  plan_ref    text,
  clip        text,
  ms          integer,
  result      text,
  ua_class    text
);
CREATE INDEX IF NOT EXISTS niete_fln_events_created_idx
  ON niete_fln_events (created_at);
ALTER TABLE niete_fln_events ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE niete_fln_events IS
  'Internal. Append-only FLN sharing events (share, link copy, open link, send). Keyed ids only — no phone, name or message text. Owner: Digital Coach team.';
COMMENT ON COLUMN niete_fln_events.user_key IS
  'Internal. Keyed id of the actor. For kind=send this is the SENDER''s keyed id.';
COMMENT ON COLUMN niete_fln_events.clip IS
  'Internal. For kind=send the RECIPIENT''s keyed id; otherwise unused.';

-- ─── lesson-plan lifecycle (migration V1.6.4) — every ask's path, stage times, outcome, log id ──
-- One row per lesson-plan ask in lesson_plan_requests, on every path; each plan row and each row of
-- the two delivery ledgers the portal lists names its ask.
-- Written only by bot/shared/services/lesson-plan-lifecycle.service.js, switched by LP_LIFECYCLE_PATHS.
-- The CHECKs are NOT VALID here on purpose: they bind every new write, and a re-run of bootstrap over
-- an older populated database (whose rows predate them) must never stop on them.
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS source         text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS channel        text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS region         text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS grade          integer;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS subject        text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS artifact_ref   text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS generated_at   timestamptz;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS delivered_at   timestamptz;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS error_code     text;
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS correlation_id text;
-- V1.7.8: the free-form engine's per-request data (textbook_metadata.fflp_track routes the worker).
ALTER TABLE lesson_plan_requests ADD COLUMN IF NOT EXISTS textbook_metadata JSONB;
ALTER TABLE lesson_plans           ADD COLUMN IF NOT EXISTS request_id   uuid;
ALTER TABLE niete_lp_downloads     ADD COLUMN IF NOT EXISTS request_id   uuid;
ALTER TABLE niete_lp612_deliveries ADD COLUMN IF NOT EXISTS request_id   uuid;

DO $$ BEGIN
  ALTER TABLE lesson_plan_requests ADD CONSTRAINT lesson_plan_requests_status_check
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE lesson_plan_requests ADD CONSTRAINT lesson_plan_requests_source_check
    CHECK (source IS NULL OR source IN (
      'gamma_standard', 'gamma_enriched', 'ug_lp', 'ps_pregen', 'v7_segment', 'v7_chapter',
      'gamma_chapter', 'pre_gen_chapter', 'homework_bundle', 'pic_to_lp_kieai', 'kenya_browse',
      'multigrade_lp', 'niete_grounded', 'niete_v8_segment', 'niete_lp612', 'niete_oxbridge',
      'niete_portal_share')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE lesson_plan_requests ADD CONSTRAINT lesson_plan_requests_channel_check
    CHECK (channel IS NULL OR channel IN ('whatsapp', 'portal')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- V1.6.14: the six codes the lifecycle writer writes (tests/lesson-plan-lifecycle/vocabulary.test.js keeps them one list).
DO $$ BEGIN
  ALTER TABLE lesson_plan_requests ADD CONSTRAINT lesson_plan_requests_error_code_check
    CHECK (error_code IS NULL OR error_code IN (
      'GENERATION_FAILED', 'RENDER_FAILED', 'DELIVERY_FAILED', 'QUEUE_FAILED', 'NO_ASSET', 'NOT_ELIGIBLE')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_request_id_fkey
    FOREIGN KEY (request_id) REFERENCES lesson_plan_requests(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE niete_lp_downloads ADD CONSTRAINT niete_lp_downloads_request_id_fkey
    FOREIGN KEY (request_id) REFERENCES lesson_plan_requests(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE niete_lp612_deliveries ADD CONSTRAINT niete_lp612_deliveries_request_id_fkey
    FOREIGN KEY (request_id) REFERENCES lesson_plan_requests(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_lesson_plans_request_id
  ON lesson_plans (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lp_requests_source_created
  ON lesson_plan_requests (source, created_at DESC) WHERE source IS NOT NULL;
-- V1.6.14: the health check reads lifecycle rows by time alone; the two ledger links back ON DELETE SET NULL.
CREATE INDEX IF NOT EXISTS idx_lp_requests_created
  ON lesson_plan_requests (created_at DESC) WHERE source IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_niete_lp_downloads_request_id
  ON niete_lp_downloads (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_niete_lp612_deliveries_request_id
  ON niete_lp612_deliveries (request_id) WHERE request_id IS NOT NULL;

COMMENT ON COLUMN lesson_plan_requests.source IS
  'Internal. The path that served the ask (one value per path, listed in the CHECK). NULL on rows written before the lifecycle writer was switched on for that path.';
COMMENT ON COLUMN lesson_plan_requests.channel IS
  'Internal. Where the teacher asked and received it: whatsapp | portal.';
COMMENT ON COLUMN lesson_plan_requests.region IS
  'Internal. The deployment that served it (the REGION env of the bot, e.g. niete).';
COMMENT ON COLUMN lesson_plan_requests.grade IS
  'Internal. The grade the plan is for, 1-12, when the path knows it.';
COMMENT ON COLUMN lesson_plan_requests.subject IS
  'Internal. The subject the plan is for, when the path knows it.';
COMMENT ON COLUMN lesson_plan_requests.artifact_ref IS
  'Internal. The id of what she was given, in the path''s own catalogue: niete_grounded = curriculum_lp_ast.source_lp_uuid; pre_gen_chapter = pre_generated_lps.id; niete_v8_segment = a niete_lp_assets lesson id; niete_lp612 = niete_lp612_segments.segment_id; niete_oxbridge = lesson_plan_catalog.id; niete_portal_share = the shared plan''s lesson or segment id, else the share item id; homework_bundle = the selection itself (e.g. grade_3:maths:1,2;grade_3:english:4); pic_to_lp_kieai = a pic_lp_sessions id.';
COMMENT ON COLUMN lesson_plan_requests.generated_at IS
  'Internal. When the artefact was ready to send (generated, rendered, or found ready in a cache).';
COMMENT ON COLUMN lesson_plan_requests.delivered_at IS
  'Internal. When she got it: WhatsApp accepted the send, or the portal served the plan. NULL on every ask that did not reach her, whatever its status: a plan WhatsApp refused stays completed for the queue, with error_code DELIVERY_FAILED. Delivered means delivered_at IS NOT NULL.';
COMMENT ON COLUMN lesson_plan_requests.error_code IS
  'Internal. Why the ask did not end in a delivery; one of six codes (the CHECK). GENERATION_FAILED, RENDER_FAILED, DELIVERY_FAILED and QUEUE_FAILED are failures; NO_ASSET (nothing to send for what she asked) and NOT_ELIGIBLE (held, or no version for her group) are answers, never failures. error_message keeps the detail.';
COMMENT ON COLUMN lesson_plan_requests.correlation_id IS
  'Internal. The correlationId of the request''s log lines in Axiom; joins this row to its logs.';
COMMENT ON COLUMN lesson_plans.request_id IS
  'Internal. The lesson_plan_requests row this plan was delivered for. NULL on rows written before the lifecycle writer was switched on for their path.';
COMMENT ON COLUMN niete_lp_downloads.request_id IS
  'Internal. The lesson_plan_requests row of the ask this grade 1-5 delivery attempt answered. NULL before the lifecycle writer was switched on for niete_v8_segment.';
COMMENT ON COLUMN niete_lp612_deliveries.request_id IS
  'Internal. The lesson_plan_requests row of the ask this grade 6-12 row answered: a WhatsApp delivery or a portal claim. NULL before the lifecycle writer was switched on for niete_lp612, and on backfill rows.';

-- ─── web quiz Challenge runs (bot/database/migrations/web_quiz_challenge.sql) ──
-- One row per finished self-run Challenge exercise (bigger, read, …) a child played on the web quiz.
-- Numbers only: a child's read-aloud recording is scored and deleted; no key to it is ever stored.

CREATE TABLE IF NOT EXISTS web_quiz_challenge_runs (
  id            uuid PRIMARY KEY,
  student_id    uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  exercise      text NOT NULL CHECK (exercise IN ('listen', 'sounds', 'read', 'numbers', 'bigger', 'missing', 'sums')),
  grade         smallint CHECK (grade BETWEEN 1 AND 12),
  lang          text CHECK (lang IN ('en', 'ur')),
  status        text NOT NULL CHECK (status IN ('scoring', 'scored', 'failed')),
  score         jsonb,
  wcpm          numeric,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  scored_at     timestamptz
);
CREATE INDEX IF NOT EXISTS web_quiz_challenge_runs_student_idx
  ON web_quiz_challenge_runs (student_id, exercise, created_at DESC);
-- which sample a run belongs to, how it was administered, anchor serves in any mode (bot/database/migrations/web_quiz_challenge_runs_sampling.sql)
ALTER TABLE web_quiz_challenge_runs
  ADD COLUMN IF NOT EXISTS sample_arm        text,
  ADD COLUMN IF NOT EXISTS admin_mode        text,
  ADD COLUMN IF NOT EXISTS anchor_serves_any smallint;

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('wqcr_sample_arm_chk',      'sample_arm IN (''class_round'',''class_week'',''coach'',''ping'')'),
    ('wqcr_admin_mode_chk',      'admin_mode IN (''self_run'',''teacher_present'',''coach_present'')'),
    ('wqcr_arm_needs_admin_chk', 'sample_arm IS NULL OR admin_mode IS NOT NULL'),
    ('wqcr_serves_any_chk',      'anchor_serves_any >= 1')
  ) AS t(name, expr) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'web_quiz_challenge_runs'::regclass) THEN
      EXECUTE format('ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT %I CHECK (%s)', c.name, c.expr);
    END IF;
  END LOOP;
END $$;

COMMENT ON COLUMN web_quiz_challenge_runs.sample_arm IS
  'Internal. NULL = self-chosen play; else the drawn sample the run belongs to. Arms are separate lines, never pooled.';
COMMENT ON COLUMN web_quiz_challenge_runs.anchor_serves_any IS
  'Internal. Serves of the anchor items to this child in any mode, this one included; a home first-time line requires 1.';
ALTER TABLE web_quiz_challenge_runs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE web_quiz_challenge_runs IS
  'Internal. Web quiz Challenge: one row per finished self-run exercise of a child (bigger, read aloud). Numbers only — the read-aloud recording is deleted after scoring and never referenced. Written only by the bot. Owner: Digital Coach team.';
COMMENT ON COLUMN web_quiz_challenge_runs.score IS
  'Internal. bigger: {correct, n, stopped}; read: {correct, attempted, stopped, finished_early, time_left}.';
COMMENT ON COLUMN web_quiz_challenge_runs.wcpm IS
  'Internal. Read aloud: words correct per minute (EGRA Toolkit 10.3); 0 when stopped on the first line.';

-- ─── live reading v3: a story page's speech keys (bot/database/migrations/web_quiz_live_read_keys.sql) ──
-- One row per story-page speech key (who, when, the language): the child's day cap and the day's read budget hold
-- across restarts. Never a transcript, a book's text, a word count or a score.
CREATE TABLE IF NOT EXISTS web_quiz_live_read_keys (
  id          uuid PRIMARY KEY,
  student_id  uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  src         text NOT NULL DEFAULT 'story_page' CHECK (src IN ('story_page')),
  lang        text CHECK (lang IN ('en', 'ur')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_quiz_live_read_keys_student_idx
  ON web_quiz_live_read_keys (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS web_quiz_live_read_keys_created_idx
  ON web_quiz_live_read_keys (created_at);
ALTER TABLE web_quiz_live_read_keys ENABLE ROW LEVEL SECURITY;

-- ─── web quiz Challenge runs: provenance columns, served/abandoned, weekly numbers, lamps (bot/database/migrations/web_quiz_challenge_runs_v2.sql) ──
ALTER TABLE web_quiz_challenge_runs
  ADD COLUMN IF NOT EXISTS bank_version       text,
  ADD COLUMN IF NOT EXISTS "set"              text,
  ADD COLUMN IF NOT EXISTS form               text,
  ADD COLUMN IF NOT EXISTS passage_id         text,
  ADD COLUMN IF NOT EXISTS item_set_id        text,
  ADD COLUMN IF NOT EXISTS mode               text,
  ADD COLUMN IF NOT EXISTS period_id          text,
  ADD COLUMN IF NOT EXISTS exposure_no        smallint,
  ADD COLUMN IF NOT EXISTS band               smallint,
  ADD COLUMN IF NOT EXISTS anchor_exposure_no smallint,
  ADD COLUMN IF NOT EXISTS anchor_block       text,
  ADD COLUMN IF NOT EXISTS homonym_in_list    boolean,
  ADD COLUMN IF NOT EXISTS draw_seed          text,
  ADD COLUMN IF NOT EXISTS canonical_id       uuid,
  ADD COLUMN IF NOT EXISTS id_src             text,
  ADD COLUMN IF NOT EXISTS id_confidence      text,
  ADD COLUMN IF NOT EXISTS via                text,
  ADD COLUMN IF NOT EXISTS share_code_id      uuid,
  ADD COLUMN IF NOT EXISTS class_id           uuid,
  ADD COLUMN IF NOT EXISTS helped             text,
  ADD COLUMN IF NOT EXISTS record             boolean,
  ADD COLUMN IF NOT EXISTS scorer_v           jsonb,
  ADD COLUMN IF NOT EXISTS started_at         timestamptz,
  ADD COLUMN IF NOT EXISTS audio_consent      text,
  ADD COLUMN IF NOT EXISTS audio_consent_at   timestamptz,
  ADD COLUMN IF NOT EXISTS audio_consent_by   text,
  ADD COLUMN IF NOT EXISTS audio_keep_until   timestamptz;

-- Named CHECKs, added once. NULL passes every one, so rows written before this migration are untouched.
-- id_src and via are validated in code (a new source is not a migration).
DO $$
DECLARE c record; old_status text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('wqcr_form_chk',          'form IN (''G1'',''G3'',''G5'')'),
    ('wqcr_mode_chk',          'mode IN (''check'',''practice'',''class_round'')'),
    ('wqcr_period_chk',        'period_id ~ ''^[0-9]{4}-(0[1-9]|1[0-2])$'''),
    ('wqcr_exposure_chk',      'exposure_no >= 1'),
    ('wqcr_band_chk',          'band BETWEEN 1 AND 3'),
    ('wqcr_anchor_exp_chk',    'anchor_exposure_no >= 1'),
    ('wqcr_anchor_block_chk',  'anchor_block IN (''A1'',''A2'',''G1A'')'),
    ('wqcr_id_conf_chk',       'id_confidence IN (''high'',''low'')'),
    ('wqcr_helped_chk',        'helped IN (''self'',''helped'',''not_asked'')'),
    ('wqcr_audio_consent_chk', 'audio_consent IN (''kept_ok'',''kept_no'',''not_asked'')'),
    ('wqcr_audio_by_chk',      'audio_consent_by IN (''grownup_tap'')'),
    ('wqcr_keep_needs_ok_chk', 'audio_keep_until IS NULL OR audio_consent = ''kept_ok'''),
    ('wqcr_status_v2_chk',     'status IN (''served'',''scoring'',''scored'',''failed'',''abandoned'')')
  ) AS t(name, expr) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'web_quiz_challenge_runs'::regclass) THEN
      EXECUTE format('ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT %I CHECK (%s)', c.name, c.expr);
    END IF;
  END LOOP;
  -- The original inline status CHECK has a generated name: found by its definition, then dropped, so the two new
  -- states can be written. wqcr_status_v2_chk above keeps every value it allowed.
  FOR old_status IN SELECT conname FROM pg_constraint
     WHERE conrelid = 'web_quiz_challenge_runs'::regclass AND contype = 'c'
       AND conname <> 'wqcr_status_v2_chk'
       AND pg_get_constraintdef(oid) LIKE '%status%scoring%' AND pg_get_constraintdef(oid) NOT LIKE '%served%'
  LOOP
    EXECUTE format('ALTER TABLE web_quiz_challenge_runs DROP CONSTRAINT %I', old_status);
  END LOOP;
END $$;

-- the record rule's lookup, and the sweeper's
CREATE INDEX IF NOT EXISTS web_quiz_challenge_runs_record_idx
  ON web_quiz_challenge_runs (canonical_id, exercise, period_id) WHERE mode = 'check';
CREATE INDEX IF NOT EXISTS web_quiz_challenge_runs_sweep_idx
  ON web_quiz_challenge_runs (status, created_at) WHERE status IN ('served', 'scoring');

-- Two record rules (web_quiz_challenge_runs_sampling.sql; they read the columns above): a record row is a check row,
-- and the child's first exposure of its passage or item set (the anchor block exempt). NULL record passes.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('wqcr_record_is_check_chk', 'record IS NOT TRUE OR mode IS NOT DISTINCT FROM ''check'''),
    ('wqcr_record_first_exposure_chk', 'record IS NOT TRUE OR anchor_block IS NOT NULL OR exposure_no IS NULL OR exposure_no = 1')
  ) AS t(name, expr) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'web_quiz_challenge_runs'::regclass) THEN
      EXECUTE format('ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT %I CHECK (%s)', c.name, c.expr);
    END IF;
  END LOOP;
END $$;

-- The record locks (web_quiz_challenge_runs_record_locks.sql): one record per canonical child × stop × period (per
-- language for read and listen) as partial UNIQUE indexes, six CHECKs on the serve's columns (one: a record row carries its whole key), and the first-exposure
-- rule above re-made without its "exposure_no IS NULL" escape.
CREATE UNIQUE INDEX IF NOT EXISTS web_quiz_challenge_runs_one_record_lang_uidx
  ON web_quiz_challenge_runs ((coalesce(canonical_id, student_id)), exercise, lang, period_id)
  WHERE record IS TRUE AND exercise IN ('read', 'listen');
CREATE UNIQUE INDEX IF NOT EXISTS web_quiz_challenge_runs_one_record_stop_uidx
  ON web_quiz_challenge_runs ((coalesce(canonical_id, student_id)), exercise, period_id)
  WHERE record IS TRUE AND exercise NOT IN ('read', 'listen');
DO $$
DECLARE c record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wqcr_record_first_exposure_chk'
               AND conrelid = 'web_quiz_challenge_runs'::regclass
               AND pg_get_constraintdef(oid) LIKE '%exposure_no IS NULL%') THEN
    ALTER TABLE web_quiz_challenge_runs DROP CONSTRAINT wqcr_record_first_exposure_chk;
  END IF;
  FOR c IN SELECT * FROM (VALUES
    ('wqcr_anchor_block_stop_chk',      'anchor_block IS NULL OR exercise IN (''missing'',''numbers'')'),
    ('wqcr_serves_any_needs_block_chk', 'anchor_serves_any IS NULL OR anchor_block IS NOT NULL'),
    ('wqcr_class_round_arm_chk',        'mode IS DISTINCT FROM ''class_round'' OR sample_arm IS NOT DISTINCT FROM ''class_round'''),
    ('wqcr_class_round_admin_chk',      'sample_arm IS DISTINCT FROM ''class_round'' OR admin_mode IS NOT DISTINCT FROM ''teacher_present'''),
    ('wqcr_record_provenance_chk',      'record IS NOT TRUE OR (form IS NOT NULL AND bank_version IS NOT NULL)'),
    ('wqcr_record_key_not_null_chk',    'record IS NOT TRUE OR (period_id IS NOT NULL AND coalesce(canonical_id, student_id) IS NOT NULL AND (exercise NOT IN (''read'',''listen'') OR lang IS NOT NULL))'),
    ('wqcr_record_first_exposure_chk',  'record IS NOT TRUE OR anchor_block IS NOT NULL OR exposure_no IS NOT DISTINCT FROM 1')
  ) AS t(name, expr) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = c.name AND conrelid = 'web_quiz_challenge_runs'::regclass) THEN
      EXECUTE format('ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT %I CHECK (%s)', c.name, c.expr);
    END IF;
  END LOOP;
END $$;

-- The mic notice (web_quiz_challenge_runs_notice_shown.sql): audio_consent also admits notice_shown, audio_consent_by notice_tap.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wqcr_audio_consent_chk'
                   AND conrelid = 'web_quiz_challenge_runs'::regclass
                   AND pg_get_constraintdef(oid) LIKE '%notice_shown%') THEN
    ALTER TABLE web_quiz_challenge_runs DROP CONSTRAINT IF EXISTS wqcr_audio_consent_chk;
    ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT wqcr_audio_consent_chk CHECK (audio_consent IN ('kept_ok', 'kept_no', 'not_asked', 'notice_shown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wqcr_audio_by_chk'
                   AND conrelid = 'web_quiz_challenge_runs'::regclass
                   AND pg_get_constraintdef(oid) LIKE '%notice_tap%') THEN
    ALTER TABLE web_quiz_challenge_runs DROP CONSTRAINT IF EXISTS wqcr_audio_by_chk;
    ALTER TABLE web_quiz_challenge_runs ADD CONSTRAINT wqcr_audio_by_chk CHECK (audio_consent_by IN ('grownup_tap', 'notice_tap'));
  END IF;
END $$;

COMMENT ON COLUMN web_quiz_challenge_runs.audio_consent IS
  'Internal. notice_shown (the mic notice was shown on this run) | not_asked | kept_ok | kept_no (the earlier keep question; kept_no is never kept). NULL with web_quiz_challenge_audio_consent off.';
COMMENT ON COLUMN web_quiz_challenge_runs.audio_consent_by IS
  'Internal. notice_tap (the child tapped the mic notice''s one control) | grownup_tap (the earlier keep question).';
COMMENT ON COLUMN web_quiz_challenge_runs.mode IS
  'Internal. check | practice | class_round. Only check rows enter a trend; NULL on rows written before the provenance columns.';
COMMENT ON COLUMN web_quiz_challenge_runs.record IS
  'Internal. Decided when the exercise is served: this run is the period''s record if it scores. Never inferred later.';
COMMENT ON COLUMN web_quiz_challenge_runs.audio_keep_until IS
  'Internal. scored_at + 90 days, only when audio_consent = kept_ok; the daily purge deletes the kept reading after it.';

-- The weekly health numbers, kept so the trend outlives the event store's retention. One row per week × line × cell.
CREATE TABLE IF NOT EXISTS web_quiz_strip_weekly (
  week        text        NOT NULL,                -- ISO week in PKT, e.g. 2026-W46
  line        text        NOT NULL,
  cell        text        NOT NULL DEFAULT '',     -- e.g. G45|ur|read
  value       numeric,
  n           integer,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week, line, cell)
);
ALTER TABLE web_quiz_strip_weekly ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE web_quiz_strip_weekly IS
  'Internal. Weekly health numbers of the web quiz Challenge (counts and shares only, no child). Written by the bot (service role).';

-- A child's reading and numbers lamps. Append-only and up-only: a new row is written only above the child's last rung
-- on that ladder; computed from check rows only.
CREATE TABLE IF NOT EXISTS child_rungs (
  id           bigserial   PRIMARY KEY,
  canonical_id uuid        NOT NULL,
  ladder       text        NOT NULL CHECK (ladder IN ('reading', 'numbers')),
  rung         smallint    NOT NULL CHECK (rung BETWEEN 1 AND 5),
  rule_v       text        NOT NULL,
  period_id    text        NOT NULL CHECK (period_id ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  row_id       uuid,                                -- the run that set it
  set_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS child_rungs_child_idx ON child_rungs (canonical_id, ladder, set_at DESC);
ALTER TABLE child_rungs ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE child_rungs IS
  'Internal. A child''s reading/numbers lamp, append-only and up-only, from check rows only. Written by the bot (service role).';
-- The stop that set the lamp, and at most one change per child × ladder × stop × period (web_quiz_child_rungs_once.sql).
ALTER TABLE child_rungs ADD COLUMN IF NOT EXISTS stop text CONSTRAINT child_rungs_stop_chk CHECK (stop IN ('read', 'listen', 'missing', 'bigger'));
CREATE UNIQUE INDEX IF NOT EXISTS child_rungs_once_per_stop_idx ON child_rungs (canonical_id, ladder, stop, period_id);
-- One row per rung change, never updated or deleted (BADGES §2.2): the API roles keep INSERT and SELECT only.
REVOKE UPDATE, DELETE ON child_rungs FROM service_role, authenticated, anon;

-- Columns live on every deployment that the consolidated snapshot above had lost (read by the Challenge's grade lookup).
ALTER TABLE students ADD COLUMN IF NOT EXISTS self_reported_class text;
ALTER TABLE quiz_sessions ADD COLUMN IF NOT EXISTS student_class text;


-- ─── niete_lp_taken (migration V1.6.8) — the one definition of "this teacher took this lesson plan" ──
-- Mirrors infrastructure/supabase/migrations/V1.6.8__niete_lp_taken.sql (bd-2wgr3d.22.2): every route
-- (WhatsApp send, app viewer open, app hand-off), grades 1-12. Needs niete_lp_downloads,
-- niete_lp612_deliveries and niete_lp_opens, all defined above.
CREATE OR REPLACE VIEW public.niete_lp_taken WITH (security_invoker = true) AS
-- grades 1-5, sent on WhatsApp
SELECT d.user_id AS user_id,
       'k5'::text AS plan_kind,
       d.lesson_id AS plan_ref,
       NULL::text AS lang,
       'whatsapp'::text AS route,
       NULL::text AS app_source,
       d.created_at AS taken_at,
       d.asset_id AS asset_id,
       d.version_stamp AS version_stamp,
       d.content_hash AS content_hash,
       'niete_lp_downloads'::text AS source_table,
       d.id AS source_id
  FROM public.niete_lp_downloads d
 WHERE d.status = 'sent'
   AND d.user_id IS NOT NULL
UNION ALL
-- grades 6-12, sent on WhatsApp (render claims made for the app are excluded: see the header)
SELECT g.user_id AS user_id,
       'g612'::text AS plan_kind,
       g.segment_id AS plan_ref,
       g.lang AS lang,
       'whatsapp'::text AS route,
       NULL::text AS app_source,
       g.delivered_at AS taken_at,
       NULL::uuid AS asset_id,
       g.template_version AS version_stamp,
       NULL::text AS content_hash,
       'niete_lp612_deliveries'::text AS source_table,
       g.id AS source_id
  FROM public.niete_lp612_deliveries g
 WHERE g.surface IN ('whatsapp', 'backfill')
UNION ALL
-- every plan opened in the teacher app, in its viewer or handed to another app
SELECT o.user_id AS user_id,
       o.plan_kind AS plan_kind,
       o.plan_ref AS plan_ref,
       o.lang AS lang,
       'app'::text AS route,
       o.source AS app_source,
       o.opened_at AS taken_at,
       NULL::uuid AS asset_id,
       NULL::text AS version_stamp,
       NULL::text AS content_hash,
       'niete_lp_opens'::text AS source_table,
       o.id AS source_id
  FROM public.niete_lp_opens o;

COMMENT ON VIEW public.niete_lp_taken IS
  'One row per lesson plan a teacher TOOK, by any route (WhatsApp send, app viewer open, app hand-off), grades 1-12. The one definition the bot, portal and RDF read (bd-2wgr3d.22.2). See V1.6.8.';

REVOKE ALL ON public.niete_lp_taken FROM anon, authenticated;
GRANT SELECT ON public.niete_lp_taken TO service_role;



-- ─────────────────────────────────────────────────────────────────────────────
-- Challenge content registry: passages, maths items, periods, equating links, draws
-- (mirror of bot/database/migrations/web_quiz_challenge_registry.sql + web_quiz_challenge_passages_provenance.sql
--  + web_quiz_challenge_passages_licence_calib.sql)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS challenge_passages (
  passage_id        text PRIMARY KEY,
  lang              text NOT NULL CHECK (lang IN ('en', 'ur')),
  kind              text NOT NULL CHECK (kind IN ('read', 'listen')),
  pool              text NOT NULL CHECK (pool IN ('check', 'practice')),
  band              smallint NOT NULL CHECK (band BETWEEN 1 AND 3),
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'reviewed', 'provisional', 'calibrated', 'retired')),
  is_reference      boolean NOT NULL DEFAULT false,
  released_at       timestamptz,
  withdrawn_at      timestamptz,
  withdraw_reason   text,
  tokens            smallint,
  sentences         smallint,
  mean_sent_len     numeric(4,1),
  max_word_len      smallint,
  readability       numeric(4,3) CHECK (readability BETWEEN 0 AND 1),
  readability_list  text,
  q_reach_1         smallint NOT NULL DEFAULT 0,
  q_reach_2         smallint NOT NULL DEFAULT 0,
  q_n               smallint NOT NULL DEFAULT 0,
  title_en          text,
  title_ur          text,
  source_ref        text,
  licence           text CONSTRAINT challenge_passages_licence_check
                    CHECK (licence IN ('textbook', 'cc_by', 'cc_by_sa', 'generated', 'published_instrument', 'partner_instrument', 'public_domain')),
  -- web_quiz_challenge_passages_licence_calib.sql: the credits line, the adaptation, the published difficulty data, the review record
  attribution       text,
  adapted           boolean NOT NULL DEFAULT false,
  adaptation_note   text,
  calib             jsonb,
  review            jsonb,
  -- web_quiz_challenge_passages_provenance.sql: only published_calibrated / reviewer_levelled are drawn for a counted serve
  provenance        text NOT NULL DEFAULT 'generated' CONSTRAINT challenge_passages_provenance_check
                    CHECK (provenance IN ('published_calibrated', 'reviewer_levelled', 'generated')),
  reviewer          text,
  reviewed_at       timestamptz,
  n_first_exposures integer NOT NULL DEFAULT 0,
  adjustment        numeric,
  se                numeric,
  method            text CHECK (method IN ('none', 'mean', 'ratio', 'linear')),
  signed_by         text,
  signed_at         timestamptz,
  twin_of           text REFERENCES challenge_passages(passage_id),
  text_hash         text,
  bank_version      text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT challenge_passages_practice_status
    CHECK (pool = 'check' OR status IN ('draft', 'reviewed', 'retired')),
  CONSTRAINT challenge_passages_reviewed_has_reviewer
    CHECK (status = 'draft' OR (reviewer IS NOT NULL AND reviewed_at IS NOT NULL))
);

-- exactly one live reference per (lang, band, kind) in the check pool
CREATE UNIQUE INDEX IF NOT EXISTS challenge_passages_reference_idx
  ON challenge_passages (lang, band, kind)
  WHERE is_reference AND pool = 'check' AND status <> 'retired';

-- at most two provisional passages per (lang, band, kind): enforced by the service and checked here
CREATE INDEX IF NOT EXISTS challenge_passages_cell_idx
  ON challenge_passages (lang, band, kind, pool, status, released_at);

CREATE UNIQUE INDEX IF NOT EXISTS challenge_passages_text_hash_idx
  ON challenge_passages (text_hash) WHERE text_hash IS NOT NULL;

ALTER TABLE challenge_passages ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE challenge_passages IS
  'Challenge passage registry: band, pool, status ladder, release time, readability, review and calibration sign-off; text is in the bank file';


CREATE TABLE IF NOT EXISTS challenge_items (
  item_id           text PRIMARY KEY,
  task              text NOT NULL CHECK (task IN ('bigger', 'missing', 'number_id')),
  form              text NOT NULL CHECK (form IN ('G3', 'G5', 'G1', 'shared')),
  band              smallint CHECK (band BETWEEN 1 AND 3),
  pool              text NOT NULL CHECK (pool IN ('check', 'practice')),
  template_id       text,
  params            jsonb NOT NULL DEFAULT '{}'::jsonb,
  params_hash       text NOT NULL,
  anchor            boolean NOT NULL DEFAULT false,
  anchor_block      text CHECK (anchor_block IN ('A1', 'A2', 'G1A')),
  anchor_pos        smallint,
  status            text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'reviewed', 'provisional', 'operational', 'retired')),
  difficulty        numeric,
  se                numeric,
  n                 integer NOT NULL DEFAULT 0,
  n_right           integer NOT NULL DEFAULT 0,
  n_wrong           integer NOT NULL DEFAULT 0,
  infit             numeric,
  outfit            numeric,
  dif_lang          numeric,
  signed_by         text,
  signed_at         timestamptz,
  retired_at        timestamptz,
  retire_reason     text,
  bank_version      text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT challenge_items_anchor_shape
    CHECK (NOT anchor OR (anchor_block IS NOT NULL AND anchor_pos IS NOT NULL AND status = 'operational' AND pool = 'check'))
);

-- practice and check pools are disjoint: one parameter set exists once per form (see the header)
CREATE UNIQUE INDEX IF NOT EXISTS challenge_items_params_hash_idx
  ON challenge_items (params_hash, form);

CREATE UNIQUE INDEX IF NOT EXISTS challenge_items_anchor_pos_idx
  ON challenge_items (anchor_block, anchor_pos) WHERE anchor;

ALTER TABLE challenge_items ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE challenge_items IS
  'Challenge maths item registry: task, form, band, pool, template and params, anchor block and position, Rasch estimates, status and sign-off';


CREATE TABLE IF NOT EXISTS challenge_periods (
  period_id             text PRIMARY KEY,
  starts_at             timestamptz NOT NULL,
  ends_at               timestamptz NOT NULL,
  anchor_block_version  text NOT NULL CHECK (anchor_block_version IN ('A1', 'A1+A2')),
  weights_v             text NOT NULL,
  bank_version          text NOT NULL,
  created_by            text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT challenge_periods_order CHECK (ends_at > starts_at)
);

ALTER TABLE challenge_periods ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE challenge_periods IS
  'Challenge periods (Pakistan calendar months): boundaries, the anchor block version, draw weights version and bank version in force';


CREATE TABLE IF NOT EXISTS challenge_links (
  id                     uuid PRIMARY KEY,
  from_passage           text NOT NULL REFERENCES challenge_passages(passage_id),
  to_passage             text NOT NULL REFERENCES challenge_passages(passage_id),
  lang                   text NOT NULL CHECK (lang IN ('en', 'ur')),
  band                   smallint NOT NULL CHECK (band BETWEEN 1 AND 3),
  design                 text NOT NULL CHECK (design IN ('random_groups', 'common_child')),
  window_from            text NOT NULL REFERENCES challenge_periods(period_id),
  window_to              text NOT NULL REFERENCES challenge_periods(period_id),
  n_from                 integer NOT NULL,
  n_to                   integer NOT NULL,
  ref_eligible_only      boolean NOT NULL DEFAULT true,
  method                 text NOT NULL CHECK (method IN ('none', 'mean', 'ratio', 'linear')),
  gap_sd                 numeric,
  adjustment             numeric,
  se                     numeric,
  comp_adjustment        numeric,
  entry_vs_promoted_sd   numeric,
  computed_at            timestamptz NOT NULL DEFAULT now(),
  proposed_by            text NOT NULL,
  signed_by              text,
  signed_at              timestamptz,
  CONSTRAINT challenge_links_signed_is_ref_eligible CHECK (signed_at IS NULL OR ref_eligible_only)
);

CREATE INDEX IF NOT EXISTS challenge_links_from_idx
  ON challenge_links (from_passage, signed_at DESC);

ALTER TABLE challenge_links ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE challenge_links IS
  'Passage equating links to the band reference: design, window, n, method, adjustment and SE; a row is live only once signed';


CREATE TABLE IF NOT EXISTS challenge_draws (
  draw_id            uuid PRIMARY KEY,
  run_id             uuid REFERENCES web_quiz_challenge_runs(id) ON DELETE SET NULL,
  canonical_id       uuid NOT NULL,
  period_id          text NOT NULL REFERENCES challenge_periods(period_id),
  stop               text NOT NULL CHECK (stop IN ('read', 'listen', 'bigger', 'missing', 'numbers')),
  lang               text NOT NULL CHECK (lang IN ('en', 'ur')),
  fixed_grade_band   text NOT NULL CHECK (fixed_grade_band IN ('G1', 'G23', 'G45')),
  open_band          smallint CHECK (open_band BETWEEN 1 AND 3),
  band               smallint CHECK (band BETWEEN 1 AND 3),
  band_reason        text NOT NULL
                     CHECK (band_reason IN ('entry_grade', 'promoted', 'line1_drop', 'fallback_exhausted', 'floor', 'anchor', 'set')),
  eligible           jsonb NOT NULL DEFAULT '[]'::jsonb,
  eligible_n         smallint NOT NULL DEFAULT 0,
  ref_eligible       boolean NOT NULL DEFAULT false,
  p                  numeric,
  weights_v          text NOT NULL,
  served_id          text,
  outcome            text NOT NULL CHECK (outcome IN ('served', 'lower_band', 'on_its_way')),
  seed               text,
  drawn_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS challenge_draws_cell_idx
  ON challenge_draws (lang, band, stop, period_id, drawn_at DESC);

CREATE INDEX IF NOT EXISTS challenge_draws_child_idx
  ON challenge_draws (canonical_id, period_id, stop);

-- one "on its way" draw log per child × stop × period × UTC hour (web_quiz_challenge_runs_record_locks.sql)
CREATE UNIQUE INDEX IF NOT EXISTS challenge_draws_on_its_way_hour_uidx
  ON challenge_draws (canonical_id, stop, period_id, (date_trunc('hour', drawn_at AT TIME ZONE 'UTC')))
  WHERE outcome = 'on_its_way';

ALTER TABLE challenge_draws ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE challenge_draws IS
  'One row per passage or item-set draw, served or not: eligible set with weights, probability, band reason and weights version (the draw audit)';

-- ─────────────────────────────────────────────────────────────────────────────
-- Challenge runs provenance columns, one statement per column so each is visible to the column gate
-- (mirror of bot/database/migrations/web_quiz_challenge_runs_v2.sql; idempotent beside the block above)
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS bank_version       text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS "set"              text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS form               text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS passage_id         text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS item_set_id        text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS mode               text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS period_id          text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS exposure_no        smallint;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS band               smallint;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS anchor_exposure_no smallint;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS anchor_block       text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS homonym_in_list    boolean;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS draw_seed          text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS canonical_id       uuid;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS id_src             text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS id_confidence      text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS via                text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS share_code_id      uuid;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS class_id           uuid;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS helped             text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS record             boolean;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS scorer_v           jsonb;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS started_at         timestamptz;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS audio_consent      text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS audio_consent_at   timestamptz;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS audio_consent_by   text;
ALTER TABLE web_quiz_challenge_runs ADD COLUMN IF NOT EXISTS audio_keep_until   timestamptz;

-- ─────────────────────────────────────────────────────────────────────────────
-- Child identity store (mirror of bot/database/migrations/child_identity.sql)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS child_identity (
  canonical_id   uuid        NOT NULL,              -- the child (students.id after merged_into fold)
  year_code      text        NOT NULL,              -- '2026-27'
  fixed_grade    smallint    NOT NULL CHECK (fixed_grade BETWEEN 1 AND 5),
  grade_source   text        NOT NULL CHECK (grade_source IN ('roster_class','share_code_class','tapped','teacher')),
  fixed_at       timestamptz NOT NULL DEFAULT now(),
  confirmed_at   timestamptz,                       -- §1.2 promotion
  confirmed_by   text        CHECK (confirmed_by IN ('teacher','device_twice','class_round')),
  PRIMARY KEY (canonical_id, year_code)
);

CREATE TABLE IF NOT EXISTS child_phone_bindings (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_id   uuid        NOT NULL,
  phone_norm     text,                              -- NULL after undo / STOP / expiry (erased, never kept)
  phone_tomb     text        NOT NULL,              -- hex(HMAC-SHA256(TOMB_SALT, phone_norm))[:32]
  via            text        NOT NULL CHECK (via IN ('save','learned','guest','teacher')),
  confirmed_at   timestamptz NOT NULL,              -- the family's / teacher's confirm
  bound_at       timestamptz NOT NULL DEFAULT now(),
  last_played_at timestamptz,
  expires_at     timestamptz NOT NULL,              -- 31 March 18:59:59Z of the academic year; renewed by play
  revoked_at     timestamptz,
  revoked_by     text        CHECK (revoked_by IN ('page_undo','stop','expiry','teacher','teacher_claim')),
  rebind_of      uuid        REFERENCES child_phone_bindings(id),
  code_id        text        REFERENCES child_bind_codes(code),   -- the JUGNU- code that made / last renewed it (child_phone_bindings_code.sql)
  device_hash    text,                              -- hex(sha256(device_ref))[:32] of the browser a child joined on; NULL once revoked (child_phone_bindings_device.sql)
  remember_shown_at timestamptz,                     -- when the first home drew "Jugnu will remember you on this phone"; set once (child_phone_bindings_remember_shown.sql)
  CHECK (phone_norm IS NULL OR revoked_at IS NULL)  -- a revoked row never keeps the phone
);
CREATE UNIQUE INDEX IF NOT EXISTS cpb_active_pair
  ON child_phone_bindings (phone_norm, canonical_id) WHERE phone_norm IS NOT NULL;
CREATE INDEX IF NOT EXISTS cpb_phone_active ON child_phone_bindings (phone_norm) WHERE phone_norm IS NOT NULL;
CREATE INDEX IF NOT EXISTS cpb_expiry ON child_phone_bindings (expires_at) WHERE phone_norm IS NOT NULL;
CREATE INDEX IF NOT EXISTS cpb_tomb ON child_phone_bindings (phone_tomb);
CREATE INDEX IF NOT EXISTS cpb_device ON child_phone_bindings (device_hash) WHERE device_hash IS NOT NULL;
CREATE OR REPLACE FUNCTION cpb_clear_device_on_revoke() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.revoked_at IS NOT NULL THEN
    NEW.device_hash := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cpb_clear_device ON child_phone_bindings;
CREATE TRIGGER cpb_clear_device BEFORE INSERT OR UPDATE ON child_phone_bindings
  FOR EACH ROW EXECUTE FUNCTION cpb_clear_device_on_revoke();

CREATE TABLE IF NOT EXISTS child_bind_codes (
  code           text        PRIMARY KEY,           -- 'JUGNU-' + 5 of [A-Z2-9], single use
  canonical_id   uuid        NOT NULL,
  device_ref     text,                              -- AUDIT ONLY: never read to identify or to trust
  minted_at      timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,              -- minted_at + 1 h, enforced by the binder
  used_at        timestamptz,
  outcome        text        CHECK (outcome IN ('bound','max_kids','max_phones','teacher_phone','code_expired','code_used','child_unknown')),
  CHECK (expires_at <= minted_at + interval '1 hour')
);

CREATE TABLE IF NOT EXISTS merge_log (             -- §12, the teacher queue's audit
  id             bigserial   PRIMARY KEY,
  loose_id       uuid        NOT NULL,
  candidate_id   uuid        NOT NULL,
  teacher_id     uuid        NOT NULL,
  decided_at     timestamptz NOT NULL DEFAULT now(),
  decision       text        NOT NULL CHECK (decision IN ('same','no','undo')),
  source         text        NOT NULL CHECK (source IN ('queue','class_tab','job')),   -- 'job': the backward-join job (child_identity_merge_tier.sql)
  tier           text        CHECK (tier IN ('roster_unique_with_loose','probable'))  -- the queue tier a decision was made on (child_identity_merge_tier.sql)
);

-- Row Level Security on every table above: the bot writes with the service
-- role (which bypasses RLS); nothing else may read child <-> phone pairs.
-- Idempotent, like everything else in this file.
ALTER TABLE child_identity       ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_phone_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_bind_codes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE merge_log            ENABLE ROW LEVEL SECURITY;

-- The language a child's links open in, one row per child (mirror of bot/database/migrations/child_language.sql)
CREATE TABLE IF NOT EXISTS child_language (
  canonical_id   uuid        PRIMARY KEY,           -- the child (as child_identity.canonical_id)
  language       text        NOT NULL CHECK (language IN ('en','ur')),
  source         text        NOT NULL CHECK (source IN ('join','chosen')),   -- 'join': the join link's; 'chosen': a grown-up's tap
  set_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE child_language ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────────────────────────────
-- Web quiz standing class link (mirror of bot/database/migrations/web_quiz_class_link.sql)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS class_links (
  code        text PRIMARY KEY CHECK (code ~ '^[A-HJ-NP-Z2-9]{8,16}$'),
  class_id    uuid NOT NULL REFERENCES public.classes(id),
  teacher_id  uuid NOT NULL REFERENCES public.users(id),
  term_code   text NOT NULL CHECK (term_code ~ '^[0-9]{4}-[0-9]{2}[ab]$'),
  minted_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS class_links_one_active
  ON public.class_links (class_id, term_code) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS class_links_teacher ON public.class_links (teacher_id);

ALTER TABLE public.class_links ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────────────────────────────
-- Web quiz send ledger (mirror of bot/database/migrations/web_quiz_message_ledger.sql)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists message_ledger (   -- unqualified like the other tables here (public)
  day        date          not null,                 -- Pakistan day (UTC+5)
  trigger    text          not null check (trigger in ('home_reply','bind_reply','guest_reply','class_link',
                                                       'class_round','teacher_queue','teacher_refusal')),
  class_id   uuid,
  initiated  text          not null check (initiated in ('user','bot')),
  recipient  text          not null check (recipient in ('family','teacher')),
  count      integer       not null default 0 check (count >= 0),
  usd        numeric(10,4) not null default 0,
  updated_at timestamptz   not null default now(),
  constraint message_ledger_no_bot_to_family check (not (initiated = 'bot' and recipient = 'family'))
);

create unique index if not exists message_ledger_key
  on public.message_ledger (day, trigger, coalesce(class_id, '00000000-0000-0000-0000-000000000000'::uuid), initiated, recipient);

alter table public.message_ledger enable row level security;

create or replace function public.message_ledger_add(
  p_day date, p_trigger text, p_class_id uuid, p_initiated text, p_recipient text, p_n integer, p_usd_each numeric default 0.015
) returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.message_ledger (day, trigger, class_id, initiated, recipient, count, usd)
  values (p_day, p_trigger, p_class_id, p_initiated, p_recipient, p_n, round(p_usd_each * p_n, 4))
  on conflict (day, trigger, coalesce(class_id, '00000000-0000-0000-0000-000000000000'::uuid), initiated, recipient)
  do update set count = message_ledger.count + excluded.count,
                usd = message_ledger.usd + excluded.usd,
                updated_at = now()
  returning count
$$;

revoke all on function public.message_ledger_add(date, text, uuid, text, text, integer, numeric) from public, anon, authenticated;
grant execute on function public.message_ledger_add(date, text, uuid, text, text, integer, numeric) to service_role;

comment on table public.message_ledger is
  'web quiz sends per Pakistan day, trigger, class, initiator and recipient (counts and US$ only); written by the bot (service role)';

-- message_ledger: teacher minutes (bot/database/migrations/web_quiz_message_ledger_minutes.sql)
-- After the send ledger's table and its seven-argument function above: the eight-argument function replaces it.
alter table if exists message_ledger
  add column if not exists minutes numeric(10,2) not null default 0 check (minutes >= 0);

-- message_ledger: cap hits beside sends (bot/database/migrations/web_quiz_message_ledger_capped.sql)
-- A reply the per-phone daily cap refused: counted here, never on count/usd; message_ledger_add never writes it.
alter table if exists message_ledger
  add column if not exists capped integer not null default 0 check (capped >= 0);

-- message_ledger: the one /quiz reply and the quiz-maker reply (bot/database/migrations/web_quiz_message_ledger_one_door.sql)
-- The trigger CHECK widened by two; every trigger above is still allowed.
alter table if exists message_ledger drop constraint if exists message_ledger_trigger_check;
alter table if exists message_ledger add constraint message_ledger_trigger_check
  check (trigger in ('home_reply','bind_reply','guest_reply','class_link','class_round','teacher_queue','teacher_refusal',
                     'one_door_reply','maker_reply'));

drop function if exists public.message_ledger_add(date, text, uuid, text, text, integer, numeric);

create or replace function public.message_ledger_add(
  p_day date, p_trigger text, p_class_id uuid, p_initiated text, p_recipient text, p_n integer,
  p_usd_each numeric default 0.015, p_minutes_each numeric default 0
) returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.message_ledger (day, trigger, class_id, initiated, recipient, count, usd, minutes)
  values (p_day, p_trigger, p_class_id, p_initiated, p_recipient, p_n, round(p_usd_each * p_n, 4), round(p_minutes_each * p_n, 2))
  on conflict (day, trigger, coalesce(class_id, '00000000-0000-0000-0000-000000000000'::uuid), initiated, recipient)
  do update set count = message_ledger.count + excluded.count,
                usd = message_ledger.usd + excluded.usd,
                minutes = message_ledger.minutes + excluded.minutes,
                updated_at = now()
  returning count
$$;

revoke all on function public.message_ledger_add(date, text, uuid, text, text, integer, numeric, numeric) from public, anon, authenticated;
grant execute on function public.message_ledger_add(date, text, uuid, text, text, integer, numeric, numeric) to service_role;

comment on column public.message_ledger.minutes is
  'teacher minutes spent on these sends (a class round: about one per child asked); 0 for sends that take no teacher time';
-- ─────────────────────────────────────────────────────────────────────────────
-- Web quiz class round draws (mirror of bot/database/migrations/web_quiz_class_round.sql)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS class_round_draws (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round               text NOT NULL UNIQUE CHECK (round ~ '^[0-9a-f]{16}$'),
  term_code           text NOT NULL CHECK (term_code ~ '^\d{4}-\d{2}[ab]$'),
  class_id            uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  stratum             text NOT NULL,
  "N_h"               integer NOT NULL CHECK ("N_h" > 0),
  "n_h"               integer NOT NULL CHECK ("n_h" > 0 AND "n_h" <= "N_h"),
  p_incl              numeric NOT NULL CHECK (p_incl > 0 AND p_incl <= 1),
  seed                bigint NOT NULL,
  weights_version     text NOT NULL,
  plan_sha256         text NOT NULL CHECK (plan_sha256 ~ '^[0-9a-f]{64}$'),
  window_start        timestamptz NOT NULL,
  window_end          timestamptz NOT NULL,
  k_counted           integer NOT NULL DEFAULT 10 CHECK (k_counted > 0),
  order_arm           text NOT NULL CHECK (order_arm IN ('round_first', 'week_first')),
  week_start          timestamptz,
  week_end            timestamptz,
  week_forwarded_at   timestamptz,
  roster_k            integer NOT NULL CHECK (roster_k >= 0),
  drawn_at            timestamptz NOT NULL DEFAULT now(),
  accepted_at         timestamptz,
  declined_at         timestamptz,
  started_at          timestamptz,
  ran_at              timestamptz,
  finished_at         timestamptz,
  children_present    integer CHECK (children_present >= 0),
  children_played     integer CHECK (children_played >= 0),
  counted_k           integer CHECK (counted_k >= 0),
  present_counted_k   integer CHECK (present_counted_k >= 0),
  position_aggregates jsonb,
  state               jsonb,
  CONSTRAINT class_round_draws_once_a_term UNIQUE (term_code, class_id),
  CONSTRAINT class_round_draws_key UNIQUE (term_code, round, class_id),
  CONSTRAINT class_round_draws_window CHECK (window_start < window_end),
  CONSTRAINT class_round_draws_week CHECK ((week_start IS NULL) = (week_end IS NULL) AND (week_start IS NULL OR week_start < week_end))
);

CREATE UNIQUE INDEX IF NOT EXISTS class_round_draws_once_a_year
  ON public.class_round_draws (class_id, left(term_code, 7));
CREATE INDEX IF NOT EXISTS class_round_draws_open_idx
  ON public.class_round_draws (class_id, term_code) WHERE finished_at IS NULL AND declined_at IS NULL;

ALTER TABLE public.class_round_draws ENABLE ROW LEVEL SECURITY;

-- The term's lines read the draw through this view: one row per draw, in the shape the statement reads. Counts and
-- position-only aggregates; no child key, no name, no child's position. security_invoker: it reads the table with the
-- caller's rights, so the table's row level security (no policy: service role only) applies to it as well.
--   band        G23 | G45, from the stratum
--   window_*, week_*   Pakistan days, both ends inclusive (the stored ends are exclusive instants)
--   state       not_yet | accepted (the teacher started the round) | declined ("Not this term")
--   closed      the round has closed (on the teacher's long-press or at the window's end)
--   present_k, absent_k, declined_k, done_k   from the close (or the round as it stands while it runs); NULL before Start
--   week_forwarded                             the class week's line was forwarded by the teacher
--   roster_k    the active roster at the draw (the statement's roster denominator)
CREATE OR REPLACE VIEW public.class_round_lines_v WITH (security_invoker = true) AS
SELECT d.round,
       d.term_code,
       d.class_id,
       c.school_id,
       substring(d.stratum FROM '(G23|G45)$') AS band,
       d.stratum,
       d.p_incl,
       d."N_h",
       d."n_h",
       d.weights_version,
       d.plan_sha256,
       d.order_arm,
       (d.window_start AT TIME ZONE 'Asia/Karachi')::date AS window_start,
       ((d.window_end AT TIME ZONE 'Asia/Karachi') - interval '1 microsecond')::date AS window_end,
       (d.week_start AT TIME ZONE 'Asia/Karachi')::date AS week_start,
       ((d.week_end AT TIME ZONE 'Asia/Karachi') - interval '1 microsecond')::date AS week_end,
       CASE WHEN d.declined_at IS NOT NULL THEN 'declined'
            WHEN d.accepted_at IS NOT NULL THEN 'accepted'
            ELSE 'not_yet' END AS state,
       (d.finished_at IS NOT NULL) AS closed,
       CASE WHEN d.state IS NULL THEN NULL
            ELSE COALESCE(d.children_present, (SELECT count(*) FROM jsonb_array_elements(d.state -> 'order') e WHERE e ->> 's' <> 'absent'))::integer END AS present_k,
       CASE WHEN d.state IS NULL THEN NULL
            ELSE COALESCE((d.state -> 'k' ->> 'absent')::integer, (SELECT count(*) FROM jsonb_array_elements(d.state -> 'order') e WHERE e ->> 's' = 'absent'))::integer END AS absent_k,
       CASE WHEN d.state IS NULL THEN NULL
            ELSE COALESCE((d.state -> 'k' ->> 'declined')::integer, (SELECT count(*) FROM jsonb_array_elements(d.state -> 'order') e WHERE e ->> 's' = 'declined'))::integer END AS declined_k,
       CASE WHEN d.state IS NULL THEN NULL
            ELSE COALESCE(d.children_played, (SELECT count(*) FROM jsonb_array_elements(d.state -> 'order') e WHERE e ->> 's' = 'done'))::integer END AS done_k,
       d.counted_k,
       d.present_counted_k,
       d.position_aggregates,
       (d.week_forwarded_at IS NOT NULL) AS week_forwarded,
       d.roster_k
  FROM public.class_round_draws d
  LEFT JOIN public.classes c ON c.id = d.class_id;


-- ── quiz_sessions.helped_by (V1.6.13, bd-v0toag.10): the child's one-tap "who helped?" answer
-- after a lesson quiz (quiz-helped-by.js). Written only while app_settings quiz_slo_retest_enabled is on.
ALTER TABLE quiz_sessions ADD COLUMN IF NOT EXISTS helped_by text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quiz_sessions_helped_by_chk' AND conrelid = 'quiz_sessions'::regclass) THEN
    ALTER TABLE quiz_sessions ADD CONSTRAINT quiz_sessions_helped_by_chk
      CHECK (helped_by IN ('no_one', 'classmate', 'teacher', 'family'));
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Web quiz direct ping (mirror of bot/database/migrations/web_quiz_sample_ping.sql)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists sample_ping_consents (   -- unqualified like the other tables here (public)
  binding_id   uuid        primary key references public.child_phone_bindings(id) on delete cascade,
  consent_v    smallint    not null check (consent_v >= 1),
  consented_at timestamptz not null default now()
);

create table if not exists sample_pings (
  id         uuid        primary key default gen_random_uuid(),
  term_code  text        not null,                  -- '2026-27b' (the sampler's term)
  phone_tomb text        not null,                  -- the binding's tombstone (a keyed hash), never the phone
  class_id   uuid,
  state      text        not null check (state in ('reserved','sent','failed')),
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  constraint sample_pings_once_a_term unique (term_code, phone_tomb)
);

alter table public.sample_ping_consents enable row level security;
alter table public.sample_pings enable row level security;

comment on table public.sample_ping_consents is
  'web quiz direct ping: the consent version a live binding agreed to (no phone, no name); service role only';
comment on table public.sample_pings is
  'web quiz direct ping: one row per phone tombstone per term (no phone, no child id); written by the bot (service role)';

-- ─────────────────────────────────────────────────────────────────────────────
-- Storybooks for the web quiz child app (mirror of bot/database/migrations/web_quiz_stories.sql): books, pages
-- with each word's box on the picture, versioned page voices with word timings, questions, a small event log.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS story_books (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id     text UNIQUE,
  slug          text UNIQUE NOT NULL,
  title         text NOT NULL,
  grade         smallint NOT NULL CHECK (grade BETWEEN 1 AND 5),
  lang          text NOT NULL CHECK (lang IN ('en', 'ur')),
  slo           text,
  slo_english   text,
  author        text,
  illustrator   text,
  pages         smallint NOT NULL DEFAULT 0,
  cover_file    text,
  cover_w       smallint,
  cover_h       smallint,
  pdf_r2_key    text,
  minutes       numeric(4,1),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'off')),
  featured_rank smallint,
  questions_sprite jsonb,
  created_at    timestamptz DEFAULT now(),
  updated_at    timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS story_books_shelf ON public.story_books (grade, lang) WHERE status = 'ready';

CREATE TABLE IF NOT EXISTS story_pages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id       uuid NOT NULL REFERENCES story_books(id) ON DELETE CASCADE,
  n             smallint NOT NULL CHECK (n >= 1),
  image_file    text NOT NULL,
  image_w       smallint NOT NULL,
  image_h       smallint NOT NULL,
  text          text NOT NULL DEFAULT '',
  words         jsonb NOT NULL DEFAULT '[]',
  text_band     jsonb,
  lines         jsonb,
  boxes_ok      boolean NOT NULL DEFAULT false,
  text_source   text CHECK (text_source IN ('pdf', 'read+boxes', 'read')),
  confidence    numeric(3,2),
  is_picture    boolean NOT NULL DEFAULT false,
  watermark     boolean NOT NULL DEFAULT false,
  UNIQUE (book_id, n)
);

CREATE TABLE IF NOT EXISTS story_page_voices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id       uuid NOT NULL REFERENCES story_pages(id) ON DELETE CASCADE,
  lang          text NOT NULL,
  provider      text NOT NULL,
  voice         text NOT NULL,
  model         text,
  audio_key     text NOT NULL,
  timing_key    text,
  ms            integer NOT NULL,
  timings       jsonb NOT NULL,
  timing_source text NOT NULL CHECK (timing_source IN ('provider', 'stt_align', 'provider+stt', 'forced_align')),
  wpm           numeric(5,1),
  drift_ms_mean numeric(6,1),
  drift_ms_max  numeric(6,1),
  wer           numeric(4,3),
  cost_usd      numeric(8,5),
  is_current    boolean NOT NULL DEFAULT true,
  created_at    timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS story_page_voices_current ON public.story_page_voices (page_id, lang) WHERE is_current;
-- 'low': the voice is kept but its word timings are not trusted, so the reader follows it line by line.
ALTER TABLE story_page_voices ADD COLUMN IF NOT EXISTS quality text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'story_page_voices_quality_check') THEN
    ALTER TABLE story_page_voices ADD CONSTRAINT story_page_voices_quality_check CHECK (quality IN ('low'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS story_questions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id       uuid NOT NULL REFERENCES story_books(id) ON DELETE CASCADE,
  n             smallint NOT NULL CHECK (n BETWEEN 1 AND 5),
  kind          text NOT NULL CHECK (kind IN ('literal', 'inference', 'vocab')),
  q             text NOT NULL,
  options       jsonb NOT NULL,
  answer_i      smallint NOT NULL CHECK (answer_i >= 0),
  page_ref      smallint,
  review_status text NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'reviewed', 'rejected')),
  reviewer_note text,
  audio         jsonb,
  UNIQUE (book_id, n)
);

CREATE TABLE IF NOT EXISTS story_events (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  child_id      uuid,
  hub_token_hash text,
  book_id       uuid NOT NULL,
  page_n        smallint,
  event         text NOT NULL CHECK (event IN ('story_opened', 'story_page_listened', 'story_page_read', 'story_questions_done', 'story_done', 'story_shared')),
  data          jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS story_events_child_at ON public.story_events (child_id, at DESC);
CREATE INDEX IF NOT EXISTS story_events_book_at ON public.story_events (book_id, at DESC);

ALTER TABLE public.story_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_page_voices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_events ENABLE ROW LEVEL SECURITY;
-- story_page_unvoiced (mirror of web_quiz_story_unvoiced.sql): a page a child opened before it had a voice
DO $$
DECLARE c record;
BEGIN
  -- Every check on the event names that lacks the new one goes, whatever name the database gave it (an inline CHECK is
  -- auto-named), so no six-name check is left beside the new one to refuse it.
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.story_events'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) LIKE '%story_opened%' AND pg_get_constraintdef(oid) NOT LIKE '%story_page_unvoiced%' LOOP
    EXECUTE format('ALTER TABLE public.story_events DROP CONSTRAINT %I', c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.story_events'::regclass AND contype = 'c'
                 AND pg_get_constraintdef(oid) LIKE '%story_page_unvoiced%') THEN
    ALTER TABLE public.story_events ADD CONSTRAINT story_events_event_check
      CHECK (event IN ('story_opened', 'story_page_listened', 'story_page_read', 'story_questions_done', 'story_done', 'story_shared', 'story_page_unvoiced'));
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- student_videos.language (mirror of web_quiz_student_videos_language.sql): the lesson's language, NULL = unknown
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE student_videos ADD COLUMN IF NOT EXISTS language text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'student_videos_language_chk' AND conrelid = 'student_videos'::regclass) THEN
    ALTER TABLE student_videos ADD CONSTRAINT student_videos_language_chk CHECK (language IN ('en', 'ur'));
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- student_videos.title_ur / chapter_ur (mirror of web_quiz_student_videos_title_ur.sql): Urdu-script names, NULL = none
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE student_videos ADD COLUMN IF NOT EXISTS title_ur text;
ALTER TABLE student_videos ADD COLUMN IF NOT EXISTS chapter_ur text;

-- ─────────────────────────────────────────────────────────────────────────────
-- web_quiz_merge_student (mirror of bot/database/migrations/web_quiz_handset_link.sql): merge a page-made
-- child into another child, every FK moved in one transaction, service_role only; and the index on the
-- sittings a browser played, which the handset bind reads.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_quiz_sessions_device_ref ON public.quiz_sessions (device_ref) WHERE device_ref IS NOT NULL;

CREATE OR REPLACE FUNCTION public.web_quiz_merge_student(p_from uuid, p_to uuid, p_actor text DEFAULT 'web_quiz')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from students%ROWTYPE;
  v_to   students%ROWTYPE;
  v_fk   record;
  v_ids  text[];
  v_moved jsonb := '{}'::jsonb;
  v_n    int;
  -- Every FK column to students this function was reviewed for (live sandbox, 7 Oct 2026).
  v_known text[] := ARRAY[
    'attendance_records.student_id', 'class_enrollments.student_id', 'exam_submissions.student_id',
    'quiz_sessions.student_id', 'quiz_sessions.invited_by_student_id', 'quiz_share_codes.invited_by_student_id',
    'child_test_draws.student_id', 'child_test_sessions.student_id', 'web_quiz_challenge_runs.student_id',
    'students.merged_into'
  ];
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from = p_to THEN
    RETURN jsonb_build_object('refused', 'same_or_null');
  END IF;
  SELECT * INTO v_from FROM students WHERE id = p_from FOR UPDATE;
  SELECT * INTO v_to   FROM students WHERE id = p_to   FOR UPDATE;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN RETURN jsonb_build_object('refused', 'unknown'); END IF;
  IF v_from.status = 'merged' OR v_to.status = 'merged' THEN RETURN jsonb_build_object('refused', 'already_merged'); END IF;
  IF v_from.list_id IS NOT NULL THEN RETURN jsonb_build_object('refused', 'listed'); END IF;
  IF EXISTS (SELECT 1 FROM class_enrollments WHERE student_id = p_from AND is_active) THEN
    RETURN jsonb_build_object('refused', 'enrolled');
  END IF;
  IF EXISTS (SELECT 1 FROM quiz_sessions WHERE student_id = p_from AND status = 'in_progress' AND expires_at > now()) THEN
    RETURN jsonb_build_object('refused', 'open_sitting');
  END IF;
  IF to_regclass('public.web_quiz_challenge_runs') IS NOT NULL AND EXISTS (
       SELECT 1 FROM web_quiz_challenge_runs WHERE student_id = p_from AND status = 'scoring' AND created_at > now() - interval '1 hour') THEN
    RETURN jsonb_build_object('refused', 'open_run');
  END IF;

  -- Fail closed on FK drift: a column this function was not reviewed for stops the merge.
  FOR v_fk IN
    SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'public.students'::regclass
  LOOP
    IF NOT (regexp_replace(v_fk.tbl, '^public\.', '') || '.' || v_fk.col) = ANY (v_known) THEN
      RAISE EXCEPTION 'web_quiz_merge_student: unreviewed FK %.% to students', v_fk.tbl, v_fk.col
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  -- Move every live FK column, the tombstone's own merged_into excluded (set last, below).
  FOR v_fk IN
    SELECT regexp_replace(c.conrelid::regclass::text, '^public\.', '') AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'public.students'::regclass
    ORDER BY 1, 2
  LOOP
    EXECUTE format('SELECT array_agg(id::text) FROM %I WHERE %I = $1', v_fk.tbl, v_fk.col) INTO v_ids USING p_from;
    IF v_ids IS NULL OR array_length(v_ids, 1) IS NULL THEN CONTINUE; END IF;
    IF v_fk.tbl = 'students' AND v_fk.col = 'merged_into' THEN
      -- children already merged INTO p_from now point at p_to
      EXECUTE format('UPDATE %I SET %I = $1 WHERE %I = $2 AND id <> $2', v_fk.tbl, v_fk.col, v_fk.col) USING p_to, p_from;
    ELSE
      EXECUTE format('UPDATE %I SET %I = $1 WHERE %I = $2', v_fk.tbl, v_fk.col, v_fk.col) USING p_to, p_from;
    END IF;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_moved := v_moved || jsonb_build_object(v_fk.tbl || '.' || v_fk.col, to_jsonb(v_ids));
    -- record_history allows the row ops only (INSERT/UPDATE/DELETE): the merge is an UPDATE of the
    -- listed rows; `old_vals.merge = true` and the actor mark it as a merge move, undone by id.
    INSERT INTO record_history (table_name, row_id, op, changed_cols, old_vals, new_vals, actor, actor_source, txid, changed_at)
    VALUES (v_fk.tbl, p_from::text, 'UPDATE', ARRAY[v_fk.col],
            jsonb_build_object(v_fk.col, p_from, 'ids', to_jsonb(v_ids), 'merge', true),
            jsonb_build_object(v_fk.col, p_to, 'n', v_n),
            coalesce(p_actor, 'web_quiz'), 'sql', txid_current(), now());
  END LOOP;

  -- A child who "invited" themself after the move is nobody's friend.
  UPDATE quiz_sessions SET invited_by_student_id = NULL WHERE student_id = p_to AND invited_by_student_id = p_to;
  UPDATE quiz_share_codes c SET invited_by_student_id = NULL
    WHERE c.invited_by_student_id = p_to
      AND EXISTS (SELECT 1 FROM quiz_sessions s WHERE s.share_code_id = c.id AND s.student_id = p_to AND s.invited_by_student_id IS NULL)
      AND NOT EXISTS (SELECT 1 FROM quiz_sessions s WHERE s.share_code_id = c.id AND s.student_id <> p_to);

  -- The tombstone, last (students has its own history trigger).
  UPDATE students SET status = 'merged', merged_into = p_to, is_active = false, updated_at = now() WHERE id = p_from;
  RETURN jsonb_build_object('from', p_from, 'to', p_to, 'moved', v_moved);
END;
$$;

REVOKE ALL ON FUNCTION public.web_quiz_merge_student(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.web_quiz_merge_student(uuid, uuid, text) TO service_role;
COMMENT ON FUNCTION public.web_quiz_merge_student(uuid, uuid, text) IS
  'web quiz: merge a page-made child into another child — every FK moved in one transaction, ids logged to record_history, tombstone last; service_role only';

-- ─────────────────────────────────────────────────────────────────────────────
-- coach_visit_requests.opened_at (mirror of V1.6.16): when the coach first opened the card, NULL = not yet
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE coach_visit_requests ADD COLUMN IF NOT EXISTS opened_at timestamptz;

NOTIFY pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────────────────────────────
-- coach_visit_requests.coach_plan (mirror of V1.6.17): the coach's step-4 choices, NULL = untouched
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE coach_visit_requests ADD COLUMN IF NOT EXISTS coach_plan jsonb;
COMMENT ON COLUMN coach_visit_requests.coach_plan IS
  'bd-tbprit.11: the coach''s step-4 choices {found, mode, flagged, flaggedAt, addedToVisitAt, sentAt, ai{0..3}}. Sensitivity: internal. No names or message text. NULL = untouched.';


-- web_quiz_push_subscriptions.sql: web push reminder consents (encrypted endpoint, HMAC lookup; service role only).
CREATE TABLE IF NOT EXISTS public.web_quiz_push_subscriptions (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text        NOT NULL CHECK (kind IN ('quiz_reminder','evening_plan')),
  via             text        NOT NULL CHECK (via IN ('family_phone','teacher_portal')),
  device_ref      text,                              -- the wq_dv browser id (server-random, never a phone); no parent table, as quiz_sessions.device_ref
  user_id         uuid        REFERENCES public.users(id),      -- teacher rows only
  student_id      uuid        REFERENCES public.students(id),   -- only when exactly one chip was on the device at consent; else NULL
  class_id        uuid        REFERENCES public.classes(id),    -- when resolvable from the quiz code; else NULL
  quiz_code       text,                              -- the public quiz code the child played
  lang            text        NOT NULL DEFAULT 'ur' CHECK (lang IN ('en','ur')),
  ua_class        text        NOT NULL CHECK (ua_class IN ('chrome_android','samsung','chrome_desktop','other')),
  endpoint_hash   text        NOT NULL UNIQUE,       -- hex(HMAC-SHA256(WQ_PUSH_HASH_SALT, endpoint)); 'retired:<id>' once a re-consent takes it
  endpoint_enc    text,                              -- AES-256-GCM(WQ_PUSH_ENC_KEY) of the endpoint; NULL once revoked
  keys_enc        text,                              -- AES-256-GCM of {p256dh, auth}; NULL once revoked
  consented_at    timestamptz NOT NULL,
  chips_n         smallint    NOT NULL DEFAULT 0,
  next_at         timestamptz,                       -- next send: 16:00 PKT (child) / 18:00 PKT (teacher), next school day
  last_sent_at    timestamptz,
  last_opened_at  timestamptz,
  sent_count      integer     NOT NULL DEFAULT 0,
  unopened_count  integer     NOT NULL DEFAULT 0,
  expires_at      timestamptz NOT NULL,              -- consented_at + 90 days; renewed to now + 90 days on each open
  revoked_at      timestamptz,
  revoked_by      text        CHECK (revoked_by IN ('page','notification','browser','stop','rotated','gone','unopened','class_phone','teacher','expiry')),
  rebind_of       uuid        REFERENCES public.web_quiz_push_subscriptions(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wqps_revoked_keeps_no_secret CHECK ((endpoint_enc IS NULL AND keys_enc IS NULL) OR revoked_at IS NULL),
  CONSTRAINT wqps_one_owner CHECK ((via = 'family_phone' AND user_id IS NULL AND device_ref IS NOT NULL) OR (via = 'teacher_portal' AND user_id IS NOT NULL))
);
COMMENT ON TABLE public.web_quiz_push_subscriptions IS 'Web push reminder consents (child family phone, teacher portal). Owner notify-org; steward the NIETE bot team. Service role only.';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.endpoint_hash IS 'Restricted-PII: HMAC of the push endpoint (a per-device capability URL); lookup only';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.endpoint_enc IS 'Restricted-PII: encrypted push endpoint; service role only; nulled on revoke';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.keys_enc IS 'Restricted-PII: encrypted p256dh+auth; service role only; nulled on revoke';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.device_ref IS 'PII: server-random browser id (wq_dv cookie); no parent table by design';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.student_id IS 'PII: child id; NULL unless exactly one chip on the device at consent';
COMMENT ON COLUMN public.web_quiz_push_subscriptions.user_id IS 'PII: the teacher (teacher_portal rows only)';
CREATE INDEX IF NOT EXISTS wqps_due_idx ON public.web_quiz_push_subscriptions (next_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS wqps_device_idx ON public.web_quiz_push_subscriptions (device_ref) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS wqps_revoked_idx ON public.web_quiz_push_subscriptions (revoked_at) WHERE revoked_at IS NOT NULL;
ALTER TABLE public.web_quiz_push_subscriptions ENABLE ROW LEVEL SECURITY;   -- no policy: service role only
DROP TRIGGER IF EXISTS wqps_updated_at ON public.web_quiz_push_subscriptions;
CREATE TRIGGER wqps_updated_at BEFORE UPDATE ON public.web_quiz_push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


-- ============================================================================
-- video_recommendations + video_reco_events: the training-video clip recommended after a NIETE coaching report,
-- and what the teacher did with it. Mirrors migrations V1.7.0 + V1.7.1 + V1.7.2 (final shape). No names, no phones.
-- ============================================================================
CREATE TABLE IF NOT EXISTS video_recommendations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coaching_session_id UUID NOT NULL REFERENCES coaching_sessions (id),
  user_id             UUID NOT NULL REFERENCES users (id),
  status              TEXT NOT NULL CHECK (status IN ('shown', 'shadow', 'none', 'error')),
  arm                 TEXT NOT NULL CHECK (arm IN ('video', 'control')),
  module_id           INTEGER,
  seg_id              TEXT,
  start_s             NUMERIC,
  end_s               NUMERIC,
  indicator           TEXT,      -- the id in this session's analysis scheme (37-id on prod), the outcome join key
  catalog_indicator   TEXT,      -- the chapter's v4 id
  indicator_scheme    TEXT,      -- fico_main_37 | fico_v4
  step_indicator      TEXT,
  differs_from_step   BOOLEAN NOT NULL DEFAULT false,
  repeat_module       BOOLEAN NOT NULL DEFAULT false,
  step_at_top         BOOLEAN NOT NULL DEFAULT false,
  target_source       TEXT,      -- step | card | card_text | phase
  alias_kind          TEXT,
  loop_angle          TEXT,
  observation_type    TEXT,      -- self | leader_observation
  language            TEXT,
  language_match      TEXT,
  teacher_level       INTEGER,
  teacher_level_source TEXT,
  level_match         TEXT,
  ladder_completed    BOOLEAN,
  reason_en           TEXT,
  reason_ur           TEXT,
  moment_at           TEXT,
  moment_quote        TEXT,      -- a short transcript line, names replaced by "[a student]"
  moment_source       TEXT,      -- transcript | scorer | card
  confidence          NUMERIC,
  none_reason         TEXT,
  candidates          JSONB,
  model               TEXT,
  catalog_version     TEXT,
  prompt_version      TEXT,
  usage               JSONB,
  experiment          TEXT,
  v10_group           TEXT,
  engine_ms           INTEGER,
  sent_via            TEXT,
  wamid               TEXT,
  sent_at             TIMESTAMPTZ,
  image_strip         BOOLEAN NOT NULL DEFAULT false,
  route               TEXT CHECK (route IN ('tag', 'step_text', 'card_text')),
  tag_mismatch        BOOLEAN,
  step_text_query     TEXT,
  attempts            SMALLINT CHECK (attempts IS NULL OR attempts IN (1, 2)),
  first_none_reason   TEXT,
  report_language_null BOOLEAN,
  lesson_language     TEXT CHECK (lesson_language IS NULL OR lesson_language IN ('en', 'ur')),
  chapter_language    TEXT CHECK (chapter_language IS NULL OR chapter_language IN ('en', 'ur', 'mixed')),
  report_via          TEXT CHECK (report_via IS NULL OR report_via IN ('image', 'slim', 'template', 'pdf')), -- V1.7.9
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (coaching_session_id)
);
COMMENT ON TABLE video_recommendations IS
  'The training-video chapter recommended after one coaching report (one row per session; control arm = status shadow, never sent).';
CREATE INDEX IF NOT EXISTS idx_video_reco_user_created ON video_recommendations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_reco_wamid ON video_recommendations (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_video_reco_experiment ON video_recommendations (experiment, created_at) WHERE experiment IS NOT NULL;

CREATE TABLE IF NOT EXISTS video_reco_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recommendation_id UUID NOT NULL REFERENCES video_recommendations (id),
  event             TEXT NOT NULL CHECK (event IN ('delivered', 'read', 'send_failed', 'click', 'open', 'play', 't30',
                                                   'segment_start', 'p50', 'p90', 'segment_end', 'ended', 'error')),
  at_s              NUMERIC,
  ua_class          TEXT,      -- in_app | browser | crawler
  surface           TEXT CHECK (surface IN ('wa', 'cr', 'portal')),
  code              TEXT,
  device            TEXT,      -- first 16 hex of sha256 of a random first-party cookie, never a phone
  client_ts         TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE video_reco_events IS
  'Delivery and player events for one video recommendation (first-only per event, surface and ua_class; clicks per device).';
CREATE INDEX IF NOT EXISTS idx_video_reco_events_rec ON video_reco_events (recommendation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_video_reco_events_first
  ON video_reco_events (recommendation_id, event, COALESCE(surface, 'wa'), COALESCE(ua_class, '-'))
  WHERE event NOT IN ('error', 'click');
CREATE UNIQUE INDEX IF NOT EXISTS uq_video_reco_events_click_device
  ON video_reco_events (recommendation_id, COALESCE(surface, 'wa'), COALESCE(ua_class, '-'), COALESCE(device, '-'))
  WHERE event = 'click';

-- ─────────────────────────────────────────────────────────────────────────────
-- COACHIP insight store (mirror of V1.8.0__coachip_insights.sql, bd-sex15q.14): types, tables, triggers,
-- RLS and comments copied verbatim from the migration (no BEGIN/COMMIT). Edit the migration first, then here.
-- ─────────────────────────────────────────────────────────────────────────────
-- ── ENUM types (D15) ─────────────────────────────────────────────────────────────────────────────────
DO $$ BEGIN CREATE TYPE coachip_status AS ENUM ('ok', 'insufficient', 'failed', 'mismatch'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_status IS '[Public] the state of one fact, signal or rollup; never rendered as a zero (B10)';
DO $$ BEGIN CREATE TYPE coachip_signal_source AS ENUM ('lp_fidelity', 'fico_v3', 'fico_v4', 'fico17', 'coachip_detector', 'egra', 'code'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_signal_source IS '[Public] which instrument produced a signal; a window reads one source per W (B19)';
DO $$ BEGIN CREATE TYPE coachip_signal_role AS ENUM ('primary', 'supporting', 'never'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_signal_role IS '[Public] the crosswalk role of an instrument for one W: primary is counted, supporting is shown, never is not read';
DO $$ BEGIN CREATE TYPE coachip_moment_kind AS ENUM ('missing', 'good', 'phonics'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_moment_kind IS '[Public] what a stored moment shows';
DO $$ BEGIN CREATE TYPE coachip_confidence AS ENUM ('high', 'medium', 'none'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_confidence IS '[Public] how the moment''s second was found (DESIGN §5)';
DO $$ BEGIN CREATE TYPE coachip_gloss_status AS ENUM ('ok', 'blocked', 'failed', 'not_applicable', 'pending', 'not_evaluated', 'paused'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_gloss_status IS '[Public] the state of a moment''s one-line gloss';
DO $$ BEGIN CREATE TYPE coachip_run_status AS ENUM ('ok', 'blocked', 'failed', 'not_applicable', 'pending'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_run_status IS '[Public] the state of one model call (x-analysis COST §5)';
DO $$ BEGIN CREATE TYPE coachip_failure_class AS ENUM ('http', 'timeout', 'empty', 'unparseable', 'truncated', 'gate', 'input_missing', 'cap_reached', 'env_mismatch', 'upstream'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_failure_class IS '[Public] why something failed; one closed list so the method sheet can count them';
DO $$ BEGIN CREATE TYPE coachip_clip_status AS ENUM ('ready', 'pending', 'failed', 'expired'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_clip_status IS '[Public] the pre-cut clip object; expired = deleted under the retention rule, the full recording still plays';
DO $$ BEGIN CREATE TYPE coachip_scope_kind AS ENUM ('coach', 'school', 'sector'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_scope_kind IS '[Public] the scope a rollup or a step belongs to';
DO $$ BEGIN CREATE TYPE coachip_intervention_level AS ENUM ('teacher', 'school', 'sector'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_intervention_level IS '[Public] who an intervention is run with (DESIGN §6)';
DO $$ BEGIN CREATE TYPE coachip_step_status AS ENUM ('open', 'completed', 'deferred', 'cancelled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_step_status IS '[Public] a coaching step''s life';
DO $$ BEGIN CREATE TYPE coachip_tick AS ENUM ('pending', 'yes', 'no'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_tick IS '[Public] the coach''s own did-it-work tick (the primary check)';
DO $$ BEGIN CREATE TYPE coachip_check_hit AS ENUM ('hit', 'partial', 'miss'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_check_hit IS '[Public] one later recording against a step''s check signal';
DO $$ BEGIN CREATE TYPE coachip_note_status AS ENUM ('sent', 'seen', 'set', 'dismissed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_note_status IS '[Public] an RM follow-up note''s life';
DO $$ BEGIN CREATE TYPE coachip_analysis AS ENUM ('gloss', 'phonics', 'homework'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_analysis IS '[Public] which model analysis a run belongs to';
DO $$ BEGIN CREATE TYPE coachip_run_purpose AS ENUM ('primary', 'fallback', 'recheck', 'drift_audit'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_run_purpose IS '[Public] why a model call was made: the live call, the supplier fallback, the 5% re-check or the monthly audit';
DO $$ BEGIN CREATE TYPE coachip_job_status AS ENUM ('running', 'ok', 'partial', 'failed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_job_status IS '[Public] one night''s job run';
DO $$ BEGIN CREATE TYPE coachip_phonics_gate AS ENUM ('testing', 'ok', 'paused'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_phonics_gate IS '[Public] the phonics detector''s gate (O8); not named coachip_phonics_state, which is the table (SPEC v2 §4 collision)';
DO $$ BEGIN CREATE TYPE coachip_stat_kind AS ENUM ('median', 'mean'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_stat_kind IS '[Public] a derived statistic''s kind (B5 add)';
DO $$ BEGIN CREATE TYPE coachip_stat_unit AS ENUM ('min', 's'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_stat_unit IS '[Public] a derived statistic''s unit';
DO $$ BEGIN CREATE TYPE coachip_step_verdict AS ENUM ('executed', 'partial', 'not_done', 'not_adjudicable', 'substituted', 'not_reached'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_step_verdict IS '[Public] one plan step''s verdict on the S4 chapter strip; not_reached = not_done after the lesson ran out of time (grey, G7)';
DO $$ BEGIN CREATE TYPE coachip_language AS ENUM ('ur', 'en'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_language IS '[Public] a child-result cell''s test language';
DO $$ BEGIN CREATE TYPE coachip_cell_status AS ENUM ('ok', 'insufficient', 'not_measured', 'not_graded'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_cell_status IS '[Public] a child-result cell: ok at >= 5 tested; insufficient below; not_measured for a gap subtask; not_graded before scoring exists';
DO $$ BEGIN CREATE TYPE coachip_audit_action AS ENUM ('decode', 'clip', 'full_audio', 'note_sent', 'circle_play'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_audit_action IS '[Public] what an audited read or send was (D20)';
DO $$ BEGIN CREATE TYPE coachip_circle_basis AS ENUM ('sector', 'coach'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON TYPE coachip_circle_basis IS '[Public] which ranking chose a circle moment: sector = the sector''s rank-1 W; coach = the coach''s own rank-1 W, the sector being under the B23 floor (SPEC v2.1 §11.1; V1.8.1)';

-- ── coachip_weaknesses ─────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_weaknesses (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  w_id                       text NOT NULL UNIQUE CHECK (w_id ~ '^W-[A-Z0-9-]+$'),
  parent_w_id                text REFERENCES coachip_weaknesses (w_id),
  primary_source             coachip_signal_source NOT NULL,
  pedagogical_weight         numeric(3,2) NOT NULL CHECK (pedagogical_weight BETWEEN 0 AND 1),
  is_s1_eligible             boolean NOT NULL,
  is_s7                      boolean NOT NULL,
  is_cause_line              boolean NOT NULL DEFAULT false,
  short_name_en              text NOT NULL CHECK (length(short_name_en) BETWEEN 1 AND 60),
  short_name_ur              text NOT NULL CHECK (length(short_name_ur) BETWEEN 1 AND 60),
  library_version            text NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_w_id IS DISTINCT FROM w_id)
);
COMMENT ON TABLE coachip_weaknesses IS 'The W catalogue (DESIGN §4, SPEC v2 §0.17): ids, weights and short names; long text stays in INTERVENTIONS.json. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_weaknesses.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_weaknesses.w_id IS '[Public] stable W id, e.g. W-IP-TIME';
COMMENT ON COLUMN coachip_weaknesses.parent_w_id IS '[Public] the parent W for a sub-row (W-IP for W-IP-TIME)';
COMMENT ON COLUMN coachip_weaknesses.primary_source IS '[Public] the instrument whose signal is counted for this W (FICO_CROSSWALK)';
COMMENT ON COLUMN coachip_weaknesses.pedagogical_weight IS '[Public] ranking weight (WEAKNESS_MAP §E)';
COMMENT ON COLUMN coachip_weaknesses.is_s1_eligible IS '[Public] may rank as a move on S1';
COMMENT ON COLUMN coachip_weaknesses.is_s7 IS '[Public] a child-result row shown on S7 only';
COMMENT ON COLUMN coachip_weaknesses.is_cause_line IS '[Public] recorded as a signal but shown only as its parent''s cause line (W-EXIT-TIME)';
COMMENT ON COLUMN coachip_weaknesses.short_name_en IS '[Public] short name, English';
COMMENT ON COLUMN coachip_weaknesses.short_name_ur IS '[Public] short name, Urdu';
COMMENT ON COLUMN coachip_weaknesses.library_version IS '[Public] INTERVENTIONS.json version the row was seeded from';
COMMENT ON COLUMN coachip_weaknesses.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_weaknesses.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_weaknesses_updated_at ON coachip_weaknesses;
CREATE TRIGGER coachip_weaknesses_updated_at BEFORE UPDATE ON coachip_weaknesses FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_weaknesses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_weaknesses ON coachip_weaknesses;
CREATE POLICY service_role_coachip_weaknesses ON coachip_weaknesses FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_weaknesses TO service_role;

-- ── coachip_weakness_signals ───────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_weakness_signals (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  source                     coachip_signal_source NOT NULL,
  indicator_id               text NOT NULL CHECK (indicator_id ~ '^([A-F][0-9]{1,2}|phase:[a-z_|]+|(code|flag):[a-z_]+|E[0-9]{1,2}|M[0-9]|-)$'),
  scale_min                  smallint,
  scale_max                  smallint,
  hit_rule                   text NOT NULL CHECK (length(hit_rule) BETWEEN 1 AND 200),
  role                       coachip_signal_role NOT NULL,
  crosswalk_version          text NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (w_id, source, indicator_id),
  CHECK (scale_min IS NULL OR scale_max > scale_min)
);
COMMENT ON TABLE coachip_weakness_signals IS 'The crosswalk as rows (WEAKNESS_MAP §F S18): per W, each instrument''s id, scale, hit rule and role. One source for screens, the job and the check strip. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_weakness_signals.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_weakness_signals.w_id IS '[Public] the W';
COMMENT ON COLUMN coachip_weakness_signals.source IS '[Public] the instrument';
COMMENT ON COLUMN coachip_weakness_signals.indicator_id IS '[Public] FICO id (C1), fidelity phase (phase:independent), a code leg or detector flag (code:sent_home, flag:letter_name_routine_only) or EGRA subtask (E4); ''-'' when the instrument has none';
COMMENT ON COLUMN coachip_weakness_signals.scale_min IS '[Public] lowest score on that instrument''s scale (1 on v3, 0 on v4); null for a phase';
COMMENT ON COLUMN coachip_weakness_signals.scale_max IS '[Public] highest score (4 on v3, 2 on v4)';
COMMENT ON COLUMN coachip_weakness_signals.hit_rule IS '[Public] the predicate in FICO_CROSSWALK notation, e.g. ''score <= 2''';
COMMENT ON COLUMN coachip_weakness_signals.role IS '[Public] primary (counted), supporting (shown, never counted) or never (not read)';
COMMENT ON COLUMN coachip_weakness_signals.crosswalk_version IS '[Public] FICO_CROSSWALK.md version';
COMMENT ON COLUMN coachip_weakness_signals.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_weakness_signals.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_weakness_signals_updated_at ON coachip_weakness_signals;
CREATE TRIGGER coachip_weakness_signals_updated_at BEFORE UPDATE ON coachip_weakness_signals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_weakness_signals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_weakness_signals ON coachip_weakness_signals;
CREATE POLICY service_role_coachip_weakness_signals ON coachip_weakness_signals FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_weakness_signals TO service_role;
CREATE UNIQUE INDEX IF NOT EXISTS uq_coachip_w_one_primary ON coachip_weakness_signals (w_id, source) WHERE role = 'primary';

-- ── coachip_interventions ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_interventions (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  i_id                       text NOT NULL UNIQUE CHECK (i_id ~ '^I-[A-Z0-9-]+$'),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  level                      coachip_intervention_level NOT NULL,
  rank_in_w                  smallint NOT NULL CHECK (rank_in_w >= 1),
  library_version            text NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (w_id, level, rank_in_w)
);
COMMENT ON TABLE coachip_interventions IS 'The I ids per W and level, in the experts'' order (DESIGN §6); text stays in INTERVENTIONS.json. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_interventions.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_interventions.i_id IS '[Public] stable intervention id';
COMMENT ON COLUMN coachip_interventions.w_id IS '[Public] the W it answers (sub-row first, LIBRARY_RULES)';
COMMENT ON COLUMN coachip_interventions.level IS '[Public] teacher (S5), school (S2/S8) or sector (S10)';
COMMENT ON COLUMN coachip_interventions.rank_in_w IS '[Public] the experts'' order within the W and level';
COMMENT ON COLUMN coachip_interventions.library_version IS '[Public] INTERVENTIONS.json version';
COMMENT ON COLUMN coachip_interventions.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_interventions.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_interventions_updated_at ON coachip_interventions;
CREATE TRIGGER coachip_interventions_updated_at BEFORE UPDATE ON coachip_interventions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_interventions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_interventions ON coachip_interventions;
CREATE POLICY service_role_coachip_interventions ON coachip_interventions FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_interventions TO service_role;

-- ── coachip_job_runs ───────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_job_runs (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_date                   date NOT NULL,
  pipeline_version           text NOT NULL CHECK (pipeline_version ~ '^coachip-[0-9]+\.[0-9]+\.[0-9]+$'),
  env_ref                    text NOT NULL CHECK (env_ref IN ('olvritwoqujtjvwfulbh','rpqkekcfvumypldbejhp','ihzciabopbttygxxgrkm')), -- V1.8.3
  started_at                 timestamptz NOT NULL,
  finished_at                timestamptz,
  attempt                    smallint NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  sessions_seen              integer NOT NULL DEFAULT 0 CHECK (sessions_seen >= 0),
  sessions_ok                integer NOT NULL DEFAULT 0 CHECK (sessions_ok >= 0),
  sessions_failed            integer NOT NULL DEFAULT 0 CHECK (sessions_failed >= 0),
  model_calls                integer NOT NULL DEFAULT 0 CHECK (model_calls >= 0),
  cost_usd                   numeric(8,4) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  is_cap_hit                 boolean NOT NULL DEFAULT false,
  stages_done                text[] NOT NULL DEFAULT '{}',
  status                     coachip_job_status NOT NULL DEFAULT 'running',
  failure_class              coachip_failure_class,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_date, pipeline_version),
  CHECK (finished_at IS NULL OR finished_at >= started_at),
  CHECK ((status = 'failed') = (failure_class IS NOT NULL))
);
COMMENT ON TABLE coachip_job_runs IS 'One row per nightly run per pipeline version (NIGHTLY_JOB §9). Dry runs never write here. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_job_runs.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_job_runs.run_date IS '[Internal] the night the run covers (Asia/Karachi date)';
COMMENT ON COLUMN coachip_job_runs.pipeline_version IS '[Internal] provenance: the nightly job''s semantic version; a change starts a new series (B19)';
COMMENT ON COLUMN coachip_job_runs.env_ref IS '[Internal] the Supabase ref asserted before the first write';
COMMENT ON COLUMN coachip_job_runs.started_at IS '[Internal] start (UTC)';
COMMENT ON COLUMN coachip_job_runs.finished_at IS '[Internal] end (UTC); null while running';
COMMENT ON COLUMN coachip_job_runs.attempt IS '[Internal] re-runs of the same date increment this; the row is upserted';
COMMENT ON COLUMN coachip_job_runs.sessions_seen IS '[Internal] sessions read';
COMMENT ON COLUMN coachip_job_runs.sessions_ok IS '[Internal] facts written ok';
COMMENT ON COLUMN coachip_job_runs.sessions_failed IS '[Internal] facts written failed';
COMMENT ON COLUMN coachip_job_runs.model_calls IS '[Internal] model calls made';
COMMENT ON COLUMN coachip_job_runs.cost_usd IS '[Internal] summed model cost (OpenRouter usage.cost)';
COMMENT ON COLUMN coachip_job_runs.is_cap_hit IS '[Internal] the US$2 cap stopped new calls';
COMMENT ON COLUMN coachip_job_runs.stages_done IS '[Internal] stage names completed, in order';
COMMENT ON COLUMN coachip_job_runs.status IS '[Internal] run state';
COMMENT ON COLUMN coachip_job_runs.failure_class IS '[Internal] why the run failed, when it did';
COMMENT ON COLUMN coachip_job_runs.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_job_runs.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_job_runs_updated_at ON coachip_job_runs;
CREATE TRIGGER coachip_job_runs_updated_at BEFORE UPDATE ON coachip_job_runs FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_job_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_job_runs ON coachip_job_runs;
CREATE POLICY service_role_coachip_job_runs ON coachip_job_runs FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_job_runs TO service_role;

-- ── coachip_session_facts ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_session_facts (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id                 uuid NOT NULL REFERENCES coaching_sessions (id),
  teacher_key                text NOT NULL CHECK (teacher_key ~ '^[0-9a-f]{16}$'),
  school_id                  uuid NOT NULL REFERENCES schools (id),
  sector                     text NOT NULL CHECK (sector IN ('B.K','Sihala','Urban-I','Nilore','Urban-II','Tarnol')),
  recorded_at                timestamptz NOT NULL,
  is_observed                boolean NOT NULL,
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  grader_model               text NOT NULL CHECK (length(grader_model) BETWEEN 1 AND 120),
  framework_version          text NOT NULL CHECK (framework_version ~ '^(lp_fidelity|fico_v3|fico_v4|fico17|coachip_detector|egra|code)(:[A-Za-z0-9._-]+)?$'),
  pipeline_version           text NOT NULL CHECK (pipeline_version ~ '^coachip-[0-9]+\.[0-9]+\.[0-9]+$'),
  input_hash                 text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  status                     coachip_status NOT NULL,
  failure_class              coachip_failure_class,
  is_mismatch                boolean NOT NULL,
  is_unusable                boolean NOT NULL,
  is_duplicate               boolean NOT NULL,
  duplicate_of_session_id    uuid REFERENCES coaching_sessions (id),
  is_lp_linked               boolean NOT NULL,
  subject                    text CHECK (subject IS NULL OR length(subject) <= 40),
  grade                      smallint CHECK (grade IS NULL OR grade BETWEEN 1 AND 12),
  lesson_type                text CHECK (lesson_type IS NULL OR lesson_type IN ('literacy_phonics','literacy_text','maths','other')),
  audio_s                    integer CHECK (audio_s IS NULL OR audio_s >= 0),
  ends_at_s                  integer CHECK (ends_at_s IS NULL OR ends_at_s >= 0),
  last_stamp_s               integer CHECK (last_stamp_s IS NULL OR last_stamp_s >= 0),
  last_done_s                integer CHECK (last_done_s IS NULL OR last_done_s >= 0),
  is_short_of_audio          boolean,
  is_ran_out_of_time         boolean,
  is_time_remained           boolean,
  is_sent_home               boolean,
  is_stamped                 boolean NOT NULL DEFAULT true,
  computed_at                timestamptz NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, grader_model, framework_version, pipeline_version),
  CHECK (is_duplicate = (duplicate_of_session_id IS NOT NULL)),
  CHECK (duplicate_of_session_id IS DISTINCT FROM session_id),
  CHECK ((status = 'failed') = (failure_class IS NOT NULL)),
  CHECK (status <> 'mismatch' OR is_mismatch),
  CHECK (is_ran_out_of_time IS NULL OR is_time_remained IS NOT NULL AND is_ran_out_of_time <> is_time_remained)
);
COMMENT ON TABLE coachip_session_facts IS 'One row per (session, grader, framework, pipeline version): population flags, cause split and provenance (NIGHTLY_JOB stage 1). The only teacher reference is teacher_key. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_session_facts.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_session_facts.session_id IS '[Internal] the recorded lesson';
COMMENT ON COLUMN coachip_session_facts.teacher_key IS '[Confidential] hex(HMAC-SHA256(COACHIP_TEACHER_KEY_SECRET, coachip-teacher:users.id))[0:16] (API.md A13); server only, never in a payload';
COMMENT ON COLUMN coachip_session_facts.school_id IS '[Internal] the teacher''s current school when computed (E7)';
COMMENT ON COLUMN coachip_session_facts.sector IS '[Internal] schools.region of that school';
COMMENT ON COLUMN coachip_session_facts.recorded_at IS '[Internal] coaching_sessions.created_at (UTC); weeks are cut in Asia/Karachi';
COMMENT ON COLUMN coachip_session_facts.is_observed IS '[Internal] true = coach visit (leader_observation), false = self-recording';
COMMENT ON COLUMN coachip_session_facts.job_run_id IS '[Internal] the run that wrote the row';
COMMENT ON COLUMN coachip_session_facts.grader_model IS '[Internal] provenance: lp_fidelity.model (or the FICO scorer''s model) the number was graded by (B14)';
COMMENT ON COLUMN coachip_session_facts.framework_version IS '[Internal] provenance: instrument and version, e.g. fico_v3 or lp_fidelity (B19)';
COMMENT ON COLUMN coachip_session_facts.pipeline_version IS '[Internal] provenance: the nightly job''s semantic version; a change starts a new series (B19)';
COMMENT ON COLUMN coachip_session_facts.input_hash IS '[Internal] sha256 of the allow-listed inputs (idempotency)';
COMMENT ON COLUMN coachip_session_facts.status IS '[Internal] ok / insufficient / failed / mismatch';
COMMENT ON COLUMN coachip_session_facts.failure_class IS '[Internal] set when status = failed';
COMMENT ON COLUMN coachip_session_facts.is_mismatch IS '[Internal] lp_fidelity.moderators.note = lesson_mismatch';
COMMENT ON COLUMN coachip_session_facts.is_unusable IS '[Internal] lp_fidelity.recording_unusable IS TRUE';
COMMENT ON COLUMN coachip_session_facts.is_duplicate IS '[Internal] same audio_hash as a kept session';
COMMENT ON COLUMN coachip_session_facts.duplicate_of_session_id IS '[Internal] the kept session when is_duplicate';
COMMENT ON COLUMN coachip_session_facts.is_lp_linked IS '[Internal] lp_fidelity.status = ok: a plan was linked and graded (coverage n; API.md §12)';
COMMENT ON COLUMN coachip_session_facts.subject IS '[Internal] lesson subject from lp_fidelity.meta or analysis_data.subject';
COMMENT ON COLUMN coachip_session_facts.grade IS '[Internal] lesson grade';
COMMENT ON COLUMN coachip_session_facts.lesson_type IS '[Internal] S11 gate for the literacy rows';
COMMENT ON COLUMN coachip_session_facts.audio_s IS '[Internal] lp_fidelity.recording.audio_s';
COMMENT ON COLUMN coachip_session_facts.ends_at_s IS '[Internal] lp_fidelity.recording.ends_at in seconds';
COMMENT ON COLUMN coachip_session_facts.last_stamp_s IS '[Internal] lp_fidelity.recording.last_stamp_s';
COMMENT ON COLUMN coachip_session_facts.last_done_s IS '[Internal] largest stamp of an executed/substituted/partial move';
COMMENT ON COLUMN coachip_session_facts.is_short_of_audio IS '[Internal] lp_fidelity.recording.transcript_short_of_audio';
COMMENT ON COLUMN coachip_session_facts.is_ran_out_of_time IS '[Internal] cause split (WEAKNESS_MAP §A); null when not computable';
COMMENT ON COLUMN coachip_session_facts.is_time_remained IS '[Internal] NOT is_ran_out_of_time when computable';
COMMENT ON COLUMN coachip_session_facts.is_sent_home IS '[Internal] homework leg of W-IP-HOME held';
COMMENT ON COLUMN coachip_session_facts.is_stamped IS '[Internal] false when recording.no_timestamps or no stamp parsed (moment confidence none)';
COMMENT ON COLUMN coachip_session_facts.computed_at IS '[Internal] when the job computed the row (UTC)';
COMMENT ON COLUMN coachip_session_facts.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_session_facts.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_session_facts_updated_at ON coachip_session_facts;
CREATE TRIGGER coachip_session_facts_updated_at BEFORE UPDATE ON coachip_session_facts FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_session_facts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_session_facts ON coachip_session_facts;
CREATE POLICY service_role_coachip_session_facts ON coachip_session_facts FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_session_facts TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_facts_school_recorded ON coachip_session_facts (school_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_coachip_facts_sector_recorded ON coachip_session_facts (sector, recorded_at);
CREATE INDEX IF NOT EXISTS idx_coachip_facts_teacher_recorded ON coachip_session_facts (teacher_key, recorded_at);

-- ── coachip_model_runs ─────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_model_runs (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id                 uuid NOT NULL REFERENCES coaching_sessions (id),
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  analysis                   coachip_analysis NOT NULL,
  target                     text NOT NULL DEFAULT '-' CHECK (target ~ '^(-|m[0-9]{1,2}|[A-F][0-9]{1,2})$'),
  purpose                    coachip_run_purpose NOT NULL DEFAULT 'primary',
  model                      text NOT NULL CHECK (model ~ '^[a-z0-9-]+/[a-z0-9.:-]+$'),
  prompt_version             text NOT NULL CHECK (prompt_version ~ '^(gloss|phonics|homework)_v[0-9]+$'),
  input_hash                 text NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  status                     coachip_run_status NOT NULL,
  failure_class              coachip_failure_class,
  output                     jsonb,
  tokens_in                  integer NOT NULL DEFAULT 0 CHECK (tokens_in >= 0),
  tokens_out                 integer NOT NULL DEFAULT 0 CHECK (tokens_out >= 0),
  cost_usd                   numeric(8,5) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, analysis, target, model, prompt_version, input_hash, purpose),
  CHECK (output IS NULL OR NOT jsonb_path_exists(output, '$.**.quote')),
  CHECK (status NOT IN ('blocked','failed') OR failure_class IS NOT NULL)
);
COMMENT ON TABLE coachip_model_runs IS 'One row per model call (x-analysis ANALYSES §4): model, prompt version, tokens, cost, gated output with quotes stripped. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_model_runs.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_model_runs.session_id IS '[Internal] the session the call read';
COMMENT ON COLUMN coachip_model_runs.job_run_id IS '[Internal] the night it ran';
COMMENT ON COLUMN coachip_model_runs.analysis IS '[Internal] gloss / phonics / homework';
COMMENT ON COLUMN coachip_model_runs.target IS '[Internal] the move id (m7) or FICO id the call is about; ''-'' for a whole session';
COMMENT ON COLUMN coachip_model_runs.purpose IS '[Internal] primary / fallback / recheck / drift_audit';
COMMENT ON COLUMN coachip_model_runs.model IS '[Internal] OpenRouter model id, e.g. openai/gpt-6-luna';
COMMENT ON COLUMN coachip_model_runs.prompt_version IS '[Internal] prompt file version';
COMMENT ON COLUMN coachip_model_runs.input_hash IS '[Internal] sha256 of the exact prompt input';
COMMENT ON COLUMN coachip_model_runs.status IS '[Internal] ok / blocked / failed / not_applicable / pending';
COMMENT ON COLUMN coachip_model_runs.failure_class IS '[Internal] why blocked or failed';
COMMENT ON COLUMN coachip_model_runs.output IS '[Internal] parsed output after the code gates; never a quote, never a name (CHECK)';
COMMENT ON COLUMN coachip_model_runs.tokens_in IS '[Internal] usage.prompt_tokens';
COMMENT ON COLUMN coachip_model_runs.tokens_out IS '[Internal] usage.completion_tokens';
COMMENT ON COLUMN coachip_model_runs.cost_usd IS '[Internal] usage.cost as returned';
COMMENT ON COLUMN coachip_model_runs.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_model_runs.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_model_runs_updated_at ON coachip_model_runs;
CREATE TRIGGER coachip_model_runs_updated_at BEFORE UPDATE ON coachip_model_runs FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_model_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_model_runs ON coachip_model_runs;
CREATE POLICY service_role_coachip_model_runs ON coachip_model_runs FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_model_runs TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_model_runs_job ON coachip_model_runs (job_run_id);

-- ── coachip_session_signals ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_session_signals (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fact_id                    uuid NOT NULL REFERENCES coachip_session_facts (id) ON DELETE CASCADE,
  session_id                 uuid NOT NULL REFERENCES coaching_sessions (id),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  source                     coachip_signal_source NOT NULL,
  is_in_denominator          boolean NOT NULL,
  is_hit                     boolean NOT NULL,
  value                      smallint,
  stamp_s                    integer CHECK (stamp_s IS NULL OR stamp_s >= 0),
  model_run_id               uuid REFERENCES coachip_model_runs (id),
  status                     coachip_status NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fact_id, w_id),
  CHECK (is_in_denominator OR NOT is_hit),
  CHECK (source <> 'coachip_detector' OR model_run_id IS NOT NULL)
);
COMMENT ON TABLE coachip_session_signals IS 'One row per W per session fact (NIGHTLY_JOB stage 2): in the W''s denominator or not, and a hit or not. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_session_signals.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_session_signals.fact_id IS '[Internal] the session fact';
COMMENT ON COLUMN coachip_session_signals.session_id IS '[Internal] denormalised for the check strip';
COMMENT ON COLUMN coachip_session_signals.w_id IS '[Internal] the W';
COMMENT ON COLUMN coachip_session_signals.source IS '[Internal] instrument read (the W''s primary for this window)';
COMMENT ON COLUMN coachip_session_signals.is_in_denominator IS '[Internal] the lesson''s plan asked for the step / the indicator was applicable';
COMMENT ON COLUMN coachip_session_signals.is_hit IS '[Internal] the W''s primary predicate held';
COMMENT ON COLUMN coachip_session_signals.value IS '[Internal] indicator score or detector F8 value; null for a phase';
COMMENT ON COLUMN coachip_session_signals.stamp_s IS '[Internal] second used for the moment, when any';
COMMENT ON COLUMN coachip_session_signals.model_run_id IS '[Internal] the detector call behind a coachip_detector signal';
COMMENT ON COLUMN coachip_session_signals.status IS '[Internal] ok / insufficient / failed / mismatch';
COMMENT ON COLUMN coachip_session_signals.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_session_signals.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_session_signals_updated_at ON coachip_session_signals;
CREATE TRIGGER coachip_session_signals_updated_at BEFORE UPDATE ON coachip_session_signals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_session_signals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_session_signals ON coachip_session_signals;
CREATE POLICY service_role_coachip_session_signals ON coachip_session_signals FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_session_signals TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_signals_w_session ON coachip_session_signals (w_id, session_id);

-- ── coachip_moments ────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_moments (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fact_id                    uuid NOT NULL REFERENCES coachip_session_facts (id) ON DELETE CASCADE,
  session_id                 uuid NOT NULL REFERENCES coaching_sessions (id),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  kind                       coachip_moment_kind NOT NULL,
  move_id                    text CHECK (move_id IS NULL OR move_id ~ '^m[0-9]{1,2}$'),
  phase                      text CHECK (phase IS NULL OR phase ~ '^[a-z_]+$'),
  from_s                     integer NOT NULL CHECK (from_s >= 0),
  to_s                       integer NOT NULL,
  moment_s                   integer CHECK (moment_s IS NULL OR moment_s >= 0),
  confidence                 coachip_confidence NOT NULL,
  credit                     numeric(3,2) CHECK (credit IS NULL OR credit BETWEEN 0 AND 1),
  gloss_en                   text CHECK (gloss_en IS NULL OR length(gloss_en) <= 90),
  gloss_ur                   text CHECK (gloss_ur IS NULL OR length(gloss_ur) <= 70),
  gloss_status               coachip_gloss_status NOT NULL DEFAULT 'pending',
  gloss_model_run_id         uuid REFERENCES coachip_model_runs (id),
  clip_r2_key                text CHECK (clip_r2_key IS NULL OR clip_r2_key ~ '^coachip/clips/(sandbox|staging|production)/[0-9a-f-]{36}/[0-9]+-[0-9]+\.mp3$'),
  clip_status                coachip_clip_status NOT NULL DEFAULT 'pending',
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fact_id, w_id, kind),
  CHECK (to_s > from_s AND to_s - from_s <= 90),
  CHECK ((gloss_status = 'ok') = (gloss_en IS NOT NULL AND gloss_ur IS NOT NULL)),
  CHECK (gloss_status <> 'ok' OR gloss_model_run_id IS NOT NULL),
  CHECK (clip_status <> 'ready' OR clip_r2_key IS NOT NULL),
  CHECK (confidence <> 'none' OR gloss_status IN ('not_applicable','not_evaluated'))
);
COMMENT ON TABLE coachip_moments IS 'A playable moment per (fact, W, kind) (DESIGN §5): seconds, confidence, gated gloss, pre-cut clip key. Never a quote. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_moments.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_moments.fact_id IS '[Internal] the session fact';
COMMENT ON COLUMN coachip_moments.session_id IS '[Internal] the recording';
COMMENT ON COLUMN coachip_moments.w_id IS '[Internal] the W the moment shows';
COMMENT ON COLUMN coachip_moments.kind IS '[Internal] missing / good / phonics';
COMMENT ON COLUMN coachip_moments.move_id IS '[Internal] lp_fidelity move id the moment is cut on';
COMMENT ON COLUMN coachip_moments.phase IS '[Internal] the plan step''s phase';
COMMENT ON COLUMN coachip_moments.from_s IS '[Internal] clip start in the recording (s)';
COMMENT ON COLUMN coachip_moments.to_s IS '[Internal] clip end (s); at most 90 s after from_s';
COMMENT ON COLUMN coachip_moments.moment_s IS '[Internal] the stamp itself (''in the lesson 18:42'')';
COMMENT ON COLUMN coachip_moments.confidence IS '[Internal] high (stamped move or indicator) / medium (skipped move) / none';
COMMENT ON COLUMN coachip_moments.credit IS '[Internal] move credit, used to pick the pair';
COMMENT ON COLUMN coachip_moments.gloss_en IS '[Internal] gated one-line gloss, English, code prefix included';
COMMENT ON COLUMN coachip_moments.gloss_ur IS '[Internal] gated one-line gloss, Urdu';
COMMENT ON COLUMN coachip_moments.gloss_status IS '[Internal] ok / blocked / failed / not_applicable / pending / not_evaluated / paused';
COMMENT ON COLUMN coachip_moments.gloss_model_run_id IS '[Internal] the call that wrote the gloss (model and prompt version live there)';
COMMENT ON COLUMN coachip_moments.clip_r2_key IS '[Internal] R2 object key of the pre-cut clip; carries no teacher identifier';
COMMENT ON COLUMN coachip_moments.clip_status IS '[Internal] ready / pending / failed / expired';
COMMENT ON COLUMN coachip_moments.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_moments.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_moments_updated_at ON coachip_moments;
CREATE TRIGGER coachip_moments_updated_at BEFORE UPDATE ON coachip_moments FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_moments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_moments ON coachip_moments;
CREATE POLICY service_role_coachip_moments ON coachip_moments FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_moments TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_moments_session ON coachip_moments (session_id);
CREATE INDEX IF NOT EXISTS idx_coachip_moments_w_kind ON coachip_moments (w_id, kind);

-- ── coachip_session_steps ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_session_steps (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fact_id                    uuid NOT NULL REFERENCES coachip_session_facts (id) ON DELETE CASCADE,
  ordinal                    smallint NOT NULL CHECK (ordinal >= 1),
  move_id                    text NOT NULL CHECK (move_id ~ '^m[0-9]{1,2}$'),
  phase                      text NOT NULL CHECK (phase ~ '^[a-z_]+$'),
  verdict                    coachip_step_verdict NOT NULL,
  is_counted                 boolean NOT NULL,
  from_s                     integer CHECK (from_s IS NULL OR from_s >= 0),
  to_s                       integer,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fact_id, ordinal),
  UNIQUE (fact_id, move_id),
  CHECK ((from_s IS NULL) = (to_s IS NULL)),
  CHECK (to_s IS NULL OR to_s > from_s)
);
COMMENT ON TABLE coachip_session_steps IS 'The S4 chapter strip (API.md §3 Moment.steps[]): one row per plan step of a graded session, its verdict and seconds. No step text, no quote. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_session_steps.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_session_steps.fact_id IS '[Internal] the session fact';
COMMENT ON COLUMN coachip_session_steps.ordinal IS '[Internal] position in the plan';
COMMENT ON COLUMN coachip_session_steps.move_id IS '[Internal] lp_fidelity move id';
COMMENT ON COLUMN coachip_session_steps.phase IS '[Internal] the step''s phase; the label comes from COPY by phase';
COMMENT ON COLUMN coachip_session_steps.verdict IS '[Internal] collapsed verdict for the strip';
COMMENT ON COLUMN coachip_session_steps.is_counted IS '[Internal] moves[].counted (the required-move rule, O5)';
COMMENT ON COLUMN coachip_session_steps.from_s IS '[Internal] the step''s [MM:SS] stamp in seconds; null when not stamped';
COMMENT ON COLUMN coachip_session_steps.to_s IS '[Internal] next stamp or recording end; null when from_s is null';
COMMENT ON COLUMN coachip_session_steps.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_session_steps.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_session_steps_updated_at ON coachip_session_steps;
CREATE TRIGGER coachip_session_steps_updated_at BEFORE UPDATE ON coachip_session_steps FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_session_steps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_session_steps ON coachip_session_steps;
CREATE POLICY service_role_coachip_session_steps ON coachip_session_steps FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_session_steps TO service_role;

-- ── coachip_rollups ────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_rollups (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_kind                 coachip_scope_kind NOT NULL,
  coach_user_id              uuid REFERENCES users (id),
  school_id                  uuid REFERENCES schools (id),
  sector                     text CHECK (sector IS NULL OR sector IN ('B.K','Sihala','Urban-I','Nilore','Urban-II','Tarnol')),
  scope_id                   text GENERATED ALWAYS AS (COALESCE(coach_user_id::text, school_id::text, sector)) STORED,
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  window_start               date NOT NULL,
  window_end                 date NOT NULL,
  window_weeks               smallint NOT NULL CHECK (window_weeks IN (4, 8)),
  numerator                  integer NOT NULL CHECK (numerator >= 0),
  denominator                integer NOT NULL CHECK (denominator >= 0),
  numerator_observed         integer NOT NULL DEFAULT 0 CHECK (numerator_observed >= 0),
  denominator_observed       integer NOT NULL DEFAULT 0 CHECK (denominator_observed >= 0),
  teacher_count              integer NOT NULL CHECK (teacher_count >= 0),
  coach_count                integer NOT NULL DEFAULT 1 CHECK (coach_count >= 0),
  coaches_with_5plus         integer NOT NULL DEFAULT 1 CHECK (coaches_with_5plus >= 0),
  excluded_mismatch          integer NOT NULL DEFAULT 0 CHECK (excluded_mismatch >= 0),
  excluded_unusable          integer NOT NULL DEFAULT 0 CHECK (excluded_unusable >= 0),
  excluded_duplicate         integer NOT NULL DEFAULT 0 CHECK (excluded_duplicate >= 0),
  excluded_failed            integer NOT NULL DEFAULT 0 CHECK (excluded_failed >= 0),
  recordings                 integer NOT NULL DEFAULT 0 CHECK (recordings >= 0),
  recordings_linked          integer NOT NULL DEFAULT 0 CHECK (recordings_linked >= 0),
  stat_kind                  coachip_stat_kind,
  stat_unit                  coachip_stat_unit,
  stat_value                 numeric(6,1),
  stat_base                  integer CHECK (stat_base IS NULL OR stat_base >= 0),
  rank                       smallint CHECK (rank IS NULL OR rank IN (1, 2)),
  product                    numeric(6,4) CHECK (product IS NULL OR product >= 0),
  is_hysteresis_applied      boolean NOT NULL DEFAULT false,
  grader_model               text NOT NULL CHECK (length(grader_model) BETWEEN 1 AND 120),
  framework_version          text NOT NULL CHECK (framework_version ~ '^(lp_fidelity|fico_v3|fico_v4|fico17|coachip_detector|egra|code)(:[A-Za-z0-9._-]+)?$'),
  pipeline_version           text NOT NULL CHECK (pipeline_version ~ '^coachip-[0-9]+\.[0-9]+\.[0-9]+$'),
  status                     coachip_status NOT NULL,
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  computed_at                timestamptz NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope_kind = 'coach'  AND coach_user_id IS NOT NULL AND school_id IS NULL AND sector IS NULL) OR (scope_kind = 'school' AND school_id IS NOT NULL AND coach_user_id IS NULL AND sector IS NULL) OR (scope_kind = 'sector' AND sector IS NOT NULL AND coach_user_id IS NULL AND school_id IS NULL)),
  UNIQUE (scope_kind, scope_id, w_id, window_start, window_end, grader_model, framework_version, pipeline_version),
  CHECK (numerator <= denominator AND numerator_observed <= numerator AND denominator_observed <= denominator),
  CHECK (recordings_linked <= recordings),
  CHECK (window_end = window_start + (7 * window_weeks - 1)),
  CHECK (EXTRACT(ISODOW FROM window_start) = 1),
  CHECK ((stat_kind IS NULL) = (stat_value IS NULL) AND (stat_kind IS NULL) = (stat_base IS NULL) AND (stat_kind IS NULL) = (stat_unit IS NULL)),
  CHECK (status <> 'ok' OR scope_kind <> 'sector' OR (denominator >= 40 AND coaches_with_5plus >= 3)),
  CHECK (status <> 'ok' OR scope_kind <> 'coach' OR denominator >= 20),
  CHECK (rank IS NULL OR status = 'ok')
);
COMMENT ON TABLE coachip_rollups IS 'Per scope, W and window: n of d with exclusions, floors, the B23 columns, the derived statistic and the rank (NIGHTLY_JOB stages 6-7). Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_rollups.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_rollups.scope_kind IS '[Internal] coach / school / sector';
COMMENT ON COLUMN coachip_rollups.coach_user_id IS '[Internal] the coach (staff user) when scope_kind = coach; never a teacher';
COMMENT ON COLUMN coachip_rollups.school_id IS '[Internal] the school when scope_kind = school';
COMMENT ON COLUMN coachip_rollups.sector IS '[Internal] the sector literal when scope_kind = sector';
COMMENT ON COLUMN coachip_rollups.scope_id IS '[Internal] one key for the three scope columns (generated)';
COMMENT ON COLUMN coachip_rollups.w_id IS '[Internal] the W';
COMMENT ON COLUMN coachip_rollups.window_start IS '[Internal] first Monday of the window (Asia/Karachi)';
COMMENT ON COLUMN coachip_rollups.window_end IS '[Internal] last Sunday of the window';
COMMENT ON COLUMN coachip_rollups.window_weeks IS '[Internal] 4 at >= floor, else 8';
COMMENT ON COLUMN coachip_rollups.numerator IS '[Internal] lessons where the W held (n)';
COMMENT ON COLUMN coachip_rollups.denominator IS '[Internal] lessons in the W''s denominator (d)';
COMMENT ON COLUMN coachip_rollups.numerator_observed IS '[Internal] n from coach visits only (self-recorded n = numerator - this)';
COMMENT ON COLUMN coachip_rollups.denominator_observed IS '[Internal] d from coach visits only';
COMMENT ON COLUMN coachip_rollups.teacher_count IS '[Internal] distinct teacher keys with a hit (the >= 3 codes leg)';
COMMENT ON COLUMN coachip_rollups.coach_count IS '[Internal] coaches contributing (B23)';
COMMENT ON COLUMN coachip_rollups.coaches_with_5plus IS '[Internal] coaches with >= 5 in-denominator lessons (B23)';
COMMENT ON COLUMN coachip_rollups.excluded_mismatch IS '[Internal] lessons dropped as lesson_mismatch';
COMMENT ON COLUMN coachip_rollups.excluded_unusable IS '[Internal] lessons dropped as recording_unusable';
COMMENT ON COLUMN coachip_rollups.excluded_duplicate IS '[Internal] lessons dropped as duplicate audio';
COMMENT ON COLUMN coachip_rollups.excluded_failed IS '[Internal] lessons whose analysis failed';
COMMENT ON COLUMN coachip_rollups.recordings IS '[Internal] all recordings in scope and window (coverage d)';
COMMENT ON COLUMN coachip_rollups.recordings_linked IS '[Internal] recordings with a graded plan (coverage n)';
COMMENT ON COLUMN coachip_rollups.stat_kind IS '[Internal] derived statistic kind (B5 add)';
COMMENT ON COLUMN coachip_rollups.stat_unit IS '[Internal] its unit';
COMMENT ON COLUMN coachip_rollups.stat_value IS '[Internal] its value';
COMMENT ON COLUMN coachip_rollups.stat_base IS '[Internal] its base, said once as a clause';
COMMENT ON COLUMN coachip_rollups.rank IS '[Internal] S1/S8 move rank after hysteresis';
COMMENT ON COLUMN coachip_rollups.product IS '[Internal] prevalence x weight used for the rank';
COMMENT ON COLUMN coachip_rollups.is_hysteresis_applied IS '[Internal] last window''s order kept (top two within 10%)';
COMMENT ON COLUMN coachip_rollups.grader_model IS '[Internal] provenance: lp_fidelity.model (or the FICO scorer''s model) the number was graded by (B14)';
COMMENT ON COLUMN coachip_rollups.framework_version IS '[Internal] provenance: instrument and version, e.g. fico_v3 or lp_fidelity (B19)';
COMMENT ON COLUMN coachip_rollups.pipeline_version IS '[Internal] provenance: the nightly job''s semantic version; a change starts a new series (B19)';
COMMENT ON COLUMN coachip_rollups.status IS '[Internal] ok, or insufficient below the floor (20 coach, 40 + B23 sector)';
COMMENT ON COLUMN coachip_rollups.job_run_id IS '[Internal] the run that wrote it';
COMMENT ON COLUMN coachip_rollups.computed_at IS '[Internal] when computed (UTC)';
COMMENT ON COLUMN coachip_rollups.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_rollups.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_rollups_updated_at ON coachip_rollups;
CREATE TRIGGER coachip_rollups_updated_at BEFORE UPDATE ON coachip_rollups FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_rollups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_rollups ON coachip_rollups;
CREATE POLICY service_role_coachip_rollups ON coachip_rollups FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_rollups TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_rollups_read ON coachip_rollups (scope_kind, scope_id, window_end DESC);

-- ── coachip_circle_items ───────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_circle_items (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sector                     text NOT NULL CHECK (sector IN ('B.K','Sihala','Urban-I','Nilore','Urban-II','Tarnol')),
  week_start                 date NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  coach_user_id              uuid NOT NULL REFERENCES users (id),
  moment_id                  uuid NOT NULL REFERENCES coachip_moments (id),
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  basis                      coachip_circle_basis NOT NULL DEFAULT 'sector',
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sector, week_start, coach_user_id)
);
COMMENT ON TABLE coachip_circle_items IS 'The stored circle predicate (SPEC v2 B3): one moment per coach per sector per week the RM may play. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_circle_items.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_circle_items.sector IS '[Internal] the RM''s sector';
COMMENT ON COLUMN coachip_circle_items.week_start IS '[Internal] Monday of the circle week';
COMMENT ON COLUMN coachip_circle_items.coach_user_id IS '[Internal] the coach (staff) whose teacher''s moment it is';
COMMENT ON COLUMN coachip_circle_items.moment_id IS '[Internal] the moment';
COMMENT ON COLUMN coachip_circle_items.job_run_id IS '[Internal] the run that chose it';
COMMENT ON COLUMN coachip_circle_items.basis IS '[Internal] which ranking chose the moment: sector = the sector''s rank-1 W; coach = the coach''s own rank-1 W because the sector was under the B23 floor (SPEC v2.1 §11.1)';
COMMENT ON COLUMN coachip_circle_items.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_circle_items.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_circle_items_updated_at ON coachip_circle_items;
CREATE TRIGGER coachip_circle_items_updated_at BEFORE UPDATE ON coachip_circle_items FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_circle_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_circle_items ON coachip_circle_items;
CREATE POLICY service_role_coachip_circle_items ON coachip_circle_items FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_circle_items TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_circle_moment ON coachip_circle_items (moment_id, sector, week_start);

-- ── coachip_phonics_state ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_phonics_state (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  detector_model             text NOT NULL CHECK (detector_model ~ '^[a-z0-9-]+/[a-z0-9.:-]+$'),
  prompt_version             text NOT NULL CHECK (prompt_version ~ '^phonics_v[0-9]+$'),
  state                      coachip_phonics_gate NOT NULL DEFAULT 'testing',
  read_count                 integer NOT NULL DEFAULT 0 CHECK (read_count BETWEEN 0 AND 30),
  kappa                      numeric(3,2) CHECK (kappa IS NULL OR kappa BETWEEN -1 AND 1),
  is_kappa_passed            boolean NOT NULL DEFAULT false,
  signed_off_by              uuid REFERENCES users (id),
  signed_off_at              timestamptz,
  paused_by                  uuid REFERENCES users (id),
  paused_at                  timestamptz,
  pause_reason               coachip_failure_class,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (detector_model, prompt_version),
  CHECK (is_kappa_passed = (kappa IS NOT NULL AND kappa >= 0.80 AND read_count = 30)),
  CHECK (state <> 'ok' OR (is_kappa_passed AND signed_off_by IS NOT NULL)),
  CHECK ((state = 'paused') = (paused_at IS NOT NULL))
);
COMMENT ON TABLE coachip_phonics_state IS 'The phonics detector''s gate, per detector model and prompt version (O8): testing until kappa >= 0.80 on the blind 30, then ok; a person may pause. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_phonics_state.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_phonics_state.detector_model IS '[Internal] e.g. anthropic/claude-haiku-5.5';
COMMENT ON COLUMN coachip_phonics_state.prompt_version IS '[Internal] e.g. phonics_v2';
COMMENT ON COLUMN coachip_phonics_state.state IS '[Internal] testing / ok / paused';
COMMENT ON COLUMN coachip_phonics_state.read_count IS '[Internal] blind-set recordings a person has read (n of 30)';
COMMENT ON COLUMN coachip_phonics_state.kappa IS '[Internal] Cohen''s kappa, detector vs the human read';
COMMENT ON COLUMN coachip_phonics_state.is_kappa_passed IS '[Internal] kappa >= 0.80 on all 30';
COMMENT ON COLUMN coachip_phonics_state.signed_off_by IS '[Internal] staff user who signed the gate off';
COMMENT ON COLUMN coachip_phonics_state.signed_off_at IS '[Internal] when (UTC)';
COMMENT ON COLUMN coachip_phonics_state.paused_by IS '[Internal] staff user who paused it';
COMMENT ON COLUMN coachip_phonics_state.paused_at IS '[Internal] when (UTC)';
COMMENT ON COLUMN coachip_phonics_state.pause_reason IS '[Internal] drift-audit result or a person''s pause';
COMMENT ON COLUMN coachip_phonics_state.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_phonics_state.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_phonics_state_updated_at ON coachip_phonics_state;
CREATE TRIGGER coachip_phonics_state_updated_at BEFORE UPDATE ON coachip_phonics_state FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_phonics_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_phonics_state ON coachip_phonics_state;
CREATE POLICY service_role_coachip_phonics_state ON coachip_phonics_state FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_phonics_state TO service_role;

-- ── coachip_result_cells ───────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_result_cells (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id                  uuid NOT NULL REFERENCES schools (id),
  grade                      smallint NOT NULL CHECK (grade BETWEEN 1 AND 5),
  language                   coachip_language NOT NULL,
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  term_start                 date NOT NULL,
  tested                     integer NOT NULL CHECK (tested >= 0),
  numerator                  integer CHECK (numerator IS NULL OR numerator >= 0),
  status                     coachip_cell_status NOT NULL,
  grader_model               text NOT NULL CHECK (length(grader_model) BETWEEN 1 AND 120),
  framework_version          text NOT NULL CHECK (framework_version ~ '^(lp_fidelity|fico_v3|fico_v4|fico17|coachip_detector|egra|code)(:[A-Za-z0-9._-]+)?$'),
  pipeline_version           text NOT NULL CHECK (pipeline_version ~ '^coachip-[0-9]+\.[0-9]+\.[0-9]+$'),
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  computed_at                timestamptz NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, grade, language, w_id, term_start, pipeline_version),
  CHECK ((status = 'ok') = (numerator IS NOT NULL)),
  CHECK (status <> 'ok' OR tested >= 5),
  CHECK (numerator IS NULL OR numerator <= tested)
);
COMMENT ON TABLE coachip_result_cells IS 'S7 child-result cells per (school, grade, language, W) for the term (B20): never a teacher, never under 5 tested, never a test account. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_result_cells.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_result_cells.school_id IS '[Internal] the school';
COMMENT ON COLUMN coachip_result_cells.grade IS '[Internal] the grade tested';
COMMENT ON COLUMN coachip_result_cells.language IS '[Internal] test language';
COMMENT ON COLUMN coachip_result_cells.w_id IS '[Internal] the child-result W (W-LS, W-FW, W-LN ...)';
COMMENT ON COLUMN coachip_result_cells.term_start IS '[Internal] first day of the term window';
COMMENT ON COLUMN coachip_result_cells.tested IS '[Internal] children tested in the cell';
COMMENT ON COLUMN coachip_result_cells.numerator IS '[Internal] children below the bar; null unless status ok';
COMMENT ON COLUMN coachip_result_cells.status IS '[Internal] ok / insufficient / not_measured / not_graded';
COMMENT ON COLUMN coachip_result_cells.grader_model IS '[Internal] provenance: lp_fidelity.model (or the FICO scorer''s model) the number was graded by (B14)';
COMMENT ON COLUMN coachip_result_cells.framework_version IS '[Internal] provenance: instrument and version, e.g. fico_v3 or lp_fidelity (B19)';
COMMENT ON COLUMN coachip_result_cells.pipeline_version IS '[Internal] provenance: the nightly job''s semantic version; a change starts a new series (B19)';
COMMENT ON COLUMN coachip_result_cells.job_run_id IS '[Internal] the run that wrote it';
COMMENT ON COLUMN coachip_result_cells.computed_at IS '[Internal] when computed (UTC)';
COMMENT ON COLUMN coachip_result_cells.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_result_cells.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_result_cells_updated_at ON coachip_result_cells;
CREATE TRIGGER coachip_result_cells_updated_at BEFORE UPDATE ON coachip_result_cells FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_result_cells ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_result_cells ON coachip_result_cells;
CREATE POLICY service_role_coachip_result_cells ON coachip_result_cells FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_result_cells TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_cells_school ON coachip_result_cells (school_id, term_start DESC);

-- ── coachip_teacher_codes ──────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_teacher_codes (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_user_id              uuid NOT NULL REFERENCES users (id),
  teacher_key                text NOT NULL CHECK (teacher_key ~ '^[0-9a-f]{16}$'),
  ordinal                    integer NOT NULL CHECK (ordinal > 0),
  code                       text GENERATED ALWAYS AS ('T-' || lpad(ordinal::text, 2, '0')) STORED,
  assigned_at                timestamptz NOT NULL DEFAULT now(),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coach_user_id, teacher_key),
  UNIQUE (coach_user_id, ordinal)
);
COMMENT ON TABLE coachip_teacher_codes IS 'The per-coach code space (SPEC §8, B21): code_id is the only handle a client holds; the ordinal is never reassigned. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_teacher_codes.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_teacher_codes.coach_user_id IS '[Internal] the coach (staff) the code belongs to';
COMMENT ON COLUMN coachip_teacher_codes.teacher_key IS '[Confidential] HMAC teacher pseudonym; server only';
COMMENT ON COLUMN coachip_teacher_codes.ordinal IS '[Internal] the per-coach number';
COMMENT ON COLUMN coachip_teacher_codes.code IS '[Internal] the display code, e.g. T-07 (generated)';
COMMENT ON COLUMN coachip_teacher_codes.assigned_at IS '[Internal] first appearance in the coach''s scope (UTC)';
COMMENT ON COLUMN coachip_teacher_codes.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_teacher_codes.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_teacher_codes_updated_at ON coachip_teacher_codes;
CREATE TRIGGER coachip_teacher_codes_updated_at BEFORE UPDATE ON coachip_teacher_codes FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_teacher_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_teacher_codes ON coachip_teacher_codes;
CREATE POLICY service_role_coachip_teacher_codes ON coachip_teacher_codes FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_teacher_codes TO service_role;
CREATE OR REPLACE FUNCTION coachip_codes_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.coach_user_id <> OLD.coach_user_id OR NEW.teacher_key <> OLD.teacher_key OR NEW.ordinal <> OLD.ordinal THEN
    RAISE EXCEPTION 'coachip_teacher_codes: a code is never reassigned or removed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS coachip_codes_immutable ON coachip_teacher_codes;
CREATE TRIGGER coachip_codes_immutable BEFORE UPDATE OR DELETE ON coachip_teacher_codes FOR EACH ROW EXECUTE FUNCTION coachip_codes_immutable();

-- ── coachip_audit_log ──────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_audit_log (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id              uuid NOT NULL REFERENCES users (id),
  action                     coachip_audit_action NOT NULL,
  subject_id                 uuid NOT NULL,
  created_at                 timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE coachip_audit_log IS 'Append-only record of every decode, clip, full-recording, note and circle play (D20). No UPDATE or DELETE grant; a trigger refuses both. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_audit_log.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_audit_log.actor_user_id IS '[Internal] the coach or RM (staff) who acted';
COMMENT ON COLUMN coachip_audit_log.action IS '[Internal] decode / clip / full_audio / note_sent / circle_play';
COMMENT ON COLUMN coachip_audit_log.subject_id IS '[Internal] the code_id, moment id, session id or note id acted on; never a key or a name (polymorphic, so no FK)';
COMMENT ON COLUMN coachip_audit_log.created_at IS '[Internal] when (UTC)';
ALTER TABLE coachip_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_audit_log ON coachip_audit_log;
CREATE POLICY service_role_coachip_audit_log ON coachip_audit_log FOR ALL USING (auth.role() = 'service_role');
GRANT SELECT, INSERT ON coachip_audit_log TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_audit_actor ON coachip_audit_log (actor_user_id, created_at DESC);
CREATE OR REPLACE FUNCTION coachip_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'coachip_audit_log is append-only';
END $$;
DROP TRIGGER IF EXISTS coachip_audit_append_only ON coachip_audit_log;
CREATE TRIGGER coachip_audit_append_only BEFORE UPDATE OR DELETE ON coachip_audit_log FOR EACH ROW EXECUTE FUNCTION coachip_audit_append_only();
DROP TRIGGER IF EXISTS coachip_audit_no_wipe ON coachip_audit_log;
-- destructive: reviewed — the keyword below is a guard that REFUSES a wipe of the audit log, not a wipe.
CREATE TRIGGER coachip_audit_no_wipe BEFORE TRUNCATE ON coachip_audit_log FOR EACH STATEMENT EXECUTE FUNCTION coachip_audit_append_only();
-- destructive: reviewed — removes the right to change or wipe the audit log (D20); destroys nothing.
REVOKE UPDATE, DELETE, TRUNCATE ON coachip_audit_log FROM PUBLIC, anon, authenticated, service_role;

-- ── coachip_rm_notes ───────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_rm_notes (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rm_user_id                 uuid NOT NULL REFERENCES users (id),
  coach_user_id              uuid NOT NULL REFERENCES users (id),
  sector                     text NOT NULL CHECK (sector IN ('B.K','Sihala','Urban-I','Nilore','Urban-II','Tarnol')),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  template_id                text NOT NULL CHECK (template_id ~ '^RM-T[0-9]+$'),
  body_en                    text NOT NULL CHECK (length(body_en) <= 600),
  body_ur                    text NOT NULL CHECK (length(body_ur) <= 600),
  due_on                     date NOT NULL,
  status                     coachip_note_status NOT NULL DEFAULT 'sent',
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CHECK (rm_user_id <> coach_user_id)
);
COMMENT ON TABLE coachip_rm_notes IS 'An RM follow-up composed by the server from a template (G8): no free text, no teacher code. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_rm_notes.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_rm_notes.rm_user_id IS '[Internal] the RM (staff)';
COMMENT ON COLUMN coachip_rm_notes.coach_user_id IS '[Internal] the coach (staff) it is sent to';
COMMENT ON COLUMN coachip_rm_notes.sector IS '[Internal] the RM''s sector';
COMMENT ON COLUMN coachip_rm_notes.w_id IS '[Internal] the move it names';
COMMENT ON COLUMN coachip_rm_notes.template_id IS '[Internal] COPY §RM-T template';
COMMENT ON COLUMN coachip_rm_notes.body_en IS '[Internal] the three composed lines, English (server-written)';
COMMENT ON COLUMN coachip_rm_notes.body_ur IS '[Internal] the three composed lines, Urdu';
COMMENT ON COLUMN coachip_rm_notes.due_on IS '[Internal] due date (Asia/Karachi)';
COMMENT ON COLUMN coachip_rm_notes.status IS '[Internal] sent / seen / set / dismissed';
COMMENT ON COLUMN coachip_rm_notes.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_rm_notes.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_rm_notes_updated_at ON coachip_rm_notes;
CREATE TRIGGER coachip_rm_notes_updated_at BEFORE UPDATE ON coachip_rm_notes FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_rm_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_rm_notes ON coachip_rm_notes;
CREATE POLICY service_role_coachip_rm_notes ON coachip_rm_notes FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_rm_notes TO service_role;
CREATE INDEX IF NOT EXISTS idx_coachip_rm_notes_coach ON coachip_rm_notes (coach_user_id, created_at DESC);

-- ── coachip_rm_note_schools ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_rm_note_schools (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rm_note_id                 uuid NOT NULL REFERENCES coachip_rm_notes (id) ON DELETE CASCADE,
  school_id                  uuid NOT NULL REFERENCES schools (id),
  position                   smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rm_note_id, school_id),
  UNIQUE (rm_note_id, position)
);
COMMENT ON TABLE coachip_rm_note_schools IS 'The one to three schools an RM note names (a junction so each school id has an FK, D3). Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_rm_note_schools.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_rm_note_schools.rm_note_id IS '[Internal] the note';
COMMENT ON COLUMN coachip_rm_note_schools.school_id IS '[Internal] a school in the coach''s scope';
COMMENT ON COLUMN coachip_rm_note_schools.position IS '[Internal] order on the note (at most three)';
COMMENT ON COLUMN coachip_rm_note_schools.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_rm_note_schools.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_rm_note_schools_updated_at ON coachip_rm_note_schools;
CREATE TRIGGER coachip_rm_note_schools_updated_at BEFORE UPDATE ON coachip_rm_note_schools FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_rm_note_schools ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_rm_note_schools ON coachip_rm_note_schools;
CREATE POLICY service_role_coachip_rm_note_schools ON coachip_rm_note_schools FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_rm_note_schools TO service_role;

-- ── coachip_steps ──────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_steps (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_user_id              uuid NOT NULL REFERENCES users (id),
  scope                      coachip_scope_kind NOT NULL,
  code_id                    uuid REFERENCES coachip_teacher_codes (id),
  school_id                  uuid REFERENCES schools (id),
  sector                     text CHECK (sector IS NULL OR sector IN ('B.K','Sihala','Urban-I','Nilore','Urban-II','Tarnol')),
  w_id                       text NOT NULL REFERENCES coachip_weaknesses (w_id),
  i_id                       text NOT NULL REFERENCES coachip_interventions (i_id),
  source_session_id          uuid REFERENCES coaching_sessions (id),
  source_moment_id           uuid REFERENCES coachip_moments (id),
  rm_note_id                 uuid REFERENCES coachip_rm_notes (id),
  set_at                     timestamptz NOT NULL DEFAULT now(),
  check_by                   date NOT NULL,
  check_by_rule              text NOT NULL CHECK (check_by_rule IN ('visit','14_days')),
  visit_schedule_id          uuid REFERENCES observation_schedules (id),
  status                     coachip_step_status NOT NULL DEFAULT 'open',
  coach_tick                 coachip_tick NOT NULL DEFAULT 'pending',
  checked_at                 timestamptz,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CHECK (check_by >= (set_at AT TIME ZONE 'Asia/Karachi')::date + 7),
  CHECK (check_by_rule <> '14_days' OR check_by = (set_at AT TIME ZONE 'Asia/Karachi')::date + 14),
  CHECK ((check_by_rule = 'visit') = (visit_schedule_id IS NOT NULL)),
  CHECK ((scope = 'coach' AND code_id IS NOT NULL AND school_id IS NOT NULL) OR (scope = 'school' AND code_id IS NULL AND school_id IS NOT NULL) OR (scope = 'sector' AND code_id IS NULL AND sector IS NOT NULL)),
  CHECK ((coach_tick = 'pending') = (checked_at IS NULL))
);
COMMENT ON TABLE coachip_steps IS 'A coaching step set with one tap (DESIGN §6; SPEC v2 coach_steps renamed): who, which W and I, check-by date, status, the coach''s tick. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_steps.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_steps.coach_user_id IS '[Internal] the coach (or RM for a sector step) who set it';
COMMENT ON COLUMN coachip_steps.scope IS '[Internal] coach (a teacher step) / school / sector';
COMMENT ON COLUMN coachip_steps.code_id IS '[Internal] the teacher''s code in the setter''s code space; required for scope coach';
COMMENT ON COLUMN coachip_steps.school_id IS '[Internal] the school';
COMMENT ON COLUMN coachip_steps.sector IS '[Internal] the sector, for a sector step';
COMMENT ON COLUMN coachip_steps.w_id IS '[Internal] the W';
COMMENT ON COLUMN coachip_steps.i_id IS '[Internal] the intervention';
COMMENT ON COLUMN coachip_steps.source_session_id IS '[Internal] the recording the step was set from';
COMMENT ON COLUMN coachip_steps.source_moment_id IS '[Internal] the moment the step was set from';
COMMENT ON COLUMN coachip_steps.rm_note_id IS '[Internal] the RM note that prompted it';
COMMENT ON COLUMN coachip_steps.set_at IS '[Internal] when set (UTC)';
COMMENT ON COLUMN coachip_steps.check_by IS '[Internal] first booked visit >= 7 days away, else set date + 14 (Asia/Karachi)';
COMMENT ON COLUMN coachip_steps.check_by_rule IS '[Internal] which rule produced check_by';
COMMENT ON COLUMN coachip_steps.visit_schedule_id IS '[Internal] the booked visit when check_by_rule = visit';
COMMENT ON COLUMN coachip_steps.status IS '[Internal] open / completed / deferred / cancelled';
COMMENT ON COLUMN coachip_steps.coach_tick IS '[Internal] the coach''s own tick (primary check)';
COMMENT ON COLUMN coachip_steps.checked_at IS '[Internal] when the tick was given (UTC)';
COMMENT ON COLUMN coachip_steps.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_steps.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_steps_updated_at ON coachip_steps;
CREATE TRIGGER coachip_steps_updated_at BEFORE UPDATE ON coachip_steps FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_steps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_steps ON coachip_steps;
CREATE POLICY service_role_coachip_steps ON coachip_steps FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_steps TO service_role;
CREATE UNIQUE INDEX IF NOT EXISTS uq_coachip_steps_open ON coachip_steps (coach_user_id, code_id, w_id) WHERE status = 'open' AND code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_coachip_steps_coach_status ON coachip_steps (coach_user_id, status, check_by);

-- ── coachip_step_checks ────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coachip_step_checks (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  step_id                    uuid NOT NULL REFERENCES coachip_steps (id) ON DELETE CASCADE,
  session_id                 uuid NOT NULL REFERENCES coaching_sessions (id),
  seq                        smallint NOT NULL CHECK (seq BETWEEN 1 AND 3),
  hit                        coachip_check_hit NOT NULL,
  recorded_at                timestamptz NOT NULL,
  job_run_id                 uuid NOT NULL REFERENCES coachip_job_runs (id),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  UNIQUE (step_id, session_id),
  UNIQUE (step_id, seq)
);
COMMENT ON TABLE coachip_step_checks IS 'The check strip (S14): each later graded recording within 14 days scored against the step''s check signal; 2 of 3 = worked. Owner: COACHIP / m-insights (bd-sex15q.14). Steward: c-insights (bd-sex15q.21) until the go; then the NIETE data steward named in the go package.';
COMMENT ON COLUMN coachip_step_checks.id IS '[Internal] row id (UUID v4)';
COMMENT ON COLUMN coachip_step_checks.step_id IS '[Internal] the step';
COMMENT ON COLUMN coachip_step_checks.session_id IS '[Internal] the later recording';
COMMENT ON COLUMN coachip_step_checks.seq IS '[Internal] 1st, 2nd or 3rd graded recording after set_at';
COMMENT ON COLUMN coachip_step_checks.hit IS '[Internal] hit / partial (progress, praised) / miss';
COMMENT ON COLUMN coachip_step_checks.recorded_at IS '[Internal] when the recording was made (UTC)';
COMMENT ON COLUMN coachip_step_checks.job_run_id IS '[Internal] the run that scored it';
COMMENT ON COLUMN coachip_step_checks.created_at IS '[Internal] row written (UTC)';
COMMENT ON COLUMN coachip_step_checks.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coachip_step_checks_updated_at ON coachip_step_checks;
CREATE TRIGGER coachip_step_checks_updated_at BEFORE UPDATE ON coachip_step_checks FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coachip_step_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coachip_step_checks ON coachip_step_checks;
CREATE POLICY service_role_coachip_step_checks ON coachip_step_checks FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coachip_step_checks TO service_role;

-- ─── coach_feedback (bot/database/migrations/coach_feedback.sql, bd-whlsm0) ──────────────────────────────────
-- A coach's "Report an issue" from the portal's More page, written by POST /api/portal/coach/feedback for the session
-- coach only. Owner: NIETE portal team; steward: Hataf Atif.
CREATE TABLE IF NOT EXISTS coach_feedback (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('broken', 'numbers', 'idea', 'other')),
  message     text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 2000),
  page        text CHECK (page IS NULL OR (page LIKE '/portal/%' AND char_length(page) <= 200)),
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS coach_feedback_created_at_idx ON coach_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS coach_feedback_user_id_idx ON coach_feedback (user_id);

COMMENT ON TABLE coach_feedback IS
  'A coach''s report from the portal (More → Report an issue), bd-whlsm0. Owner: NIETE portal team; steward: Hataf Atif. Written only by the server for the session coach.';
COMMENT ON COLUMN coach_feedback.id IS '[Internal] the report';
COMMENT ON COLUMN coach_feedback.user_id IS '[Confidential] the coach who sent it (users.id)';
COMMENT ON COLUMN coach_feedback.kind IS '[Internal] broken = something is not working; numbers = numbers look wrong; idea; other';
COMMENT ON COLUMN coach_feedback.message IS '[Confidential] what she wrote, trimmed, 1-2000 characters; free text that may name people; never logged';
COMMENT ON COLUMN coach_feedback.page IS '[Internal] the portal address she sent it from, when known';
COMMENT ON COLUMN coach_feedback.status IS '[Internal] the review: new, seen or done';
COMMENT ON COLUMN coach_feedback.created_at IS '[Internal] when she sent it (UTC)';
COMMENT ON COLUMN coach_feedback.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS coach_feedback_updated_at ON coach_feedback;
CREATE TRIGGER coach_feedback_updated_at BEFORE UPDATE ON coach_feedback FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE coach_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_coach_feedback ON coach_feedback;
CREATE POLICY service_role_coach_feedback ON coach_feedback FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON coach_feedback TO service_role;
-- ─── coach_feedback takes a voice message and screenshots (bot/database/migrations/coach_feedback_voice.sql, bd-x1tl95)
ALTER TABLE coach_feedback ALTER COLUMN message DROP NOT NULL;
ALTER TABLE coach_feedback ADD COLUMN IF NOT EXISTS audio_key text;
ALTER TABLE coach_feedback ADD COLUMN IF NOT EXISTS audio_transcript text;
ALTER TABLE coach_feedback ADD COLUMN IF NOT EXISTS photo_keys text[] NOT NULL DEFAULT '{}';
ALTER TABLE coach_feedback ADD COLUMN IF NOT EXISTS context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE coach_feedback ADD COLUMN IF NOT EXISTS notified_at timestamptz;
ALTER TABLE coach_feedback DROP CONSTRAINT IF EXISTS coach_feedback_says_something;
ALTER TABLE coach_feedback ADD CONSTRAINT coach_feedback_says_something CHECK (message IS NOT NULL OR audio_key IS NOT NULL);
ALTER TABLE coach_feedback DROP CONSTRAINT IF EXISTS coach_feedback_photo_keys_max;
ALTER TABLE coach_feedback ADD CONSTRAINT coach_feedback_photo_keys_max CHECK (cardinality(photo_keys) <= 3);
COMMENT ON COLUMN coach_feedback.message IS '[Confidential] what she wrote, trimmed, 1-2000 characters; NULL when she only spoke; free text that may name people; never logged';
COMMENT ON COLUMN coach_feedback.audio_key IS '[PII] R2 key of her voice message (feedback_audio/<user>/<YYYY-MM>/portal_<id>)';
COMMENT ON COLUMN coach_feedback.audio_transcript IS '[Confidential] the voice message as text; NULL until transcribed, or when it could not be';
COMMENT ON COLUMN coach_feedback.photo_keys IS '[Confidential] R2 keys of her screenshots (feedback_images/<user>/portal_<id>), at most 3';
COMMENT ON COLUMN coach_feedback.context IS '[Internal] where it was sent from: browser class, app build. No user agent, no phone';
COMMENT ON COLUMN coach_feedback.notified_at IS '[Internal] when the team''s Slack post went out (UTC); NULL = not posted';

-- ─── whatsapp_feedback (bot/database/migrations/whatsapp_feedback.sql) ───────────────────────────────────────────
-- /feedback and /bug sent to the bot on WhatsApp, one row per report. Owner: NIETE bot team; steward: Hataf Atif.
CREATE TABLE IF NOT EXISTS whatsapp_feedback (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref            text NOT NULL UNIQUE CHECK (ref ~ '^NF-[A-HJKMNP-Z2-9]{5}$'),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role           text CHECK (role IS NULL OR char_length(role) BETWEEN 1 AND 40),
  command        text NOT NULL CHECK (command IN ('feedback', 'bug')),
  topic          text NOT NULL CHECK (topic IN ('broken', 'idea', 'other')),
  message        text CHECK (message IS NULL OR char_length(btrim(message)) BETWEEN 1 AND 2000),
  audio_key      text CHECK (audio_key IS NULL OR (audio_key LIKE 'feedback_audio/%' AND char_length(audio_key) <= 300)),
  transcript     text CHECK (transcript IS NULL OR char_length(transcript) <= 8000),
  language       text CHECK (language IS NULL OR language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  wa_message_id  text UNIQUE CHECK (wa_message_id IS NULL OR char_length(wa_message_id) BETWEEN 1 AND 256),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_feedback_says_something CHECK (message IS NOT NULL OR audio_key IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS whatsapp_feedback_created_at_idx ON whatsapp_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_feedback_user_id_idx ON whatsapp_feedback (user_id);

COMMENT ON TABLE whatsapp_feedback IS
  'A report sent to the bot with /feedback or /bug on WhatsApp, one row each. Owner: NIETE bot team; steward: Hataf Atif. Written only by the bot for the registered sender; append-only.';
COMMENT ON COLUMN whatsapp_feedback.id IS '[Internal] the report';
COMMENT ON COLUMN whatsapp_feedback.ref IS '[Internal] the reference she is given back, NF- and five letters or digits; unique';
COMMENT ON COLUMN whatsapp_feedback.user_id IS '[Confidential] who sent it (users.id)';
COMMENT ON COLUMN whatsapp_feedback.role IS '[Internal] users.role when she sent it (teacher, coach, ...), so triage can tell them apart';
COMMENT ON COLUMN whatsapp_feedback.command IS '[Internal] feedback or bug: the command she used';
COMMENT ON COLUMN whatsapp_feedback.topic IS '[Internal] broken = something is not working; idea; other. /bug is always broken';
COMMENT ON COLUMN whatsapp_feedback.message IS '[Confidential] what she typed, trimmed, 1-2000 characters; NULL when she sent a voice note; never logged';
COMMENT ON COLUMN whatsapp_feedback.audio_key IS '[PII] R2 key of her voice note (feedback_audio/<user>/<YYYY-MM>/wa_<message id>.ogg)';
COMMENT ON COLUMN whatsapp_feedback.transcript IS '[Confidential] the voice note as text, made before the row was written; NULL for a typed report or when it could not be transcribed';
COMMENT ON COLUMN whatsapp_feedback.language IS '[Internal] the language she uses with the bot when she sent it (en or ur)';
COMMENT ON COLUMN whatsapp_feedback.wa_message_id IS '[Internal] the WhatsApp message id of the report; unique, so a redelivered webhook cannot make a second row';
COMMENT ON COLUMN whatsapp_feedback.created_at IS '[Internal] when she sent it (UTC)';
COMMENT ON COLUMN whatsapp_feedback.updated_at IS '[Internal] row last changed (UTC); set by trigger';
DROP TRIGGER IF EXISTS whatsapp_feedback_updated_at ON whatsapp_feedback;
CREATE TRIGGER whatsapp_feedback_updated_at BEFORE UPDATE ON whatsapp_feedback FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
ALTER TABLE whatsapp_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_whatsapp_feedback ON whatsapp_feedback;
CREATE POLICY service_role_whatsapp_feedback ON whatsapp_feedback FOR ALL USING (auth.role() = 'service_role');
GRANT ALL ON whatsapp_feedback TO service_role;

-- A/B tracker (migration V1.10.7): the tracker's own five ab_ tables (RLS on, service_role only, unit ids only, no FK
-- or trigger on an app table), its two nightly reads (read replica, 30 s), the teacher helper and its three writes (15 s).
-- docs/ab-tracker-store.md.
CREATE TABLE IF NOT EXISTS public.ab_card_lock (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id     TEXT NOT NULL UNIQUE CHECK (test_id ~ '^[a-z0-9]+(-[a-z0-9]+)+$'),
  sha256      TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  unit_kind   TEXT NOT NULL CHECK (unit_kind IN ('school', 'teacher')),
  metric_ids  TEXT[] NOT NULL CHECK (cardinality(metric_ids) BETWEEN 1 AND 12),
  start_on    DATE NOT NULL,
  read_on     DATE NOT NULL CHECK (read_on >= start_on),
  ended_at    TIMESTAMPTZ,
  description TEXT CHECK (description IS NULL OR length(description) BETWEEN 1 AND 300),
  status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'concluded')),
  winner      TEXT CHECK (winner IS NULL OR winner ~ '^[a-z0-9_]{1,24}$'),
  default_arm TEXT CHECK (default_arm IS NULL OR default_arm ~ '^[a-z0-9_]{1,24}$'),
  switch_key  TEXT CHECK (switch_key IS NULL OR switch_key ~ '^ab_[a-z0-9_]{1,60}$'),
  owner       TEXT CHECK (owner IS NULL OR length(owner) BETWEEN 1 AND 80),
  feature     TEXT CHECK (feature IS NULL OR length(feature) BETWEEN 1 AND 120),
  arm_a       TEXT CHECK (arm_a IS NULL OR length(arm_a) BETWEEN 1 AND 200),
  arm_b       TEXT CHECK (arm_b IS NULL OR length(arm_b) BETWEEN 1 AND 200),
  launch_date DATE,
  planned_n   INTEGER CHECK (planned_n IS NULL OR planned_n > 0),
  current_n   INTEGER NOT NULL DEFAULT 0 CHECK (current_n >= 0),
  call        TEXT CHECK (call IS NULL OR call ~ '^[a-z_]{1,40}$'),
  called_at   TIMESTAMPTZ,
  switch_state TEXT CHECK (switch_state IS NULL OR switch_state IN ('pending', 'flipped')),
  switch_sql  TEXT CHECK (switch_sql IS NULL OR length(switch_sql) BETWEEN 1 AND 1000),
  switched_at TIMESTAMPTZ,
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ab_assignment (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id      TEXT NOT NULL REFERENCES public.ab_card_lock(test_id) ON DELETE CASCADE,
  unit_id      UUID NOT NULL,
  arm          TEXT NOT NULL CHECK (arm ~ '^[a-z0-9_]{1,24}$'),
  block        TEXT,
  assigned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ab_assignment_unit UNIQUE (test_id, unit_id)
);

CREATE TABLE IF NOT EXISTS public.ab_refresh_log (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status         TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ran', 'partial', 'failed')),
  tests          INTEGER NOT NULL DEFAULT 0 CHECK (tests >= 0),
  watermark      DATE,
  detail         JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ab_rollup_unit_period (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id      TEXT NOT NULL REFERENCES public.ab_card_lock(test_id) ON DELETE CASCADE,
  arm          TEXT NOT NULL,
  unit_id      UUID NOT NULL,
  block        TEXT,
  period_kind  TEXT NOT NULL CHECK (period_kind IN ('day', 'week')),
  period       DATE NOT NULL,
  metric_id    TEXT NOT NULL,
  n bigint NOT NULL CHECK (n >= 0), s double precision NOT NULL, ss double precision NOT NULL,
  refresh_id   UUID NOT NULL REFERENCES public.ab_refresh_log(id),
  pulled_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ab_rollup_unit_period_grain UNIQUE (test_id, unit_id, metric_id, period_kind, period)
);
CREATE INDEX IF NOT EXISTS idx_ab_rollup_test_metric_period
  ON public.ab_rollup_unit_period (test_id, metric_id, period);

CREATE TABLE IF NOT EXISTS public.ab_stop_state (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id           TEXT NOT NULL REFERENCES public.ab_card_lock(test_id) ON DELETE CASCADE,
  rule_id           TEXT NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('tripped', 'reviewed', 'clear')),
  value             DOUBLE PRECISION,
  threshold         DOUBLE PRECISION,
  reviewed_by_role  TEXT CHECK (reviewed_by_role IS NULL OR reviewed_by_role IN ('owner', 'second_reader')),
  as_of             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ab_stop_state_rule UNIQUE (test_id, rule_id)
);

ALTER TABLE public.ab_card_lock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ab_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ab_refresh_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ab_rollup_unit_period ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ab_stop_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ab_card_lock FROM anon, authenticated;
REVOKE ALL ON public.ab_assignment FROM anon, authenticated;
REVOKE ALL ON public.ab_refresh_log FROM anon, authenticated;
REVOKE ALL ON public.ab_rollup_unit_period FROM anon, authenticated;
REVOKE ALL ON public.ab_stop_state FROM anon, authenticated;

COMMENT ON TABLE public.ab_card_lock IS '[Internal] A/B tracker: one row per launched test (frozen card hash, unit kind, measures, dates).';
COMMENT ON TABLE public.ab_assignment IS '[Internal] A/B tracker: each unit''s arm in a test (unit ids only).';
COMMENT ON TABLE public.ab_refresh_log IS '[Internal] A/B tracker: one row per nightly rollup run.';
COMMENT ON TABLE public.ab_rollup_unit_period IS '[Internal] A/B tracker: test x unit x measure x day/week sums (n, s, ss).';
COMMENT ON TABLE public.ab_stop_state IS '[Internal] A/B tracker: stop-rule state per test.';

-- READS — run by the nightly job on the read replica. Pakistan dates. Each call is bounded to one test's own units.
CREATE OR REPLACE FUNCTION public.ab_tracker_live_tests() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY INVOKER SET statement_timeout = '30s'
  AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'test_id', c.test_id, 'unit_kind', c.unit_kind, 'metric_ids', to_jsonb(c.metric_ids),
           'start_on', c.start_on, 'read_on', c.read_on,
           'units', (SELECT count(*) FROM public.ab_assignment a WHERE a.test_id = c.test_id)) ORDER BY c.test_id), '[]'::jsonb)
    FROM public.ab_card_lock c
   WHERE c.ended_at IS NULL
     AND c.start_on <= (now() AT TIME ZONE 'Asia/Karachi')::date
     AND c.read_on + 14 >= (now() AT TIME ZONE 'Asia/Karachi')::date
$$;

-- The test's teachers: a school unit = the school's teachers; a teacher unit = the teacher. Deleted and test accounts
-- out. Plain STABLE SQL with no SET, so the planner inlines it into each measure's query (indexes on users stay usable).
CREATE OR REPLACE FUNCTION public.ab_tracker_unit_teachers(p_test_id text, p_kind text)
  RETURNS TABLE (teacher_id uuid, unit_id uuid, arm text, block text)
  LANGUAGE sql STABLE SECURITY INVOKER
  AS $$
  SELECT u.id, a.unit_id, a.arm, a.block
    FROM public.ab_assignment a JOIN public.users u ON u.school_id = a.unit_id
   WHERE p_kind = 'school' AND a.test_id = p_test_id AND u.role = 'teacher' AND u.deleted_at IS NULL AND u.is_test_user IS NOT TRUE
  UNION ALL
  SELECT u.id, a.unit_id, a.arm, a.block
    FROM public.ab_assignment a JOIN public.users u ON u.id = a.unit_id
   WHERE p_kind = 'teacher' AND a.test_id = p_test_id AND u.role = 'teacher' AND u.deleted_at IS NULL AND u.is_test_user IS NOT TRUE
$$;

-- One test x one measure x a window of Pakistan days -> jsonb rows {arm, unit_id, block, period_kind, period, n, s, ss}.
-- The measures (workspace catalogue .claude/skills/ab-testing/reference/metrics/<id>.sql says the same):
--   plan_fidelity                  unit x day: scored lesson-plan fidelity of AI-coach and coach-visit sessions (0-100)
--   teachers_coming_back           unit x week (Monday): distinct teachers who took a plan (WhatsApp send or app open)
--   child_quiz_objectives_secured  unit x day, child level: each child's share of quiz objectives secured that day
--   send_failures                  unit x day: lesson-plan sends, 1 = failed (a stop-rule measure)
CREATE OR REPLACE FUNCTION public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)
  RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY INVOKER SET statement_timeout = '30s'
  AS $$
DECLARE
  v_kind text;
  v_from timestamptz := (p_from::timestamp AT TIME ZONE 'Asia/Karachi');
  v_to   timestamptz := ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Karachi');
  v_out  jsonb;
BEGIN
  SELECT c.unit_kind INTO v_kind FROM public.ab_card_lock c WHERE c.test_id = p_test_id;
  IF v_kind IS NULL THEN RAISE EXCEPTION 'ab_tracker_metric_rows: unknown test %', p_test_id; END IF;
  IF p_to < p_from OR p_to - p_from > 62 THEN RAISE EXCEPTION 'ab_tracker_metric_rows: the window must be 1 to 63 days'; END IF;

  IF p_metric_id = 'plan_fidelity' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), x AS (
      SELECT t.arm, t.unit_id, t.block, (c.created_at AT TIME ZONE 'Asia/Karachi')::date AS d,
             (c.analysis_data #>> '{lp_fidelity,fidelity_pct}')::double precision AS v
        FROM t JOIN public.coaching_sessions c ON c.user_id = t.teacher_id
       WHERE c.created_at >= v_from AND c.created_at < v_to
         AND (c.observation_type IS NULL OR c.observation_type = 'leader_observation')
         AND c.analysis_data #>> '{lp_fidelity,status}' = 'ok'
         AND jsonb_typeof(c.analysis_data #> '{lp_fidelity,fidelity_pct}') = 'number'
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT x.arm, x.unit_id, x.block, 'day' AS period_kind, x.d AS period, count(*) AS n, sum(x.v) AS s, sum(x.v * x.v) AS ss
        FROM x GROUP BY x.arm, x.unit_id, x.block, x.d) r;

  ELSIF p_metric_id = 'teachers_coming_back' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), took AS (
      SELECT d.user_id AS teacher_id, d.created_at AS at
        FROM t JOIN public.niete_lp_downloads d ON d.user_id = t.teacher_id
       WHERE d.status = 'sent' AND d.created_at >= v_from AND d.created_at < v_to
      UNION ALL
      SELECT o.user_id, o.opened_at
        FROM t JOIN public.niete_lp_opens o ON o.user_id = t.teacher_id
       WHERE o.plan_kind = 'k5' AND o.source IN ('viewer', 'external') AND o.opened_at >= v_from AND o.opened_at < v_to
    ), wk AS (
      SELECT DISTINCT took.teacher_id, date_trunc('week', took.at AT TIME ZONE 'Asia/Karachi')::date AS wk FROM took
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT t.arm, t.unit_id, t.block, 'week' AS period_kind, wk.wk AS period, 1 AS n,
             count(*)::double precision AS s, (count(*) * count(*))::double precision AS ss
        FROM wk JOIN t ON t.teacher_id = wk.teacher_id GROUP BY t.arm, t.unit_id, t.block, wk.wk) r;

  ELSIF p_metric_id = 'child_quiz_objectives_secured' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), s AS (
      SELECT t.arm, t.unit_id, t.block, qs.id AS session_id, qs.student_id,
             (qs.created_at AT TIME ZONE 'Asia/Karachi')::date AS d
        FROM t JOIN public.quizzes q ON q.teacher_id = t.teacher_id
        JOIN public.quiz_sessions qs ON qs.quiz_id = q.id
       WHERE qs.created_at >= v_from AND qs.created_at < v_to
         AND qs.invited_by_student_id IS NULL AND qs.student_id IS NOT NULL
         AND (qs.user_id IS NULL OR qs.user_id <> q.teacher_id)
    ), obj AS (
      SELECT s.arm, s.unit_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3) AS objective,
             bool_and(coalesce(a.is_correct, false)) AS secured
        FROM s JOIN public.quiz_answers a ON a.session_id = s.session_id
        JOIN public.quiz_questions qq ON qq.id = a.question_id
       WHERE qq.external_id LIKE 'tq:%'
       GROUP BY s.arm, s.unit_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3)
    ), kid AS (
      SELECT obj.arm, obj.unit_id, obj.block, obj.d, obj.student_id,
             avg(CASE WHEN obj.secured THEN 1.0 ELSE 0.0 END)::double precision AS v
        FROM obj GROUP BY obj.arm, obj.unit_id, obj.block, obj.d, obj.student_id
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT kid.arm, kid.unit_id, kid.block, 'day' AS period_kind, kid.d AS period, count(*) AS n,
             sum(kid.v) AS s, sum(kid.v * kid.v) AS ss
        FROM kid GROUP BY kid.arm, kid.unit_id, kid.block, kid.d) r;

  ELSIF p_metric_id = 'send_failures' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), x AS (
      SELECT t.arm, t.unit_id, t.block, (d.created_at AT TIME ZONE 'Asia/Karachi')::date AS d,
             CASE WHEN d.status = 'sent' THEN 0.0 ELSE 1.0 END::double precision AS v
        FROM t JOIN public.niete_lp_downloads d ON d.user_id = t.teacher_id
       WHERE d.created_at >= v_from AND d.created_at < v_to
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT x.arm, x.unit_id, x.block, 'day' AS period_kind, x.d AS period, count(*) AS n, sum(x.v) AS s, sum(x.v * x.v) AS ss
        FROM x GROUP BY x.arm, x.unit_id, x.block, x.d) r;

  ELSE
    RAISE EXCEPTION 'ab_tracker_metric_rows: unknown metric %', p_metric_id;
  END IF;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.ab_tracker_unit_teachers(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_unit_teachers(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.ab_tracker_live_tests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_live_tests() TO service_role;
REVOKE ALL ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) TO service_role;

-- WRITES — run by the nightly job on the primary, one call at a time. They touch the ab_ tables only.
CREATE OR REPLACE FUNCTION public.ab_tracker_refresh_open(p_tests integer, p_watermark date) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.ab_refresh_log (status, tests, watermark)
  VALUES ('running', greatest(coalesce(p_tests, 0), 0), p_watermark)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ab_tracker_upsert_rollup(p_refresh_id uuid, p_rows jsonb) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_n integer;
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) > 2000 THEN
    RAISE EXCEPTION 'ab_tracker_upsert_rollup: rows must be a list of at most 2000';
  END IF;
  INSERT INTO public.ab_rollup_unit_period AS r
         (test_id, arm, unit_id, block, period_kind, period, metric_id, n, s, ss, refresh_id, pulled_at)
  SELECT x.test_id, x.arm, x.unit_id, x.block, x.period_kind, x.period, x.metric_id, x.n, x.s, x.ss, p_refresh_id, now()
    FROM jsonb_to_recordset(p_rows) AS x(test_id text, arm text, unit_id uuid, block text, period_kind text,
                                         period date, metric_id text, n bigint, s double precision, ss double precision)
  ON CONFLICT (test_id, unit_id, metric_id, period_kind, period) DO UPDATE
     SET arm = EXCLUDED.arm, block = EXCLUDED.block, n = EXCLUDED.n, s = EXCLUDED.s, ss = EXCLUDED.ss,
         refresh_id = EXCLUDED.refresh_id, pulled_at = EXCLUDED.pulled_at, updated_at = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.ab_tracker_refresh_close(p_refresh_id uuid, p_status text, p_detail jsonb) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
BEGIN
  UPDATE public.ab_refresh_log
     SET status = p_status, detail = coalesce(p_detail, '{}'::jsonb), finished_at = now(), updated_at = now()
   WHERE id = p_refresh_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ab_tracker_refresh_close: no refresh %', p_refresh_id; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ab_tracker_refresh_open(integer, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_refresh_open(integer, date) TO service_role;
REVOKE ALL ON FUNCTION public.ab_tracker_upsert_rollup(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_upsert_rollup(uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.ab_tracker_refresh_close(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_refresh_close(uuid, text, jsonb) TO service_role;

-- A/B ledger (migration V1.10.12, bd-9nb6s0.2): ab_card_lock carries each test's ledger columns, status planned ->
-- running -> concluded, and four service_role functions (upsert at freeze, the call, the cron's advance, past tests).
CREATE INDEX IF NOT EXISTS idx_ab_card_lock_status ON public.ab_card_lock (status);

COMMENT ON TABLE public.ab_card_lock IS '[Internal] A/B tracker and ledger: one row per test from the moment it is frozen (planned -> running -> concluded), with its card hash, arms, default, switch, call and winner.';
COMMENT ON COLUMN public.ab_card_lock.status IS 'planned (card frozen) -> running (first unit assigned) -> concluded (a call written). Moved by ab_ledger_advance.';
COMMENT ON COLUMN public.ab_card_lock.default_arm IS 'The arm that ships when the call is not a roll-out; declared at freeze, before any result.';

-- card.py freeze. p_row carries the card's fields; the row is inserted as planned. A test already running or
-- concluded is left alone (the conflict update only touches a planned row), so a re-freeze can never rewind it.
CREATE OR REPLACE FUNCTION public.ab_ledger_upsert(p_row jsonb) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_status text;
BEGIN
  IF jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'ab_ledger_upsert: the row must be an object'; END IF;
  INSERT INTO public.ab_card_lock AS c
         (test_id, sha256, unit_kind, metric_ids, start_on, read_on, description, status, default_arm, switch_key,
          owner, feature, arm_a, arm_b, launch_date, planned_n)
  SELECT x.test_id, x.sha256, x.unit_kind, x.metric_ids, x.start_on, x.read_on, x.description, 'planned', x.default_arm,
         x.switch_key, x.owner, x.feature, x.arm_a, x.arm_b, x.start_on, x.planned_n
    FROM jsonb_to_record(p_row) AS x(test_id text, sha256 text, unit_kind text, metric_ids text[], start_on date,
                                     read_on date, description text, default_arm text, switch_key text, owner text,
                                     feature text, arm_a text, arm_b text, planned_n integer)
  ON CONFLICT (test_id) DO UPDATE
     SET sha256 = EXCLUDED.sha256, unit_kind = EXCLUDED.unit_kind, metric_ids = EXCLUDED.metric_ids,
         start_on = EXCLUDED.start_on, read_on = EXCLUDED.read_on, description = EXCLUDED.description,
         default_arm = EXCLUDED.default_arm, switch_key = EXCLUDED.switch_key, owner = EXCLUDED.owner,
         feature = EXCLUDED.feature, arm_a = EXCLUDED.arm_a, arm_b = EXCLUDED.arm_b,
         launch_date = EXCLUDED.launch_date, planned_n = EXCLUDED.planned_n, updated_at = now()
   WHERE c.status = 'planned';
  SELECT c.status INTO v_status FROM public.ab_card_lock c WHERE c.test_id = p_row ->> 'test_id';
  RETURN v_status;
END;
$$;

-- decide.py on the read date. Written once: the call is the data's, and nobody re-calls a test after seeing it.
CREATE OR REPLACE FUNCTION public.ab_ledger_call(p_test_id text, p_call text, p_winner text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
BEGIN
  UPDATE public.ab_card_lock AS c
     SET call = p_call, winner = coalesce(p_winner, c.default_arm), called_at = now(), updated_at = now()
   WHERE c.test_id = p_test_id AND c.call IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ab_ledger_call: % is not in the ledger or already has a call', p_test_id;
  END IF;
END;
$$;

-- The tracker cron, after a rollup that ran. Counts each test's units, then moves the statuses. Returns the counts.
CREATE OR REPLACE FUNCTION public.ab_ledger_advance() RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_counted integer;
  v_running integer;
  v_concluded integer;
BEGIN
  UPDATE public.ab_card_lock AS c
     SET current_n = n.units, updated_at = now()
    FROM (SELECT l.test_id, (SELECT count(*) FROM public.ab_assignment a WHERE a.test_id = l.test_id)::integer AS units
            FROM public.ab_card_lock l WHERE l.status <> 'concluded') n
   WHERE c.test_id = n.test_id AND c.current_n IS DISTINCT FROM n.units;
  GET DIAGNOSTICS v_counted = ROW_COUNT;

  UPDATE public.ab_card_lock AS c
     SET status = 'running', updated_at = now()
   WHERE c.status = 'planned' AND c.current_n > 0;
  GET DIAGNOSTICS v_running = ROW_COUNT;

  UPDATE public.ab_card_lock AS c
     SET status = 'concluded', updated_at = now()
   WHERE c.status = 'running' AND c.call IS NOT NULL;
  GET DIAGNOSTICS v_concluded = ROW_COUNT;

  RETURN jsonb_build_object('counted', v_counted, 'running', v_running, 'concluded', v_concluded);
END;
$$;

-- find.py, before a new test: what past tests on the same feature or measure did. Newest first, at most 50.
CREATE OR REPLACE FUNCTION public.ab_ledger_past_tests(p_feature text DEFAULT NULL, p_metric text DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE sql STABLE SECURITY INVOKER SET statement_timeout = '30s'
  AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.launch_date DESC NULLS LAST, r.test_id), '[]'::jsonb)
    FROM (SELECT c.test_id, c.description, c.status, c.feature, c.owner, c.arm_a, c.arm_b, c.default_arm, c.winner,
                 c.call, c.called_at, c.launch_date, c.read_on, c.planned_n, c.current_n, c.metric_ids, c.switch_key
            FROM public.ab_card_lock c
           WHERE (p_feature IS NULL OR c.feature ILIKE '%' || p_feature || '%')
             AND (p_metric IS NULL OR p_metric = ANY (c.metric_ids))
           ORDER BY c.launch_date DESC NULLS LAST, c.test_id
           LIMIT 50) r
$$;

REVOKE ALL ON FUNCTION public.ab_ledger_upsert(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_upsert(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.ab_ledger_call(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_call(text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.ab_ledger_advance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_advance() TO service_role;
REVOKE ALL ON FUNCTION public.ab_ledger_past_tests(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_past_tests(text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Answer-key review queue (bot/database/migrations/qfix_keys_quiz_item_reviews.sql)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quiz_item_reviews (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id       uuid        NOT NULL REFERENCES public.quiz_questions(id) ON DELETE CASCADE,
  reason            text        NOT NULL DEFAULT 'dominant_wrong_option' CHECK (reason IN ('dominant_wrong_option','blind_solve','teacher_edit')),
  status            text        NOT NULL DEFAULT 'open' CHECK (status IN ('open','key_wrong','ambiguous','key_ok','fixed')),
  key_at_flag       text        NOT NULL CHECK (key_at_flag ~ '^[A-D]$'),        -- the grader's key when flagged (web item key, else correct_option)
  top_wrong_option  text        CHECK (top_wrong_option ~ '^[A-D]$'),            -- stored slot, not display position; blind_solve: the solver's pick
  answers_n         integer     NOT NULL CHECK (answers_n >= 0),
  top_wrong_n       integer     NOT NULL CHECK (top_wrong_n >= 0),
  right_n           integer     NOT NULL CHECK (right_n >= 0),
  first_flagged_on  date        NOT NULL,                                        -- Pakistan date of the run
  last_seen_on      date        NOT NULL,
  reviewed_at       timestamptz,
  reviewed_by       uuid        REFERENCES public.users(id) ON DELETE SET NULL,
  review_note       text        CHECK (review_note IS NULL OR char_length(review_note) <= 500),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qir_one_per_reason UNIQUE (question_id, reason),
  CONSTRAINT qir_reviewed_has_when CHECK (status = 'open' OR reviewed_at IS NOT NULL),
  CONSTRAINT qir_nightly_has_wrong CHECK (reason <> 'dominant_wrong_option' OR top_wrong_option IS NOT NULL)
);
COMMENT ON TABLE public.quiz_item_reviews IS 'Answer-key review queue: items where one wrong option drew most children. Owner quiz team; steward the NIETE bot team. Service role only. Item ids and counts only.';
COMMENT ON COLUMN public.quiz_item_reviews.reviewed_by IS 'Internal: the staff user who set the verdict';
CREATE INDEX IF NOT EXISTS qir_open_idx ON public.quiz_item_reviews (first_flagged_on) WHERE status = 'open';
ALTER TABLE public.quiz_item_reviews ENABLE ROW LEVEL SECURITY;   -- no policy: service role only
DROP TRIGGER IF EXISTS qir_updated_at ON public.quiz_item_reviews;
CREATE TRIGGER qir_updated_at BEFORE UPDATE ON public.quiz_item_reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.quiz_key_answer_counts(p_min_answers integer DEFAULT 20, p_recent_days integer DEFAULT 3)
RETURNS TABLE (question_id uuid, correct_option text, option_a text, option_b text, option_c text, option_d text,
               media jsonb, counts jsonb, answers_n integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH recent AS (
    SELECT DISTINCT a.question_id FROM public.quiz_answers a
    WHERE COALESCE(a.answered_at, a.created_at) >= now() - make_interval(days => p_recent_days)
  ), dist AS (
    SELECT a.question_id, upper(a.selected_option) AS opt, count(*)::integer AS n
    FROM public.quiz_answers a JOIN recent r ON r.question_id = a.question_id
    WHERE a.selected_option ~* '^[A-D]$'
    GROUP BY 1, 2
  ), agg AS (
    SELECT d.question_id, jsonb_object_agg(d.opt, d.n) AS counts, sum(d.n)::integer AS answers_n FROM dist d GROUP BY 1
  )
  SELECT q.id, q.correct_option, q.option_a, q.option_b, q.option_c, q.option_d, q.media, agg.counts, agg.answers_n
  FROM agg JOIN public.quiz_questions q ON q.id = agg.question_id
  WHERE agg.answers_n >= p_min_answers;
$$;
REVOKE ALL ON FUNCTION public.quiz_key_answer_counts(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_key_answer_counts(integer, integer) TO service_role;

-- Teacher edits to their own quiz (bot/database/migrations/qfix_keys_teacher_edit.sql)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quiz_teacher_edits (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id      uuid        NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  question_id  uuid        NOT NULL,                                   -- no FK: a removed question keeps its audit
  field        text        NOT NULL CHECK (field IN ('text','option_a','option_b','option_c','option_d','key','remove')),
  before       jsonb,
  after        jsonb,
  edited_by    text        NOT NULL DEFAULT 'teacher' CHECK (edited_by IN ('teacher','revert')),
  edit_v       integer     NOT NULL CHECK (edit_v >= 1),
  answered     boolean     NOT NULL DEFAULT false,                     -- a child had answered the quiz when it was saved
  created_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.quiz_teacher_edits IS 'Teacher edits to their own quiz from the quiz page: one row per changed field, before and after. Owner quiz team; steward the NIETE bot team. Written by service_role only; read by service_role and analyst (read-only analysis); no client roles. No names or phones.';
CREATE INDEX IF NOT EXISTS qte_quiz_idx ON public.quiz_teacher_edits (quiz_id, edit_v);
ALTER TABLE public.quiz_teacher_edits ENABLE ROW LEVEL SECURITY;   -- no policy: service role only
-- A tier whose default privileges grant new tables to client roles (staging grants anon arwdDxtm; TRUNCATE ignores RLS)
-- keeps none of them here.
REVOKE ALL ON TABLE public.quiz_teacher_edits FROM PUBLIC, anon, authenticated;

-- A row's words as the children read them: the row's edited columns without the key and the feedback that names it
-- (correct_option, explanation, misconception_feedback, distractor_misconceptions, option_feedback; in media.web:
-- key, why, fb_right and each option's fb). Once a child has answered, a save may change nothing else.
CREATE OR REPLACE FUNCTION public.quiz_teacher_edit_words(x jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (x - 'correct_option' - 'explanation' - 'misconception_feedback' - 'distractor_misconceptions' - 'option_feedback')
    || jsonb_build_object('media', CASE
         WHEN jsonb_typeof(x->'media'->'web') <> 'object' THEN x->'media'
         ELSE jsonb_set((x->'media') #- '{web,key}' #- '{web,why}' #- '{web,fb_right}', '{web,options}',
           CASE WHEN jsonb_typeof(x->'media'->'web'->'options') = 'array'
             THEN COALESCE((SELECT jsonb_agg(CASE WHEN jsonb_typeof(o) = 'object' THEN o - 'fb' ELSE o END ORDER BY i)
                            FROM jsonb_array_elements(x->'media'->'web'->'options') WITH ORDINALITY AS t(o, i)), '[]'::jsonb)
             ELSE COALESCE(x->'media'->'web'->'options', 'null'::jsonb) END)
       END);
$$;
REVOKE ALL ON FUNCTION public.quiz_teacher_edit_words(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_teacher_edit_words(jsonb) TO service_role;

-- p_changes: [{id, remove, before:{<edited columns>}, after:{<edited columns>}, fields:[{field, before, after}]}]
-- The edited columns are question_text, option_a..d, correct_option, explanation, misconception_feedback,
-- distractor_misconceptions, option_feedback, media. `before` must equal the row now (else 'stale').
CREATE OR REPLACE FUNCTION public.quiz_teacher_edit_apply(
  p_quiz_id uuid, p_teacher_id uuid, p_expect_v integer, p_changes jsonb, p_min integer, p_editor text DEFAULT 'teacher')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public AS $$
DECLARE
  q          record;
  c          jsonb;
  f          jsonb;
  r          public.quiz_questions;
  v_now      integer;
  v_next     integer;
  n_now      integer;
  n_removed  integer := 0;
  answered   boolean;
  cur        jsonb;
  reviews    integer := 0;
  old_key    text;
  new_key    text;
  cnt        record;
  top_wrong  integer;
  meta_next  jsonb;
BEGIN
  IF p_editor NOT IN ('teacher','revert') THEN RAISE EXCEPTION 'bad editor %', p_editor; END IF;
  IF jsonb_typeof(p_changes) <> 'array' OR jsonb_array_length(p_changes) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'empty');
  END IF;
  SELECT id, teacher_id, meta INTO q FROM public.quizzes WHERE id = p_quiz_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF p_editor = 'teacher' AND q.teacher_id IS DISTINCT FROM p_teacher_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_owner');
  END IF;
  v_now := COALESCE((q.meta->>'edit_v')::integer, 0);
  IF p_expect_v IS NOT NULL AND p_expect_v <> v_now THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'stale', 'edit_v', v_now);
  END IF;
  -- Lock every question row: a child's answer insert needs FOR KEY SHARE on its row, so from here on none can land.
  PERFORM 1 FROM public.quiz_questions WHERE quiz_id = p_quiz_id ORDER BY id FOR UPDATE;
  SELECT count(*) INTO n_now FROM public.quiz_questions WHERE quiz_id = p_quiz_id;
  -- A child's answer: any sitting but the quiz's own teacher's preview (which carries their users.id) locks the quiz.
  SELECT EXISTS (
    SELECT 1 FROM public.quiz_answers a
    JOIN public.quiz_sessions s ON s.id = a.session_id
    JOIN public.quiz_questions qq ON qq.id = a.question_id
    WHERE qq.quiz_id = p_quiz_id AND s.user_id IS DISTINCT FROM q.teacher_id
  ) INTO answered;

  -- Check everything before writing anything.
  FOR c IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
    IF COALESCE((c->>'remove')::boolean, false) THEN
      IF p_editor = 'teacher' AND answered THEN RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'qid', c->>'id'); END IF;
      n_removed := n_removed + 1;
    END IF;
    SELECT * INTO r FROM public.quiz_questions WHERE id = (c->>'id')::uuid AND quiz_id = p_quiz_id;
    IF NOT FOUND THEN
      -- a revert puts a removed row back
      IF p_editor = 'revert' AND c ? 'insert' THEN CONTINUE; END IF;
      RETURN jsonb_build_object('ok', false, 'reason', 'stale', 'qid', c->>'id', 'edit_v', v_now);
    END IF;
    cur := jsonb_build_object(
      'question_text', r.question_text, 'option_a', r.option_a, 'option_b', r.option_b, 'option_c', r.option_c,
      'option_d', r.option_d, 'correct_option', r.correct_option, 'explanation', r.explanation,
      'misconception_feedback', r.misconception_feedback, 'distractor_misconceptions', r.distractor_misconceptions,
      'option_feedback', r.option_feedback, 'media', r.media);
    IF cur IS DISTINCT FROM (c->'before') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'stale', 'qid', c->>'id', 'edit_v', v_now);
    END IF;
    -- After a child answered: the words stay as the children read them. Only the key (and the feedback that named the
    -- old key, cleared with it) may change.
    IF p_editor = 'teacher' AND answered
       AND public.quiz_teacher_edit_words(c->'after') IS DISTINCT FROM public.quiz_teacher_edit_words(cur) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'locked', 'qid', c->>'id');
    END IF;
  END LOOP;
  IF n_removed > 0 AND n_now - n_removed < p_min THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'floor', 'n', n_now, 'min', p_min);
  END IF;

  v_next := v_now + 1;
  FOR c IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
    IF COALESCE((c->>'remove')::boolean, false) THEN
      DELETE FROM public.quiz_questions WHERE id = (c->>'id')::uuid AND quiz_id = p_quiz_id;
    ELSIF p_editor = 'revert' AND c ? 'insert' THEN
      INSERT INTO public.quiz_questions SELECT * FROM jsonb_populate_record(NULL::public.quiz_questions, c->'insert')
        ON CONFLICT (id) DO NOTHING;
    ELSE
      r := jsonb_populate_record(NULL::public.quiz_questions, c->'after');
      UPDATE public.quiz_questions SET
        question_text = r.question_text, option_a = r.option_a, option_b = r.option_b, option_c = r.option_c,
        option_d = r.option_d, correct_option = r.correct_option, explanation = r.explanation,
        misconception_feedback = r.misconception_feedback, distractor_misconceptions = r.distractor_misconceptions,
        option_feedback = r.option_feedback, media = r.media
      WHERE id = (c->>'id')::uuid AND quiz_id = p_quiz_id;
      -- A key fix on an item children already answered goes on the review queue as fixed (counts as of now).
      IF p_editor = 'teacher' AND answered
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(c->'fields') x WHERE x->>'field' = 'key') THEN
        old_key := upper(COALESCE(c->'before'->'media'->'web'->>'key', c->'before'->>'correct_option'));
        new_key := upper(COALESCE(c->'after'->'media'->'web'->>'key', c->'after'->>'correct_option'));
        IF old_key ~ '^[A-D]$' THEN
          SELECT count(*)::integer AS n, count(*) FILTER (WHERE upper(a.selected_option) = new_key)::integer AS right_n
            INTO cnt
            FROM public.quiz_answers a JOIN public.quiz_sessions s ON s.id = a.session_id
            WHERE a.question_id = (c->>'id')::uuid AND s.user_id IS DISTINCT FROM q.teacher_id;
          SELECT COALESCE(max(z.k), 0)::integer INTO top_wrong FROM (
            SELECT count(*) AS k FROM public.quiz_answers a JOIN public.quiz_sessions s ON s.id = a.session_id
            WHERE a.question_id = (c->>'id')::uuid AND s.user_id IS DISTINCT FROM q.teacher_id AND upper(a.selected_option) <> new_key
            GROUP BY upper(a.selected_option)) z;
          INSERT INTO public.quiz_item_reviews (question_id, reason, status, key_at_flag, answers_n, top_wrong_n, right_n,
                                                first_flagged_on, last_seen_on, reviewed_at, reviewed_by, review_note)
          VALUES ((c->>'id')::uuid, 'teacher_edit', 'fixed', old_key, cnt.n, top_wrong, cnt.right_n,
                  (now() AT TIME ZONE 'Asia/Karachi')::date, (now() AT TIME ZONE 'Asia/Karachi')::date, now(), p_teacher_id,
                  left(format('teacher key fix %s -> %s (edit %s)', old_key, new_key, v_next), 500))
          ON CONFLICT (question_id, reason) DO UPDATE SET
            status = 'fixed', answers_n = EXCLUDED.answers_n, top_wrong_n = EXCLUDED.top_wrong_n, right_n = EXCLUDED.right_n,
            last_seen_on = EXCLUDED.last_seen_on, reviewed_at = EXCLUDED.reviewed_at, reviewed_by = EXCLUDED.reviewed_by,
            review_note = EXCLUDED.review_note;
          reviews := reviews + 1;
        END IF;
      END IF;
    END IF;
    FOR f IN SELECT * FROM jsonb_array_elements(COALESCE(c->'fields', '[]'::jsonb)) LOOP
      INSERT INTO public.quiz_teacher_edits (quiz_id, question_id, field, before, after, edited_by, edit_v, answered)
      VALUES (p_quiz_id, (c->>'id')::uuid, f->>'field', f->'before', f->'after', p_editor, v_next, answered);
    END LOOP;
  END LOOP;

  SELECT count(*) INTO n_now FROM public.quiz_questions WHERE quiz_id = p_quiz_id;
  meta_next := ((COALESCE(q.meta, '{}'::jsonb) - 'pdf_key') #- '{web,audio_v}' #- '{web_one,audio_v}')
    || jsonb_build_object('edit_v', v_next, 'question_count', n_now,
                          'teacher_edited', jsonb_build_object('at', now(), 'v', v_next, 'by', p_editor));
  UPDATE public.quizzes SET meta = meta_next WHERE id = p_quiz_id;
  RETURN jsonb_build_object('ok', true, 'edit_v', v_next, 'n', n_now, 'answered', answered, 'reviews', reviews);
END;
$$;
REVOKE ALL ON FUNCTION public.quiz_teacher_edit_apply(uuid, uuid, integer, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_teacher_edit_apply(uuid, uuid, integer, jsonb, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.quiz_teacher_edit_pdf(p_quiz_id uuid, p_edit_v integer, p_pdf_key text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = public AS $$
  WITH u AS (
    UPDATE public.quizzes SET meta = jsonb_set(COALESCE(meta, '{}'::jsonb), '{pdf_key}', to_jsonb(p_pdf_key))
    WHERE id = p_quiz_id AND COALESCE((meta->>'edit_v')::integer, 0) = p_edit_v
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM u);
$$;
REVOKE ALL ON FUNCTION public.quiz_teacher_edit_pdf(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_teacher_edit_pdf(uuid, integer, text) TO service_role;

-- ─── quiz attempts (bot/database/migrations/quiz_attempts.sql) ──
-- One append-only row per finished quiz attempt: answers, score, the key and quiz maker that marked it. No names or phones.

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid        REFERENCES quiz_sessions(id) ON DELETE SET NULL,
  quiz_id        uuid        REFERENCES quizzes(id) ON DELETE SET NULL,
  student_id     uuid        REFERENCES students(id) ON DELETE SET NULL,
  share_code_id  uuid        REFERENCES quiz_share_codes(id) ON DELETE SET NULL,
  channel        text        NOT NULL CHECK (channel IN ('web', 'whatsapp', 'video')),
  status         text        NOT NULL CHECK (status IN ('completed', 'incomplete')),
  correct        integer     NOT NULL CHECK (correct >= 0),
  total          integer     NOT NULL CHECK (total >= correct),
  answers        jsonb       NOT NULL CHECK (jsonb_typeof(answers) = 'array'),
  key_version    text        NOT NULL,
  items_version  text        NOT NULL,
  quiz_source    text,
  quiz_made_at   timestamptz,
  marker_commit  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_session_uq ON quiz_attempts (session_id) WHERE status = 'completed';
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz_idx ON quiz_attempts (quiz_id, created_at);
CREATE INDEX IF NOT EXISTS quiz_attempts_student_idx ON quiz_attempts (student_id, created_at);
ALTER TABLE quiz_attempts ENABLE ROW LEVEL SECURITY;

-- ─── report_disputes (migration V1.10.18) — a teacher's detailed dispute of her coaching report ──
-- Mirrors infrastructure/supabase/migrations/V1.10.18__report_disputes.sql: one row per report; items = per indicator
-- {code, name, given, thinks, reason, note, at}. Written by the portal behind app_settings.report_dispute; read by the
-- internal dashboard. No coach routing; writes no score.
CREATE TABLE IF NOT EXISTS report_disputes (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coaching_session_id  UUID NOT NULL UNIQUE REFERENCES coaching_sessions (id),
  teacher_user_id      UUID NOT NULL REFERENCES users (id),
  school_id            UUID REFERENCES schools (id),
  scope                TEXT NOT NULL CHECK (scope IN ('indicators', 'report')),
  rubric               TEXT,
  items                JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  reason_text          TEXT CHECK (length(reason_text) <= 1000),
  voice_note_key       TEXT,
  language             TEXT CHECK (language IN ('en', 'ur')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS report_disputes_created_idx ON report_disputes (created_at);
CREATE INDEX IF NOT EXISTS report_disputes_teacher_idx ON report_disputes (teacher_user_id);
ALTER TABLE report_disputes ENABLE ROW LEVEL SECURITY;

-- ─── school_create_in_flow (migration V1.10.19) — a teacher adds her school in the registration Flow, and invites peers ──
-- Mirrors infrastructure/supabase/migrations/V1.10.19__school_create_in_flow.sql: five nullable schools columns, the
-- invite code tables and the merge log. No foreign key onto users. Written only behind app_settings school_create_in_flow.
ALTER TABLE schools ADD COLUMN IF NOT EXISTS school_type            TEXT CHECK (school_type IN ('nfe', 'formal'));
ALTER TABLE schools ADD COLUMN IF NOT EXISTS created_by_user_id     UUID;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS reviewed_at            TIMESTAMPTZ;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS merged_into_id         UUID;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS possible_duplicate_of  UUID;
CREATE TABLE IF NOT EXISTS school_invites (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  school_id        UUID NOT NULL REFERENCES schools (id),
  inviter_user_id  UUID NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  max_uses         INTEGER NOT NULL DEFAULT 40 CHECK (max_uses > 0),
  revoked_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS school_invites_school_idx ON school_invites (school_id);
CREATE INDEX IF NOT EXISTS school_invites_inviter_idx ON school_invites (inviter_user_id);
ALTER TABLE school_invites ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS school_invite_joins (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id  UUID NOT NULL REFERENCES school_invites (id),
  user_id    UUID NOT NULL,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (invite_id, user_id)
);
CREATE INDEX IF NOT EXISTS school_invite_joins_user_idx ON school_invite_joins (user_id, joined_at);
ALTER TABLE school_invite_joins ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS school_merges (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_school_id     UUID NOT NULL REFERENCES schools (id),
  into_school_id     UUID NOT NULL REFERENCES schools (id),
  moved_user_ids     UUID[] NOT NULL DEFAULT '{}',
  moved_leader_ids   UUID[] NOT NULL DEFAULT '{}',
  moved_invite_ids   UUID[] NOT NULL DEFAULT '{}',
  merged_by          TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  reverted_at        TIMESTAMPTZ
);
ALTER TABLE school_merges ENABLE ROW LEVEL SECURITY;

-- ── Teacher development engine (queue #325): tables read by the pre-visit brief (bd-jphyet). Source of truth: scripts/migrations/2026-12-03-tde-config.sql ──
CREATE TABLE IF NOT EXISTS tde_config_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE CHECK (version ~ '^[a-z0-9._-]{1,32}$'),
  active boolean NOT NULL DEFAULT false,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tde_config_versions_one_active ON tde_config_versions (active) WHERE active;
ALTER TABLE tde_config_versions ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_config_versions IS 'Config versions. One row is active; every other tde_ row carries a config_version. | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON COLUMN tde_config_versions.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_config_versions.version IS '[Internal] Version label, e.g. v1.';
COMMENT ON COLUMN tde_config_versions.active IS '[Internal] At most one active row (partial unique index).';
COMMENT ON COLUMN tde_config_versions.note IS '[Internal] What this version changes.';
COMMENT ON COLUMN tde_config_versions.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_config_versions.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_config_versions_set_updated_at') THEN CREATE TRIGGER tde_config_versions_set_updated_at BEFORE UPDATE ON tde_config_versions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

CREATE TABLE IF NOT EXISTS tde_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z][0-9]*(\.[0-9]+)*$'),
  name_en text NOT NULL,
  name_ur text,
  description text,
  rank integer NOT NULL CHECK (rank > 0),
  parent_code text,
  is_proposal boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_version, code),
  FOREIGN KEY (config_version, parent_code) REFERENCES tde_skills (config_version, code)
);
ALTER TABLE tde_skills ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_skills IS 'The tracked skills (A-G now; sub-skills later through parent_code). | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON COLUMN tde_skills.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_skills.config_version IS '[Internal] Config version this row belongs to (e.g. v1).';
COMMENT ON COLUMN tde_skills.code IS '[Internal] Skill code: A-G now, A1, A1.2 later.';
COMMENT ON COLUMN tde_skills.name_en IS '[Internal] Skill name, English.';
COMMENT ON COLUMN tde_skills.name_ur IS '[Internal] Skill name, Urdu (empty until the final list; nothing is shown to teachers).';
COMMENT ON COLUMN tde_skills.description IS '[Internal] Plain description.';
COMMENT ON COLUMN tde_skills.rank IS '[Internal] Hierarchy: 1 is worked on first; breaks ties in the engine.';
COMMENT ON COLUMN tde_skills.parent_code IS '[Internal] Parent skill code in the same config_version; null for A-G.';
COMMENT ON COLUMN tde_skills.is_proposal IS '[Internal] True while the skill or its rank is ours, not the final list.';
COMMENT ON COLUMN tde_skills.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_skills.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_skills_set_updated_at') THEN CREATE TRIGGER tde_skills_set_updated_at BEFORE UPDATE ON tde_skills FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

CREATE TABLE IF NOT EXISTS tde_indicator_skill_map (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  rubric text NOT NULL CHECK (rubric IN ('fico_v6','fico_legacy','fico_s_mh')),
  indicator text NOT NULL,
  skill_code text NOT NULL,
  weight numeric(6,3) NOT NULL DEFAULT 1 CHECK (weight >= 0),
  confidence text NOT NULL CHECK (confidence IN ('H','M','L')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_version, rubric, indicator, skill_code),
  FOREIGN KEY (config_version, skill_code) REFERENCES tde_skills (config_version, code)
);
ALTER TABLE tde_indicator_skill_map ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_indicator_skill_map IS 'FICO indicator to skill, per rubric (the same code means different things in different rubrics). | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON COLUMN tde_indicator_skill_map.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_indicator_skill_map.config_version IS '[Internal] Config version this row belongs to (e.g. v1).';
COMMENT ON COLUMN tde_indicator_skill_map.rubric IS '[Internal] fico_v6 (G1-5, 17 ind.), fico_legacy (FICO V3, 37 ind.), fico_s_mh (G6-12, 23 ind.).';
COMMENT ON COLUMN tde_indicator_skill_map.indicator IS '[Internal] Indicator code in that rubric, e.g. C1.';
COMMENT ON COLUMN tde_indicator_skill_map.skill_code IS '[Internal] Skill code A-G (FK with config_version to tde_skills).';
COMMENT ON COLUMN tde_indicator_skill_map.weight IS '[Internal] Weight of this indicator inside the skill average.';
COMMENT ON COLUMN tde_indicator_skill_map.confidence IS '[Internal] How sure the mapping is (H wording read from source, M judgement, L inferred).';
COMMENT ON COLUMN tde_indicator_skill_map.note IS '[Internal] Why, and which sub-skills.';
COMMENT ON COLUMN tde_indicator_skill_map.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_indicator_skill_map.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_indicator_skill_map_set_updated_at') THEN CREATE TRIGGER tde_indicator_skill_map_set_updated_at BEFORE UPDATE ON tde_indicator_skill_map FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

CREATE TABLE IF NOT EXISTS tde_focus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  teacher_id uuid NOT NULL,
  skill_code text,
  level_at_start integer,
  since timestamptz,
  sessions_since integer NOT NULL DEFAULT 0 CHECK (sessions_since >= 0),
  return_queue jsonb NOT NULL DEFAULT '[]'::jsonb,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  run_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_version, teacher_id),
  FOREIGN KEY (config_version, skill_code) REFERENCES tde_skills (config_version, code)
);
ALTER TABLE tde_focus ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_focus IS 'OUTPUT. The engine''s current focus skill per teacher, and the queue of regressions to return to. | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: PII (teacher_id)';
COMMENT ON COLUMN tde_focus.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_focus.config_version IS '[Internal] Config version this row belongs to (e.g. v1).';
COMMENT ON COLUMN tde_focus.teacher_id IS '[PII] users.id of the teacher (pseudonymous uuid; never a name or phone). Soft reference: no FK into users, so nothing here can lock or slow a live table.';
COMMENT ON COLUMN tde_focus.skill_code IS '[Internal] Current focus skill; null = no focus (no skill needs work, or too few reports).';
COMMENT ON COLUMN tde_focus.level_at_start IS '[Internal] Skill level when this focus began.';
COMMENT ON COLUMN tde_focus.since IS '[Internal] When this focus began (UTC).';
COMMENT ON COLUMN tde_focus.sessions_since IS '[Internal] Reports since the focus began.';
COMMENT ON COLUMN tde_focus.return_queue IS '[Internal] Skill codes queued after a regression, in order.';
COMMENT ON COLUMN tde_focus.state IS '[Internal] Engine scratch state (cleared skills, rise counters, last nudge, last escalation).';
COMMENT ON COLUMN tde_focus.run_id IS '[Internal] Which job run wrote the row.';
COMMENT ON COLUMN tde_focus.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_focus.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_focus_set_updated_at') THEN CREATE TRIGGER tde_focus_set_updated_at BEFORE UPDATE ON tde_focus FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

-- ─── prompt_store (migration V1.10.21) — the Digital Coach's prompts as versioned rows (q484) ──
-- Mirrors infrastructure/supabase/migrations/V1.10.21__prompt_store.sql: immutable versions, movable labels, a trigger-written
-- label history. Read only when app_settings.dc_prompt_source is candidate/production for the caller; default is the code prompt.
CREATE TABLE IF NOT EXISTS prompt_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9_.-]{1,80}$'),
  version     INTEGER NOT NULL CHECK (version >= 1),
  body        TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 200000),
  slots       JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(slots) = 'array'),
  sha256      TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  code_stamp  TEXT,
  rubric_sha8 TEXT,
  note        TEXT CHECK (length(note) <= 1000),
  created_by  TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 120),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT prompt_versions_key_version_uniq UNIQUE (key, version)
);

CREATE TABLE IF NOT EXISTS prompt_labels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL,
  label       TEXT NOT NULL CHECK (label IN ('production', 'candidate', 'draft')),
  version     INTEGER NOT NULL,
  updated_by  TEXT NOT NULL CHECK (length(updated_by) BETWEEN 1 AND 120),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT prompt_labels_key_label_uniq UNIQUE (key, label),
  CONSTRAINT prompt_labels_version_fk FOREIGN KEY (key, version) REFERENCES prompt_versions (key, version)
);

CREATE TABLE IF NOT EXISTS prompt_label_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key           TEXT NOT NULL,
  label         TEXT NOT NULL,
  from_version  INTEGER,
  to_version    INTEGER,
  action        TEXT NOT NULL CHECK (action IN ('set', 'move', 'remove')),
  changed_by    TEXT NOT NULL,
  changed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prompt_label_changes_key_idx ON prompt_label_changes (key, changed_at DESC);

-- Immutable: a stored version and a history row are never changed or removed.
CREATE OR REPLACE FUNCTION prompt_store_refuse_change() RETURNS trigger AS $fn$
BEGIN
  RAISE EXCEPTION '% is append-only: % refused', TG_TABLE_NAME, TG_OP USING ERRCODE = 'restrict_violation';
END;
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prompt_versions_immutable ON prompt_versions;
CREATE TRIGGER prompt_versions_immutable BEFORE UPDATE OR DELETE ON prompt_versions
  FOR EACH ROW EXECUTE FUNCTION prompt_store_refuse_change();

DROP TRIGGER IF EXISTS prompt_label_changes_immutable ON prompt_label_changes;
CREATE TRIGGER prompt_label_changes_immutable BEFORE UPDATE OR DELETE ON prompt_label_changes
  FOR EACH ROW EXECUTE FUNCTION prompt_store_refuse_change();

-- Every move of a label writes its history row, in the same transaction, under the name the writer gave.
CREATE OR REPLACE FUNCTION prompt_labels_record_change() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
    VALUES (NEW.key, NEW.label, NULL, NEW.version, 'set', NEW.updated_by);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.version IS DISTINCT FROM OLD.version THEN
      INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
      VALUES (NEW.key, NEW.label, OLD.version, NEW.version, 'move', NEW.updated_by);
    END IF;
    RETURN NEW;
  ELSE
    INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
    VALUES (OLD.key, OLD.label, OLD.version, NULL, 'remove', OLD.updated_by);
    RETURN OLD;
  END IF;
END;
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prompt_labels_change_log ON prompt_labels;
CREATE TRIGGER prompt_labels_change_log AFTER INSERT OR UPDATE OR DELETE ON prompt_labels
  FOR EACH ROW EXECUTE FUNCTION prompt_labels_record_change();

ALTER TABLE prompt_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_label_changes ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE prompt_versions IS
  'q484: every Digital Coach prompt text, one immutable row per (key, version). body may hold {{slot}} placeholders filled in code. Internal. UPDATE and DELETE are refused by trigger. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON TABLE prompt_labels IS
  'q484: which version a label (production | candidate | draft) points at, per prompt key. Only app_settings.dc_prompt_source candidate/production makes the bot read a label; the default is the code prompt. Moving production is the operator''s own action. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON TABLE prompt_label_changes IS
  'q484: append-only record of every label move (written by trigger): who moved which label from which version to which, and when. The audit trail and the rollback record. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';

COMMENT ON COLUMN prompt_versions.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_versions.key IS '[Internal] Prompt key, e.g. dc.v6.dc11 (lowercase, dots and dashes).';
COMMENT ON COLUMN prompt_versions.version IS '[Internal] Version number of this key: 1, 2, 3 ... never reused.';
COMMENT ON COLUMN prompt_versions.body IS '[Internal] The prompt text, with {{slot}} placeholders where code fills in a value. Contains no teacher or student data.';
COMMENT ON COLUMN prompt_versions.slots IS '[Internal] The slot names the body uses, as a JSON array.';
COMMENT ON COLUMN prompt_versions.sha256 IS '[Internal] sha256 of body (hex): the store refuses a row whose text does not match it.';
COMMENT ON COLUMN prompt_versions.code_stamp IS '[Internal] The prompt_version stamp the code prompt carried when this was seeded (null for a Workbench draft).';
COMMENT ON COLUMN prompt_versions.rubric_sha8 IS '[Internal] Hash (8 hex) of the rubric data the text was rendered from; the store refuses a row whose hash differs from the code''s.';
COMMENT ON COLUMN prompt_versions.note IS '[Internal] Free-text note from the writer: why this version exists.';
COMMENT ON COLUMN prompt_versions.created_by IS '[Internal] Who wrote this version: a person''s name or a script name (the seed). Not a user id or phone.';
COMMENT ON COLUMN prompt_versions.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN prompt_labels.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_labels.key IS '[Internal] Prompt key.';
COMMENT ON COLUMN prompt_labels.label IS '[Internal] production | candidate | draft.';
COMMENT ON COLUMN prompt_labels.version IS '[Internal] The prompt_versions.version this label points at.';
COMMENT ON COLUMN prompt_labels.updated_by IS '[Internal] Who last moved this label (a person''s name or a script name).';
COMMENT ON COLUMN prompt_labels.updated_at IS '[Internal] Label last moved (UTC).';
COMMENT ON COLUMN prompt_label_changes.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_label_changes.key IS '[Internal] Prompt key.';
COMMENT ON COLUMN prompt_label_changes.label IS '[Internal] The label that moved.';
COMMENT ON COLUMN prompt_label_changes.from_version IS '[Internal] Version before the move (null when the label was first set).';
COMMENT ON COLUMN prompt_label_changes.to_version IS '[Internal] Version after the move (null when the label was removed).';
COMMENT ON COLUMN prompt_label_changes.action IS '[Internal] set | move | remove.';
COMMENT ON COLUMN prompt_label_changes.changed_by IS '[Internal] Who moved the label.';
COMMENT ON COLUMN prompt_label_changes.changed_at IS '[Internal] When it moved (UTC).';

-- ─── seven_day_cleanup (migration V1.10.23) — the one way the seven-day clean-up may change a saved row ──
-- Mirrors infrastructure/supabase/migrations/V1.10.23__seven_day_cleanup.sql: why each part is there is written in that
-- file, and tests/seven-day-cleanup/places.test.js keeps the two the same. No table and no column. Nothing runs by
-- itself: the nightly job is off until app_settings has a seven_day_cleanup row.

CREATE OR REPLACE FUNCTION public.seven_day_only_emptied(o jsonb, n jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF o = n THEN RETURN true; END IF;
  IF o IS NULL OR n IS NULL OR jsonb_typeof(o) <> jsonb_typeof(n) THEN RETURN false; END IF;
  CASE jsonb_typeof(o)
    WHEN 'string' THEN
      RETURN n = '""'::jsonb;
    WHEN 'array' THEN
      RETURN jsonb_array_length(o) = jsonb_array_length(n) AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(o) WITH ORDINALITY a(v, i)
        JOIN jsonb_array_elements(n) WITH ORDINALITY b(v, i) USING (i)
        WHERE NOT public.seven_day_only_emptied(a.v, b.v));
    WHEN 'object' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(o)) = (SELECT count(*) FROM jsonb_object_keys(n)) AND NOT EXISTS (
        SELECT 1 FROM jsonb_each(o) a LEFT JOIN jsonb_each(n) b ON b.key = a.key
        WHERE b.key IS NULL OR NOT public.seven_day_only_emptied(a.value, b.value));
    ELSE
      RETURN false;
  END CASE;
END $$;

COMMENT ON FUNCTION public.seven_day_only_emptied(jsonb, jsonb) IS
  '[Internal] True when the only difference between two JSON values is texts that became empty. Used by seven_day_clear.';

CREATE OR REPLACE FUNCTION public.seven_day_clear(p_table text, p_ids uuid[], p_patch jsonb, p_seen timestamptz DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- null / empty / list: the only value the column may get. words: texts inside may become '', nothing else changes.
  -- mark: {"removed_at": "<time>"}, which also says the lesson is done. The same list in the code:
  -- bot/shared/services/seven-day-cleanup/places.js and lessons.js (a test keeps them the same).
  allowed CONSTANT jsonb := '{
    "coaching_sessions": {"audio_url": "null", "audio_id": "null", "transcript_text": "null", "tokens_raw": "null",
      "silence_markers": "null", "voice_debrief_url": "null", "report_pdf_url": "null", "classroom_photos": "list",
      "analysis_data": "words", "autofill_analysis_data": "words", "conversation_state": "words",
      "prioritized_action": "words", "diarization_data": "mark"},
    "quizzes": {"meta": "words"},
    "observation_field_forms": {"answers": "words", "rumi_moments": "words", "evidence_review": "words", "photos": "list"},
    "video_recommendations": {"moment_quote": "null", "reason_en": "words", "reason_ur": "words", "step_text_query": "words"},
    "audio_sessions": {"audio_url": "null", "transcript": "null"},
    "conversations": {"content": "empty"},
    "lesson_plan_requests": {"full_message": "null"},
    "feature_suggestions": {"message_context": "null"},
    "calls": {"transcript": "null", "context_snapshot": "null"},
    "child_test_blocks": {"audio_r2_key": "null", "audio_r2_keys": "null", "photo_r2_key": "null", "transcript": "null"},
    "pic_lp_sessions": {"pages": "list", "caption": "null", "detected": "null"},
    "exam_check_sessions": {"original_images": "list"},
    "exam_submissions": {"image_urls": "list", "annotated_image_urls": "null", "thumbnail_urls": "null",
      "extracted_text": "null", "extracted_answers": "null"},
    "image_analysis_requests": {"image_url": "empty", "analysis_result": "null"},
    "reading_assessments": {"audio_url": "null", "transcript_text": "null", "word_timestamps": "null",
      "pronunciation_data": "null", "errors": "null", "comprehension_answers": "null", "voice_feedback_url": "null"},
    "attendance_sessions": {"audio_url": "null", "transcript": "null"},
    "report_disputes": {"voice_note_key": "null"}
  }';
  columns jsonb := allowed -> p_table;
  col text;
  val jsonb;
  ok boolean;
  before jsonb;
  names text;
  seen text := '';
  n integer;
BEGIN
  IF columns IS NULL THEN
    RAISE EXCEPTION 'seven_day_clear: table % is not on the list', p_table USING ERRCODE = 'check_violation';
  END IF;
  IF to_regclass('public.' || quote_ident(p_table)) IS NULL OR coalesce(cardinality(p_ids), 0) = 0 THEN
    RETURN 0;
  END IF;

  SELECT string_agg(quote_ident(k), ', ') INTO names FROM jsonb_object_keys(p_patch) k;
  IF names IS NULL THEN RETURN 0; END IF;

  IF p_seen IS NOT NULL THEN seen := ' AND updated_at = $2'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE columns ->> k = 'words') THEN
    IF cardinality(p_ids) <> 1 THEN
      RAISE EXCEPTION 'seven_day_clear: report data is changed one row at a time' USING ERRCODE = 'check_violation';
    END IF;
    EXECUTE format('SELECT to_jsonb(x) FROM (SELECT %s FROM public.%I WHERE id = $1%s FOR UPDATE) x', names, p_table, seen)
      INTO before USING p_ids[1], p_seen;
    IF before IS NULL THEN RETURN 0; END IF;
  END IF;

  FOR col, val IN SELECT * FROM jsonb_each(p_patch) LOOP
    ok := CASE columns ->> col
      WHEN 'null' THEN val = 'null'::jsonb
      WHEN 'empty' THEN val = '""'::jsonb
      WHEN 'list' THEN val = '[]'::jsonb
      WHEN 'words' THEN public.seven_day_only_emptied(before -> col, val)
      WHEN 'mark' THEN jsonb_typeof(val) = 'object' AND val - 'removed_at' = '{}'::jsonb
        AND (val ->> 'removed_at') ~ '^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$'
      ELSE false
    END;
    IF ok IS NOT TRUE THEN
      RAISE EXCEPTION 'seven_day_clear: %.% may not get this value', p_table, col USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  PERFORM set_config('app.seven_day_cleanup', 'on', true);
  EXECUTE format('UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $3)) WHERE id = ANY ($1)%s',
    p_table, names, names, p_table, seen) USING p_ids, p_seen, p_patch;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.seven_day_cleanup', '', true);

  IF p_table = 'coaching_sessions' AND n > 0 AND to_regclass('public.record_history') IS NOT NULL THEN
    UPDATE record_history SET old_vals = old_vals - 'conversation_state', new_vals = new_vals - 'conversation_state'
     WHERE table_name = 'coaching_sessions' AND row_id = ANY (SELECT x::text FROM unnest(p_ids) x)
       AND (old_vals ? 'conversation_state' OR new_vals ? 'conversation_state');
  END IF;
  RETURN n;
END $$;

COMMENT ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) IS
  '[Internal] Empties recordings'' links and words of the given rows: fixed tables and columns, scores cannot change. Called only by the seven-day clean-up (bot/shared/services/seven-day-cleanup).';

REVOKE ALL ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seven_day_only_emptied(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) TO service_role;

-- The two rules that lock a marked test and a sealed form. Their functions are untouched.
DROP TRIGGER IF EXISTS child_test_blocks_keep_marks ON public.child_test_blocks;
CREATE TRIGGER child_test_blocks_keep_marks BEFORE UPDATE ON public.child_test_blocks FOR EACH ROW
  WHEN (current_setting('app.seven_day_cleanup', true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.child_test_blocks_keep_marks();

DROP TRIGGER IF EXISTS observation_field_forms_keep_seal ON public.observation_field_forms;
CREATE TRIGGER observation_field_forms_keep_seal BEFORE UPDATE ON public.observation_field_forms FOR EACH ROW
  WHEN (current_setting('app.seven_day_cleanup', true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.observation_field_forms_keep_seal();

-- A cleaned row keeps the time it was last touched. BEFORE triggers run in the order of their names, so this one runs
-- after the table's own updated_at trigger.
CREATE OR REPLACE FUNCTION public.seven_day_keep_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := OLD.updated_at;
  RETURN NEW;
END $$;
COMMENT ON FUNCTION public.seven_day_keep_updated_at() IS
  '[Internal] Trigger: a row emptied by seven_day_clear keeps its updated_at, so no reminder or watchdog takes it for new.';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coaching_sessions', 'observation_field_forms', 'child_test_blocks', 'pic_lp_sessions',
    'exam_check_sessions', 'exam_submissions', 'image_analysis_requests', 'reading_assessments'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS zz_seven_day_keep_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_seven_day_keep_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW
      WHEN (current_setting(''app.seven_day_cleanup'', true) = ''on'') EXECUTE FUNCTION public.seven_day_keep_updated_at()', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
