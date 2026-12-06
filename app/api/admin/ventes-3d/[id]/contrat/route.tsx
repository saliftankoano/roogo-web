import React from "react";
import { NextResponse } from "next/server";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { readJson } from "../../../team-tasks/_shared";
import { frenchDate } from "@/lib/ventes-3d/core";
import { ContractPdf } from "@/lib/ventes-3d/pdf";
import { contractFieldsFrom, createContractVersion, getContractVersion, parseContractFields, sharePdf } from "@/lib/ventes-3d/server";
import { UUID, fromError, hutLogo, pdfResponse, viewerCan } from "@/lib/ventes-3d/route-helpers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// POST { fields }       saves a new contract version (PRD 3.4, 3.6); refused
//                       while a price below the tier waits for the founder (3.8).
// GET ?version=N        the PDF of that version (latest when absent).
//     &telecharger=1    as a download named after the client and the date (3.5).
//     &partage=1        a signed link (7 days) for WhatsApp (3.7).
export async function POST(req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  const body = await readJson(req);
  try {
    const result = await createContractVersion(viewer, id, parseContractFields(body?.fields));
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, ...result.value });
  } catch (error) {
    return fromError("POST contrat", error);
  }
}

export async function GET(req: Request, { params }: Ctx) {
  const viewer = await viewerCan("sales3d.manage");
  if (viewer instanceof NextResponse) return viewer;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
  const url = new URL(req.url);
  const v = Number(url.searchParams.get("version"));
  try {
    const found = await getContractVersion(id, Number.isInteger(v) && v > 0 ? v : null);
    if (!found) return NextResponse.json({ error: "Vente introuvable." }, { status: 404 });
    if (found.version === null) return NextResponse.json({ error: "Aucun contrat créé pour cette vente." }, { status: 404 });
    const element = (
      <ContractPdf sale={found.sale} tranches={found.tranches} fields={found.fields ?? contractFieldsFrom(found.sale)} version={found.version} logo={hutLogo()} />
    ) as React.ReactElement<DocumentProps>;
    const bytes = new Uint8Array(await renderToBuffer(element));
    const date = frenchDate(found.fields.signingDate ?? found.sale.signed_on ?? new Date().toISOString().slice(0, 10));
    const name = `Contrat visite 3D - ${found.sale.establishment} - ${date}.pdf`;
    if (url.searchParams.get("partage") === "1") {
      const link = await sharePdf(id, `contrat-v${found.version}`, bytes);
      if (!link) return NextResponse.json({ error: "Le lien de partage n’a pas pu être créé." }, { status: 500 });
      return NextResponse.json({ success: true, url: link, phone: found.sale.phone });
    }
    return pdfResponse(bytes, name, url.searchParams.get("telecharger") !== "1");
  } catch (error) {
    return fromError("GET contrat", error);
  }
}
