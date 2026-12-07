// Shared bits of the Ventes 3D routes: the level check, the error mapping
// and the Roogo hut used as the PDF logo.

import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { requireViewerCan, serverError } from "@/app/api/admin/team-tasks/_shared";
import type { StaffCapability } from "@/lib/staff-access";
import type { Viewer } from "@/lib/team-tasks/server";
import { NotInstalled } from "./server";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function viewerCan(capability: StaffCapability): Promise<Viewer | NextResponse> {
  return requireViewerCan(capability);
}

export function fromError(context: string, error: unknown) {
  if (error instanceof NotInstalled) return NextResponse.json({ error: error.message, notInstalled: true }, { status: 503 });
  return serverError(`ventes-3d ${context}`, error);
}

let logo: string | null = null;
export function hutLogo(): string {
  if (!logo) {
    const bytes = fs.readFileSync(path.join(process.cwd(), "public", "images", "cabane", "cabane-roogo-360.png"));
    logo = `data:image/png;base64,${bytes.toString("base64")}`;
  }
  return logo;
}

export function pdfResponse(bytes: Uint8Array, fileName: string, inline: boolean) {
  const safe = fileName.replace(/["\\]/g, "");
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safe.normalize("NFD").replace(/[\u0300-\u036f]/g, "")}"; filename*=UTF-8''${encodeURIComponent(safe)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
