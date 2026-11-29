-- 114: public « demandes spécifiques » from roogobf.com/demande.
--
-- NOT EXECUTED. Written for review; run it only after Salif approves.
-- Depends on 068_property_requests (applied). 113 is taken by
-- 113_new_listing_alert_daily_limit (branch feat/new-listing-alert-reach).
--
-- Why: from 2026-11-29 the team stops taking search requests by phone. People
-- fill one public form without an account; the request lands in the staff
-- list « Appels à biens » with the new status 'new' (« À trier »). Staff then
-- decide: complete it and open it to owners and agents, keep it as a draft, or
-- close it. Owners and agents still only ever see 'open' requests.
--
-- Safe before/after: every new column is nullable or has a default, so the
-- current code keeps working on the old schema and the new code keeps working
-- on rows created by staff.

BEGIN;

-- A request from the site has no staff author.
ALTER TABLE public.property_requests
  ALTER COLUMN created_by DROP NOT NULL;

-- The agents' commission is set by staff before opening the call. A request
-- from the site arrives without one.
ALTER TABLE public.property_requests
  ALTER COLUMN commission_rate DROP NOT NULL,
  ALTER COLUMN commission_terms DROP NOT NULL;

ALTER TABLE public.property_requests
  DROP CONSTRAINT IF EXISTS property_requests_status_check;
ALTER TABLE public.property_requests
  ADD CONSTRAINT property_requests_status_check
  CHECK (status IN ('new', 'draft', 'open', 'closed'));

ALTER TABLE public.property_requests
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'staff'
    CHECK (source IN ('staff', 'site')),
  -- Number of living rooms wanted (separate from bedrooms).
  ADD COLUMN IF NOT EXISTS min_salons INTEGER CHECK (min_salons IS NULL OR (min_salons >= 0 AND min_salons <= 20)),
  -- Quartiers wanted and zones to avoid, one quartier per item.
  ADD COLUMN IF NOT EXISTS neighborhoods TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(neighborhoods) <= 15),
  ADD COLUMN IF NOT EXISTS excluded_zones TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(excluded_zones) <= 15),
  -- When the person wants to move in (rent) or buy.
  ADD COLUMN IF NOT EXISTS move_in TEXT
    CHECK (move_in IS NULL OR move_in IN ('now', 'this_month', 'one_to_three_months', 'later')),
  -- Things the person cannot do without (goudron, eau, électricité...).
  ADD COLUMN IF NOT EXISTS must_haves TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(must_haves) <= 15),
  -- Rent: cour unique or commune.
  ADD COLUMN IF NOT EXISTS courtyard TEXT
    CHECK (courtyard IS NULL OR courtyard IN ('unique', 'commune', 'any')),
  -- Commercial rent: the activity planned in the space.
  ADD COLUMN IF NOT EXISTS business_activity TEXT
    CHECK (business_activity IS NULL OR char_length(business_activity) <= 200),
  -- Purchase: document types the buyer expects (PUH, titre foncier...).
  ADD COLUMN IF NOT EXISTS documents_expected TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(documents_expected) <= 6),
  -- Purchase: when the money is available (sales are cash only).
  ADD COLUMN IF NOT EXISTS funds_ready TEXT
    CHECK (funds_ready IS NULL OR funds_ready IN ('now', 'within_three_months', 'later')),
  -- Who the search is for, and where the person lives.
  ADD COLUMN IF NOT EXISTS searcher_for TEXT
    CHECK (searcher_for IS NULL OR searcher_for IN ('self', 'relative')),
  ADD COLUMN IF NOT EXISTS searcher_location TEXT
    CHECK (searcher_location IS NULL OR searcher_location IN ('burkina', 'abroad')),
  ADD COLUMN IF NOT EXISTS searcher_country TEXT
    CHECK (searcher_country IS NULL OR char_length(searcher_country) <= 80),
  -- WhatsApp number (customer_contact keeps the number to call).
  ADD COLUMN IF NOT EXISTS customer_whatsapp TEXT
    CHECK (customer_whatsapp IS NULL OR char_length(customer_whatsapp) <= 40),
  ADD COLUMN IF NOT EXISTS contact_time TEXT
    CHECK (contact_time IS NULL OR contact_time IN ('morning', 'noon', 'afternoon', 'evening', 'any')),
  -- Free text from the person, staff only.
  ADD COLUMN IF NOT EXISTS customer_message TEXT
    CHECK (customer_message IS NULL OR char_length(customer_message) <= 1000);

-- A staff request always has an author; only the site can create one without.
ALTER TABLE public.property_requests
  ADD CONSTRAINT property_requests_author_check
  CHECK (source = 'site' OR created_by IS NOT NULL);

-- An open call shown to owners and agents always carries the commission.
ALTER TABLE public.property_requests
  ADD CONSTRAINT property_requests_open_commission_check
  CHECK (status <> 'open' OR (commission_rate IS NOT NULL AND commission_terms IS NOT NULL));

CREATE INDEX IF NOT EXISTS property_requests_new_idx
  ON public.property_requests (created_at)
  WHERE status = 'new';

-- RLS unchanged: service role only, through /api routes.
COMMIT;
