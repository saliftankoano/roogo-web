-- 120: what works on our networks. One row per video we posted on TikTok,
-- Facebook, Instagram or YouTube, its format and subject, and one dated
-- snapshot of its numbers per night. PRD « Ce qui marche sur nos réseaux »
-- (vault 06 Product and technology, approved 2026-12-06).
--
-- NOT EXECUTED. Salif runs it. Depends on studio_publications (085, applied).
-- Safe to run twice.
--
-- 1. social_videos: the video as it stands now (latest numbers), with
--    format (Studio, team or suggested from the caption) and a one-line
--    subject (from the caption, or written by the team). The nightly cron
--    /api/cron/social-videos upserts it; a format or subject the team set
--    is never overwritten by the cron.
-- 2. social_video_snapshots: the same numbers once per day, so rankings can
--    cover any period and growth can be read later.
-- 3. social_video_reads: the last read per network (when, ok or not, and
--    what the network did not give), shown as the source line on the page.
--
-- Watch time, hook (share still watching at 3 s) and the audience curve are
-- NULL wherever the network does not give them (TikTok Display API: never;
-- Instagram: watch time only). NULL is shown as « non fourni », never as 0.
--
-- Access follows 101: RLS on, no policies, anon and authenticated revoked,
-- service role only through /api/admin routes that check studio.use.

BEGIN;

CREATE TABLE IF NOT EXISTS public.social_videos (
  network TEXT NOT NULL CHECK (network IN ('tiktok', 'facebook', 'instagram', 'youtube')),
  remote_id TEXT NOT NULL CHECK (char_length(remote_id) BETWEEN 1 AND 120),
  permalink TEXT CHECK (permalink IS NULL OR char_length(permalink) <= 600),
  thumbnail TEXT CHECK (thumbnail IS NULL OR char_length(thumbnail) <= 2000),
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2200),
  posted_at TIMESTAMPTZ NOT NULL,
  duration_seconds NUMERIC(10, 2) CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  format TEXT NOT NULL DEFAULT 'autre' CHECK (format IN
    ('sketch', 'visite_pov', 'appel_proprietaires', 'educatif', 'vsl', 'visite_3d', 'carrousel', 'autre')),
  format_source TEXT NOT NULL DEFAULT 'suggestion' CHECK (format_source IN ('studio', 'equipe', 'suggestion')),
  subject TEXT NOT NULL DEFAULT '' CHECK (char_length(subject) <= 160),
  subject_source TEXT NOT NULL DEFAULT 'legende' CHECK (subject_source IN ('legende', 'equipe')),
  edited_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  studio_publication_id UUID REFERENCES public.studio_publications(id) ON DELETE SET NULL,
  views BIGINT CHECK (views IS NULL OR views >= 0),
  reach BIGINT CHECK (reach IS NULL OR reach >= 0),
  likes BIGINT CHECK (likes IS NULL OR likes >= 0),
  comments BIGINT CHECK (comments IS NULL OR comments >= 0),
  shares BIGINT CHECK (shares IS NULL OR shares >= 0),
  saves BIGINT CHECK (saves IS NULL OR saves >= 0),
  avg_watch_seconds NUMERIC(10, 2) CHECK (avg_watch_seconds IS NULL OR avg_watch_seconds >= 0),
  -- Share of viewers still watching at 3 seconds, 0..1.
  hook_rate NUMERIC(5, 4) CHECK (hook_rate IS NULL OR (hook_rate >= 0 AND hook_rate <= 1)),
  -- Audience curve: [[time ratio 0..1, share still watching 0..1], ...].
  retention JSONB CHECK (retention IS NULL OR jsonb_typeof(retention) = 'array'),
  metrics_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (network, remote_id)
);

CREATE INDEX IF NOT EXISTS social_videos_posted ON public.social_videos (posted_at DESC);
CREATE INDEX IF NOT EXISTS social_videos_views ON public.social_videos (network, views DESC NULLS LAST);

DROP TRIGGER IF EXISTS update_social_videos_updated_at ON public.social_videos;
CREATE TRIGGER update_social_videos_updated_at
  BEFORE UPDATE ON public.social_videos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.social_video_snapshots (
  network TEXT NOT NULL,
  remote_id TEXT NOT NULL,
  measured_on DATE NOT NULL,
  views BIGINT,
  likes BIGINT,
  comments BIGINT,
  shares BIGINT,
  saves BIGINT,
  avg_watch_seconds NUMERIC(10, 2),
  hook_rate NUMERIC(5, 4),
  PRIMARY KEY (network, remote_id, measured_on),
  FOREIGN KEY (network, remote_id) REFERENCES public.social_videos (network, remote_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.social_video_reads (
  network TEXT PRIMARY KEY CHECK (network IN ('tiktok', 'facebook', 'instagram', 'youtube')),
  read_at TIMESTAMPTZ NOT NULL,
  ok BOOLEAN NOT NULL,
  video_count INTEGER NOT NULL DEFAULT 0,
  has_watch_time BOOLEAN NOT NULL DEFAULT FALSE,
  has_curve BOOLEAN NOT NULL DEFAULT FALSE,
  -- French, shown on the page (« YouTube ne donne plus la durée vue », ...).
  note TEXT CHECK (note IS NULL OR char_length(note) <= 400)
);

ALTER TABLE public.social_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_video_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_video_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_videos, public.social_video_snapshots, public.social_video_reads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.social_videos, public.social_video_snapshots, public.social_video_reads TO service_role;

COMMIT;
