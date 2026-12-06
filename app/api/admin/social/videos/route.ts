import { NextResponse } from "next/server";
import { readJson, requireViewerCan, serverError } from "../../team-tasks/_shared";
import { VideosNotInstalled, parseVideoPatch, updateSocialVideo } from "@/lib/social/videos-server";

export const dynamic = "force-dynamic";

// PATCH { network, remoteId, format?, subject? }: the team sets a video's
// format or its one-line subject on Studio > Ce qui marche (PRD 5.3, 5.5).
// Anyone with Studio access. The nightly read never overwrites it.
export async function PATCH(req: Request) {
  const viewer = await requireViewerCan("studio.use");
  if (viewer instanceof NextResponse) return viewer;
  const patch = parseVideoPatch(await readJson(req));
  if ("error" in patch) return NextResponse.json({ error: patch.error }, { status: 400 });
  try {
    const result = await updateSocialVideo(patch, viewer.id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof VideosNotInstalled) return NextResponse.json({ error: error.message, notInstalled: true }, { status: 503 });
    return serverError("social-videos PATCH", error);
  }
}
