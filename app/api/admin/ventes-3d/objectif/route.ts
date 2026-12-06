import { NextResponse } from "next/server";
import { readJson } from "../../team-tasks/_shared";
import { setMonthGoal } from "@/lib/ventes-3d/server";
import { fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

// PUT { month: "YYYY-MM-01", target }: the 3D goal of a month in FCFA (PRD 1.5).
// The founder sets goals, as for « Nos objectifs ».
export async function PUT(req: Request) {
  const viewer = await viewerCan("finances.view");
  if (viewer instanceof NextResponse) return viewer;
  if (!viewer.isFounder) return NextResponse.json({ error: "Seul le Fondateur fixe l’objectif 3D du mois." }, { status: 403 });
  const body = await readJson(req);
  const target = typeof body?.target === "number" ? body.target : Number(String(body?.target ?? "").replace(/[\s\u00a0\u202f]/g, ""));
  try {
    const result = await setMonthGoal(viewer, String(body?.month ?? ""), target);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fromError("PUT objectif", error);
  }
}
