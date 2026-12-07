import { NextResponse } from "next/server";
import { readJson } from "../../../../team-tasks/_shared";
import { parsePayment } from "@/lib/ventes-3d/core";
import { markPaid } from "@/lib/ventes-3d/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { UUID, fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

// POST { paidOn, amount, method, payerReference? }: marks one instalment paid
// and numbers its receipt (PRD 2.5).
export async function POST(req: Request, { params }: { params: Promise<{ id: string; trancheId: string }> }) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id, trancheId } = await params;
  if (!UUID.test(id) || !UUID.test(trancheId)) return NextResponse.json({ error: "Tranche introuvable." }, { status: 404 });
  try {
    const row = await supabaseAdmin.from("ventes_3d_tranches").select("amount_fcfa").eq("id", trancheId).eq("sale_id", id).maybeSingle();
    if (!row.data) return NextResponse.json({ error: "Tranche introuvable." }, { status: 404 });
    const parsed = parsePayment(await readJson(req), Number(row.data.amount_fcfa));
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const result = await markPaid(viewer, id, trancheId, parsed.value);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    return fromError("POST tranche", error);
  }
}
