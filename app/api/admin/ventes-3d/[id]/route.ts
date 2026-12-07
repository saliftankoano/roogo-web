import { NextResponse } from "next/server";
import { readJson } from "../../team-tasks/_shared";
import { STATUSES, type SaleStatus } from "@/lib/ventes-3d/core";
import { getSale, updateSale, type SalePatch } from "@/lib/ventes-3d/server";
import { UUID, fromError, viewerCan } from "@/lib/ventes-3d/route-helpers";
import { staffLevelCan } from "@/lib/staff-access";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /^https?:\/\/\S+$/i;

export async function GET(_req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  try {
    const result = await getSale(viewer, id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    return fromError("GET one", error);
  }
}

function parsePatch(b: Record<string, unknown> | null): SalePatch | { error: string } {
  if (!b) return { error: "Requête invalide." };
  const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string).trim() : "");
  switch (b.action) {
    case "status":
      if (!STATUSES.includes(b.status as SaleStatus)) return { error: "Statut inconnu." };
      return { action: "status", status: b.status as SaleStatus, reason: s("reason") || null };
    case "captation":
      return DAY.test(s("on")) ? { action: "captation", on: s("on") } : { error: "Date de captation invalide." };
    case "premiere_version":
    case "lien_final":
      if (!URL_RE.test(s("url"))) return { error: "Collez le lien complet, qui commence par https://" };
      if (!DAY.test(s("sentOn"))) return { error: "Date d’envoi invalide." };
      return { action: b.action, url: s("url").slice(0, 500), sentOn: s("sentOn") };
    case "prix":
      return b.decision === "accepte" || b.decision === "refuse" ? { action: "prix", decision: b.decision } : { error: "Décision inconnue." };
    case "vendeur":
      return UUID.test(s("sellerId")) ? { action: "vendeur", sellerId: s("sellerId") } : { error: "Vendeur inconnu." };
    case "contrat_signe":
      return s("path") ? { action: "contrat_signe", path: s("path") } : { error: "Fichier manquant." };
    case "champs": {
      const f = (b.fields ?? {}) as Record<string, unknown>;
      const keys = ["rep_name", "rep_role", "spaces_included", "spaces_excluded", "cancellation_fees", "payment_method", "phone", "email"] as const;
      const fields: Record<string, string | null> = {};
      for (const k of keys) if (k in f) fields[k] = typeof f[k] === "string" && (f[k] as string).trim() ? (f[k] as string).trim().slice(0, 600) : null;
      return { action: "champs", fields };
    }
    default:
      return { error: "Action inconnue." };
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  const patch = parsePatch(await readJson(req));
  if ("error" in patch) return NextResponse.json({ error: patch.error }, { status: 400 });
  if (patch.action === "prix" && !staffLevelCan(viewer.isFounder ? "founder" : "director", "sales3d.approvePrice")) {
    return NextResponse.json({ error: "Seul le Fondateur décide d’un prix sous la grille." }, { status: 403 });
  }
  try {
    const result = await updateSale(viewer, id, patch);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fromError("PATCH", error);
  }
}
