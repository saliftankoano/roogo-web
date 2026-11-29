-- 115: short application questionnaire on job_applications.
--
-- NOT EXECUTED. Written for review; Salif runs it before the PR is merged.
-- Safe to run twice. Touches only public.job_applications (migration 104).
--
-- Since 2026-11-29 candidates write to Roogo on WhatsApp, the team answers
-- with the link /carrieres/postuler, and the candidate fills a short
-- questionnaire (no video, CV optional). Roles: « Commercial(e) immobilier »
-- (commercial-immobilier-ouaga) and « Prospection visites 3D »
-- (prospection-visites-3d), configured in lib/job-applications.ts.
--
--   form        'test-video' (every existing row, the October flow) or
--               'questionnaire'. A questionnaire row has its answers in
--               `answers`, `sales` = [], no video, no start-date boolean,
--               and `reference` only when the candidate gave one.
--
-- The October rules stay enforced for 'test-video' rows: 1 to 3 sales, a
-- reference, a video and the start-date answer.

BEGIN;

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS form TEXT NOT NULL DEFAULT 'test-video';

ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_form_check;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_form_check CHECK (form IN ('test-video', 'questionnaire'));

-- Sales: 1 to 3 for the video test, 0 to 3 for the questionnaire.
-- (104 declared it inline, so Postgres named it job_applications_sales_check.)
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_sales_check;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_sales_check CHECK (
    jsonb_typeof(sales) = 'array'
    AND jsonb_array_length(sales) <= 3
    AND (form = 'questionnaire' OR jsonb_array_length(sales) >= 1)
  );

-- Reference: optional for the questionnaire (still an object when present).
ALTER TABLE public.job_applications ALTER COLUMN reference DROP NOT NULL;
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_reference_present;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_reference_present CHECK (form = 'questionnaire' OR reference IS NOT NULL);

-- Start date: the questionnaire asks it as an answer (answers.startWhen).
ALTER TABLE public.job_applications ALTER COLUMN can_start_on_date DROP NOT NULL;
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_start_answer_present;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_start_answer_present CHECK (form = 'questionnaire' OR can_start_on_date IS NOT NULL);

-- Video: required for the video test only.
ALTER TABLE public.job_applications DROP CONSTRAINT IF EXISTS job_applications_video_present;
ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_video_present CHECK (
    form = 'questionnaire' OR video_path IS NOT NULL OR video_url IS NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_job_applications_form_created
  ON public.job_applications (form, created_at DESC);

COMMIT;
