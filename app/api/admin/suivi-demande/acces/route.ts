import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { z } from "zod";
import {
  requireClerkStaffCapability,
  staffGrantsFromMetadata,
  staffLevelFromMetadata,
} from "@/lib/staff-access-server";
import { STAFF_LEVEL_SHORT_LABELS, canGrantCapability, staffLevelCan } from "@/lib/staff-access";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Who sees « Suivi de la demande »: the Fondateur and a Directeur turn the
// access (capability "demand.view") on or off for one person at a time. Stored
// as Clerk publicMetadata.staffGrants, read by the admin layout and by
// requireClerkStaffCapability.

export const dynamic = "force-dynamic";

const CAPABILITY = "demand.view" as const;

async function actor() {
  const access = await requireClerkStaffCapability(CAPABILITY);
  if (access.error) return { error: access.error };
  if (access.level !== "founder" && access.level !== "director") {
    return { error: NextResponse.json({ error: "Réservé au Fondateur et au Directeur." }, { status: 403 }) };
  }
  return { clerkUserId: access.clerkUserId, level: access.level };
}

export async function GET() {
  const me = await actor();
  if (me.error) return me.error;
  try {
    const { data, error } = await supabaseAdmin
      .from("users")
      .select("clerk_id, full_name, email")
      .eq("user_type", "staff")
      .not("clerk_id", "is", null);
    if (error) throw error;
    const rows = (data ?? []) as { clerk_id: string; full_name: string | null; email: string | null }[];
    const client = await clerkClient();
    const clerkUsers = rows.length
      ? (await client.users.getUserList({ userId: rows.map((r) => r.clerk_id), limit: 200 })).data
      : [];
    const people = clerkUsers
      .map((u) => {
        const level = staffLevelFromMetadata(u.publicMetadata);
        if (!level || level === "founder") return null;
        const row = rows.find((r) => r.clerk_id === u.id);
        const byLevel = staffLevelCan(level, CAPABILITY);
        return {
          id: u.id,
          name: row?.full_name || [u.firstName, u.lastName].filter(Boolean).join(" ") || "Sans nom",
          level: level === "legacy" ? "Sans niveau" : STAFF_LEVEL_SHORT_LABELS[level],
          byLevel,
          granted: byLevel || staffGrantsFromMetadata(u.publicMetadata).includes(CAPABILITY),
          canChange: canGrantCapability({
            actorLevel: me.level,
            actorUserId: me.clerkUserId,
            targetUserId: u.id,
            targetLevel: level,
            capability: CAPABILITY,
          }),
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(b!.byLevel) - Number(a!.byLevel) || a!.name.localeCompare(b!.name, "fr"));
    return NextResponse.json({ people });
  } catch (error) {
    console.error("suivi-demande acces GET failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Impossible de charger les accès." }, { status: 500 });
  }
}

const body = z.object({ userId: z.string().min(1).max(64), enabled: z.boolean() });

export async function POST(req: Request) {
  const me = await actor();
  if (me.error) return me.error;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Demande invalide." }, { status: 400 });
  try {
    const client = await clerkClient();
    const target = await client.users.getUser(parsed.data.userId);
    const level = staffLevelFromMetadata(target.publicMetadata);
    if (
      !canGrantCapability({
        actorLevel: me.level,
        actorUserId: me.clerkUserId,
        targetUserId: target.id,
        targetLevel: level,
        capability: CAPABILITY,
      })
    ) {
      return NextResponse.json({ error: "Vous ne pouvez pas changer l’accès de cette personne." }, { status: 403 });
    }
    const current = staffGrantsFromMetadata(target.publicMetadata).filter((c) => c !== CAPABILITY);
    const next = parsed.data.enabled ? [...current, CAPABILITY] : current;
    await client.users.updateUserMetadata(target.id, {
      publicMetadata: { staffGrants: next },
      privateMetadata: {
        staffGrantsChanged: { capability: CAPABILITY, enabled: parsed.data.enabled, by: me.clerkUserId, at: new Date().toISOString() },
      },
    });
    return NextResponse.json({ ok: true, granted: parsed.data.enabled });
  } catch (error) {
    console.error("suivi-demande acces POST failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Impossible d’enregistrer le changement." }, { status: 500 });
  }
}
