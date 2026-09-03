-- summit/v1/tests/tools/loadtest/schema-snapshot.sql
--
-- IN ONE LINE: a structural replica of Summit's production schema, so a blank
-- local Postgres can become a load-test target.
--
-- ============================================================================
-- WHY THIS FILE EXISTS -- AND WHY THAT IS ITSELF A FINDING
-- ============================================================================
-- The 99 files in summit/v1/migrations/ CANNOT rebuild Summit's schema from an
-- empty database. Migration 001 begins with `alter table public.sessions`, so
-- `sessions`, `messages` and `token_usage` must already exist -- they were
-- created by hand in the Supabase dashboard during the April 2026 flat-file
-- migration and were never captured in the repo. Applying all 99 to a blank
-- Postgres yields 41 applied, 58 failed, and 17 of 36 tables.
--
-- The practical consequence: there is no reproducible path from an empty
-- database to a working Summit. That blocks local development, a staging
-- environment, disaster recovery, and (as of today) load testing. Reported as a
-- finding in LOAD_REHEARSAL.md rather than fixed here -- fixing it means
-- authoring a real baseline migration, which is its own scoped change.
--
-- ============================================================================
-- HOW THIS WAS GENERATED, AND HOW TO REGENERATE IT
-- ============================================================================
-- Assembled from production's own catalog (pg_class / pg_constraint /
-- pg_indexes / pg_get_functiondef) over the read-only Supabase MCP connection,
-- because no Postgres password is available for `pg_dump --schema-only`. If one
-- ever is, PREFER pg_dump -- it is exact and needs no maintenance.
--
-- Snapshot taken 2026-09-01 against project fqrbvnmkwabruuxeeyge (Postgres
-- 17.6). It WILL drift as migrations land. To refresh, re-run the catalog
-- queries in LOAD_REHEARSAL.md and rebuild the local stack.
--
-- AUDIT: structure only -- no rows, and deliberately no production data of any
-- kind. Nothing here is a secret; it is table shapes and function bodies that
-- already live in this repo's migrations.
--
-- ============================================================================
-- WHAT IS DELIBERATELY OMITTED
-- ============================================================================
--   * RLS policies. Summit's server holds the service_role key, which bypasses
--     RLS entirely, so no request on the load path is shaped by a policy.
--     Omitting them keeps the file reviewable. It also means THIS FILE MUST
--     NEVER BE USED TO STAND UP ANYTHING REACHABLE BY A REAL USER.
--   * The `rls_auto_enable` event trigger, for the same reason.
--   * Stripe / refund / code-redemption / account-deletion functions
--     (atomic_grant_credits, atomic_stripe_refund, atomic_redeem_code,
--     atomic_record_interest, refund_credit_and_log, grant_bypass,
--     revoke_bypass, deidentify_auth_user, seed_project_from_probe). None is
--     reachable from the probe flow. A call to a missing function raises
--     loudly, so an omission shows up as an obvious error rather than as a
--     silently wrong load-test result.
--   * pg_net / vault. Hosted-Supabase only, and the webhook path that used them
--     is already dead in production (alerts moved to Resend email).
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Sequences (must precede the tables whose defaults call nextval)
-- ---------------------------------------------------------------------------
create sequence if not exists public.generation_failures_id_seq;
create sequence if not exists public.messages_id_seq;
create sequence if not exists public.principle_generation_id_seq;
create sequence if not exists public.token_usage_id_seq;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.bypass_allowlist (
  email text not null,
  notes text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.bypass_codes (
  code text not null,
  created_at timestamp with time zone default now() not null,
  redeemed_by uuid,
  redeemed_at timestamp with time zone,
  notes text,
  grants text default 'bypass'::text not null,
  max_redemptions integer,
  redemption_count integer default 0 not null,
  reusable_per_user boolean default false not null,
  metadata jsonb
);

create table if not exists public.canonical_nodes (
  id uuid default gen_random_uuid() not null,
  template_project_id uuid not null,
  course_id uuid,
  node_key text not null,
  parent_node_key text,
  type text,
  label text,
  canonical_text text,
  canonical_reasoning text,
  material_type text,
  kind text,
  is_input boolean,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.code_redemptions (
  code text not null,
  user_id uuid not null,
  redeemed_at timestamp with time zone default now() not null,
  grant_type text not null,
  credits_added integer
);

create table if not exists public.course_enrollments (
  id uuid default gen_random_uuid() not null,
  course_id uuid not null,
  user_id uuid not null,
  role text default 'student'::text not null,
  enrolled_at timestamp with time zone default now() not null
);

create table if not exists public.courses (
  id uuid default gen_random_uuid() not null,
  owner_id uuid not null,
  title text not null,
  description text,
  join_code text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.credit_grants (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  payment_intent_id text not null,
  credits_granted integer not null,
  event_id text not null,
  refunded_at timestamp with time zone,
  notes text,
  created_at timestamp with time zone default now() not null,
  credits_revoked integer default 0 not null
);

create table if not exists public.credit_refunds_owed (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  session_id text,
  reason text not null,
  refund_credits numeric not null,
  status text default 'pending'::text not null,
  created_at timestamp with time zone default now() not null,
  processed_at timestamp with time zone,
  notes text
);

create table if not exists public.empty_turn_diagnostics (
  id uuid default gen_random_uuid() not null,
  session_id text,
  agent text,
  stop_reason text,
  output_tokens integer,
  input_tokens integer,
  model text,
  thinking_block_seen boolean,
  text_delta_count integer,
  latency_ms integer,
  end_loop_detected boolean,
  metadata jsonb,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.experiment_events (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  cohort text not null,
  event_type text not null,
  session_id text,
  metadata jsonb,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.fluency_node_traces (
  id uuid default gen_random_uuid() not null,
  node_id uuid not null,
  version_index integer not null,
  verbatim_snippet text,
  reasoning_trace text,
  encoding_metadata jsonb,
  source_session_id text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.fluency_nodes (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  project_id uuid,
  scope_id text not null,
  node_key text not null,
  parent_node_key text,
  type text,
  is_thin boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  is_partial boolean default false not null,
  label text,
  canonical_text text,
  canonical_reasoning text,
  is_canonical boolean default false not null,
  material_type text,
  sharpen_due boolean default false not null,
  ignored boolean default false not null,
  kind text,
  is_input boolean,
  canonical_node_id uuid
);

create table if not exists public.fluency_reps (
  id uuid default gen_random_uuid() not null,
  node_id uuid,
  drill_session_id text,
  assistance_level text,
  latency_ms integer,
  outcome text,
  created_at timestamp with time zone default now() not null,
  turn_index integer,
  level text,
  scope_id text,
  span_end integer
);

create table if not exists public.fluency_sentence_bank (
  id uuid default gen_random_uuid() not null,
  node_id uuid not null,
  link_key text not null,
  sharp_sentence text not null,
  version_index integer not null,
  source_drill_session_id text,
  created_at timestamp with time zone default now() not null,
  cue text
);

create table if not exists public.fluency_speed_items (
  id uuid default gen_random_uuid() not null,
  node_id uuid,
  speed_round_id text,
  latency_ms integer,
  correct boolean,
  created_at timestamp with time zone default now() not null,
  level text,
  scope_id text
);

create table if not exists public.fluency_uploads (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  scope_id text not null,
  title text,
  filename text not null,
  mime_type text,
  parsed_text text not null,
  char_count integer,
  truncated boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.free_full_session_claims (
  user_id uuid not null,
  claimed_at timestamp with time zone default now() not null,
  session_id text,
  status text default 'in_progress'::text not null,
  consumed_at timestamp with time zone
);

create table if not exists public.generation_failures (
  id bigint default nextval('generation_failures_id_seq'::regclass) not null,
  created_at timestamp with time zone default now() not null,
  session_id text,
  user_id uuid,
  endpoint text,
  agent text,
  model text,
  provider text,
  phase text,
  error_name text,
  error_message text,
  status_code integer,
  attempt integer,
  system_prompt_chars integer,
  meta jsonb
);

create table if not exists public.interest_signups (
  id uuid default gen_random_uuid() not null,
  email text,
  user_id uuid,
  source text default 'paywall_v1'::text not null,
  notes text,
  notified_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  declined boolean default false not null,
  credits_granted integer
);

create table if not exists public.learner_memories (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  project_id uuid,
  session_id text not null,
  memory_text text not null,
  consent boolean default false not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.learner_style_nodes (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  node_key text not null,
  style_text text not null,
  is_active boolean default true not null,
  source_session_id text,
  consent boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table if not exists public.messages (
  id bigint default nextval('messages_id_seq'::regclass) not null,
  session_id text not null,
  role text not null,
  content text not null,
  system_prompt_chars integer,
  "timestamp" timestamp with time zone default now() not null,
  agent text,
  intake_phase text,
  provider text
);

create table if not exists public.principle_generation (
  id bigint default nextval('principle_generation_id_seq'::regclass) not null,
  created_at timestamp with time zone default now() not null,
  session_id text,
  user_id uuid,
  principle_index integer,
  principle_total integer,
  g integer,
  n integer,
  g_emitted integer,
  reason text,
  meta jsonb
);

create table if not exists public.probe_enrollments (
  user_id uuid not null,
  course_id text not null
);

create table if not exists public.probe_materials (
  material_id uuid default gen_random_uuid() not null,
  owner_user_id uuid,
  course_id text,
  title text,
  probe_payload jsonb,
  payload_status text default 'decomposing'::text not null,
  published_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  report_mode text default 'none'::text not null,
  project_id uuid,
  probe_config jsonb,
  source_text text,
  ocr_attempts integer default 0 not null
);

create table if not exists public.processed_stripe_events (
  event_id text not null,
  received_at timestamp with time zone default now() not null
);

create table if not exists public.profiles (
  user_id uuid not null,
  credit_balance integer default 0 not null,
  total_paid_sessions integer default 0 not null,
  is_bypass boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  consent_seen_at timestamp with time zone,
  consent_research boolean,
  consent_memory boolean,
  experiment_cohort text,
  onboarding_completed boolean default false not null,
  is_instructor boolean default false not null
);

create table if not exists public.project_gap_state (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  title text not null,
  detail text,
  order_index integer default 0 not null,
  is_closed boolean default false not null,
  closed_at timestamp with time zone,
  closed_by_session_id text,
  closed_by text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.project_source_files (
  id uuid default gen_random_uuid() not null,
  project_id uuid not null,
  filename text not null,
  mime_type text not null,
  parsed_text text not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.projects (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  name text not null,
  scope_description text,
  master_gameplan jsonb,
  created_at timestamp with time zone default now() not null,
  course_id uuid,
  is_template boolean default false not null,
  template_project_id uuid,
  unlock_at timestamp with time zone,
  item_type text default 'project'::text not null,
  seeded_from_probe_session_id text,
  stage text default 'first_session'::text not null,
  probe_opt_in boolean default false not null,
  probe_material_id uuid,
  master_decomposed_source text,
  world_state jsonb,
  master_decomposition jsonb,
  master_decompose_progress jsonb,
  master_decomposition_links jsonb,
  decompose_status text,
  decompose_reason text,
  decompose_attempts integer default 0 not null,
  decompose_updated_at timestamp with time zone,
  decompose_budget_source_hash text,
  pending_recarve_requests jsonb,
  next_episode jsonb
);

create table if not exists public.prompt_drafts (
  agent text not null,
  content text not null,
  updated_at timestamp with time zone default now() not null,
  updated_by text
);

create table if not exists public.scores (
  id uuid default gen_random_uuid() not null,
  session_id text not null,
  score jsonb not null,
  rubric_version text not null,
  consent boolean default false not null,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.sessions (
  session_id text not null,
  tester_name text,
  consent boolean default false not null,
  created_at timestamp with time zone default now() not null,
  last_activity timestamp with time zone,
  message_count integer default 0 not null,
  system_prompt_chars_last_seen integer,
  phase text default 'intake'::text not null,
  gameplan jsonb,
  synthesis_duration_ms integer,
  user_id uuid,
  is_bypass_session boolean default false not null,
  pending_close jsonb,
  project_id uuid,
  bypass_project_curriculum boolean default false not null,
  title text,
  probe_report jsonb,
  target_gap_id uuid,
  probe_student_report jsonb,
  probe_prof_report jsonb,
  probe_completion text,
  probe_scored_at timestamp with time zone,
  probe_scoring_started_at timestamp with time zone,
  probe_end_id text,
  material_id uuid,
  disclosed_mode text,
  probe_principle_gaps jsonb,
  taste_variant text,
  encoding_status text,
  probe_lecture_score integer,
  student_share_level text,
  probe_state jsonb,
  probe_gap_classes jsonb,
  probe_cards jsonb,
  probe_transfer jsonb,
  fluency_drill_state jsonb,
  probe_headline text
);

create table if not exists public.synthesis_retry_diagnostics (
  id uuid default gen_random_uuid() not null,
  session_id text,
  attempt_number integer not null,
  failure_type text not null,
  ajv_errors jsonb,
  output_tokens integer,
  model text,
  created_at timestamp with time zone default now() not null
);

create table if not exists public.terms_acceptances (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  terms_version text not null,
  privacy_version text not null,
  source text default 'signup'::text not null,
  accepted_at timestamp with time zone default now() not null
);

create table if not exists public.token_usage (
  id bigint default nextval('token_usage_id_seq'::regclass) not null,
  session_id text,
  endpoint text not null,
  model text not null,
  input_tokens integer default 0 not null,
  output_tokens integer default 0 not null,
  cache_creation_input_tokens integer default 0 not null,
  cache_read_input_tokens integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  is_test boolean default false not null,
  latency_ms integer,
  ttft_ms integer,
  effort text,
  is_internal boolean,
  is_anonymous boolean
);

-- ---------------------------------------------------------------------------
-- Primary keys
-- ---------------------------------------------------------------------------
alter table public.bypass_allowlist add constraint bypass_allowlist_pkey PRIMARY KEY (email);
alter table public.bypass_codes add constraint bypass_codes_pkey PRIMARY KEY (code);
alter table public.canonical_nodes add constraint canonical_nodes_pkey PRIMARY KEY (id);
alter table public.code_redemptions add constraint code_redemptions_pkey PRIMARY KEY (code, user_id);
alter table public.course_enrollments add constraint course_enrollments_pkey PRIMARY KEY (id);
alter table public.courses add constraint courses_pkey PRIMARY KEY (id);
alter table public.credit_grants add constraint credit_grants_pkey PRIMARY KEY (id);
alter table public.credit_refunds_owed add constraint credit_refunds_owed_pkey PRIMARY KEY (id);
alter table public.empty_turn_diagnostics add constraint empty_turn_diagnostics_pkey PRIMARY KEY (id);
alter table public.experiment_events add constraint experiment_events_pkey PRIMARY KEY (id);
alter table public.fluency_node_traces add constraint fluency_node_traces_pkey PRIMARY KEY (id);
alter table public.fluency_nodes add constraint fluency_nodes_pkey PRIMARY KEY (id);
alter table public.fluency_reps add constraint fluency_reps_pkey PRIMARY KEY (id);
alter table public.fluency_sentence_bank add constraint fluency_sentence_bank_pkey PRIMARY KEY (id);
alter table public.fluency_speed_items add constraint fluency_speed_items_pkey PRIMARY KEY (id);
alter table public.fluency_uploads add constraint fluency_uploads_pkey PRIMARY KEY (id);
alter table public.free_full_session_claims add constraint free_full_session_claims_pkey PRIMARY KEY (user_id);
alter table public.generation_failures add constraint generation_failures_pkey PRIMARY KEY (id);
alter table public.interest_signups add constraint interest_signups_pkey PRIMARY KEY (id);
alter table public.learner_memories add constraint learner_memories_pkey PRIMARY KEY (id);
alter table public.learner_style_nodes add constraint learner_style_nodes_pkey PRIMARY KEY (id);
alter table public.messages add constraint messages_pkey PRIMARY KEY (id);
alter table public.principle_generation add constraint principle_generation_pkey PRIMARY KEY (id);
alter table public.probe_enrollments add constraint probe_enrollments_pkey PRIMARY KEY (user_id, course_id);
alter table public.probe_materials add constraint probe_materials_pkey PRIMARY KEY (material_id);
alter table public.processed_stripe_events add constraint processed_stripe_events_pkey PRIMARY KEY (event_id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (user_id);
alter table public.project_gap_state add constraint project_gap_state_pkey PRIMARY KEY (id);
alter table public.project_source_files add constraint project_source_files_pkey PRIMARY KEY (id);
alter table public.projects add constraint projects_pkey PRIMARY KEY (id);
alter table public.prompt_drafts add constraint prompt_drafts_pkey PRIMARY KEY (agent);
alter table public.scores add constraint scores_pkey PRIMARY KEY (id);
alter table public.sessions add constraint sessions_pkey PRIMARY KEY (session_id);
alter table public.synthesis_retry_diagnostics add constraint synthesis_retry_diagnostics_pkey PRIMARY KEY (id);
alter table public.terms_acceptances add constraint terms_acceptances_pkey PRIMARY KEY (id);
alter table public.token_usage add constraint token_usage_pkey PRIMARY KEY (id);

-- ---------------------------------------------------------------------------
-- Unique constraints
-- ---------------------------------------------------------------------------
alter table public.canonical_nodes add constraint canonical_nodes_template_project_id_node_key_key UNIQUE (template_project_id, node_key);
alter table public.course_enrollments add constraint course_enrollments_course_id_user_id_key UNIQUE (course_id, user_id);
alter table public.courses add constraint courses_join_code_key UNIQUE (join_code);
alter table public.credit_grants add constraint credit_grants_payment_intent_id_key UNIQUE (payment_intent_id);
alter table public.fluency_node_traces add constraint fluency_node_traces_node_id_version_index_key UNIQUE (node_id, version_index);
alter table public.fluency_nodes add constraint fluency_nodes_scope_id_node_key_key UNIQUE (scope_id, node_key);
alter table public.fluency_sentence_bank add constraint fluency_sentence_bank_node_id_link_key_version_index_key UNIQUE (node_id, link_key, version_index);
alter table public.fluency_uploads add constraint fluency_uploads_scope_id_key UNIQUE (scope_id);
alter table public.learner_style_nodes add constraint learner_style_nodes_user_id_node_key_key UNIQUE (user_id, node_key);
alter table public.terms_acceptances add constraint terms_acceptances_user_id_terms_version_privacy_version_key UNIQUE (user_id, terms_version, privacy_version);

-- ---------------------------------------------------------------------------
-- Check constraints
--
-- AUDIT: sessions_phase_check and messages_agent_check are the two that have
-- silently lost transcripts in production three times (migrations 033, 047 --
-- see the persist-drift memory). They are load-bearing for this harness: if a
-- synthetic turn writes a phase or agent value outside these lists, the write
-- is REJECTED, and that must read as data corruption in the report rather than
-- as a local schema shortcut.
-- ---------------------------------------------------------------------------
alter table public.bypass_codes add constraint bypass_codes_grants_check CHECK (((grants = 'bypass'::text) OR (grants ~~ 'credits:%'::text)));
alter table public.bypass_codes add constraint bypass_codes_max_redemptions_check CHECK (((max_redemptions IS NULL) OR (max_redemptions >= 1)));
alter table public.bypass_codes add constraint bypass_codes_redemption_count_check CHECK (((redemption_count >= 0) AND ((max_redemptions IS NULL) OR (redemption_count <= max_redemptions))));
alter table public.code_redemptions add constraint code_redemptions_grant_type_check CHECK ((grant_type = ANY (ARRAY['bypass'::text, 'credits'::text])));
alter table public.course_enrollments add constraint course_enrollments_role_check CHECK ((role = ANY (ARRAY['manager'::text, 'student'::text])));
alter table public.credit_grants add constraint credit_grants_credits_granted_check CHECK (((credits_granted > 0) AND (credits_granted <= 1000)));
alter table public.credit_grants add constraint credit_grants_credits_revoked_check CHECK (((credits_revoked >= 0) AND (credits_revoked <= credits_granted)));
alter table public.credit_refunds_owed add constraint credit_refunds_owed_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processed'::text, 'declined'::text])));
alter table public.experiment_events add constraint experiment_events_event_type_check CHECK ((event_type = ANY (ARRAY['viewed_report'::text, 'click_close_first_gap'::text, 'view_offer'::text, 'click_start'::text, 'decline'::text, 'abandoned'::text])));
alter table public.fluency_nodes add constraint fluency_nodes_one_scope CHECK ((((project_id IS NOT NULL) AND (scope_id = (project_id)::text)) OR (project_id IS NULL)));
alter table public.free_full_session_claims add constraint free_full_session_claims_status_check CHECK ((status = ANY (ARRAY['in_progress'::text, 'consumed'::text])));
alter table public.interest_signups add constraint interest_signups_email_decline_shape CHECK ((((declined = true) AND (email IS NULL)) OR ((declined = false) AND (email IS NOT NULL))));
alter table public.messages add constraint messages_agent_check CHECK (((agent IS NULL) OR (agent = ANY (ARRAY['agent1'::text, 'agent2'::text, 'agent3'::text, 'agent4'::text, 'prober'::text, 'scorer'::text, 'agent1_why_summit'::text, 'agent2_why_summit'::text, 'agent3_why_summit'::text, 'master_intake'::text, 'master_architect'::text, 'fluency_drill'::text, 'gapfinder'::text, 'pretest'::text]))));
alter table public.messages add constraint messages_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text])));
alter table public.probe_materials add constraint probe_materials_payload_status_check CHECK ((payload_status = ANY (ARRAY['awaiting_text'::text, 'decomposing'::text, 'ready'::text, 'published'::text, 'failed'::text])));
alter table public.probe_materials add constraint probe_materials_report_mode_check CHECK ((report_mode = ANY (ARRAY['none'::text, 'completion'::text, 'aggregate_gaps'::text, 'named_gaps'::text])));
alter table public.projects add constraint projects_item_type_check CHECK ((item_type = ANY (ARRAY['project'::text, 'standalone'::text])));
alter table public.projects add constraint projects_stage_check CHECK ((stage = ANY (ARRAY['first_session'::text, 'normal'::text])));
alter table public.sessions add constraint sessions_disclosed_mode_check CHECK (((disclosed_mode IS NULL) OR (disclosed_mode = ANY (ARRAY['none'::text, 'completion'::text, 'aggregate_gaps'::text, 'named_gaps'::text]))));
alter table public.sessions add constraint sessions_phase_check CHECK ((phase = ANY (ARRAY['intake'::text, 'loop'::text, 'awaiting_close_response'::text, 'closed'::text, 'design'::text, 'design_architect'::text, 'design_closed'::text, 'probe_intake'::text, 'probe_triage'::text, 'probe_report'::text, 'taste_loop'::text, 'taste_closed'::text, 'awaiting_conversion'::text, 'probe_v2_active'::text, 'probe_v2_scoring'::text, 'probe_v2_report'::text, 'probe_v2_incomplete'::text, 'fluency_drill'::text])));
alter table public.sessions add constraint sessions_probe_completion_check CHECK (((probe_completion IS NULL) OR (probe_completion = ANY (ARRAY['complete'::text, 'incomplete'::text]))));
alter table public.sessions add constraint sessions_probe_lecture_score_check CHECK (((probe_lecture_score IS NULL) OR ((probe_lecture_score >= 0) AND (probe_lecture_score <= 100))));
alter table public.sessions add constraint sessions_student_share_level_check CHECK (((student_share_level IS NULL) OR (student_share_level = ANY (ARRAY['completion'::text, 'aggregate_gaps'::text, 'named_gaps'::text]))));
alter table public.sessions add constraint sessions_taste_variant_check CHECK (((taste_variant IS NULL) OR (taste_variant = ANY (ARRAY['why_summit'::text, 'demo'::text]))));

-- ---------------------------------------------------------------------------
-- Foreign keys
--
-- AUDIT: kept in full, including every ON DELETE rule. FK checks take row locks,
-- and lock contention on sessions/profiles under 150 concurrent learners is one
-- of the specific failures this harness exists to find. Dropping them "because
-- it is only a test database" would quietly delete the thing being measured.
-- ---------------------------------------------------------------------------
alter table public.bypass_codes add constraint bypass_codes_redeemed_by_fkey FOREIGN KEY (redeemed_by) REFERENCES auth.users(id);
alter table public.canonical_nodes add constraint canonical_nodes_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
alter table public.canonical_nodes add constraint canonical_nodes_template_project_id_fkey FOREIGN KEY (template_project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.code_redemptions add constraint code_redemptions_code_fkey FOREIGN KEY (code) REFERENCES bypass_codes(code) ON DELETE CASCADE;
alter table public.code_redemptions add constraint code_redemptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.course_enrollments add constraint course_enrollments_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
alter table public.course_enrollments add constraint course_enrollments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.courses add constraint courses_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.credit_grants add constraint credit_grants_event_id_fkey FOREIGN KEY (event_id) REFERENCES processed_stripe_events(event_id);
alter table public.credit_grants add constraint credit_grants_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.credit_refunds_owed add constraint credit_refunds_owed_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.credit_refunds_owed add constraint credit_refunds_owed_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.empty_turn_diagnostics add constraint empty_turn_diagnostics_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.experiment_events add constraint experiment_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.experiment_events add constraint experiment_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.fluency_node_traces add constraint fluency_node_traces_node_id_fkey FOREIGN KEY (node_id) REFERENCES fluency_nodes(id) ON DELETE CASCADE;
alter table public.fluency_node_traces add constraint fluency_node_traces_source_session_id_fkey FOREIGN KEY (source_session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;
alter table public.fluency_nodes add constraint fluency_nodes_canonical_node_id_fkey FOREIGN KEY (canonical_node_id) REFERENCES canonical_nodes(id) ON DELETE SET NULL;
alter table public.fluency_nodes add constraint fluency_nodes_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.fluency_nodes add constraint fluency_nodes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.fluency_reps add constraint fluency_reps_node_id_fkey FOREIGN KEY (node_id) REFERENCES fluency_nodes(id) ON DELETE CASCADE;
alter table public.fluency_sentence_bank add constraint fluency_sentence_bank_node_id_fkey FOREIGN KEY (node_id) REFERENCES fluency_nodes(id) ON DELETE CASCADE;
alter table public.fluency_speed_items add constraint fluency_speed_items_node_id_fkey FOREIGN KEY (node_id) REFERENCES fluency_nodes(id) ON DELETE CASCADE;
alter table public.fluency_uploads add constraint fluency_uploads_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.free_full_session_claims add constraint free_full_session_claims_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.interest_signups add constraint interest_signups_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.learner_memories add constraint learner_memories_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.learner_memories add constraint learner_memories_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;
alter table public.learner_memories add constraint learner_memories_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.learner_style_nodes add constraint learner_style_nodes_source_session_id_fkey FOREIGN KEY (source_session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.learner_style_nodes add constraint learner_style_nodes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.messages add constraint messages_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;
alter table public.probe_enrollments add constraint probe_enrollments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.probe_materials add constraint probe_materials_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id);
alter table public.probe_materials add constraint probe_materials_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.project_gap_state add constraint project_gap_state_closed_by_session_id_fkey FOREIGN KEY (closed_by_session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.project_gap_state add constraint project_gap_state_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.project_source_files add constraint project_source_files_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
alter table public.projects add constraint projects_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_probe_material_id_fkey FOREIGN KEY (probe_material_id) REFERENCES probe_materials(material_id) ON DELETE SET NULL;
alter table public.projects add constraint projects_seeded_from_probe_session_id_fkey FOREIGN KEY (seeded_from_probe_session_id) REFERENCES sessions(session_id) ON DELETE SET NULL;
alter table public.projects add constraint projects_template_project_id_fkey FOREIGN KEY (template_project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.scores add constraint scores_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE;
alter table public.sessions add constraint sessions_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.sessions add constraint sessions_target_gap_id_fkey FOREIGN KEY (target_gap_id) REFERENCES project_gap_state(id) ON DELETE SET NULL;
alter table public.sessions add constraint sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.terms_acceptances add constraint terms_acceptances_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- Indexes
--
-- AUDIT: every index is a WRITE cost as well as a read speedup. sessions and
-- messages carry several, and 150 concurrent learners writing a turn each pay
-- all of them on every insert. Omitting indexes would make the local database
-- look FASTER than production under write load -- the exact direction of error
-- that would let a real capacity problem through.
-- ---------------------------------------------------------------------------
CREATE INDEX fluency_reps_scope_level_idx ON public.fluency_reps USING btree (scope_id, level, created_at) WHERE (scope_id IS NOT NULL);
CREATE UNIQUE INDEX fluency_reps_session_turn_dedupe_idx ON public.fluency_reps USING btree (drill_session_id, scope_id, turn_index) WHERE ((turn_index IS NOT NULL) AND (node_id IS NULL));
CREATE UNIQUE INDEX fluency_reps_turn_dedupe_idx ON public.fluency_reps USING btree (drill_session_id, node_id, turn_index) WHERE (turn_index IS NOT NULL);
CREATE INDEX fluency_uploads_user_created_idx ON public.fluency_uploads USING btree (user_id, created_at DESC);
CREATE INDEX generation_failures_created_idx ON public.generation_failures USING btree (created_at DESC);
CREATE INDEX generation_failures_session_idx ON public.generation_failures USING btree (session_id, created_at DESC);
CREATE INDEX idx_bypass_codes_unredeemed ON public.bypass_codes USING btree (code) WHERE (redeemed_by IS NULL);
CREATE INDEX idx_canonical_nodes_course_id ON public.canonical_nodes USING btree (course_id) WHERE (course_id IS NOT NULL);
CREATE INDEX idx_code_redemptions_redeemed_at ON public.code_redemptions USING btree (redeemed_at DESC);
CREATE INDEX idx_code_redemptions_user ON public.code_redemptions USING btree (user_id);
CREATE INDEX idx_course_enrollments_course_id ON public.course_enrollments USING btree (course_id);
CREATE INDEX idx_course_enrollments_user_id ON public.course_enrollments USING btree (user_id);
CREATE INDEX idx_courses_owner_id ON public.courses USING btree (owner_id);
CREATE INDEX idx_credit_grants_pi ON public.credit_grants USING btree (payment_intent_id);
CREATE INDEX idx_credit_grants_user ON public.credit_grants USING btree (user_id);
CREATE INDEX idx_empty_turn_diagnostics_created ON public.empty_turn_diagnostics USING btree (created_at DESC);
CREATE INDEX idx_experiment_events_cohort_type ON public.experiment_events USING btree (cohort, event_type);
CREATE INDEX idx_experiment_events_user_cohort ON public.experiment_events USING btree (user_id, cohort);
CREATE INDEX idx_fluency_node_traces_node_id ON public.fluency_node_traces USING btree (node_id);
CREATE INDEX idx_fluency_nodes_canonical_node_id ON public.fluency_nodes USING btree (canonical_node_id) WHERE (canonical_node_id IS NOT NULL);
CREATE INDEX idx_fluency_nodes_project_id ON public.fluency_nodes USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX idx_fluency_nodes_scope_id ON public.fluency_nodes USING btree (scope_id);
CREATE INDEX idx_fluency_nodes_user_id ON public.fluency_nodes USING btree (user_id);
CREATE INDEX idx_fluency_reps_node_id ON public.fluency_reps USING btree (node_id);
CREATE INDEX idx_fluency_sentence_bank_node_link ON public.fluency_sentence_bank USING btree (node_id, link_key);
CREATE INDEX idx_fluency_speed_items_node_id ON public.fluency_speed_items USING btree (node_id);
CREATE INDEX idx_interest_signups_created_at ON public.interest_signups USING btree (created_at DESC);
CREATE INDEX idx_interest_signups_declined ON public.interest_signups USING btree (declined, created_at DESC);
CREATE INDEX idx_interest_signups_email ON public.interest_signups USING btree (email);
CREATE INDEX idx_interest_signups_user_id ON public.interest_signups USING btree (user_id);
CREATE INDEX idx_learner_memories_session_id ON public.learner_memories USING btree (session_id);
CREATE INDEX idx_learner_memories_user_project ON public.learner_memories USING btree (user_id, project_id);
CREATE INDEX idx_learner_style_nodes_user_active ON public.learner_style_nodes USING btree (user_id) WHERE is_active;
CREATE INDEX idx_messages_session_id_timestamp ON public.messages USING btree (session_id, "timestamp");
CREATE INDEX idx_probe_materials_project_id ON public.probe_materials USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX idx_project_gap_state_project ON public.project_gap_state USING btree (project_id);
CREATE INDEX idx_project_source_files_project_id ON public.project_source_files USING btree (project_id);
CREATE INDEX idx_projects_course_id ON public.projects USING btree (course_id) WHERE (course_id IS NOT NULL);
CREATE UNIQUE INDEX idx_projects_seeded_from ON public.projects USING btree (seeded_from_probe_session_id) WHERE (seeded_from_probe_session_id IS NOT NULL);
CREATE INDEX idx_projects_template_user ON public.projects USING btree (template_project_id, user_id) WHERE (template_project_id IS NOT NULL);
CREATE INDEX idx_projects_user_id ON public.projects USING btree (user_id);
CREATE INDEX idx_refunds_pending ON public.credit_refunds_owed USING btree (created_at) WHERE (status = 'pending'::text);
CREATE INDEX idx_scores_created_at ON public.scores USING btree (created_at DESC);
CREATE INDEX idx_scores_session_id ON public.scores USING btree (session_id);
CREATE INDEX idx_sessions_last_activity ON public.sessions USING btree (last_activity DESC NULLS LAST);
CREATE INDEX idx_sessions_project_id ON public.sessions USING btree (project_id) WHERE (project_id IS NOT NULL);
CREATE INDEX idx_sessions_user_id ON public.sessions USING btree (user_id) WHERE (user_id IS NOT NULL);
CREATE INDEX idx_synthesis_retry_diag_created ON public.synthesis_retry_diagnostics USING btree (created_at);
CREATE INDEX idx_terms_acceptances_user_id ON public.terms_acceptances USING btree (user_id);
CREATE INDEX messages_provider_local_idx ON public.messages USING btree (session_id) WHERE (provider IS NOT NULL);
CREATE INDEX principle_generation_adjusted_idx ON public.principle_generation USING btree (created_at DESC) WHERE (reason <> 'none'::text);
CREATE INDEX principle_generation_session_idx ON public.principle_generation USING btree (session_id, id);
CREATE INDEX projects_decompose_running_idx ON public.projects USING btree (decompose_updated_at) WHERE (decompose_status = 'running'::text);
CREATE INDEX token_usage_created_at_idx ON public.token_usage USING btree (created_at DESC);
CREATE INDEX token_usage_real_created_at_idx ON public.token_usage USING btree (created_at) WHERE (is_test = false);
CREATE INDEX token_usage_session_id_idx ON public.token_usage USING btree (session_id);

commit;

-- ---------------------------------------------------------------------------
-- Functions on the probe load path
-- ---------------------------------------------------------------------------

-- THE ONE THAT MATTERS MOST FOR THIS HARNESS.
-- Every /finish and every stranded-session recovery poll races through this
-- single UPDATE. Its WHERE clause is the entire mutual exclusion for scoring:
-- a claim succeeds only from 'probe_v2_active', or from 'probe_v2_scoring' whose
-- lease is older than one minute. tests/unit/probe-scoring-stampede.test.js
-- covers it with mocks; this file is what lets it face genuine parallelism.
--
-- AUDIT: the 1-minute lease is a LITERAL here, while the server carries its own
-- STALE_SCORING_MS. If the two ever disagree, a healthy score can be claimed
-- twice. Whether that actually happens under 150 concurrent finishes is exactly
-- what the harness is measuring -- so do NOT "tidy" this value to match.
CREATE OR REPLACE FUNCTION public.atomic_begin_scoring(p_session_id text, p_user_id uuid, p_end_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  updated_rows int;
BEGIN
  UPDATE public.sessions
  SET phase = 'probe_v2_scoring', probe_end_id = p_end_id, probe_scoring_started_at = now()
  WHERE session_id = p_session_id
    AND user_id    = p_user_id
    AND (
      phase = 'probe_v2_active'
      OR (phase = 'probe_v2_scoring'
          AND (probe_scoring_started_at IS NULL
               OR probe_scoring_started_at < now() - interval '1 minute'))
    );
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.atomic_claim_free_session(p_user_id uuid, p_session_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  claimed_rows int;
BEGIN
  INSERT INTO public.free_full_session_claims (user_id, session_id, status)
  VALUES (p_user_id, p_session_id, 'in_progress')
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS claimed_rows = ROW_COUNT;
  RETURN claimed_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.atomic_decrement_credit(p_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_new_balance int;
BEGIN
  UPDATE public.profiles
  SET credit_balance = credit_balance - 1,
      updated_at     = now()
  WHERE user_id = p_user_id
    AND credit_balance > 0
  RETURNING credit_balance INTO v_new_balance;
  RETURN v_new_balance;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_free_session(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  updated_rows int;
BEGIN
  UPDATE public.free_full_session_claims
  SET status = 'consumed', consumed_at = now()
  WHERE user_id = p_user_id AND status = 'in_progress';
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.messages_agent_check_def()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT pg_get_constraintdef(oid)
  FROM pg_constraint
  WHERE conname = 'messages_agent_check'
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_bypass boolean;
BEGIN
  v_bypass := EXISTS (
    SELECT 1 FROM public.bypass_allowlist
    WHERE email = lower(NEW.email)
  );
  INSERT INTO public.profiles (user_id, credit_balance, total_paid_sessions, is_bypass)
  VALUES (NEW.id, 0, 0, v_bypass)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$function$;

-- AUDIT: fires BEFORE INSERT on EVERY token_usage row and does its own SELECT
-- with a LEFT JOIN back to sessions/profiles. That is one extra indexed lookup
-- per recorded model call -- invisible at 9 sessions a day, and a genuine
-- candidate for the first thing to bend at 150 concurrent learners. Keeping it
-- is the point; it is part of what is being measured.
CREATE OR REPLACE FUNCTION public.token_usage_set_is_internal()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_catalog'
AS $function$
BEGIN
  IF NEW.is_test IS TRUE THEN
    NEW.is_internal := NULL;
    NEW.is_anonymous := NULL;
    RETURN NEW;
  END IF;
  IF NEW.is_internal IS NOT NULL OR NEW.is_anonymous IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.session_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT (s.user_id IS NULL), p.is_bypass
    INTO NEW.is_anonymous, NEW.is_internal
    FROM public.sessions s
    LEFT JOIN public.profiles p ON p.user_id = s.user_id
   WHERE s.session_id = NEW.session_id
   LIMIT 1;
  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_token_usage_is_internal ON public.token_usage;
CREATE TRIGGER trg_token_usage_is_internal BEFORE INSERT ON public.token_usage
  FOR EACH ROW EXECUTE FUNCTION token_usage_set_is_internal();

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Data API grants
--
-- AUDIT: required, not optional. On this Supabase project (Oct 2026 change) a
-- new table without explicit grants returns 42501 through supabase-js even for
-- the service role. Without these the server would fail every DB call and the
-- load test would measure nothing but 500s.
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
