import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  isMissingSchema,
  matchingRequests,
  type MatchableProperty,
  type MatchableRequest,
} from "@/lib/demande-matching";

// Server side of the free alert (rules in lib/demande-matching.ts). Runs when
// a listing goes online, next to notifyRentersOfNewMatchingProperty. Never
// throws to the caller's flow on a missing migration: before 119 runs it
// returns { recorded: 0, skipped: true }.

export const MATCH_PROPERTY_COLUMNS =
  "id, slug, status, is_test, listing_type, property_type, city, quartier, price, bedrooms, frequence, period";

const REQUEST_MATCH_COLUMNS =
  "id, source, status, listing_type, property_type, city, neighborhoods, excluded_zones, min_bedrooms, budget_max, created_at, matching_until, matching_stopped_at";

export async function recordSiteRequestMatches(propertyId: string) {
  const { data: property, error: propertyError } = await supabaseAdmin
    .from("properties")
    .select(MATCH_PROPERTY_COLUMNS)
    .eq("id", propertyId)
    .maybeSingle<MatchableProperty>();
  if (propertyError) throw propertyError;
  if (!property || property.status !== "en_ligne" || property.is_test)
    return { recorded: 0, skipped: false };

  const { data: requests, error: requestsError } = await supabaseAdmin
    .from("property_requests")
    .select(REQUEST_MATCH_COLUMNS)
    .eq("source", "site")
    .neq("status", "closed")
    .eq("listing_type", property.listing_type ?? "")
    .is("matching_stopped_at", null);
  if (requestsError) {
    if (isMissingSchema(requestsError)) return { recorded: 0, skipped: true };
    throw requestsError;
  }

  const fits = matchingRequests((requests ?? []) as MatchableRequest[], property);
  if (!fits.length) return { recorded: 0, skipped: false };

  const { data: inserted, error: insertError } = await supabaseAdmin
    .from("property_request_matches")
    .upsert(
      fits.map((request) => ({ request_id: request.id, property_id: property.id })),
      { onConflict: "request_id,property_id", ignoreDuplicates: true },
    )
    .select("id");
  if (insertError) {
    if (isMissingSchema(insertError)) return { recorded: 0, skipped: true };
    throw insertError;
  }
  return { recorded: inserted?.length ?? 0, skipped: false };
}

/** Hook for the routes: logs a short error (no PII) and never throws. */
export async function recordSiteRequestMatchesSafely(propertyId: string) {
  try {
    return await recordSiteRequestMatches(propertyId);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error("Site request matching failed", {
      propertyId,
      code: typeof code === "string" ? code : undefined,
      name: error instanceof Error ? error.name : typeof error,
    });
    return { recorded: 0, skipped: true };
  }
}
