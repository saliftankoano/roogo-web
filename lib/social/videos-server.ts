// Storage for « Ce qui marche sur nos réseaux » (migration 120):
//   - collectSocialVideos(): the nightly read (cron /api/cron/social-videos,
//     and the Fondateur's « Relire maintenant »). Upserts social_videos, one
//     snapshot per video per day, and the last read per network.
//   - loadSocialVideos(): what the page shows.
//   - updateSocialVideo(): the team sets a video's format or subject.
//
// A format or subject set by the team is never overwritten by the cron. A
// number a network did not give tonight keeps last night's value rather than
// turning into nothing; a number it never gives stays NULL.

import { supabaseAdmin } from "@/lib/supabase-admin";
import { loadSocialConfig, tiktokAccess, youtubeAccess } from "./insights-server";
import type { FetchLike, TikTokFetchLike } from "./insights";
import { readFacebookVideos, readInstagramVideos, readTikTokVideos, readYouTubeVideos, type NetworkRead } from "./video-readers";
import {
  VIDEO_FORMATS,
  VIDEO_NETWORKS,
  formatFromCadence,
  normalizeCurve,
  permalinkId,
  subjectOf,
  suggestFormat,
  watchShare,
  type CurvePoint,
  type FormatSource,
  type VideoFormat,
  type VideoNetwork,
  type VideoReading,
  type VideoRow,
} from "./videos";

export class VideosNotInstalled extends Error {
  constructor() {
    super("Les tables des vidéos ne sont pas encore créées : migration 120 à lancer.");
    this.name = "VideosNotInstalled";
  }
}

const log = (message: string, detail: Record<string, unknown>) => console.error(message, detail);
const fetchImpl: FetchLike = (url, init) => fetch(url, init);
const tiktokFetch: TikTokFetchLike = (url, init) => fetch(url, init);

type DbError = { code?: string; message?: string } | null;
const missingTable = (e: DbError) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));
function check(error: DbError, context: string) {
  if (!error) return;
  if (missingTable(error)) throw new VideosNotInstalled();
  throw Object.assign(new Error(`${context}: ${error.message ?? "erreur base"}`), { code: error.code });
}

type DbRow = {
  network: VideoNetwork;
  remote_id: string;
  permalink: string | null;
  thumbnail: string | null;
  caption: string;
  posted_at: string;
  duration_seconds: number | string | null;
  format: VideoFormat;
  format_source: FormatSource;
  subject: string;
  subject_source: "legende" | "equipe";
  studio_publication_id: string | null;
  views: number | string | null;
  reach: number | string | null;
  likes: number | string | null;
  comments: number | string | null;
  shares: number | string | null;
  saves: number | string | null;
  avg_watch_seconds: number | string | null;
  hook_rate: number | string | null;
  retention: CurvePoint[] | null;
  metrics_at: string | null;
};

const n = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

// --- Studio links ------------------------------------------------------------

type StudioLink = { id: string; format: VideoFormat | null; caption: string };

/** network:remote_id -> the Studio publication that posted it. */
async function studioLinks(): Promise<Map<string, StudioLink>> {
  const { data, error } = await supabaseAdmin
    .from("studio_publications")
    .select("id, cadence_step, media_type, caption, results")
    .eq("status", "publie")
    .limit(2000);
  if (error) {
    log("[social-videos] studio publications read failed", { code: error.code, message: error.message });
    return new Map();
  }
  const links = new Map<string, StudioLink>();
  for (const p of (data ?? []) as { id: string; cadence_step: string | null; media_type: string | null; caption: string | null; results: Record<string, { remote_id?: string | null; permalink?: string | null }> | null }[]) {
    const link = { id: p.id, format: formatFromCadence(p.cadence_step, p.media_type), caption: p.caption ?? "" };
    for (const [network, result] of Object.entries(p.results ?? {})) {
      // Facebook keeps the reel's video id (not the post id) and TikTok posts
      // made by hand keep only the link, so the id in the link counts too.
      for (const key of [result?.remote_id, permalinkId(result?.permalink)]) if (key) links.set(`${network}:${key}`, link);
    }
  }
  return links;
}

function studioLinkFor(links: Map<string, StudioLink>, v: VideoReading): StudioLink | null {
  const direct = links.get(`${v.network}:${v.remoteId}`);
  if (direct) return direct;
  // Facebook post ids are « <page>_<post> »; Studio may have kept either half.
  if (v.network === "facebook" && v.remoteId.includes("_")) {
    const half = links.get(`facebook:${v.remoteId.split("_")[1]}`);
    if (half) return half;
  }
  const fromLink = permalinkId(v.permalink);
  return fromLink ? links.get(`${v.network}:${fromLink}`) ?? null : null;
}

// --- Nightly collect ---------------------------------------------------------

export type CollectSummary = {
  ok: boolean;
  measuredOn: string;
  networks: { network: VideoNetwork; ok: boolean; videos: number; hasWatchTime: boolean; hasCurve: boolean; note: string | null }[];
};

async function readAll(now: Date): Promise<NetworkRead[]> {
  const { cfg } = await loadSocialConfig();
  const safe = async (network: VideoNetwork, read: () => Promise<NetworkRead>): Promise<NetworkRead> => {
    try {
      return await read();
    } catch (error) {
      log("[social-videos] read crashed", { network, message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
      return { network, ok: false, videos: [], hasWatchTime: false, hasCurve: false, note: "Lecture impossible cette nuit. Les derniers chiffres gardés restent affichés." };
    }
  };
  return Promise.all([
    safe("tiktok", async () => readTikTokVideos(tiktokFetch, await tiktokAccess(), log)),
    safe("facebook", () => readFacebookVideos(fetchImpl, cfg, log)),
    safe("instagram", () => readInstagramVideos(fetchImpl, cfg, log)),
    safe("youtube", async () => readYouTubeVideos(fetchImpl, await youtubeAccess(), log, now)),
  ]);
}

async function chunks<T>(rows: T[], size: number, fn: (part: T[]) => Promise<void>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

export async function collectSocialVideos(now = new Date()): Promise<CollectSummary> {
  // Fail early (and cheaply) when migration 120 has not run.
  const probe = await supabaseAdmin.from("social_video_reads").select("network").limit(1);
  check(probe.error, "probe");

  const measuredOn = now.toISOString().slice(0, 10);
  const [reads, links] = await Promise.all([readAll(now), studioLinks()]);

  for (const read of reads) {
    if (read.ok && read.videos.length) {
      const { data, error } = await supabaseAdmin.from("social_videos").select("*").eq("network", read.network).limit(5000);
      check(error, "existing");
      const existing = new Map(((data ?? []) as DbRow[]).map((r) => [r.remote_id, r]));
      const rows = read.videos.map((v) => {
        const old = existing.get(v.remoteId);
        const link = studioLinkFor(links, v);
        const teamFormat = old?.format_source === "equipe";
        const format: VideoFormat = teamFormat ? old!.format : link?.format ?? suggestFormat(v.caption || link?.caption || "", v.kind);
        const formatSource: FormatSource = teamFormat ? "equipe" : link?.format ? "studio" : "suggestion";
        const teamSubject = old?.subject_source === "equipe";
        const keep = <K extends keyof DbRow>(fresh: number | null, key: K) => fresh ?? n(old?.[key] as number | string | null);
        return {
          network: v.network,
          remote_id: v.remoteId,
          permalink: v.permalink?.slice(0, 600) ?? null,
          thumbnail: v.thumbnail?.slice(0, 2000) ?? null,
          caption: v.caption.slice(0, 2200),
          posted_at: v.postedAt,
          duration_seconds: v.durationSeconds ?? n(old?.duration_seconds),
          format,
          format_source: formatSource,
          subject: teamSubject ? old!.subject : subjectOf(v.caption || link?.caption || "").slice(0, 160),
          subject_source: teamSubject ? "equipe" : "legende",
          studio_publication_id: link?.id ?? old?.studio_publication_id ?? null,
          views: keep(v.views, "views"),
          reach: keep(v.reach, "reach"),
          likes: keep(v.likes, "likes"),
          comments: keep(v.comments, "comments"),
          shares: keep(v.shares, "shares"),
          saves: keep(v.saves, "saves"),
          avg_watch_seconds: keep(v.avgWatchSeconds, "avg_watch_seconds"),
          hook_rate: keep(v.hookRate, "hook_rate"),
          retention: v.retention ?? old?.retention ?? null,
          metrics_at: now.toISOString(),
        };
      });
      await chunks(rows, 200, async (part) => {
        const { error: upsertError } = await supabaseAdmin.from("social_videos").upsert(part, { onConflict: "network,remote_id" });
        check(upsertError, "upsert videos");
      });
      const snapshots = rows.map((r) => ({
        network: r.network,
        remote_id: r.remote_id,
        measured_on: measuredOn,
        views: r.views,
        likes: r.likes,
        comments: r.comments,
        shares: r.shares,
        saves: r.saves,
        avg_watch_seconds: r.avg_watch_seconds,
        hook_rate: r.hook_rate,
      }));
      await chunks(snapshots, 500, async (part) => {
        const { error: snapError } = await supabaseAdmin.from("social_video_snapshots").upsert(part, { onConflict: "network,remote_id,measured_on" });
        check(snapError, "upsert snapshots");
      });
    }
    const { error: readError } = await supabaseAdmin.from("social_video_reads").upsert(
      {
        network: read.network,
        read_at: now.toISOString(),
        ok: read.ok,
        video_count: read.videos.length,
        has_watch_time: read.hasWatchTime,
        has_curve: read.hasCurve,
        note: read.note?.slice(0, 400) ?? null,
      },
      { onConflict: "network" },
    );
    check(readError, "upsert read");
  }

  return {
    ok: reads.some((r) => r.ok),
    measuredOn,
    networks: reads.map((r) => ({ network: r.network, ok: r.ok, videos: r.videos.length, hasWatchTime: r.hasWatchTime, hasCurve: r.hasCurve, note: r.note })),
  };
}

// --- Page ----------------------------------------------------------------------

export type NetworkReadState = {
  network: VideoNetwork;
  readAt: string;
  ok: boolean;
  videoCount: number;
  hasWatchTime: boolean;
  hasCurve: boolean;
  note: string | null;
};

export type SocialVideosData = { videos: VideoRow[]; reads: NetworkReadState[] };

export function toVideoRow(r: DbRow): VideoRow {
  return {
    network: r.network,
    remoteId: r.remote_id,
    permalink: r.permalink,
    thumbnail: r.thumbnail,
    caption: r.caption,
    postedAt: new Date(r.posted_at).toISOString(),
    durationSeconds: n(r.duration_seconds),
    format: r.format,
    formatSource: r.format_source,
    subject: r.subject,
    subjectSource: r.subject_source,
    views: n(r.views),
    likes: n(r.likes),
    comments: n(r.comments),
    shares: n(r.shares),
    saves: n(r.saves),
    avgWatchSeconds: n(r.avg_watch_seconds),
    hookRate: n(r.hook_rate),
    watchShare: watchShare(n(r.avg_watch_seconds), n(r.duration_seconds)),
    retention: normalizeCurve(r.retention),
    metricsAt: r.metrics_at,
  };
}

/** Every stored video and the last read per network. Throws VideosNotInstalled before migration 120. */
export async function loadSocialVideos(): Promise<SocialVideosData> {
  const [videos, reads] = await Promise.all([
    supabaseAdmin
      .from("social_videos")
      .select(
        "network, remote_id, permalink, thumbnail, caption, posted_at, duration_seconds, format, format_source, subject, subject_source, studio_publication_id, views, reach, likes, comments, shares, saves, avg_watch_seconds, hook_rate, retention, metrics_at",
      )
      .order("posted_at", { ascending: false })
      .limit(3000),
    supabaseAdmin.from("social_video_reads").select("network, read_at, ok, video_count, has_watch_time, has_curve, note"),
  ]);
  check(videos.error, "load videos");
  check(reads.error, "load reads");
  return {
    videos: ((videos.data ?? []) as DbRow[]).map(toVideoRow),
    reads: ((reads.data ?? []) as { network: VideoNetwork; read_at: string; ok: boolean; video_count: number; has_watch_time: boolean; has_curve: boolean; note: string | null }[])
      .filter((r) => VIDEO_NETWORKS.includes(r.network))
      .map((r) => ({ network: r.network, readAt: r.read_at, ok: r.ok, videoCount: r.video_count, hasWatchTime: r.has_watch_time, hasCurve: r.has_curve, note: r.note })),
  };
}

/** The last time any network was read, for the « Relire maintenant » cool-down. */
export async function lastReadAt(): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from("social_video_reads").select("read_at").order("read_at", { ascending: false }).limit(1);
  check(error, "last read");
  return (data?.[0] as { read_at?: string } | undefined)?.read_at ?? null;
}

// --- Edits ---------------------------------------------------------------------

export type VideoPatch = { network: VideoNetwork; remoteId: string; format?: VideoFormat; subject?: string };

export function parseVideoPatch(body: Record<string, unknown> | null): VideoPatch | { error: string } {
  if (!body) return { error: "Requête invalide." };
  const network = body.network as VideoNetwork;
  if (!VIDEO_NETWORKS.includes(network)) return { error: "Réseau inconnu." };
  const remoteId = typeof body.remoteId === "string" ? body.remoteId.trim() : "";
  if (!remoteId || remoteId.length > 120) return { error: "Vidéo inconnue." };
  const patch: VideoPatch = { network, remoteId };
  if (body.format !== undefined) {
    if (!VIDEO_FORMATS.includes(body.format as VideoFormat)) return { error: "Format inconnu." };
    patch.format = body.format as VideoFormat;
  }
  if (body.subject !== undefined) {
    const subject = typeof body.subject === "string" ? body.subject.replace(/\s+/g, " ").trim() : "";
    if (subject.length < 3) return { error: "Écrivez au moins quelques mots." };
    if (subject.length > 160) return { error: "160 caractères au plus." };
    patch.subject = subject;
  }
  if (patch.format === undefined && patch.subject === undefined) return { error: "Rien à changer." };
  return patch;
}

export async function updateSocialVideo(patch: VideoPatch, editorId: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const update: Record<string, unknown> = { edited_by: editorId };
  if (patch.format) {
    update.format = patch.format;
    update.format_source = "equipe";
  }
  if (patch.subject) {
    update.subject = patch.subject;
    update.subject_source = "equipe";
  }
  const { data, error } = await supabaseAdmin
    .from("social_videos")
    .update(update)
    .eq("network", patch.network)
    .eq("remote_id", patch.remoteId)
    .select("remote_id");
  check(error, "update video");
  if (!data?.length) return { ok: false, status: 404, error: "Vidéo introuvable." };
  return { ok: true };
}
