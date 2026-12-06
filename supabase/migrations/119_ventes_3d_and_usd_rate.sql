-- 119: Ventes 3D (sales, instalments, receipts, contracts), monthly 3D goals
-- and the USD reading rate. PRDs « Ventes 3D enregistrées avec échéancier »,
-- « Contrat 3D généré en PDF », « Montants en FCFA ou en USD » and « Accueil
-- centré sur l'argent » (vault 06 Product and technology, 2026-12-06; Salif:
-- « let's build now »).
--
-- NOT EXECUTED. Salif runs it. Depends on users (001) and staff_prospects
-- (111, applied). Safe to run twice.
--
-- 1. ventes_3d: one business 3D sale (client, place, capture, price, plan,
--    seller, status, first-version and final Kuula links, signed contract).
--    Amounts are whole FCFA. A package below the tier waits for the
--    Fondateur (price_approval 'en_attente') before a contract can be made.
-- 2. ventes_3d_tranches: the payment plan, one row per instalment (percent,
--    trigger, amount). Marking it paid stores date, amount, method, payer
--    reference and a receipt number (<reference>-<position>).
-- 3. ventes_3d_journal: dated log of every change and who made it.
-- 4. ventes_3d_contrats: each generated contract version (the fields used,
--    author, date). The PDF is rebuilt from these fields on demand.
-- 5. ventes_3d_objectifs: the 3D goal in FCFA, one per month.
-- 6. taux_usd: history of the USD reading rate (FCFA for 1 USD). The latest
--    row is the rate in force. Starts at 550. Only the Fondateur adds rows.
-- 7. Storage bucket ventes-3d (private): signed contract scans and the PDFs
--    sent on WhatsApp, read only through signed links.
-- 8. First records: Rosa Dei Venti (delivered, paid 2026-05-04) and Espace
--    Comi (signed, 30 / 30 / 40, approved by Salif 2026-12-06).
--
-- Access follows 089 and 111: RLS on, no policies, anon and authenticated
-- revoked, service role only through /api/admin routes that check the level.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ventes_3d (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE CHECK (reference ~ '^V3D-[0-9]{3,}$'),
  establishment TEXT NOT NULL CHECK (char_length(btrim(establishment)) BETWEEN 1 AND 160),
  activity TEXT CHECK (activity IS NULL OR char_length(activity) <= 80),
  rep_name TEXT CHECK (rep_name IS NULL OR char_length(rep_name) <= 120),
  rep_role TEXT CHECK (rep_role IS NULL OR char_length(rep_role) <= 80),
  phone TEXT CHECK (phone IS NULL OR char_length(phone) <= 40),
  email TEXT CHECK (email IS NULL OR char_length(email) <= 160),
  city TEXT CHECK (city IS NULL OR char_length(city) <= 80),
  quartier TEXT CHECK (quartier IS NULL OR char_length(quartier) <= 80),
  landmark TEXT CHECK (landmark IS NULL OR char_length(landmark) <= 160),
  maps_url TEXT CHECK (maps_url IS NULL OR (char_length(maps_url) <= 500 AND maps_url ~* '^https?://')),
  capture_date DATE,
  arrival_time TEXT CHECK (arrival_time IS NULL OR arrival_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  spaces_included TEXT CHECK (spaces_included IS NULL OR char_length(spaces_included) <= 600),
  spaces_excluded TEXT CHECK (spaces_excluded IS NULL OR char_length(spaces_excluded) <= 600),
  space_count INTEGER CHECK (space_count IS NULL OR space_count BETWEEN 1 AND 200),
  path_option_fcfa BIGINT NOT NULL DEFAULT 0 CHECK (path_option_fcfa >= 0),
  travel_fcfa BIGINT NOT NULL DEFAULT 0 CHECK (travel_fcfa >= 0),
  behind_scenes BOOLEAN NOT NULL DEFAULT FALSE,
  price_mode TEXT NOT NULL DEFAULT 'grille' CHECK (price_mode IN ('grille', 'forfait')),
  package_reason TEXT CHECK (package_reason IS NULL OR char_length(package_reason) <= 400),
  tier_total_fcfa BIGINT CHECK (tier_total_fcfa IS NULL OR tier_total_fcfa >= 0),
  total_fcfa BIGINT NOT NULL CHECK (total_fcfa > 0),
  price_approval TEXT NOT NULL DEFAULT 'non_requis' CHECK (price_approval IN ('non_requis', 'en_attente', 'accepte', 'refuse')),
  price_decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  price_decided_at TIMESTAMPTZ,
  plan_kind TEXT NOT NULL CHECK (plan_kind IN ('50_50', '30_30_40', 'livraison', 'personnalise')),
  payment_method TEXT CHECK (payment_method IS NULL OR char_length(payment_method) <= 60),
  cancellation_fees TEXT CHECK (cancellation_fees IS NULL OR char_length(cancellation_fees) <= 400),
  seller_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  signed_on DATE,
  source TEXT CHECK (source IS NULL OR char_length(source) <= 160),
  prospect_id UUID REFERENCES public.staff_prospects(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'signe' CHECK (status IN ('signe', 'captation', 'premiere_version', 'livre', 'paye', 'annule')),
  cancel_reason TEXT CHECK (cancel_reason IS NULL OR char_length(cancel_reason) <= 400),
  first_version_url TEXT CHECK (first_version_url IS NULL OR (char_length(first_version_url) <= 500 AND first_version_url ~* '^https?://')),
  first_version_sent_on DATE,
  final_url TEXT CHECK (final_url IS NULL OR (char_length(final_url) <= 500 AND final_url ~* '^https?://')),
  final_sent_on DATE,
  signed_contract_path TEXT CHECK (signed_contract_path IS NULL OR char_length(signed_contract_path) <= 300),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'annule' OR cancel_reason IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS ventes_3d_status_idx ON public.ventes_3d (status);
CREATE INDEX IF NOT EXISTS ventes_3d_seller_idx ON public.ventes_3d (seller_id);
CREATE INDEX IF NOT EXISTS ventes_3d_signed_on_idx ON public.ventes_3d (signed_on);

CREATE TABLE IF NOT EXISTS public.ventes_3d_tranches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.ventes_3d(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 12),
  percent NUMERIC(5, 2) NOT NULL CHECK (percent > 0 AND percent <= 100),
  trigger TEXT NOT NULL CHECK (trigger IN ('signature', 'captation', 'premiere_version', 'lien_final', 'date')),
  due_date DATE,
  amount_fcfa BIGINT NOT NULL CHECK (amount_fcfa > 0),
  paid_on DATE,
  paid_amount_fcfa BIGINT CHECK (paid_amount_fcfa IS NULL OR paid_amount_fcfa > 0),
  payment_method TEXT CHECK (payment_method IS NULL OR char_length(payment_method) <= 60),
  payer_reference TEXT CHECK (payer_reference IS NULL OR char_length(payer_reference) <= 120),
  receipt_number TEXT UNIQUE,
  marked_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  marked_at TIMESTAMPTZ,
  UNIQUE (sale_id, position),
  CHECK (trigger <> 'date' OR due_date IS NOT NULL),
  CHECK ((paid_on IS NULL) = (paid_amount_fcfa IS NULL))
);

CREATE INDEX IF NOT EXISTS ventes_3d_tranches_paid_idx ON public.ventes_3d_tranches (paid_on);

CREATE TABLE IF NOT EXISTS public.ventes_3d_journal (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.ventes_3d(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (char_length(action) <= 60),
  detail TEXT CHECK (detail IS NULL OR char_length(detail) <= 600),
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ventes_3d_journal_sale_idx ON public.ventes_3d_journal (sale_id, at DESC);

CREATE TABLE IF NOT EXISTS public.ventes_3d_contrats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.ventes_3d(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  fields JSONB NOT NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sale_id, version)
);

CREATE TABLE IF NOT EXISTS public.ventes_3d_objectifs (
  month DATE PRIMARY KEY CHECK (EXTRACT(DAY FROM month) = 1),
  target_fcfa BIGINT NOT NULL CHECK (target_fcfa > 0),
  set_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.taux_usd (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fcfa_per_usd INTEGER NOT NULL CHECK (fcfa_per_usd BETWEEN 100 AND 2000),
  set_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  note TEXT CHECK (note IS NULL OR char_length(note) <= 200),
  set_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS taux_usd_set_at_idx ON public.taux_usd (set_at DESC);

INSERT INTO public.taux_usd (fcfa_per_usd, note)
SELECT 550, 'Taux par défaut à la mise en ligne'
WHERE NOT EXISTS (SELECT 1 FROM public.taux_usd);

-- Access: service role only.
ALTER TABLE public.ventes_3d ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventes_3d_tranches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventes_3d_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventes_3d_contrats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventes_3d_objectifs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taux_usd ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ventes_3d, public.ventes_3d_tranches, public.ventes_3d_journal,
  public.ventes_3d_contrats, public.ventes_3d_objectifs, public.taux_usd FROM anon, authenticated;

-- Private bucket for signed contracts and the PDFs shared on WhatsApp.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ventes-3d', 'ventes-3d', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- First records (PRD 2.10). Source: vault « Clients and deal history » and
-- « Visites 3D », 2026-12-06. Details not in the vault stay empty.
INSERT INTO public.ventes_3d (
  reference, establishment, activity, city, space_count, price_mode, package_reason,
  tier_total_fcfa, total_fcfa, price_approval, plan_kind, signed_on, status,
  final_sent_on, source
)
SELECT 'V3D-001', 'Restaurant Italien Rosa Dei Venti', 'Restaurant', 'Ouagadougou', 5, 'forfait',
  'Tarif de l''époque : 10 000 FCFA par espace', 75000, 50000, 'accepte', 'livraison', DATE '2026-05-04', 'paye',
  DATE '2026-05-04', 'Première vente 3D, saisie après coup'
WHERE NOT EXISTS (SELECT 1 FROM public.ventes_3d WHERE reference = 'V3D-001');

INSERT INTO public.ventes_3d_tranches (sale_id, position, percent, trigger, amount_fcfa, paid_on, paid_amount_fcfa, receipt_number)
SELECT v.id, 1, 100, 'lien_final', 50000, DATE '2026-05-04', 50000, 'V3D-001-1'
FROM public.ventes_3d v
WHERE v.reference = 'V3D-001'
  AND NOT EXISTS (SELECT 1 FROM public.ventes_3d_tranches t WHERE t.sale_id = v.id);

INSERT INTO public.ventes_3d (
  reference, establishment, activity, city, landmark, price_mode, package_reason,
  total_fcfa, price_approval, plan_kind, seller_id, signed_on, capture_date, status, source
)
SELECT 'V3D-002', 'Espace Comi', 'Espace de loisirs', 'Ouagadougou', 'Près du château d''eau', 'forfait',
  'Forfait pour tout le site, accepté par Salif le 6 décembre 2026', 250000, 'accepte', '30_30_40',
  (SELECT id FROM public.users WHERE full_name ILIKE 'ablass%' ORDER BY created_at LIMIT 1),
  DATE '2026-12-05', DATE '2026-12-07', 'signe', 'Visite à pied, 5 décembre 2026'
WHERE NOT EXISTS (SELECT 1 FROM public.ventes_3d WHERE reference = 'V3D-002');

INSERT INTO public.ventes_3d_tranches (sale_id, position, percent, trigger, amount_fcfa)
SELECT v.id, x.position, x.percent, x.trigger, x.amount
FROM public.ventes_3d v
CROSS JOIN (VALUES (1, 30, 'signature', 75000), (2, 30, 'premiere_version', 75000), (3, 40, 'lien_final', 100000))
  AS x(position, percent, trigger, amount)
WHERE v.reference = 'V3D-002'
  AND NOT EXISTS (SELECT 1 FROM public.ventes_3d_tranches t WHERE t.sale_id = v.id);

INSERT INTO public.ventes_3d_journal (sale_id, action, detail)
SELECT v.id, 'saisie', 'Saisie à la mise en ligne des Ventes 3D (migration 119)'
FROM public.ventes_3d v
WHERE v.reference IN ('V3D-001', 'V3D-002')
  AND NOT EXISTS (SELECT 1 FROM public.ventes_3d_journal j WHERE j.sale_id = v.id);

COMMIT;
