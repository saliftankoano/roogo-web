import { NextResponse } from "next/server";
import { readJson } from "../../../team-tasks/_shared";
import { signedReadUrl, signedUploadFor } from "@/lib/ventes-3d/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { UUID, fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// The signed contract (photo or scan, PRD 2.7), in the private bucket ventes-3d.
// POST { ext }  a signed upload URL; the browser PUTs the file, then PATCHes
//               the sale with { action: "contrat_signe", path }.
// GET           a signed read link (1 hour).
export async function POST(req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  const body = await readJson(req);
  const ext = typeof body?.ext === "string" ? body.ext.toLowerCase().replace(/^\./, "") : "";
  try {
    const result = await signedUploadFor(id, ext);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    return fromError("POST document", error);
  }
}

export async function GET(_req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  try {
    const { data } = await supabaseAdmin.from("ventes_3d").select("signed_contract_path").eq("id", id).maybeSingle();
    if (!data?.signed_contract_path) return NextResponse.json({ error: "Aucun contrat signé." }, { status: 404 });
    const url = await signedReadUrl(data.signed_contract_path);
    if (!url) return NextResponse.json({ error: "Le lien n’a pas pu être créé." }, { status: 500 });
    return NextResponse.json({ success: true, url });
  } catch (error) {
    return fromError("GET document", error);
  }
}
