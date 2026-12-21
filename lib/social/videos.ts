// « Ce qui marche sur nos réseaux » (PRD approved 2026-12-06): formats,
// subjects, share watched, audience curves and rankings of our videos.
//
// No runtime imports, so node:test loads this file directly
// (lib/social/videos.test.mjs). The network readers are in
// lib/social/video-readers.ts, storage in lib/social/videos-server.ts.
//
// Words used on the page:
//   - format: the kind of video we made (Sketch humour, Visite POV...), not
//     the network's media type (reel, short). It comes from the Studio
//     (studio_publications.cadence_step), from the team, or is suggested from
//     the caption.
//   - part regardée: average watch time divided by the video's length
//     (Facebook, Instagram Reels, YouTube with Analytics). It replaced the
//     « accroche à 3 s » on 2026-12-07: Facebook counts a view only after 3 s
//     and draws its curve from those viewers, and YouTube counts every loop of
//     a Short, so both curves read 90 to 100 % at 3 s for every video. The
//     hook is still stored (hook_rate) but not shown.
//   - durée moyenne vue: average watch time in seconds (Facebook, Instagram
//     Reels, YouTube with Analytics). TikTok's Display API gives none.
// A number a network does not give stays null and reads « non fourni par
// <réseau> », never 0.

export type VideoNetwork = "tiktok" | "facebook" | "instagram" | "youtube";
export const VIDEO_NETWORKS: VideoNetwork[] = ["tiktok", "facebook", "instagram", "youtube"];

export const NETWORK_LABELS: Record<VideoNetwork, string> = {
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
  youtube: "YouTube",
};

export const VIDEO_FORMATS = ["sketch", "visite_pov", "appel_proprietaires", "educatif", "vsl", "visite_3d", "carrousel", "autre"] as const;
export type VideoFormat = (typeof VIDEO_FORMATS)[number];

export const FORMAT_LABELS: Record<VideoFormat, string> = {
  sketch: "Sketch humour",
  visite_pov: "Visite POV",
  appel_proprietaires: "Appel propriétaires",
  educatif: "Éducatif",
  vsl: "VSL",
  visite_3d: "Visite 3D",
  carrousel: "Carrousel",
  autre: "Autre",
};

export type FormatSource = "studio" | "equipe" | "suggestion";

/** [time ratio 0..1, share still watching 0..1], sorted by time. */
export type CurvePoint = [number, number];

/** One video as the readers give it, before storage. */
export type VideoReading = {
  network: VideoNetwork;
  remoteId: string;
  permalink: string | null;
  thumbnail: string | null;
  caption: string;
  postedAt: string;
  durationSeconds: number | null;
  /** The network's own media kind, used to suggest a format (« carrousel »). */
  kind: "video" | "reel" | "short" | "carrousel";
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  avgWatchSeconds: number | null;
  hookRate: number | null;
  retention: CurvePoint[] | null;
};

/** One video as the page shows it (social_videos row). */
export type VideoRow = {
  network: VideoNetwork;
  remoteId: string;
  permalink: string | null;
  thumbnail: string | null;
  caption: string;
  postedAt: string;
  durationSeconds: number | null;
  format: VideoFormat;
  formatSource: FormatSource;
  subject: string;
  subjectSource: "legende" | "equipe";
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  avgWatchSeconds: number | null;
  hookRate: number | null;
  /** avgWatchSeconds ÷ durationSeconds, at most 1 (see watchShare). */
  watchShare: number | null;
  retention: CurvePoint[] | null;
  metricsAt: string | null;
};

/** What each network can give at best. Shown when a value is missing. */
export const NETWORK_GIVES: Record<VideoNetwork, { watch: boolean; share: boolean; curve: boolean }> = {
  tiktok: { watch: false, share: false, curve: false },
  facebook: { watch: true, share: true, curve: true },
  instagram: { watch: true, share: true, curve: false },
  youtube: { watch: true, share: true, curve: true },
};

/** Share of the video watched on average: average watch time ÷ length, at most 1 (a Short watched twice reads 100 %). */
export function watchShare(avgWatchSeconds: number | null, durationSeconds: number | null): number | null {
  if (avgWatchSeconds === null || !durationSeconds || durationSeconds <= 0 || !Number.isFinite(avgWatchSeconds)) return null;
  return Math.round(Math.min(1, Math.max(0, avgWatchSeconds / durationSeconds)) * 10000) / 10000;
}

// --- Format and subject --------------------------------------------------------

/** Studio « Planifier une visite » steps (studio_publications.cadence_step). */
export function formatFromCadence(step: string | null | undefined, mediaType?: string | null): VideoFormat | null {
  switch (step) {
    case "presentation":
    case "walkthrough":
      return "visite_pov";
    case "carousel":
      return "carrousel";
    case "ambiance_3d":
    case "tour_3d_link":
      return "visite_3d";
    default:
      return mediaType === "carousel" ? "carrousel" : null;
  }
}

function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ");
}

/**
 * A format suggested from the caption, for posts made outside the Studio.
 * Only clear words count; anything unclear stays « autre » for the team to
 * tag (PRD question 3: suggested automatically, confirmed by the team).
 */
export function suggestFormat(caption: string, kind: VideoReading["kind"] = "video"): VideoFormat {
  if (kind === "carrousel") return "carrousel";
  const t = plain(caption);
  if (/\b(visite|tour) ?3d\b|\b360\b|\bkuula\b/.test(t)) return "visite_3d";
  if (/\b(appel aux? proprietaires?|on cherche|nous cherchons|un client cherche|vous avez (une|un) (maison|villa|boutique|terrain|local|magasin|appartement|studio)|proprietaires?,)/.test(t)) {
    return "appel_proprietaires";
  }
  if (/\b(sketch|humour|drole|mdr|lol|quand ton|quand tu|le vieux|tonton|la tantie|pov ?:)/.test(t)) return "sketch";
  if (/\b(astuce|conseil|saviez[- ]vous|le saviez|comment (louer|acheter|vendre|eviter|trouver|reconnaitre)|a savoir|arnaque|pourquoi|explique)/.test(t)) {
    return "educatif";
  }
  if (/\b(a louer|a vendre|loyer|chambres?|salon|villa|duplex|terrain|parcelle|studio meuble|ven-\d+|loc-\d+|fcfa)\b/.test(t)) return "visite_pov";
  return "autre";
}

/** One readable line about what the video talks about: the caption's first sentence, without hashtags, links or phone numbers. */
/** The post's own id inside its link (reel, video or Short), or null. */
export function permalinkId(url: string | null | undefined): string | null {
  const match = /\/(?:reels?|videos?|shorts|p)\/([A-Za-z0-9_-]+)/.exec(url ?? "");
  return match ? match[1] : null;
}

export function subjectOf(caption: string, max = 90): string {
  const flat = caption
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\broogobf\.com\b/gi, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\+?\d[\d .]{7,}\d/g, " ")
    // No emoji in product copy: captions often open with one.
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200d\uFE0F]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const first = (flat.split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  const line = first.length >= 12 ? first : flat;
  if (line.length <= max) return line;
  return `${line.slice(0, max - 1).replace(/\s+\S*$/, "").trimEnd()}…`;
}

// --- Curves --------------------------------------------------------------------

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Sorted, de-duplicated, clamped points; null if fewer than 3 usable points. */
export function normalizeCurve(points: CurvePoint[] | null | undefined): CurvePoint[] | null {
  if (!Array.isArray(points)) return null;
  const clean = points
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([t, v]) => [clamp01(t), clamp01(v)] as CurvePoint)
    .sort((a, b) => a[0] - b[0]);
  const unique: CurvePoint[] = [];
  for (const p of clean) {
    if (unique.length && unique[unique.length - 1][0] === p[0]) continue;
    unique.push([Math.round(p[0] * 10000) / 10000, Math.round(p[1] * 10000) / 10000]);
  }
  return unique.length >= 3 ? unique : null;
}

/** Share still watching at time ratio `t`, linear between points. */
export function curveAt(curve: CurvePoint[], t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i += 1) {
    const [t1, v1] = curve[i];
    if (t <= t1) {
      const [t0, v0] = curve[i - 1];
      return t1 === t0 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return curve[curve.length - 1][1];
}

export const HOOK_SECONDS = 3;

/** Share still watching at 3 s, or null without a curve or for a video of 3 s or less. */
export function hookFromCurve(curve: CurvePoint[] | null, durationSeconds: number | null): number | null {
  if (!curve || !durationSeconds || durationSeconds <= HOOK_SECONDS) return null;
  return Math.round(curveAt(curve, HOOK_SECONDS / durationSeconds) * 10000) / 10000;
}

/** The steepest fall between two points: where it ends and how many points (0..1) were lost. */
export function biggestDrop(curve: CurvePoint[] | null): { at: number; lost: number } | null {
  if (!curve) return null;
  let best: { at: number; lost: number } | null = null;
  for (let i = 1; i < curve.length; i += 1) {
    const lost = curve[i - 1][1] - curve[i][1];
    if (lost > 0 && (!best || lost > best.lost)) best = { at: curve[i][0], lost: Math.round(lost * 10000) / 10000 };
  }
  return best;
}

/**
 * Facebook total_video_retention_graph: { "0": 1, "1": 0.93, ... "40": 0.2 },
 * 41 points spread over the video's length. Some answers are in percent.
 */
export function parseFacebookRetention(raw: unknown): CurvePoint[] | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>)
    .map(([k, v]) => [Number(k), typeof v === "string" ? Number(v) : v] as [number, unknown])
    .filter((e): e is [number, number] => Number.isFinite(e[0]) && typeof e[1] === "number" && Number.isFinite(e[1]));
  if (entries.length < 3) return null;
  const last = Math.max(...entries.map((e) => e[0]));
  if (last <= 0) return null;
  const percent = Math.max(...entries.map((e) => e[1])) > 1.5;
  return normalizeCurve(entries.map(([k, v]) => [k / last, percent ? v / 100 : v]));
}

/**
 * YouTube Analytics audienceWatchRatio by elapsedVideoTimeRatio: rows of
 * [ratio, watchRatio]. watchRatio can pass 1 on Shorts (people watch again);
 * it is read as « everyone is still there ».
 */
export function parseYouTubeRetention(headers: unknown, rows: unknown): CurvePoint[] | null {
  if (!Array.isArray(headers) || !Array.isArray(rows)) return null;
  const names = headers.map((h) => (h && typeof h === "object" ? (h as { name?: unknown }).name : null));
  const ti = names.indexOf("elapsedVideoTimeRatio");
  const vi = names.indexOf("audienceWatchRatio");
  if (ti < 0 || vi < 0) return null;
  return normalizeCurve(
    rows
      .filter((r): r is unknown[] => Array.isArray(r))
      .map((r) => [Number(r[ti]), Number(r[vi])] as CurvePoint),
  );
}

// --- Rankings ------------------------------------------------------------------

export type Period = "30j" | "90j" | "tout";
export const PERIOD_LABELS: Record<Period, string> = { "30j": "30 derniers jours", "90j": "90 derniers jours", tout: "Depuis le début" };

/** Videos posted within the period (by their post date). */
export function inPeriod<T extends { postedAt: string }>(videos: T[], period: Period, now: Date): T[] {
  if (period === "tout") return videos;
  const days = period === "30j" ? 30 : 90;
  const from = now.getTime() - days * 86_400_000;
  return videos.filter((v) => Date.parse(v.postedAt) >= from);
}

export type SortKey = "views" | "share";

/** Top `n` by views (default) or by share watched; videos without the number go last, then by views. */
export function topVideos<T extends Pick<VideoRow, "views" | "watchShare" | "postedAt">>(videos: T[], sort: SortKey = "views", n = 10): T[] {
  const key = (v: T) => (sort === "share" ? v.watchShare : v.views);
  return [...videos]
    .sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka === null && kb === null) return (b.views ?? -1) - (a.views ?? -1) || b.postedAt.localeCompare(a.postedAt);
      if (ka === null) return 1;
      if (kb === null) return -1;
      return kb - ka || (b.views ?? -1) - (a.views ?? -1);
    })
    .slice(0, n);
}

/** A format is ranked only from this many videos (PRD design: « au moins 3 vidéos »). */
export const MIN_VIDEOS_PER_FORMAT = 3;

export type FormatStat = {
  format: VideoFormat;
  count: number;
  /** Average views of the videos that have a view count. */
  avgViews: number | null;
  /** Average share watched of the videos that have one, null if none. */
  avgShare: number | null;
  shareCount: number;
  avgWatchSeconds: number | null;
  ranked: boolean;
};

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Formats best first by average views; « autre » and formats with too few videos come after the ranked ones. */
export function formatStats(videos: Pick<VideoRow, "format" | "views" | "watchShare" | "avgWatchSeconds">[]): FormatStat[] {
  const groups = new Map<VideoFormat, typeof videos>();
  for (const v of videos) groups.set(v.format, [...(groups.get(v.format) ?? []), v]);
  const stats = [...groups.entries()].map(([format, list]): FormatStat => {
    const shares = list.map((v) => v.watchShare).filter((h): h is number => h !== null);
    const views = list.map((v) => v.views).filter((x): x is number => x !== null);
    const watch = list.map((v) => v.avgWatchSeconds).filter((x): x is number => x !== null);
    return {
      format,
      count: list.length,
      avgViews: views.length ? Math.round(avg(views)!) : null,
      avgShare: shares.length ? Math.round(avg(shares)! * 10000) / 10000 : null,
      shareCount: shares.length,
      avgWatchSeconds: watch.length ? Math.round(avg(watch)! * 10) / 10 : null,
      ranked: format !== "autre" && list.length >= MIN_VIDEOS_PER_FORMAT && views.length > 0,
    };
  });
  return stats.sort((a, b) => Number(b.ranked) - Number(a.ranked) || (b.avgViews ?? -1) - (a.avgViews ?? -1));
}

/** The best ranked format, for the sentence on the Accueil social card. */
export function bestFormat(videos: Pick<VideoRow, "format" | "views" | "watchShare" | "avgWatchSeconds">[]): FormatStat | null {
  const first = formatStats(videos)[0];
  return first && first.ranked ? first : null;
}

// --- Display -------------------------------------------------------------------

/** « 12 800 », « – » for null. */
export function count(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** « 48,2 k » for large numbers, otherwise the full count. */
export function shortCount(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  if (n < 10_000) return count(n);
  return `${(Math.round(n / 100) / 10).toString().replace(".", ",")} k`;
}

export function percent(rate: number | null | undefined): string | null {
  return rate === null || rate === undefined || !Number.isFinite(rate) ? null : `${Math.round(rate * 100)} %`;
}

export function seconds(s: number | null | undefined): string | null {
  if (s === null || s === undefined || !Number.isFinite(s)) return null;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s - m * 60);
  return `${m} min${r ? ` ${r} s` : ""}`;
}

/** « non fourni par TikTok » when the network never gives this number, « pas encore lu » otherwise. */
export function missingLabel(network: VideoNetwork, what: "watch" | "share" | "curve"): string {
  return NETWORK_GIVES[network][what] ? "pas encore lu" : `non fourni par ${NETWORK_LABELS[network]}`;
}

/** SVG polyline points for a curve in a w×h box (top = 100 %). */
export function curvePoints(curve: CurvePoint[], w: number, h: number, pad = 2): string {
  return curve.map(([t, v]) => `${Math.round(t * w * 10) / 10},${Math.round((pad + (1 - v) * (h - pad * 2)) * 10) / 10}`).join(" ");
}
