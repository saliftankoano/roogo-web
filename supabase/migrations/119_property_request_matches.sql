-- 119: free alert when a property fits a request from roogobf.com/demande.
-- Vault PRD « Alerte gratuite quand un bien correspond à la demande »,
-- approved by Salif on 2026-11-29 (version 1: 2.1, 2.2, 2.4, 2.5, 2.6).
--
-- NOT EXECUTED. Run it only after Salif approves.
-- Depends on 114_public_property_requests (run 2026-11-28). 118 is taken by a
-- parallel branch.
--
-- Why: when a listing goes online, every site request it fits is recorded
-- here (exact rules in lib/demande-matching.ts). Staff see « N biens
-- correspondent » in « Appels à biens » and send each match by hand with a
-- prefilled wa.me link (no WhatsApp API). sent_at records the send, so the
-- API can enforce one message per requester per day and never the same
-- property twice.
--
-- Safe before/after: a new table and two nullable columns. Until it runs,
-- the matching code sees the missing table and skips quietly; listings still
-- go online.

BEGIN;

CREATE TABLE IF NOT EXISTS public.property_request_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.property_requests(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Staff tapped « Envoyer sur WhatsApp » (the message itself leaves from
  -- their own WhatsApp; Roogo cannot confirm delivery).
  sent_at TIMESTAMPTZ,
  sent_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  UNIQUE (request_id, property_id),
  CHECK (sent_by IS NULL OR sent_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS property_request_matches_property_idx
  ON public.property_request_matches (property_id);
CREATE INDEX IF NOT EXISTS property_request_matches_sent_idx
  ON public.property_request_matches (sent_at DESC)
  WHERE sent_at IS NOT NULL;

ALTER TABLE public.property_requests
  -- The requester answered STOP: no more matches, no more messages.
  ADD COLUMN IF NOT EXISTS matching_stopped_at TIMESTAMPTZ,
  -- End of matching. NULL means created_at + 60 days; « Prolonger de 60
  -- jours » sets it.
  ADD COLUMN IF NOT EXISTS matching_until TIMESTAMPTZ;

COMMENT ON TABLE public.property_request_matches IS
  'Listings that fit a site request (lib/demande-matching.ts). Staff only, service role through /api/property-requests/[id]/matches.';

-- Service role only, through staff API routes. No public policies.
ALTER TABLE public.property_request_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.property_request_matches FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.property_request_matches TO service_role;

COMMIT;
