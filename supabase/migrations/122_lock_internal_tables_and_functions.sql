-- 122: internal tables and functions are for the server only
--
-- NOT EXECUTED. Safe for every released app version: neither the web pages nor
-- the mobile app reads these tables or calls these functions with a client key,
-- only the API does, with the service role. Safe to run twice. Writes no data.
--
-- Read first what is open today (nothing is changed):
--   supabase/audits/client_access_audit.sql
--
-- What it does:
--   1. Turns RLS on and removes client grants on internal tables that were
--      created without them (030, 031).
--   2. Stops client roles from running internal SECURITY DEFINER functions
--      (001, 013, 052, 053). Postgres lets everyone run a new function unless
--      told otherwise.
--   3. Creates account_deletion_requests if it is missing. The deletion form
--      has always written to it, but no migration ever created it.
--   4. Allows one lease per payment, when existing data permits it.

BEGIN;

-- 1. Internal tables ---------------------------------------------------------
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'talent_jobs',
    'talent_challenges',
    'talent_candidate_profiles',
    'talent_applications',
    'talent_lead_submissions',
    'talent_review_events',
    'property_pending_edits'
  ]
  LOOP
    IF to_regclass(format('public.%I', table_name)) IS NULL THEN
      RAISE NOTICE '122: table % is missing, skipping', table_name;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', table_name);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', table_name);
  END LOOP;
END;
$$;

-- 2. Internal functions ------------------------------------------------------
-- By name, so every overload is covered. Left out on purpose:
-- current_user_hotel_role and current_user_hotel_group_member, which the RLS
-- policies call as the signed-in user.
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'consume_hotel_invite',
        'release_hotel_invite_use',
        'room_type_min_available',
        'room_type_available',
        'approve_hotel_booking_request',
        'reclaim_late_hotel_payment',
        'aggregate_old_views',
        'record_property_view',
        'get_trending_properties'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', target.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', target.signature);
  END LOOP;
END;
$$;

-- 3. Account deletion requests -----------------------------------------------
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text NOT NULL,
  reason text NOT NULL,
  additional_info text,
  status text NOT NULL DEFAULT 'pending',
  requested_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_deletion_requests TO service_role;

-- 4. One lease per payment ---------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.rental_agreements
    WHERE transaction_id IS NOT NULL
    GROUP BY transaction_id HAVING count(*) > 1
  ) THEN
    RAISE NOTICE '122: some payments already have several leases, unique index not created';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS rental_agreements_one_per_transaction
      ON public.rental_agreements (transaction_id)
      WHERE transaction_id IS NOT NULL;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
