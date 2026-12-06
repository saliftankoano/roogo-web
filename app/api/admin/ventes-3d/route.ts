import { NextResponse } from "next/server";
import { readJson } from "../team-tasks/_shared";
import { parseNewSale } from "@/lib/ventes-3d/core";
import { createSale, listSales } from "@/lib/ventes-3d/server";
import { fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

// Ventes 3D (migration 119). Capability "sales3d.manage" (Fondateur, Directeur).
// GET   the sales, newest first, with what was collected and what is owed.
// POST  a new sale with its payment plan.
export async function GET() {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  try {
    return NextResponse.json({ success: true, sales: await listSales(viewer) });
  } catch (error) {
    return fromError("GET list", error);
  }
}

export async function POST(req: Request) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const parsed = parseNewSale(await readJson(req));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const result = await createSale(viewer, parsed.value);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    return fromError("POST", error);
  }
}
