// Nightly read of every video we posted, per network, for « Ce qui marche
// sur nos réseaux ». Read only, like lib/social/insights.ts: GETs on Meta and
// YouTube, TikTok's video list (a POST by TikTok's design). Tokens travel in
// the Authorization header and never appear in a message or a log.
//
// What each network gives (checked 2026-12-06 against the APIs in use):
//   Facebook  /{page}/published_posts (video and reel posts), then per video
//             /{video}?fields=length and /{video}/video_insights:
//             blue_reels_play_count or total_video_views (views),
//             post_video_avg_time_watched or total_video_avg_time_watched (ms),
//             post_video_retention_graph or total_video_retention_graph (curve).
//   Instagram /{ig}/media (Reels and videos), then /{media}/insights: views,
//             reach, likes, comments, shares, saved, ig_reels_avg_watch_time
//             (ms). No curve, so no hook.
//   TikTok    Display API v2 /video/list/: views, likes, comments, shares,
//             duration. No watch time, no curve (needs TikTok Business access).
//   YouTube   Data API v3 for every upload (views, likes, comments, duration),
//             then, only with yt-analytics.readonly granted, YouTube Analytics:
//             averageViewDuration per video, and audienceWatchRatio by
//             elapsedVideoTimeRatio (curve) for the most viewed videos.
//
// Quotas: YouTube Data costs 1 unit per call (about 12 a night); Analytics
// has its own quota. Meta: at most MAX_META_VIDEOS videos a night, 4 at a
// time, two calls each.

import {
  GraphError,
  TIKTOK_VIDEO_FIELDS,
  YouTubeApiError,
  errorKind,
  facebookVideoId,
  frenchSocialError,
  frenchTikTokError,
  frenchYouTubeError,
  graphGet,
  isoDurationSeconds,
  logShape,
  num,
  tiktokCall,
  youtubeCall,
  type FetchLike,
  type SocialConfig,
  type TikTokAccessLike,
  type TikTokFetchLike,
  type YouTubeAccessLike,
} from "./insights";
import {
  hookFromCurve,
  parseFacebookRetention,
  parseYouTubeRetention,
  type CurvePoint,
  type VideoNetwork,
  type VideoReading,
} from "./videos";

type Json = Record<string, unknown>;
type Logger = (message: string, detail: Record<string, unknown>) => void;

import { YOUTUBE_ANALYTICS_SCOPE } from "@/lib/team-goals/youtube";
const MAX_META_VIDEOS = 200;
const MAX_TIKTOK_VIDEOS = 300;
const MAX_YOUTUBE_VIDEOS = 500;
const YOUTUBE_CURVES = 40;
const CONCURRENCY = 4;

export type NetworkRead = {
  network: VideoNetwork;
  ok: boolean;
  videos: VideoReading[];
  hasWatchTime: boolean;
  hasCurve: boolean;
  /** French, for the page. */
  note: string | null;
  /** YouTube only: connected without the Analytics permission. */
  needsReconnect?: boolean;
};

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const empty = (network: VideoNetwork, note: string | null): NetworkRead => ({ network, ok: false, videos: [], hasWatchTime: false, hasCurve: false, note });

/**
 * Raw insight values by name (a curve stays an object). A metric Meta calls
 * unknown is retried alone, then skipped for the rest of the run.
 */
async function rawInsights(fetchImpl: FetchLike, cfg: SocialConfig, token: string, path: string, metrics: string[], refused: Set<string>): Promise<Record<string, unknown>> {
  const parse = (body: Json) => {
    const out: Record<string, unknown> = {};
    for (const item of Array.isArray(body.data) ? (body.data as Json[]) : []) {
      const name = str(item.name);
      if (!name) continue;
      const values = Array.isArray(item.values) ? (item.values as Json[]) : [];
      const value = (item.total_value as Json | undefined)?.value ?? values[values.length - 1]?.value;
      if (value !== undefined && value !== null) out[name] = value;
    }
    return out;
  };
  const wanted = metrics.filter((m) => !refused.has(m));
  if (!wanted.length) return {};
  try {
    return parse(await graphGet(fetchImpl, cfg.graphVersion, token, path, { metric: wanted.join(",") }));
  } catch (error) {
    if (errorKind(error) !== "unknown_metric" && !(error instanceof GraphError && error.code === 100)) throw error;
  }
  const out: Record<string, unknown> = {};
  for (const metric of wanted) {
    try {
      Object.assign(out, parse(await graphGet(fetchImpl, cfg.graphVersion, token, path, { metric })));
    } catch (error) {
      if (errorKind(error) === "unknown_metric" || (error instanceof GraphError && error.code === 100)) refused.add(metric);
      else throw error;
    }
  }
  return out;
}

const msToSeconds = (v: unknown) => {
  const n = num(v);
  return n === null ? null : Math.round(n / 100) / 10;
};

/** Meta paging: follows paging.cursors.after up to `maxPages`. */
async function metaPages(fetchImpl: FetchLike, cfg: SocialConfig, token: string, path: string, query: Record<string, string>, maxPages: number): Promise<Json[]> {
  const rows: Json[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const body = await graphGet(fetchImpl, cfg.graphVersion, token, path, after ? { ...query, after } : query);
    const data = Array.isArray(body.data) ? (body.data as Json[]) : [];
    rows.push(...data);
    const paging = body.paging as Json | undefined;
    after = str((paging?.cursors as Json | undefined)?.after);
    if (!data.length || !after || !paging?.next) break;
  }
  return rows;
}

// --- Facebook ------------------------------------------------------------------

const FB_FIELDS = [
  "id",
  "message",
  "created_time",
  "permalink_url",
  "full_picture",
  "attachments{type,media_type,target{id}}",
  "shares",
  "reactions.summary(total_count).limit(0)",
  "comments.summary(total_count).limit(0)",
].join(",");

export async function readFacebookVideos(fetchImpl: FetchLike, cfg: SocialConfig, log: Logger): Promise<NetworkRead> {
  if (!cfg.pageId || !cfg.pageToken) return empty("facebook", "Facebook n'est pas configuré sur Vercel (META_GRAPH_TOKEN, META_PAGE_ID).");
  let posts: Json[];
  try {
    posts = await metaPages(fetchImpl, cfg, cfg.pageToken, `${cfg.pageId}/published_posts`, { fields: FB_FIELDS, limit: "100" }, 8);
  } catch (error) {
    log("[social-videos] facebook posts failed", logShape(error));
    return empty("facebook", frenchSocialError(error, "facebook", "publications"));
  }
  // One row per video: its oldest post (a later re-share would repeat the plays).
  const byVideo = new Map<string, Json>();
  for (const post of posts) {
    const videoId = facebookVideoId(post);
    if (!videoId || !str(post.id) || !str(post.created_time)) continue;
    const current = byVideo.get(videoId);
    if (!current || String(post.created_time) < String(current.created_time)) byVideo.set(videoId, post);
  }
  const list = [...byVideo.entries()].sort((a, b) => String(b[1].created_time).localeCompare(String(a[1].created_time))).slice(0, MAX_META_VIDEOS);
  const refused = new Set<string>();
  let insightError: unknown = null;
  const videos = await mapLimit(list, CONCURRENCY, async ([videoId, post]): Promise<VideoReading> => {
    const permalink = str(post.permalink_url);
    const reel = (permalink ?? "").includes("/reel/");
    const base: VideoReading = {
      network: "facebook",
      remoteId: String(post.id),
      permalink,
      thumbnail: str(post.full_picture),
      caption: typeof post.message === "string" ? post.message : "",
      postedAt: new Date(String(post.created_time)).toISOString(),
      durationSeconds: null,
      kind: reel ? "reel" : "video",
      views: null,
      reach: null,
      likes: num(((post.reactions as Json | undefined)?.summary as Json | undefined)?.total_count),
      comments: num(((post.comments as Json | undefined)?.summary as Json | undefined)?.total_count),
      shares: num((post.shares as Json | undefined)?.count) ?? (post.shares === undefined ? 0 : null),
      saves: null,
      avgWatchSeconds: null,
      hookRate: null,
      retention: null,
    };
    if (insightError && errorKind(insightError) !== "other") return base;
    try {
      const meta = await graphGet(fetchImpl, cfg.graphVersion, cfg.pageToken, videoId, { fields: "length" });
      const length = typeof meta.length === "number" ? meta.length : Number(meta.length);
      base.durationSeconds = Number.isFinite(length) && length > 0 ? Math.round(length * 100) / 100 : null;
      const m = await rawInsights(
        fetchImpl,
        cfg,
        cfg.pageToken,
        `${videoId}/video_insights`,
        ["blue_reels_play_count", "total_video_views", "post_video_avg_time_watched", "total_video_avg_time_watched", "post_video_retention_graph", "total_video_retention_graph"],
        refused,
      );
      base.views = num(m.blue_reels_play_count) ?? num(m.total_video_views);
      base.avgWatchSeconds = msToSeconds(m.post_video_avg_time_watched) ?? msToSeconds(m.total_video_avg_time_watched);
      base.retention = parseFacebookRetention(m.post_video_retention_graph) ?? parseFacebookRetention(m.total_video_retention_graph);
      base.hookRate = hookFromCurve(base.retention, base.durationSeconds);
    } catch (error) {
      insightError = insightError ?? error;
    }
    return base;
  });
  if (insightError) log("[social-videos] facebook insights failed", logShape(insightError));
  if (refused.size) log("[social-videos] facebook metrics refused", { metrics: [...refused] });
  return {
    network: "facebook",
    ok: true,
    videos,
    hasWatchTime: videos.some((v) => v.avgWatchSeconds !== null),
    hasCurve: videos.some((v) => v.retention !== null),
    note: insightError ? frenchSocialError(insightError, "facebook", "statistiques") : null,
  };
}

// --- Instagram -----------------------------------------------------------------

const IG_FIELDS = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url";

export async function readInstagramVideos(fetchImpl: FetchLike, cfg: SocialConfig, log: Logger): Promise<NetworkRead> {
  if (!cfg.igUserId || !cfg.igToken) return empty("instagram", "Instagram n'est pas configuré sur Vercel (META_GRAPH_TOKEN, META_IG_ACCOUNT_ID).");
  let media: Json[];
  try {
    media = await metaPages(fetchImpl, cfg, cfg.igToken, `${cfg.igUserId}/media`, { fields: IG_FIELDS, limit: "100" }, 8);
  } catch (error) {
    log("[social-videos] instagram media failed", logShape(error));
    return empty("instagram", frenchSocialError(error, "instagram", "publications"));
  }
  const list = media.filter((m) => (m.media_product_type === "REELS" || m.media_type === "VIDEO") && str(m.id) && str(m.timestamp)).slice(0, MAX_META_VIDEOS);
  const refused = new Set<string>();
  let insightError: unknown = null;
  const videos = await mapLimit(list, CONCURRENCY, async (m): Promise<VideoReading> => {
    const base: VideoReading = {
      network: "instagram",
      remoteId: String(m.id),
      permalink: str(m.permalink),
      thumbnail: str(m.thumbnail_url),
      caption: typeof m.caption === "string" ? m.caption : "",
      postedAt: new Date(String(m.timestamp)).toISOString(),
      durationSeconds: null,
      kind: m.media_product_type === "REELS" ? "reel" : "video",
      views: null,
      reach: null,
      likes: num(m.like_count),
      comments: num(m.comments_count),
      shares: null,
      saves: null,
      avgWatchSeconds: null,
      hookRate: null,
      retention: null,
    };
    if (insightError && errorKind(insightError) !== "other") return base;
    try {
      const i = await rawInsights(fetchImpl, cfg, cfg.igToken, `${m.id}/insights`, ["views", "reach", "likes", "comments", "shares", "saved", "ig_reels_avg_watch_time"], refused);
      base.views = num(i.views);
      base.reach = num(i.reach);
      base.likes = num(i.likes) ?? base.likes;
      base.comments = num(i.comments) ?? base.comments;
      base.shares = num(i.shares);
      base.saves = num(i.saved);
      base.avgWatchSeconds = msToSeconds(i.ig_reels_avg_watch_time);
    } catch (error) {
      insightError = insightError ?? error;
    }
    return base;
  });
  if (insightError) log("[social-videos] instagram insights failed", logShape(insightError));
  if (refused.size) log("[social-videos] instagram metrics refused", { metrics: [...refused] });
  return {
    network: "instagram",
    ok: true,
    videos,
    hasWatchTime: videos.some((v) => v.avgWatchSeconds !== null),
    hasCurve: false,
    note: insightError ? frenchSocialError(insightError, "instagram", "statistiques") : null,
  };
}

// --- TikTok --------------------------------------------------------------------

export async function readTikTokVideos(fetchImpl: TikTokFetchLike, access: TikTokAccessLike, log: Logger): Promise<NetworkRead> {
  if (!access.ok) return empty("tiktok", access.notConnected ? "TikTok n'est pas connecté. Le Fondateur le connecte depuis Statistiques." : `TikTok ne peut pas être lu : ${access.error}`);
  const videos: VideoReading[] = [];
  try {
    let cursor: number | null = null;
    for (let page = 0; page < MAX_TIKTOK_VIDEOS / 20; page += 1) {
      const body: Record<string, unknown> = { max_count: 20 };
      if (cursor !== null) body.cursor = cursor;
      const data = await tiktokCall(fetchImpl, access.token, "POST", "video/list/", TIKTOK_VIDEO_FIELDS, body);
      const list = Array.isArray(data.videos) ? (data.videos as Json[]) : [];
      for (const v of list) {
        const id = str(v.id);
        const created = num(v.create_time);
        if (!id || !created) continue;
        videos.push({
          network: "tiktok",
          remoteId: id,
          permalink: str(v.share_url) ?? `https://www.tiktok.com/@roogo.226/video/${id}`,
          thumbnail: str(v.cover_image_url),
          caption: str(v.video_description) ?? str(v.title) ?? "",
          postedAt: new Date(created * 1000).toISOString(),
          durationSeconds: num(v.duration),
          kind: "video",
          views: num(v.view_count),
          reach: null,
          likes: num(v.like_count),
          comments: num(v.comment_count),
          shares: num(v.share_count),
          saves: null,
          avgWatchSeconds: null,
          hookRate: null,
          retention: null,
        });
      }
      const next = num(data.cursor);
      if (data.has_more !== true || next === null || next === cursor || !list.length) break;
      cursor = next;
    }
  } catch (error) {
    log("[social-videos] tiktok list failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
    if (!videos.length) return empty("tiktok", frenchTikTokError(error, "vidéos"));
  }
  const unique = [...new Map(videos.map((v) => [v.remoteId, v])).values()];
  return {
    network: "tiktok",
    ok: true,
    videos: unique,
    hasWatchTime: false,
    hasCurve: false,
    note: "TikTok ne fournit pas la durée vue ni la courbe d'audience sans un accès TikTok Business.",
  };
}

// --- YouTube -------------------------------------------------------------------

const YT_ANALYTICS = "https://youtubeanalytics.googleapis.com/v2/reports";

async function analyticsCall(fetchImpl: FetchLike, token: string, query: Record<string, string>): Promise<Json> {
  const res = await fetchImpl(`${YT_ANALYTICS}?${new URLSearchParams(query).toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  let data: Json = {};
  try {
    data = ((await res.json()) ?? {}) as Json;
  } catch {
    data = {};
  }
  const err = data.error as { message?: unknown; errors?: { reason?: unknown }[] } | undefined;
  if (!res.ok || err) {
    const reason = typeof err?.errors?.[0]?.reason === "string" ? (err.errors[0].reason as string) : null;
    throw new YouTubeApiError(reason, res.status, typeof err?.message === "string" ? err.message : `HTTP ${res.status}`);
  }
  return data;
}

const hasScope = (scope: string, wanted: string) => scope.split(/[,\s]+/).includes(wanted);

export async function readYouTubeVideos(fetchImpl: FetchLike, access: YouTubeAccessLike, log: Logger, now = new Date()): Promise<NetworkRead> {
  if (!access.ok) return empty("youtube", access.notConnected ? "YouTube n'est pas connecté. Le Fondateur le connecte depuis Statistiques." : `YouTube ne peut pas être lu : ${access.error}`);
  const videos: VideoReading[] = [];
  try {
    const channel = await youtubeCall(fetchImpl, access.token, "channels", { part: "contentDetails", mine: "true" });
    const item = Array.isArray(channel.items) ? (channel.items[0] as Json | undefined) : undefined;
    const uploads = str(((item?.contentDetails as Json | undefined)?.relatedPlaylists as Json | undefined)?.uploads);
    if (!uploads) return empty("youtube", "Ce compte Google n'a pas de chaîne YouTube.");
    const ids: string[] = [];
    let pageToken: string | null = null;
    for (let page = 0; page < MAX_YOUTUBE_VIDEOS / 50; page += 1) {
      const q: Record<string, string> = { part: "contentDetails", playlistId: uploads, maxResults: "50" };
      if (pageToken) q.pageToken = pageToken;
      const data = await youtubeCall(fetchImpl, access.token, "playlistItems", q);
      for (const it of Array.isArray(data.items) ? (data.items as Json[]) : []) {
        const id = str((it.contentDetails as Json | undefined)?.videoId);
        if (id) ids.push(id);
      }
      pageToken = str(data.nextPageToken);
      if (!pageToken) break;
    }
    const wanted = [...new Set(ids)];
    for (let i = 0; i < wanted.length; i += 50) {
      const data = await youtubeCall(fetchImpl, access.token, "videos", { part: "snippet,statistics,contentDetails", id: wanted.slice(i, i + 50).join(","), maxResults: "50" });
      for (const v of Array.isArray(data.items) ? (data.items as Json[]) : []) {
        const id = str(v.id);
        const snippet = (v.snippet ?? {}) as Json;
        const stats = (v.statistics ?? {}) as Json;
        const published = str(snippet.publishedAt);
        if (!id || !published) continue;
        const duration = isoDurationSeconds((v.contentDetails as Json | undefined)?.duration);
        const short = duration !== null && duration > 0 && duration <= 180;
        const thumbs = (snippet.thumbnails ?? {}) as Record<string, { url?: unknown } | undefined>;
        videos.push({
          network: "youtube",
          remoteId: id,
          permalink: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
          thumbnail: str(thumbs.medium?.url) ?? str(thumbs.default?.url),
          caption: [str(snippet.title), str(snippet.description)].filter(Boolean).join(". "),
          postedAt: new Date(published).toISOString(),
          durationSeconds: duration,
          kind: short ? "short" : "video",
          views: num(stats.viewCount),
          reach: null,
          likes: num(stats.likeCount),
          comments: num(stats.commentCount),
          shares: null,
          saves: null,
          avgWatchSeconds: null,
          hookRate: null,
          retention: null,
        });
      }
    }
  } catch (error) {
    log("[social-videos] youtube list failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
    if (!videos.length) return empty("youtube", frenchYouTubeError(error, "vidéos"));
  }

  if (!hasScope(access.scope, YOUTUBE_ANALYTICS_SCOPE)) {
    return {
      network: "youtube",
      ok: true,
      videos,
      hasWatchTime: false,
      hasCurve: false,
      needsReconnect: true,
      note: "YouTube ne donne pas encore la durée vue : le Fondateur reconnecte YouTube pour ajouter la permission des statistiques.",
    };
  }

  let analyticsNote: string | null = null;
  try {
    const endDate = now.toISOString().slice(0, 10);
    const report = await analyticsCall(fetchImpl, access.token, {
      ids: "channel==MINE",
      startDate: "2020-01-01",
      endDate,
      metrics: "views,averageViewDuration",
      dimensions: "video",
      sort: "-views",
      maxResults: "200",
    });
    const headers = (Array.isArray(report.columnHeaders) ? report.columnHeaders : []).map((h) => str((h as Json).name));
    const vi = headers.indexOf("video");
    const di = headers.indexOf("averageViewDuration");
    const byId = new Map(videos.map((v) => [v.remoteId, v]));
    for (const row of Array.isArray(report.rows) ? (report.rows as unknown[][]) : []) {
      const v = byId.get(String(row[vi]));
      const d = Number(row[di]);
      if (v && Number.isFinite(d)) v.avgWatchSeconds = Math.round(d * 10) / 10;
    }
    const top = [...videos].sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, YOUTUBE_CURVES);
    await mapLimit(top, CONCURRENCY, async (v) => {
      try {
        const curve = await analyticsCall(fetchImpl, access.token, {
          ids: "channel==MINE",
          startDate: "2020-01-01",
          endDate,
          metrics: "audienceWatchRatio",
          dimensions: "elapsedVideoTimeRatio",
          filters: `video==${v.remoteId}`,
        });
        const points: CurvePoint[] | null = parseYouTubeRetention(curve.columnHeaders, curve.rows);
        v.retention = points;
        v.hookRate = hookFromCurve(points, v.durationSeconds);
      } catch (error) {
        log("[social-videos] youtube curve failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
      }
    });
  } catch (error) {
    log("[social-videos] youtube analytics failed", { message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
    analyticsNote =
      error instanceof YouTubeApiError && (error.reason === "accessNotConfigured" || error.reason === "SERVICE_DISABLED")
        ? disabledApiNote(error.message)
        : "YouTube n'a pas donné la durée vue cette nuit. Les vues restent à jour.";
  }
  return {
    network: "youtube",
    ok: true,
    videos,
    hasWatchTime: videos.some((v) => v.avgWatchSeconds !== null),
    hasCurve: videos.some((v) => v.retention !== null),
    note: analyticsNote,
  };
}

/** Google names the project whose API is off (« ... in project 123456 ... »): show that number. */
export function disabledApiNote(message: string): string {
  const project = /project (\d+)/.exec(message)?.[1];
  return project
    ? `L'API YouTube Analytics n'est pas activée dans le projet Google Cloud n° ${project}, celui de la connexion YouTube.`
    : "L'API YouTube Analytics n'est pas activée dans le projet Google Cloud de la connexion YouTube.";
}
