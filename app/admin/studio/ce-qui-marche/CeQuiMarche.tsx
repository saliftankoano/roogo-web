"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowSquareOutIcon, ArrowsClockwiseIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { CabaneRoogo } from "@/components/admin/argent/CabaneRoogo";
import type { NetworkCount } from "@/lib/argent/followers-server";
import type { NetworkReadState, SocialVideosData } from "@/lib/social/videos-server";
import {
  FORMAT_LABELS,
  NETWORK_LABELS,
  PERIOD_LABELS,
  VIDEO_FORMATS,
  VIDEO_NETWORKS,
  biggestDrop,
  count,
  curvePoints,
  formatStats,
  inPeriod,
  missingLabel,
  percent,
  seconds,
  shortCount,
  topVideos,
  type Period,
  type SortKey,
  type VideoFormat,
  type VideoNetwork,
  type VideoRow,
} from "@/lib/social/videos";
import { cn } from "@/lib/utils";
import { StudioHeader } from "../StudioHeader";

type Tab = "tous" | VideoNetwork;

const NET_COLOR: Record<VideoNetwork, string> = { tiktok: "#111111", facebook: "#1877F2", instagram: "#D62976", youtube: "#E00000" };
const FOLLOWER_METRIC: Record<VideoNetwork, NetworkCount["metric"]> = {
  tiktok: "tiktok_followers",
  facebook: "facebook_followers",
  instagram: "instagram_followers",
  youtube: "youtube_subscribers",
};
const keyOf = (v: Pick<VideoRow, "network" | "remoteId">) => `${v.network}:${v.remoteId}`;

const readDate = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Ouagadougou" }).format(new Date(iso));

export function CeQuiMarche({
  data,
  notInstalled,
  failed,
  isFounder,
  followers,
  youtubeNeedsReconnect,
  now,
}: {
  data: SocialVideosData | null;
  notInstalled: boolean;
  failed: boolean;
  isFounder: boolean;
  followers: NetworkCount[];
  youtubeNeedsReconnect: boolean;
  now: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("tous");
  const [period, setPeriod] = useState<Period>("tout");
  const [sort, setSort] = useState<SortKey>("views");
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);

  const videos = useMemo(() => data?.videos ?? [], [data]);
  const scoped = useMemo(
    () => inPeriod(videos.filter((v) => tab === "tous" || v.network === tab), period, new Date(now)),
    [videos, tab, period, now],
  );
  const formats = useMemo(() => formatStats(scoped), [scoped]);
  const ranked = formats.filter((f) => f.ranked);
  const top = useMemo(() => topVideos(scoped, sort), [scoped, sort]);
  const current = top.find((v) => keyOf(v) === selected) ?? top[0] ?? null;

  const followerOf = (n: VideoNetwork) => followers.find((f) => f.metric === FOLLOWER_METRIC[n])?.value ?? null;
  const followerTotal = followers.reduce((a, f) => a + (f.value ?? 0), 0);
  const reads = data?.reads ?? [];
  const lastRead = reads.map((r) => r.readAt).sort().pop() ?? null;

  async function refresh() {
    setRefreshing(true);
    setRefreshNote(null);
    try {
      const res = await fetch("/api/admin/social/videos/refresh", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setRefreshNote(body.error ?? `Relecture impossible (HTTP ${res.status}).`);
      else router.refresh();
    } catch {
      setRefreshNote("Pas de réponse du serveur. Réessayez dans un instant.");
    } finally {
      setRefreshing(false);
    }
  }

  const actions = isFounder && !notInstalled ? (
    <button
      type="button"
      onClick={refresh}
      disabled={refreshing}
      className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-extrabold text-[#1F1A16] hover:bg-[#FBE9DA] disabled:opacity-60"
    >
      <ArrowsClockwiseIcon size={16} weight="bold" className={cn(refreshing && "animate-spin")} aria-hidden="true" />
      {refreshing ? "Lecture des réseaux…" : "Relire maintenant"}
    </button>
  ) : undefined;

  return (
    <div className="mx-auto w-full max-w-6xl px-1 pb-16 text-[#1F1A16]">
      <StudioHeader actions={actions} />

      <div className="mt-5 flex flex-col gap-1">
        <h2 className="text-[28px] font-extrabold leading-tight tracking-[-0.015em] md:text-[34px]">Ce qui marche sur nos réseaux</h2>
        <p className="text-[15px] text-[#4A4540]">
          {lastRead ? `Chiffres lus le ${readDate(lastRead)}, directement chez chaque réseau.` : "Les formats qui gardent les gens, et nos meilleures vidéos."}
        </p>
      </div>

      {refreshNote && (
        <p role="alert" className="mt-4 rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">
          {refreshNote}
        </p>
      )}

      {notInstalled ? (
        <p role="alert" className="mt-6 rounded-2xl bg-[#FCEFD4] px-4 py-3 text-sm font-semibold text-[#6E4300]">
          Cette page n’est pas encore installée : la migration 120 est à lancer dans Supabase.
        </p>
      ) : failed ? (
        <p role="alert" className="mt-6 rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">
          Les vidéos n’ont pas pu se charger. Rechargez la page dans un instant.
        </p>
      ) : (
        <>
          <div role="tablist" aria-label="Réseau" className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {(["tous", ...VIDEO_NETWORKS] as Tab[]).map((t) => {
              const on = t === tab;
              const n = t === "tous" ? (followerTotal || null) : followerOf(t);
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setTab(t);
                    setSelected(null);
                  }}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-baseline gap-2 rounded-full px-4 py-2.5 transition-colors",
                    on ? "text-white" : "bg-white text-[#1F1A16] hover:bg-[#FBE9DA]",
                  )}
                  style={on ? { background: t === "tous" ? "#1F1A16" : NET_COLOR[t] } : undefined}
                >
                  <span className="text-[15px] font-extrabold">{t === "tous" ? "Tous" : NETWORK_LABELS[t]}</span>
                  {n !== null && <span className="text-[13px] font-bold opacity-75">{count(n)}</span>}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Période">
            {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === period}
                onClick={() => setPeriod(p)}
                className={cn(
                  "min-h-10 rounded-full px-3.5 text-[13px] font-bold transition-colors",
                  p === period ? "bg-[#FBE9DA] text-[#8A4924]" : "text-[#6B625B] hover:text-[#1F1A16]",
                )}
              >
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>

          <Notes reads={reads} tab={tab} isFounder={isFounder} youtubeNeedsReconnect={youtubeNeedsReconnect} />

          {!videos.length ? (
            <section className="mt-6 flex flex-col items-start gap-4 rounded-[26px] bg-white p-6 sm:flex-row sm:items-center">
              <CabaneRoogo state="calme" size={112} />
              <div className="flex flex-col gap-1.5">
                <strong className="text-[22px] font-extrabold">Pas encore de vidéos lues</strong>
                <span className="text-[15px] text-[#4A4540]">
                  La première lecture se fait cette nuit à 01 h 15.{isFounder ? " Vous pouvez aussi lancer « Relire maintenant »." : ""}
                </span>
              </div>
            </section>
          ) : !scoped.length ? (
            <p className="mt-6 rounded-2xl bg-white px-5 py-4 text-[15px] text-[#4A4540]">
              Aucune vidéo {tab === "tous" ? "" : `${NETWORK_LABELS[tab]} `}publiée sur cette période. Choisissez une période plus longue.
            </p>
          ) : (
            <>
              {ranked[0] && (
                <section aria-label="Le format qui marche le mieux" className="mt-6 flex flex-col gap-1 rounded-[26px] bg-[#C96A2E] px-6 py-5 text-white">
                  <span className="text-[13px] font-bold text-white/85">Le format qui marche le mieux · {PERIOD_LABELS[period].toLowerCase()}</span>
                  <strong className="text-[28px] font-extrabold leading-tight">{FORMAT_LABELS[ranked[0].format]}</strong>
                  <span className="text-[15px] text-white/90">
                    {count(ranked[0].avgViews)} vues en moyenne sur {ranked[0].count} vidéos
                    {percent(ranked[0].avgShare) ? `, ${percent(ranked[0].avgShare)} de chaque vidéo regardée` : ""}
                    {ranked[1] ? `, contre ${count(ranked[1].avgViews)} pour « ${FORMAT_LABELS[ranked[1].format]} ».` : "."}
                  </span>
                </section>
              )}

              <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                <FormatsCard formats={formats} rankedCount={ranked.length} tab={tab} />
                {current && <VideoDetail key={keyOf(current)} video={current} />}
              </div>

              <TopTen top={top} sort={sort} setSort={setSort} selectedKey={current ? keyOf(current) : null} onPick={(k) => setSelected(k)} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function Notes({ reads, tab, isFounder, youtubeNeedsReconnect }: { reads: NetworkReadState[]; tab: Tab; isFounder: boolean; youtubeNeedsReconnect: boolean }) {
  const shown = reads.filter((r) => (tab === "tous" || r.network === tab) && r.note && !(r.network === "youtube" && youtubeNeedsReconnect));
  const showYouTube = isFounder && youtubeNeedsReconnect && (tab === "tous" || tab === "youtube");
  if (!shown.length && !showYouTube) return null;
  return (
    <div className="mt-4 flex flex-col gap-2">
      {showYouTube && (
        <section aria-label="Reconnecter YouTube" className="flex flex-col items-start gap-4 rounded-[22px] bg-white p-5 sm:flex-row sm:items-center">
          <CabaneRoogo state="hors-ligne" size={72} />
          <div className="flex flex-1 flex-col gap-1">
            <strong className="text-[18px] font-extrabold">YouTube ne donne pas encore la durée vue</strong>
            <span className="text-[14px] text-[#4A4540]">Reconnectez la chaîne une fois pour ajouter la permission des statistiques. Les vues restent là en attendant.</span>
          </div>
          <a href="/api/admin/social/youtube/connect" className="inline-flex min-h-11 items-center rounded-full bg-[#1F1A16] px-5 text-[15px] font-extrabold text-white hover:bg-black">
            Reconnecter YouTube
          </a>
        </section>
      )}
      {shown.map((r) => (
        <p key={r.network} className="text-[14px] text-[#4A4540]">
          <span className="font-extrabold text-[#1F1A16]">{NETWORK_LABELS[r.network]} :</span> {r.note}
        </p>
      ))}
    </div>
  );
}

function FormatsCard({ formats, rankedCount, tab }: { formats: ReturnType<typeof formatStats>; rankedCount: number; tab: Tab }) {
  const max = Math.max(1, ...formats.filter((f) => f.ranked).map((f) => f.avgViews ?? 0));
  return (
    <section aria-labelledby="formats-titre" className="flex flex-col gap-5 rounded-[26px] bg-white p-6">
      <div className="flex flex-col gap-1">
        <h3 id="formats-titre" className="text-[22px] font-extrabold">Les formats qui marchent</h3>
        <p className="text-[14px] text-[#4A4540]">Vues moyennes par format, et quelle part de chaque vidéo est regardée.</p>
      </div>
      {rankedCount === 0 && (
        <div className="flex items-center gap-4 rounded-2xl bg-[#F7F1EA] p-4">
          <CabaneRoogo state="fumee" size={64} />
          <span className="text-[14px] text-[#4A4540]">
            Il faut au moins 3 vidéos d’un format pour le classer{tab === "tous" ? "" : ` sur ${NETWORK_LABELS[tab]}`}. Le top 10 s’affiche, le classement attend.
          </span>
        </div>
      )}
      <ul className="flex flex-col gap-4">
        {formats.map((f, i) => (
          <li key={f.format} className={cn("flex flex-col gap-1.5", !f.ranked && "opacity-70")}>
            <div className="flex items-baseline gap-2.5">
              <span className="mr-auto text-[16px] font-extrabold">{FORMAT_LABELS[f.format]}</span>
              <span className="text-[16px] font-extrabold">{count(f.avgViews)}</span>
              <span className="text-[13px] text-[#6B625B]">{f.count > 1 ? `${f.count} vidéos` : "1 vidéo"}</span>
            </div>
            {f.ranked && (
              <div aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-[#F4EEE6]">
                <div
                  className="h-full rounded-full transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.max(4, Math.round(((f.avgViews ?? 0) / max) * 100))}%`, background: i === 0 ? "#C96A2E" : "#D9B894" }}
                />
              </div>
            )}
            <span className="text-[13px] text-[#4A4540]">
              {f.avgShare !== null
                ? `Part regardée : ${percent(f.avgShare)} de la vidéo en moyenne${f.shareCount < f.count ? ` (sur ${f.shareCount} vidéo${f.shareCount > 1 ? "s" : ""})` : ""}`
                : "Part regardée : non fournie pour ces vidéos"}
              {!f.ranked && f.format !== "autre" ? " · pas encore classé" : ""}
              {f.format === "autre" ? " · à classer par l’équipe" : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function VideoDetail({ video }: { video: VideoRow }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(video.subject);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const drop = biggestDrop(video.retention);
  // Dashed line: the average viewer leaves here.
  const leaveX = video.watchShare !== null && video.watchShare < 1 ? video.watchShare * 520 : null;
  const line = video.retention ? curvePoints(video.retention, 520, 200, 10) : null;
  const dropPoint = drop && video.retention ? curvePoints([[drop.at, video.retention.find((p) => p[0] === drop.at)?.[1] ?? 0]], 520, 200, 10).split(",") : null;
  const dropSeconds = drop && video.durationSeconds ? Math.round(drop.at * video.durationSeconds) : null;

  async function save(patch: { format?: VideoFormat; subject?: string }) {
    setError(null);
    const res = await fetch("/api/admin/social/videos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ network: video.network, remoteId: video.remoteId, ...patch }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    if (!res?.ok) {
      setError(body?.error ?? "Enregistrement impossible. Réessayez.");
      return;
    }
    setEditing(false);
    startTransition(() => router.refresh());
  }

  return (
    <section aria-labelledby="video-titre" className="flex flex-col gap-5 rounded-[26px] bg-white p-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-[#8A4924]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: NET_COLOR[video.network] }} />
            {NETWORK_LABELS[video.network]}
          </span>
          <span aria-hidden="true">·</span>
          <label className="sr-only" htmlFor="format-video">
            Format de la vidéo
          </label>
          <select
            id="format-video"
            value={video.format}
            disabled={pending}
            onChange={(e) => save({ format: e.target.value as VideoFormat })}
            className="min-h-9 rounded-full bg-[#F4EEE6] px-3 text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#1F1A16]"
          >
            {VIDEO_FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABELS[f]}
              </option>
            ))}
          </select>
          {video.formatSource === "suggestion" && <span className="normal-case tracking-normal text-[#6B625B]">format deviné d’après la légende</span>}
        </div>
        {editing ? (
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              save({ subject });
            }}
          >
            <label htmlFor="sujet-video" className="sr-only">
              De quoi parle la vidéo
            </label>
            <input
              id="sujet-video"
              value={subject}
              maxLength={160}
              onChange={(e) => setSubject(e.target.value)}
              className="min-h-11 flex-1 rounded-xl border border-[#E3D8CC] px-3 text-[16px] font-bold"
              autoFocus
            />
            <div className="flex gap-2">
              <button type="submit" disabled={pending} className="min-h-11 rounded-full bg-[#1F1A16] px-4 text-sm font-extrabold text-white">
                Enregistrer
              </button>
              <button type="button" onClick={() => setEditing(false)} className="min-h-11 rounded-full px-3 text-sm font-bold text-[#6B625B]">
                Annuler
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start gap-2">
            <h3 id="video-titre" className="text-[22px] font-extrabold leading-snug">
              {video.subject || "Vidéo sans légende"}
            </h3>
            <button type="button" onClick={() => setEditing(true)} aria-label="Changer de quoi parle la vidéo" className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[#6B625B] hover:bg-[#F4EEE6] hover:text-[#1F1A16]">
              <PencilSimpleIcon size={18} weight="bold" />
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-[14px] font-semibold text-[#8E2A1E]">
            {error}
          </p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat big value={shortCount(video.views)} label="vues" />
        <Stat big value={percent(video.watchShare)} missing={missingLabel(video.network, "share")} label="de la vidéo regardée" />
        <Stat big value={seconds(video.avgWatchSeconds)} missing={missingLabel(video.network, "watch")} label="regardé en moyenne" />
      </div>

      {line ? (
        <figure className="flex flex-col gap-2">
          <svg role="img" aria-label={`Courbe d’audience : ${percent(video.watchShare) ?? "?"} de la vidéo regardée en moyenne, ${percent(video.retention![video.retention!.length - 1][1])} à la fin`} viewBox="0 0 520 200" preserveAspectRatio="none" className="h-[180px] w-full">
            <polygon points={`0,200 ${line} 520,200`} fill="#C96A2E" fillOpacity="0.16" />
            <polyline points={line} fill="none" stroke="#C96A2E" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {leaveX !== null && <line x1={leaveX} y1="0" x2={leaveX} y2="200" stroke="#1F1A16" strokeOpacity="0.45" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
            {dropPoint && <circle cx={dropPoint[0]} cy={dropPoint[1]} r="6" fill="#1F1A16" />}
          </svg>
          <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[#4A4540]">
            {leaveX !== null && <span>Pointillés : en moyenne, on part ici{seconds(video.avgWatchSeconds) ? ` (${seconds(video.avgWatchSeconds)})` : ""}</span>}
            {drop && <span>Point noir : plus grosse chute{dropSeconds !== null ? ` vers ${dropSeconds} s` : ""} ({Math.round(drop.lost * 100)} points perdus)</span>}
          </figcaption>
        </figure>
      ) : (
        <p className="rounded-2xl bg-[#F7F1EA] px-4 py-3 text-[14px] text-[#4A4540]">
          Courbe d’audience : {video.network === "youtube" || video.network === "facebook" ? "pas encore lue pour cette vidéo." : `${missingLabel(video.network, "curve")}.`} Jamais un zéro à la place d’un chiffre qu’on n’a pas.
        </p>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Stat value={count(video.likes)} label="j’aime" />
        <Stat value={count(video.comments)} label="commentaires" />
        <Stat value={video.network === "youtube" ? null : count(video.shares)} missing="non fourni par YouTube" label="partages" />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#6B625B]">
        <span>Publiée le {new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Ouagadougou" }).format(new Date(video.postedAt))}</span>
        {video.durationSeconds ? <span>Durée {seconds(video.durationSeconds)}</span> : null}
        {video.permalink && (
          <a href={video.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 font-extrabold text-[#8A4924] hover:text-[#5A321A]">
            Voir la publication <ArrowSquareOutIcon size={14} weight="bold" aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  );
}

function Stat({ value, label, missing, big }: { value: string | null; label: string; missing?: string; big?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      {value !== null ? (
        <span className={cn("font-extrabold leading-tight", big ? "text-[30px] sm:text-[34px]" : "text-[20px]")}>{value}</span>
      ) : (
        <span className={cn("font-bold leading-snug text-[#6B625B]", big ? "text-[14px]" : "text-[13px]")}>{missing ?? "–"}</span>
      )}
      <span className="text-[13px] text-[#6B625B]">{label}</span>
    </div>
  );
}

function TopTen({
  top,
  sort,
  setSort,
  selectedKey,
  onPick,
}: {
  top: VideoRow[];
  sort: SortKey;
  setSort: (s: SortKey) => void;
  selectedKey: string | null;
  onPick: (key: string) => void;
}) {
  const cols = "md:grid-cols-[32px_minmax(0,2.6fr)_minmax(0,1.1fr)_0.8fr_0.8fr_0.8fr_0.7fr_0.7fr_0.7fr_112px]";
  return (
    <section aria-labelledby="top-titre" className="mt-5 flex flex-col gap-3 rounded-[26px] bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 id="top-titre" className="mr-auto text-[22px] font-extrabold">
          Top 10 vidéos
        </h3>
        <div className="inline-flex rounded-full bg-[#F4EEE6] p-1" role="group" aria-label="Classer par">
          {(["views", "share"] as SortKey[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === sort}
              onClick={() => setSort(s)}
              className={cn("min-h-9 rounded-full px-3.5 text-[13px] font-extrabold", s === sort ? "bg-white text-[#1F1A16]" : "text-[#6B625B]")}
            >
              {s === "views" ? "Par vues" : "Par part regardée"}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[13px] text-[#6B625B]">Touchez une vidéo pour voir sa courbe.</p>
      <div className={cn("hidden gap-3 px-3 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B] md:grid", cols)}>
        <span>#</span>
        <span>De quoi elle parle</span>
        <span>Format</span>
        <span>Vues</span>
        <span>Regardée</span>
        <span>Vue moy.</span>
        <span>J’aime</span>
        <span>Comm.</span>
        <span>Partages</span>
        <span>Audience</span>
      </div>
      <ol className="flex flex-col gap-1.5">
        {top.map((v, i) => {
          const k = keyOf(v);
          const on = k === selectedKey;
          return (
            <li key={k}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => {
                  onPick(k);
                  if (window.matchMedia("(max-width: 1023px)").matches) document.getElementById("video-titre")?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
                className={cn(
                  "grid w-full grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-2xl px-3 py-3 text-left transition-colors md:min-h-14",
                  cols,
                  on ? "bg-[#FBE9DA]" : "hover:bg-[#F7F1EA] max-md:bg-[#F7F1EA]",
                )}
              >
                <span className="text-[17px] font-extrabold text-[#C96A2E]">{i + 1}</span>
                <span className="flex min-w-0 items-center gap-2.5">
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ background: NET_COLOR[v.network] }} />
                  <span className="line-clamp-2 text-[15px] font-bold leading-snug md:line-clamp-1">{v.subject || "Vidéo sans légende"}</span>
                </span>
                <span className="text-[15px] font-extrabold md:hidden">{shortCount(v.views)}</span>
                <span className="col-start-2 col-end-4 text-[13px] text-[#4A4540] md:hidden">
                  {NETWORK_LABELS[v.network]} · {FORMAT_LABELS[v.format]}
                  {percent(v.watchShare) ? ` · ${percent(v.watchShare)} regardée` : ""}
                </span>
                <span className="hidden md:block">
                  <span className="whitespace-nowrap rounded-full bg-[#F4EEE6] px-2.5 py-1 text-[12px] font-extrabold">{FORMAT_LABELS[v.format]}</span>
                </span>
                <span className="hidden text-[16px] font-extrabold md:block">{count(v.views)}</span>
                <span className={cn("hidden md:block", percent(v.watchShare) ? "text-[15px] font-extrabold" : "text-[12px] text-[#6B625B]")}>
                  {percent(v.watchShare) ?? (v.network === "tiktok" ? "non fourni" : "–")}
                </span>
                <span className={cn("hidden md:block", seconds(v.avgWatchSeconds) ? "text-[15px]" : "text-[12px] text-[#6B625B]")}>
                  {seconds(v.avgWatchSeconds) ?? (v.network === "tiktok" ? "non fourni" : "–")}
                </span>
                <span className="hidden text-[15px] md:block">{count(v.likes)}</span>
                <span className="hidden text-[15px] md:block">{count(v.comments)}</span>
                <span className="hidden text-[15px] md:block">{count(v.shares)}</span>
                <span className="hidden md:block">
                  {v.retention ? (
                    <svg aria-hidden="true" width="112" height="32" viewBox="0 0 112 32">
                      <polyline points={curvePoints(v.retention, 112, 32, 3)} fill="none" stroke="#C96A2E" strokeWidth="2.5" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <span className="text-[12px] text-[#6B625B]">pas de courbe</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
