import { NextResponse } from "next/server";
import { moneySummary } from "@/lib/ventes-3d/server";
import { fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

// GET ?periode=mois|trimestre|annee: the Accueil 3D money card (collected,
// owed on signed contracts, visits delivered and to film, next payment, goal).
// Capability "finances.view" (Fondateur, Directeur).
export async function GET(req: Request) {
  const viewer = await viewerCan("finances.view");
  if (viewer instanceof NextResponse) return viewer;
  const p = new URL(req.url).searchParams.get("periode");
  const period = p === "trimestre" || p === "annee" ? p : "mois";
  try {
    return NextResponse.json({ success: true, summary: await moneySummary(period) });
  } catch (error) {
    return fromError("GET resume", error);
  }
}
