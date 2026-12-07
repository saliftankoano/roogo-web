import { NextResponse } from "next/server";
import { requireViewerCan, serverError } from "../../../team-tasks/_shared";
import { VideosNotInstalled, collectSocialVideos, lastReadAt } from "@/lib/social/videos-server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const COOL_DOWN_MS = 10 * 60 * 1000;

// POST: the Fondateur reads every network now instead of waiting for the
// night (first fill after migration 120, or after reconnecting YouTube).
// At most once every 10 minutes, to spare Meta's and YouTube's quotas.
export async function POST() {
  const viewer = await requireViewerCan("studio.use");
  if (viewer instanceof NextResponse) return viewer;
  if (!viewer.isFounder) return NextResponse.json({ error: "Réservé au Fondateur." }, { status: 403 });
  try {
    const last = await lastReadAt();
    if (last && Date.now() - Date.parse(last) < COOL_DOWN_MS) {
      return NextResponse.json({ error: "Les réseaux ont été relus il y a moins de 10 minutes." }, { status: 429 });
    }
    const summary = await collectSocialVideos();
    return NextResponse.json({ success: summary.ok, ...summary });
  } catch (error) {
    if (error instanceof VideosNotInstalled) return NextResponse.json({ error: error.message, notInstalled: true }, { status: 503 });
    return serverError("social-videos refresh", error);
  }
}
