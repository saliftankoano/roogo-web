import { urbanist } from "@/components/admin/team/font";
import { followersSummary } from "@/lib/argent/followers-server";
import { VideosNotInstalled, loadSocialVideos, type SocialVideosData } from "@/lib/social/videos-server";
import { getYouTubeStatus } from "@/lib/team-goals/youtube-store";
import { getViewer } from "@/lib/team-tasks/server";
import { CeQuiMarche } from "./CeQuiMarche";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ce qui marche sur nos réseaux | Studio" };

// Studio > Ce qui marche (PRD « Ce qui marche sur nos réseaux », approved
// 2026-12-06): which formats get views and keep people, the top 10 videos,
// and each video's share watched, watch time and audience curve where the network
// gives them. Access: studio.use (app/admin/studio/layout.tsx). Numbers come
// from the nightly read (/api/cron/social-videos, migration 120).
export default async function CeQuiMarchePage() {
  const viewer = await getViewer().catch(() => null);
  const isFounder = !!viewer?.isFounder;

  let data: SocialVideosData | null = null;
  let notInstalled = false;
  let failed = false;
  try {
    data = await loadSocialVideos();
  } catch (error) {
    if (error instanceof VideosNotInstalled) notInstalled = true;
    else {
      failed = true;
      const e = error as { code?: string; message?: string };
      console.error("[social-videos] page load failed", { code: e?.code, message: e?.message?.slice(0, 200) });
    }
  }

  const [followers, youtube] = await Promise.all([
    followersSummary().catch(() => null),
    isFounder ? getYouTubeStatus().catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <div className={urbanist.className}>
      <CeQuiMarche
        data={data}
        notInstalled={notInstalled}
        failed={failed}
        isFounder={isFounder}
        followers={followers?.networks ?? []}
        youtubeNeedsReconnect={!!youtube?.connected && !youtube.canAnalytics}
        now={new Date().toISOString()}
      />
    </div>
  );
}
