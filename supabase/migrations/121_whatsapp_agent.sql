-- 121: WhatsApp agent, phase 1 (webhook ingestion and durable audio storage).
--
-- NOT EXECUTED. Salif runs it. No dependency on earlier Roogo tables.
-- Safe to run twice. Writes no data apart from the private bucket row.
-- Approved by Salif on 2026-12-06 (« Phase 1 architecture is approved »).
--
-- What it adds
--   whatsapp_team_members   who may send voice notes to the dedicated number
--   whatsapp_messages       one row per accepted WhatsApp message (unique wamid)
--   whatsapp_media_jobs     one durable download job per audio message
--   whatsapp_rejected_events minimal security metadata for refused messages
--                            (no content, no payload, last 4 digits only)
--   whatsapp_status_events  delivery statuses of messages we send (kept apart)
--   bucket whatsapp-media   private, audio only
--   RPCs                    ingest, claim, complete, retry, status, purge
--
-- Access follows 089, 092 and 111: RLS on, no policies, anon and authenticated
-- revoked, service role only. Every RPC is revoked from PUBLIC, anon and
-- authenticated and granted to service_role only. The Edge Functions
-- whatsapp-webhook and whatsapp-media-worker are the only callers.
--
-- The scheduled worker (pg_cron) is NOT created here. It is a separate,
-- explicitly approved step: supabase/whatsapp/cron_enable.sql.

BEGIN;

-- ---------------------------------------------------------------------------
-- Phone numbers: digits only, international format without "+", 8 to 15 digits
-- (E.164). WhatsApp sends "from" in this form already.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_normalize_phone(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN d ~ '^[1-9][0-9]{7,14}$' THEN d
    ELSE NULL
  END
  FROM (
    SELECT regexp_replace(
      regexp_replace(coalesce(p_raw, ''), '[^0-9]', '', 'g'),
      '^00', ''
    ) AS d
  ) s;
$$;

-- ---------------------------------------------------------------------------
-- Authorized team members
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone TEXT NOT NULL UNIQUE CHECK (phone ~ '^[1-9][0-9]{7,14}$'),
  display_name TEXT NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
  staff_user_id TEXT CHECK (staff_user_id IS NULL OR char_length(staff_user_id) <= 120),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Accepted messages (authorized senders only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wa_message_id TEXT NOT NULL UNIQUE CHECK (char_length(wa_message_id) BETWEEN 1 AND 256),
  waba_id TEXT NOT NULL CHECK (waba_id ~ '^[0-9]{1,32}$'),
  phone_number_id TEXT NOT NULL CHECK (phone_number_id ~ '^[0-9]{1,32}$'),
  team_member_id UUID REFERENCES public.whatsapp_team_members(id) ON DELETE SET NULL,
  sender_phone TEXT NOT NULL CHECK (sender_phone ~ '^[1-9][0-9]{7,14}$'),
  message_type TEXT NOT NULL CHECK (message_type IN ('text', 'audio', 'other')),
  wa_type TEXT NOT NULL CHECK (char_length(wa_type) BETWEEN 1 AND 40),
  text_body TEXT CHECK (text_body IS NULL OR char_length(text_body) <= 8192),
  media_id TEXT CHECK (media_id IS NULL OR char_length(media_id) BETWEEN 1 AND 256),
  media_mime_type TEXT CHECK (media_mime_type IS NULL OR char_length(media_mime_type) <= 120),
  media_sha256 TEXT CHECK (media_sha256 IS NULL OR char_length(media_sha256) <= 128),
  media_voice BOOLEAN,
  wa_timestamp TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw_message JSONB NOT NULL,
  CONSTRAINT whatsapp_messages_audio_has_media
    CHECK (message_type <> 'audio' OR media_id IS NOT NULL),
  CONSTRAINT whatsapp_messages_text_has_body
    CHECK (message_type <> 'text' OR text_body IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS whatsapp_messages_member_time_idx
  ON public.whatsapp_messages (team_member_id, wa_timestamp DESC);
CREATE INDEX IF NOT EXISTS whatsapp_messages_received_idx
  ON public.whatsapp_messages (received_at);

-- ---------------------------------------------------------------------------
-- Durable audio download jobs
--   pending -> processing (claimed with a lease) -> stored | failed | skipped
--   An expired lease makes a processing job claimable again.
--   Only the holder of the current claim_id may complete a job.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_media_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL UNIQUE REFERENCES public.whatsapp_messages(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL CHECK (char_length(media_id) BETWEEN 1 AND 256),
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'processing', 'stored', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 6 CHECK (max_attempts BETWEEN 1 AND 50),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claim_id UUID,
  claimed_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  media_expires_at TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR char_length(last_error_code) <= 60),
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  storage_path TEXT CHECK (storage_path IS NULL OR char_length(storage_path) <= 300),
  stored_mime_type TEXT CHECK (stored_mime_type IS NULL OR char_length(stored_mime_type) <= 120),
  stored_size_bytes BIGINT CHECK (stored_size_bytes IS NULL OR stored_size_bytes >= 0),
  stored_sha256 TEXT CHECK (stored_sha256 IS NULL OR stored_sha256 ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT whatsapp_media_jobs_processing_has_claim
    CHECK (state <> 'processing' OR (claim_id IS NOT NULL AND lease_expires_at IS NOT NULL)),
  CONSTRAINT whatsapp_media_jobs_stored_has_path
    CHECK (state <> 'stored' OR storage_path IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS whatsapp_media_jobs_due_idx
  ON public.whatsapp_media_jobs (next_attempt_at)
  WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS whatsapp_media_jobs_lease_idx
  ON public.whatsapp_media_jobs (lease_expires_at)
  WHERE state = 'processing';

-- ---------------------------------------------------------------------------
-- Refused messages: security metadata only. Never content, never the payload,
-- never the full phone number.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_rejected_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wa_message_id TEXT NOT NULL UNIQUE CHECK (char_length(wa_message_id) BETWEEN 1 AND 256),
  reason TEXT NOT NULL CHECK (reason IN (
    'unauthorized_sender', 'inactive_sender', 'invalid_sender'
  )),
  sender_last4 TEXT CHECK (sender_last4 IS NULL OR sender_last4 ~ '^[0-9]{1,4}$'),
  wa_type TEXT CHECK (wa_type IS NULL OR char_length(wa_type) <= 40),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_rejected_events_received_idx
  ON public.whatsapp_rejected_events (received_at);

-- ---------------------------------------------------------------------------
-- Delivery statuses of messages sent from the dedicated number
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wa_message_id TEXT NOT NULL CHECK (char_length(wa_message_id) BETWEEN 1 AND 256),
  status TEXT NOT NULL CHECK (status IN ('sent', 'delivered', 'read', 'played', 'failed', 'deleted', 'other')),
  wa_timestamp TIMESTAMPTZ NOT NULL,
  recipient_last4 TEXT CHECK (recipient_last4 IS NULL OR recipient_last4 ~ '^[0-9]{1,4}$'),
  error_code TEXT CHECK (error_code IS NULL OR char_length(error_code) <= 20),
  error_title TEXT CHECK (error_title IS NULL OR char_length(error_title) <= 200),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_status_events_unique UNIQUE (wa_message_id, status, wa_timestamp)
);

-- ---------------------------------------------------------------------------
-- Access: RLS on, no policies, service role only
-- ---------------------------------------------------------------------------
ALTER TABLE public.whatsapp_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_media_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_rejected_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_status_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.whatsapp_team_members FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.whatsapp_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.whatsapp_media_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.whatsapp_rejected_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.whatsapp_status_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.whatsapp_team_members TO service_role;
GRANT ALL ON public.whatsapp_messages TO service_role;
GRANT ALL ON public.whatsapp_media_jobs TO service_role;
GRANT ALL ON public.whatsapp_rejected_events TO service_role;
GRANT ALL ON public.whatsapp_status_events TO service_role;

-- ---------------------------------------------------------------------------
-- RPC: ingest one incoming message atomically.
--   Authorization is decided here, from the current team member row.
--   Authorized: insert the message and, for audio, its media job, in the same
--   transaction. A duplicate wamid inserts nothing (no orphan job).
--   Refused: only a rejected event (last 4 digits, type, reason).
--   Returns outcome: 'accepted', 'duplicate' or 'rejected', plus ids.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_ingest_message(
  p_wa_message_id TEXT,
  p_waba_id TEXT,
  p_phone_number_id TEXT,
  p_sender_phone TEXT,
  p_wa_type TEXT,
  p_wa_timestamp TIMESTAMPTZ,
  p_text_body TEXT,
  p_media_id TEXT,
  p_media_mime_type TEXT,
  p_media_sha256 TEXT,
  p_media_voice BOOLEAN,
  p_raw_message JSONB,
  p_media_retention_hours INTEGER DEFAULT NULL
)
RETURNS TABLE (outcome TEXT, message_id UUID, job_id UUID, team_member_id UUID)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_phone TEXT := public.whatsapp_normalize_phone(p_sender_phone);
  v_member public.whatsapp_team_members%ROWTYPE;
  v_kind TEXT;
  v_message_id UUID;
  v_job_id UUID;
  v_reason TEXT;
BEGIN
  IF p_wa_message_id IS NULL OR p_wa_type IS NULL OR p_wa_timestamp IS NULL THEN
    RAISE EXCEPTION 'whatsapp_ingest_message: missing required field'
      USING ERRCODE = '22023';
  END IF;

  IF v_phone IS NOT NULL THEN
    SELECT * INTO v_member
    FROM public.whatsapp_team_members m
    WHERE m.phone = v_phone;
  END IF;

  IF v_phone IS NULL THEN
    v_reason := 'invalid_sender';
  ELSIF v_member.id IS NULL THEN
    v_reason := 'unauthorized_sender';
  ELSIF NOT v_member.active THEN
    v_reason := 'inactive_sender';
  END IF;

  IF v_reason IS NOT NULL THEN
    INSERT INTO public.whatsapp_rejected_events (wa_message_id, reason, sender_last4, wa_type)
    VALUES (
      p_wa_message_id,
      v_reason,
      CASE WHEN v_phone IS NULL THEN NULL ELSE right(v_phone, 4) END,
      left(p_wa_type, 40)
    )
    ON CONFLICT (wa_message_id) DO NOTHING;
    RETURN QUERY SELECT 'rejected'::TEXT, NULL::UUID, NULL::UUID, NULL::UUID;
    RETURN;
  END IF;

  v_kind := CASE p_wa_type WHEN 'text' THEN 'text' WHEN 'audio' THEN 'audio' ELSE 'other' END;

  INSERT INTO public.whatsapp_messages (
    wa_message_id, waba_id, phone_number_id, team_member_id, sender_phone,
    message_type, wa_type, text_body, media_id, media_mime_type, media_sha256,
    media_voice, wa_timestamp, raw_message
  )
  VALUES (
    p_wa_message_id, p_waba_id, p_phone_number_id, v_member.id, v_phone,
    v_kind, left(p_wa_type, 40),
    CASE WHEN v_kind = 'text' THEN p_text_body END,
    CASE WHEN v_kind = 'audio' THEN p_media_id END,
    CASE WHEN v_kind = 'audio' THEN p_media_mime_type END,
    CASE WHEN v_kind = 'audio' THEN p_media_sha256 END,
    CASE WHEN v_kind = 'audio' THEN p_media_voice END,
    p_wa_timestamp, coalesce(p_raw_message, '{}'::jsonb)
  )
  ON CONFLICT (wa_message_id) DO NOTHING
  RETURNING id INTO v_message_id;

  IF v_message_id IS NULL THEN
    RETURN QUERY
      SELECT 'duplicate'::TEXT, m.id, j.id, m.team_member_id
      FROM public.whatsapp_messages m
      LEFT JOIN public.whatsapp_media_jobs j ON j.message_id = m.id
      WHERE m.wa_message_id = p_wa_message_id;
    RETURN;
  END IF;

  IF v_kind = 'audio' THEN
    INSERT INTO public.whatsapp_media_jobs (message_id, media_id, media_expires_at)
    VALUES (
      v_message_id,
      p_media_id,
      CASE WHEN p_media_retention_hours IS NULL THEN NULL
           ELSE p_wa_timestamp + make_interval(hours => p_media_retention_hours) END
    )
    RETURNING id INTO v_job_id;
  END IF;

  RETURN QUERY SELECT 'accepted'::TEXT, v_message_id, v_job_id, v_member.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: record a delivery status (idempotent)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_record_status(
  p_wa_message_id TEXT,
  p_status TEXT,
  p_wa_timestamp TIMESTAMPTZ,
  p_recipient_phone TEXT,
  p_error_code TEXT,
  p_error_title TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_phone TEXT := public.whatsapp_normalize_phone(p_recipient_phone);
  v_inserted UUID;
BEGIN
  INSERT INTO public.whatsapp_status_events (
    wa_message_id, status, wa_timestamp, recipient_last4, error_code, error_title
  )
  VALUES (
    p_wa_message_id,
    CASE WHEN p_status IN ('sent', 'delivered', 'read', 'played', 'failed', 'deleted')
         THEN p_status ELSE 'other' END,
    p_wa_timestamp,
    CASE WHEN v_phone IS NULL THEN NULL ELSE right(v_phone, 4) END,
    left(p_error_code, 20),
    left(p_error_title, 200)
  )
  ON CONFLICT ON CONSTRAINT whatsapp_status_events_unique DO NOTHING
  RETURNING id INTO v_inserted;
  RETURN v_inserted IS NOT NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: claim due jobs with FOR UPDATE SKIP LOCKED.
--   Due = pending and next_attempt_at passed, or processing with an expired
--   lease (abandoned worker). An abandoned job that already used all its
--   attempts is failed instead of claimed. Each claim gets a new claim_id and
--   lease. Returns what the worker needs, with the sender's authorization
--   re-read at claim time (member_active).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_claim_media_jobs(
  p_limit INTEGER,
  p_lease_seconds INTEGER
)
RETURNS TABLE (
  job_id UUID,
  claim_id UUID,
  message_id UUID,
  media_id TEXT,
  attempts INTEGER,
  max_attempts INTEGER,
  media_expires_at TIMESTAMPTZ,
  declared_mime_type TEXT,
  declared_sha256 TEXT,
  member_active BOOLEAN
)
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
    RAISE EXCEPTION 'whatsapp_claim_media_jobs: limit must be 1 to 20' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'whatsapp_claim_media_jobs: lease must be 30 to 900 seconds' USING ERRCODE = '22023';
  END IF;

  -- Abandoned jobs with no attempts left: fail them, never claim them again.
  UPDATE public.whatsapp_media_jobs j
  SET state = 'failed',
      last_error_code = 'lease_expired',
      last_error = 'Worker lease expired and no attempts are left',
      claim_id = NULL,
      lease_expires_at = NULL,
      completed_at = now(),
      updated_at = now()
  WHERE j.id IN (
    SELECT x.id FROM public.whatsapp_media_jobs x
    WHERE x.state = 'processing'
      AND x.lease_expires_at < now()
      AND x.attempts >= x.max_attempts
    FOR UPDATE SKIP LOCKED
  );

  RETURN QUERY
  WITH due AS (
    SELECT x.id
    FROM public.whatsapp_media_jobs x
    WHERE (x.state = 'pending' AND x.next_attempt_at <= now())
       OR (x.state = 'processing' AND x.lease_expires_at < now() AND x.attempts < x.max_attempts)
    ORDER BY x.next_attempt_at, x.created_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.whatsapp_media_jobs j
    SET state = 'processing',
        claim_id = gen_random_uuid(),
        claimed_at = now(),
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        attempts = j.attempts + 1,
        updated_at = now()
    FROM due
    WHERE j.id = due.id
    RETURNING j.id, j.claim_id, j.message_id, j.media_id, j.attempts, j.max_attempts, j.media_expires_at
  )
  SELECT c.id, c.claim_id, c.message_id, c.media_id, c.attempts, c.max_attempts, c.media_expires_at,
         m.media_mime_type, m.media_sha256,
         coalesce(tm.active, FALSE)
  FROM claimed c
  JOIN public.whatsapp_messages m ON m.id = c.message_id
  LEFT JOIN public.whatsapp_team_members tm ON tm.id = m.team_member_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: finish a claimed job. Only the current claim may write: a worker whose
-- lease expired (and whose job was claimed again) gets FALSE and changes
-- nothing. Outcomes: stored, retry, failed, skipped. A retry with no attempts
-- left becomes failed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_complete_media_job(
  p_job_id UUID,
  p_claim_id UUID,
  p_outcome TEXT,
  p_storage_path TEXT DEFAULT NULL,
  p_mime_type TEXT DEFAULT NULL,
  p_size_bytes BIGINT DEFAULT NULL,
  p_sha256 TEXT DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL,
  p_error TEXT DEFAULT NULL,
  p_retry_delay_seconds INTEGER DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_job public.whatsapp_media_jobs%ROWTYPE;
  v_state TEXT;
BEGIN
  IF p_outcome NOT IN ('stored', 'retry', 'failed', 'skipped') THEN
    RAISE EXCEPTION 'whatsapp_complete_media_job: unknown outcome' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job
  FROM public.whatsapp_media_jobs j
  WHERE j.id = p_job_id
  FOR UPDATE;

  IF v_job.id IS NULL
     OR v_job.state <> 'processing'
     OR v_job.claim_id IS DISTINCT FROM p_claim_id THEN
    RETURN 'stale';
  END IF;

  v_state := CASE
    WHEN p_outcome = 'retry' AND v_job.attempts >= v_job.max_attempts THEN 'failed'
    WHEN p_outcome = 'retry' THEN 'pending'
    ELSE p_outcome
  END;

  UPDATE public.whatsapp_media_jobs j
  SET state = v_state,
      claim_id = NULL,
      lease_expires_at = NULL,
      next_attempt_at = CASE WHEN v_state = 'pending'
        THEN now() + make_interval(secs => greatest(coalesce(p_retry_delay_seconds, 60), 1))
        ELSE j.next_attempt_at END,
      storage_path = CASE WHEN v_state = 'stored' THEN p_storage_path ELSE j.storage_path END,
      stored_mime_type = CASE WHEN v_state = 'stored' THEN p_mime_type ELSE j.stored_mime_type END,
      stored_size_bytes = CASE WHEN v_state = 'stored' THEN p_size_bytes ELSE j.stored_size_bytes END,
      stored_sha256 = CASE WHEN v_state = 'stored' THEN p_sha256 ELSE j.stored_sha256 END,
      last_error_code = CASE WHEN v_state = 'stored' THEN NULL ELSE left(p_error_code, 60) END,
      last_error = CASE WHEN v_state = 'stored' THEN NULL ELSE left(p_error, 500) END,
      completed_at = CASE WHEN v_state IN ('stored', 'failed', 'skipped') THEN now() ELSE NULL END,
      updated_at = now()
  WHERE j.id = p_job_id;

  RETURN v_state;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: manual retry of a failed or skipped job (documented in
-- docs/whatsapp-agent.md). Resets attempts by default. A job that is pending
-- or processing is left alone.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_retry_media_job(
  p_job_id UUID,
  p_reset_attempts BOOLEAN DEFAULT TRUE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  UPDATE public.whatsapp_media_jobs j
  SET state = 'pending',
      attempts = CASE WHEN p_reset_attempts THEN 0 ELSE j.attempts END,
      max_attempts = CASE WHEN NOT p_reset_attempts AND j.attempts >= j.max_attempts
                          THEN j.attempts + 1 ELSE j.max_attempts END,
      next_attempt_at = now(),
      claim_id = NULL,
      lease_expires_at = NULL,
      completed_at = NULL,
      updated_at = now()
  WHERE j.id = p_job_id
    AND j.state IN ('failed', 'skipped')
  RETURNING j.id INTO v_id;
  RETURN v_id IS NOT NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: retention. Deletes accepted messages (and their jobs) received before
-- p_messages_before, rejected events before p_rejected_before and status
-- events before p_status_before. Returns the storage paths of deleted audio:
-- the caller deletes those objects from the bucket (Storage API), see docs.
-- Any argument left NULL deletes nothing of that kind.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.whatsapp_purge(
  p_messages_before TIMESTAMPTZ,
  p_rejected_before TIMESTAMPTZ,
  p_status_before TIMESTAMPTZ
)
RETURNS TABLE (storage_path TEXT)
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF p_rejected_before IS NOT NULL THEN
    DELETE FROM public.whatsapp_rejected_events r WHERE r.received_at < p_rejected_before;
  END IF;
  IF p_status_before IS NOT NULL THEN
    DELETE FROM public.whatsapp_status_events s WHERE s.received_at < p_status_before;
  END IF;
  IF p_messages_before IS NOT NULL THEN
    -- Both CTEs read the same snapshot: the paths are collected before the
    -- delete (which cascades to the jobs) runs.
    RETURN QUERY
    WITH paths AS (
      SELECT j.storage_path
      FROM public.whatsapp_media_jobs j
      JOIN public.whatsapp_messages m ON m.id = j.message_id
      WHERE m.received_at < p_messages_before
        AND j.storage_path IS NOT NULL
    ),
    gone AS (
      DELETE FROM public.whatsapp_messages m
      WHERE m.received_at < p_messages_before
      RETURNING m.id
    )
    SELECT p.storage_path FROM paths p;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC execution: service role only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.whatsapp_normalize_phone(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_ingest_message(TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_record_status(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_claim_media_jobs(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_complete_media_job(UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_retry_media_job(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_purge(TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.whatsapp_normalize_phone(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_ingest_message(TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_record_status(TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_claim_media_jobs(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_complete_media_job(UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_retry_media_job(UUID, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.whatsapp_purge(TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- ---------------------------------------------------------------------------
-- Private bucket for the audio. No storage policy: service role only.
-- 16 MB is Meta's documented audio limit. MIME types are the base types of
-- Meta's supported audio formats (AAC, AMR, MP3, M4A, OGG/Opus).
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'whatsapp-media',
  'whatsapp-media',
  false,
  16777216,
  ARRAY['audio/ogg', 'audio/opus', 'audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

COMMIT;
