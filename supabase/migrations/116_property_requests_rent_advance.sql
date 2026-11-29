-- 116: rentals from roogobf.com/demande say how many months of rent they can
-- pay up front (avance). Feeds the « Argent prêt » part of the seriousness
-- score approved by Salif on 2026-11-29 (vault PRD « Score de sérieux des
-- demandes du site »).
--
-- NOT EXECUTED. Run it only after Salif approves.
-- Depends on 114_public_property_requests (run 2026-11-28).
-- Safe before/after: nullable column. Until it runs, /api/demandes saves the
-- request without the answer instead of refusing it.

BEGIN;

ALTER TABLE public.property_requests
  ADD COLUMN IF NOT EXISTS rent_advance TEXT
    CHECK (rent_advance IS NULL OR rent_advance IN ('one', 'two', 'three_plus'));

COMMENT ON COLUMN public.property_requests.rent_advance IS
  'Rentals from the public form: months of rent the person can pay up front (one, two, three_plus). NULL for purchases and staff-made requests.';

COMMIT;
