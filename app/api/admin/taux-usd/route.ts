import { NextResponse } from "next/server";
import { readJson, requireViewer } from "../team-tasks/_shared";
import { parseRate } from "@/lib/ventes-3d/core";
import { rateHistory, setRate } from "@/lib/ventes-3d/server";
import { fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

// The USD reading rate (PRD « Montants en FCFA ou en USD », migration 119).
// GET   the rate in force and its history (any staff member: they read amounts).
// POST  { rate }: a new rate, founder only ("money.setRate"), 100 to 2 000.
export async function GET() {
  const viewer = await requireViewer();
  if (viewer instanceof NextResponse) return viewer;
  try {
    return NextResponse.json({ success: true, ...(await rateHistory(viewer)) });
  } catch (error) {
    return fromError("GET taux", error);
  }
}

export async function POST(req: Request) {
  const viewer = await viewerCan("money.setRate");
  if (viewer instanceof NextResponse) return viewer;
  const body = await readJson(req);
  const rate = parseRate(body?.rate);
  if (rate === null) return NextResponse.json({ error: "Entrez un nombre entier entre 100 et 2 000." }, { status: 400 });
  try {
    const result = await setRate(viewer, rate);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, rate });
  } catch (error) {
    return fromError("POST taux", error);
  }
}
