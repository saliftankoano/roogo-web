-- 117: seriousness score of requests from roogobf.com/demande (0 to 100),
-- with the points of each part, the one-line reason and the version of the
-- rules used. Points and bands approved by Salif on 2026-11-29 (vault PRD
-- « Score de sérieux des demandes du site »). Rules live in
-- lib/demande-score.ts.
--
-- NOT EXECUTED. Run it only after Salif approves.
-- Depends on 116_property_requests_rent_advance (run 2026-11-29).
-- Safe before/after: nullable columns. Until it runs, /api/demandes saves the
-- request without the score and the staff list computes it from the row.
-- Internal only: PUBLIC_REQUEST_COLUMNS never selects these columns.

BEGIN;

ALTER TABLE public.property_requests
  ADD COLUMN IF NOT EXISTS seriousness_score SMALLINT
    CHECK (seriousness_score IS NULL OR (seriousness_score >= 0 AND seriousness_score <= 100)),
  -- {"urgence":30,"argent":12,"budget":8,"precision":12,"joignable":8}
  ADD COLUMN IF NOT EXISTS seriousness_parts JSONB
    CHECK (seriousness_parts IS NULL OR jsonb_typeof(seriousness_parts) = 'object'),
  ADD COLUMN IF NOT EXISTS seriousness_reason TEXT
    CHECK (seriousness_reason IS NULL OR char_length(seriousness_reason) <= 200),
  ADD COLUMN IF NOT EXISTS seriousness_rules_version TEXT
    CHECK (seriousness_rules_version IS NULL OR char_length(seriousness_rules_version) <= 40);

COMMENT ON COLUMN public.property_requests.seriousness_score IS
  'Site requests only: seriousness score 0-100 computed when saved (lib/demande-score.ts). Internal, staff only.';

-- Staff list: site requests by score, highest first.
CREATE INDEX IF NOT EXISTS property_requests_site_score_idx
  ON public.property_requests (seriousness_score DESC, created_at DESC)
  WHERE source = 'site';

COMMIT;
