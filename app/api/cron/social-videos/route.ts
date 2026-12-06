import { NextResponse } from "next/server";
import { VideosNotInstalled, collectSocialVideos } from "@/lib/social/videos-server";

// Vercel cron, every night at 01:15 UTC (vercel.json): reads every video we
// posted on TikTok, Facebook, Instagram and YouTube and stores today's
// numbers (migration 120), for Studio > Ce qui marche. Read only on the
// networks. Before migration 120 it answers 503 and writes nothing.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const summary = await collectSocialVideos();
    if (!summary.ok) console.error("[social-videos] cron could not read any network", summary);
    return NextResponse.json({ success: summary.ok, ...summary });
  } catch (error) {
    if (error instanceof VideosNotInstalled) return NextResponse.json({ error: error.message }, { status: 503 });
    const e = error as { code?: string; message?: string };
    console.error("[social-videos] cron failed", { code: e?.code, message: e?.message?.slice(0, 200) });
    return NextResponse.json({ error: "Lecture des vidéos impossible." }, { status: 500 });
  }
}
