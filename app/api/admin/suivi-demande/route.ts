import { NextResponse } from "next/server";
import { requireClerkStaffCapability } from "@/lib/staff-access-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { bandFor, requestScore } from "@/lib/demande-score";
import { addDays, dayKey, weekStart, type DemandRow, type SupplyRow } from "@/lib/demand-insights";

// « Suivi de la demande »: every request of the last 26 weeks without names or
// numbers, plus the listings online. Capability demand.view (Fondateur,
// Directeur, or a person given the access). The score band is worked out here
// so the contact fields it reads never leave the server.

export const dynamic = "force-dynamic";

const WEEKS = 26;

const COLUMNS =
  "id, created_at, source, status, listing_type, property_type, city, neighborhood, neighborhoods, budget_max, move_in, searcher_location, searcher_country, seriousness_score, seriousness_parts, seriousness_reason, seriousness_rules_version, funds_ready, rent_advance, excluded_zones, must_haves, customer_message, customer_whatsapp, customer_contact, contact_time";

type Raw = Record<string, unknown> & { id: string; created_at: string; source: string | null };

export async function GET() {
  const access = await requireClerkStaffCapability("demand.view");
  if (access.error) return access.error;
  try {
    const today = dayKey(new Date().toISOString());
    const since = `${addDays(weekStart(today), -7 * (WEEKS - 1))}T00:00:00Z`;

    const [requestsRes, supplyRes] = await Promise.all([
      supabaseAdmin
        .from("property_requests")
        .select(COLUMNS)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(5000),
      supabaseAdmin
        .from("properties")
        .select("listing_type, property_type, city, quartier")
        .eq("status", "en_ligne")
        .eq("is_test", false)
        .limit(5000),
    ]);
    if (requestsRes.error) throw requestsRes.error;
    if (supplyRes.error) throw supplyRes.error;

    const requests: DemandRow[] = ((requestsRes.data ?? []) as unknown as Raw[]).map((r) => {
      let band: DemandRow["band"] = "none";
      if (r.source === "site") {
        const stored = typeof r.seriousness_score === "number" ? r.seriousness_score : null;
        const score = stored ?? requestScore(r as never)?.score ?? null;
        band = score === null ? "none" : bandFor(score);
      }
      return {
        id: r.id,
        created_at: r.created_at,
        source: r.source,
        status: (r.status as string) ?? null,
        listing_type: String(r.listing_type ?? ""),
        property_type: String(r.property_type ?? ""),
        city: (r.city as string) ?? null,
        neighborhoods: (r.neighborhoods as string[] | null) ?? null,
        neighborhood: (r.neighborhood as string | null) ?? null,
        budget_max: typeof r.budget_max === "number" ? r.budget_max : Number(r.budget_max) || null,
        move_in: (r.move_in as string) ?? null,
        searcher_location: (r.searcher_location as string) ?? null,
        searcher_country: (r.searcher_country as string) ?? null,
        band,
      };
    });

    return NextResponse.json({
      today,
      requests,
      supply: (supplyRes.data ?? []) as SupplyRow[],
    });
  } catch (error) {
    console.error("suivi-demande GET failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Impossible de charger le suivi de la demande." }, { status: 500 });
  }
}
