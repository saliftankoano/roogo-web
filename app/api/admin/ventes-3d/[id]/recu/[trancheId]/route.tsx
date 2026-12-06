import React from "react";
import { NextResponse } from "next/server";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getTeamPeople } from "@/lib/team-tasks/server";
import { ReceiptPdf } from "@/lib/ventes-3d/pdf";
import { sharePdf, type SaleRow, type TrancheDbRow } from "@/lib/ventes-3d/server";
import { UUID, fromError, hutLogo, pdfResponse, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET               the receipt PDF of a paid instalment (?telecharger=1 to download).
// GET ?partage=1    stores it privately and returns a signed link (7 days) for WhatsApp.
export async function GET(req: Request, { params }: { params: Promise<{ id: string; trancheId: string }> }) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id, trancheId } = await params;
  if (!UUID.test(id) || !UUID.test(trancheId)) return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });
  try {
    const [saleRes, trRes] = await Promise.all([
      supabaseAdmin.from("ventes_3d").select("*").eq("id", id).maybeSingle(),
      supabaseAdmin.from("ventes_3d_tranches").select("*").eq("sale_id", id).order("position"),
    ]);
    const sale = saleRes.data as SaleRow | null;
    const tranches = (trRes.data ?? []) as TrancheDbRow[];
    const tranche = tranches.find((t) => t.id === trancheId);
    if (!sale || !tranche) return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });
    if (!tranche.paid_on) return NextResponse.json({ error: "Cette tranche n’est pas encore payée." }, { status: 409 });
    const people = await getTeamPeople(viewer);
    const issuedBy = people.find((p) => p.id === tranche.marked_by)?.fullName ?? null;
    const element = (<ReceiptPdf sale={sale} tranche={tranche} tranches={tranches} issuedBy={issuedBy} logo={hutLogo()} />) as React.ReactElement<DocumentProps>;
    const bytes = new Uint8Array(await renderToBuffer(element));
    const name = `Reçu ${tranche.receipt_number} - ${sale.establishment}.pdf`;
    const url = new URL(req.url);
    if (url.searchParams.get("partage") === "1") {
      const link = await sharePdf(id, `recu-${tranche.receipt_number}`, bytes);
      if (!link) return NextResponse.json({ error: "Le lien de partage n’a pas pu être créé." }, { status: 500 });
      return NextResponse.json({ success: true, url: link, phone: sale.phone });
    }
    return pdfResponse(bytes, name, url.searchParams.get("telecharger") !== "1");
  } catch (error) {
    return fromError("GET recu", error);
  }
}
