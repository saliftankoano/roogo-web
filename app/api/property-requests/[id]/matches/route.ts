import { z } from "zod";
import { corsOptions, errorResponse } from "@/lib/api-helpers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  requestActor,
  requestJson,
  requestFailure,
} from "@/lib/property-request-server";
import {
  extendedMatchingUntil,
  isMissingSchema,
  isRequestMatching,
  matchMessage,
  matchingEndsAt,
  publicListingUrl,
  sendBlockReason,
  whatsappDigits,
  whatsappLink,
  type MatchableRequest,
  type SentMatch,
} from "@/lib/demande-matching";

// Staff only: listings that fit a site request, and the actions on them
// (vault PRD « Alerte gratuite quand un bien correspond à la demande »).
// GET lists the matches with the prefilled WhatsApp link and why a send is
// refused; POST { action: "sent", match_id } records a send after checking
// one message per requester per day and never the same property twice;
// POST { action: "stop" } records STOP; POST { action: "extend" } adds 60 days.

type Context = { params: Promise<{ id: string }> };
export const OPTIONS = corsOptions;

type RequestRow = MatchableRequest & {
  customer_name: string | null;
  customer_whatsapp: string | null;
};

type MatchRow = {
  id: string;
  request_id: string;
  property_id: string;
  created_at: string;
  sent_at: string | null;
  sent_by: string | null;
};

type PropertyRow = {
  id: string;
  slug: string | null;
  title: string | null;
  status: string | null;
  listing_type: string | null;
  property_type: string | null;
  city: string | null;
  quartier: string | null;
  price: number | null;
  bedrooms: number | null;
};

const NOT_READY =
  "Les correspondances ne sont pas encore activées (migration 119 à lancer).";

async function loadRequest(id: string) {
  return supabaseAdmin
    .from("property_requests")
    .select(
      "id, source, status, listing_type, property_type, city, neighborhoods, excluded_zones, min_bedrooms, budget_max, created_at, matching_until, matching_stopped_at, customer_name, customer_whatsapp",
    )
    .eq("id", id)
    .maybeSingle<RequestRow>();
}

/** Every match already sent to the same WhatsApp number, across that person's site requests. */
async function sentToRequester(whatsapp: string | null): Promise<SentMatch[]> {
  const digits = whatsappDigits(whatsapp);
  if (!digits) return [];
  const { data: requests, error } = await supabaseAdmin
    .from("property_requests")
    .select("id, customer_whatsapp")
    .eq("source", "site")
    .not("customer_whatsapp", "is", null);
  if (error) throw error;
  const ids = (requests ?? [])
    .filter((row) => whatsappDigits(row.customer_whatsapp) === digits)
    .map((row) => row.id as string);
  if (!ids.length) return [];
  const { data, error: sentError } = await supabaseAdmin
    .from("property_request_matches")
    .select("property_id, sent_at")
    .in("request_id", ids)
    .not("sent_at", "is", null);
  if (sentError) throw sentError;
  return (data ?? []) as SentMatch[];
}

async function listMatches(request: RequestRow) {
  const { data: matches, error } = await supabaseAdmin
    .from("property_request_matches")
    .select("id, request_id, property_id, created_at, sent_at, sent_by")
    .eq("request_id", request.id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = (matches ?? []) as MatchRow[];
  const propertyIds = rows.map((row) => row.property_id);
  const { data: properties, error: propertyError } = propertyIds.length
    ? await supabaseAdmin
        .from("properties")
        .select(
          "id, slug, title, status, listing_type, property_type, city, quartier, price, bedrooms",
        )
        .in("id", propertyIds)
    : { data: [], error: null };
  if (propertyError) throw propertyError;
  const sent = await sentToRequester(request.customer_whatsapp);
  const now = new Date();
  return rows.map((row) => {
    const property = (properties as PropertyRow[] | null)?.find(
      (p) => p.id === row.property_id,
    );
    const url = property ? publicListingUrl(property) : null;
    const message =
      property && url
        ? matchMessage({
            customerName: request.customer_name,
            propertyType: property.property_type,
            quartier: property.quartier,
            listingType: property.listing_type,
            url,
          })
        : null;
    return {
      ...row,
      property: property ?? null,
      public_url: url,
      whatsapp_url: message
        ? whatsappLink(request.customer_whatsapp, message)
        : null,
      blocked_reason: sendBlockReason({
        stoppedAt: request.matching_stopped_at,
        whatsapp: request.customer_whatsapp,
        propertyOnline: property?.status === "en_ligne",
        matchSentAt: row.sent_at,
        propertyId: row.property_id,
        sentToRequester: sent,
        now,
      }),
    };
  });
}

function matchingState(request: RequestRow) {
  return {
    matching_active: isRequestMatching(request),
    matching_ends_at: matchingEndsAt(request).toISOString(),
    matching_stopped_at: request.matching_stopped_at ?? null,
  };
}

export async function GET(req: Request, context: Context) {
  try {
    const { user, error: authError } = await requestActor(req, true);
    if (!user) return authError;
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success)
      return errorResponse("Appel introuvable.", 404, req);
    const { data: request, error } = await loadRequest(id);
    if (error) {
      if (isMissingSchema(error))
        return requestJson(req, { ready: false, matches: [] });
      throw error;
    }
    if (!request) return errorResponse("Appel introuvable.", 404, req);
    try {
      const matches = await listMatches(request);
      return requestJson(req, {
        ready: true,
        ...matchingState(request),
        matches,
      });
    } catch (listError) {
      if (isMissingSchema(listError))
        return requestJson(req, { ready: false, matches: [] });
      throw listError;
    }
  } catch (error) {
    return requestFailure(req, error);
  }
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sent"), match_id: z.uuid() }),
  z.object({ action: z.literal("stop") }),
  z.object({ action: z.literal("extend") }),
]);

export async function POST(req: Request, context: Context) {
  try {
    const { user, error: authError } = await requestActor(req, true);
    if (!user) return authError;
    const { id } = await context.params;
    if (!z.uuid().safeParse(id).success)
      return errorResponse("Appel introuvable.", 404, req);
    const parsed = actionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return errorResponse("Action inconnue.", 400, req);
    const { data: request, error } = await loadRequest(id);
    if (error) {
      if (isMissingSchema(error)) return errorResponse(NOT_READY, 409, req);
      throw error;
    }
    if (!request) return errorResponse("Appel introuvable.", 404, req);
    if (request.source !== "site")
      return errorResponse(
        "Les correspondances concernent seulement les demandes du site.",
        400,
        req,
      );

    const body = parsed.data;
    if (body.action === "stop" || body.action === "extend") {
      if (body.action === "extend" && request.matching_stopped_at)
        return errorResponse(
          "La personne a répondu STOP. La recherche ne peut pas être prolongée.",
          409,
          req,
        );
      const changes =
        body.action === "stop"
          ? { matching_stopped_at: new Date().toISOString() }
          : { matching_until: extendedMatchingUntil(request).toISOString() };
      const { data: updated, error: updateError } = await supabaseAdmin
        .from("property_requests")
        .update(changes)
        .eq("id", id)
        .select(
          "id, source, status, listing_type, property_type, city, neighborhoods, excluded_zones, min_bedrooms, budget_max, created_at, matching_until, matching_stopped_at, customer_name, customer_whatsapp",
        )
        .maybeSingle<RequestRow>();
      if (updateError) {
        if (isMissingSchema(updateError))
          return errorResponse(NOT_READY, 409, req);
        throw updateError;
      }
      if (!updated) return errorResponse("Appel introuvable.", 404, req);
      return requestJson(req, {
        ready: true,
        ...matchingState(updated),
        matches: await listMatches(updated),
      });
    }

    // action "sent": check the rules here, never only in the page.
    const { data: match, error: matchError } = await supabaseAdmin
      .from("property_request_matches")
      .select("id, request_id, property_id, created_at, sent_at, sent_by")
      .eq("id", body.match_id)
      .eq("request_id", id)
      .maybeSingle<MatchRow>();
    if (matchError) {
      if (isMissingSchema(matchError)) return errorResponse(NOT_READY, 409, req);
      throw matchError;
    }
    if (!match) return errorResponse("Correspondance introuvable.", 404, req);
    const { data: property, error: propertyError } = await supabaseAdmin
      .from("properties")
      .select(
        "id, slug, title, status, listing_type, property_type, city, quartier, price, bedrooms",
      )
      .eq("id", match.property_id)
      .maybeSingle<PropertyRow>();
    if (propertyError) throw propertyError;
    const blocked = sendBlockReason({
      stoppedAt: request.matching_stopped_at,
      whatsapp: request.customer_whatsapp,
      propertyOnline: property?.status === "en_ligne",
      matchSentAt: match.sent_at,
      propertyId: match.property_id,
      sentToRequester: await sentToRequester(request.customer_whatsapp),
    });
    if (blocked || !property) {
      return errorResponse(
        blocked || "Cette annonce n'est plus en ligne.",
        409,
        req,
      );
    }
    const url = publicListingUrl(property);
    const whatsappUrl = whatsappLink(
      request.customer_whatsapp,
      matchMessage({
        customerName: request.customer_name,
        propertyType: property.property_type,
        quartier: property.quartier,
        listingType: property.listing_type,
        url,
      }),
    );
    if (!whatsappUrl)
      return errorResponse(
        "Pas de numéro WhatsApp valide sur cette demande.",
        409,
        req,
      );
    // Conditional update: a second tap from another screen cannot send twice.
    const { data: marked, error: markError } = await supabaseAdmin
      .from("property_request_matches")
      .update({ sent_at: new Date().toISOString(), sent_by: user.id })
      .eq("id", match.id)
      .is("sent_at", null)
      .select("id")
      .maybeSingle();
    if (markError) throw markError;
    if (!marked)
      return errorResponse(
        "Ce bien a déjà été envoyé à cette personne.",
        409,
        req,
      );
    return requestJson(req, {
      whatsapp_url: whatsappUrl,
      ready: true,
      ...matchingState(request),
      matches: await listMatches(request),
    });
  } catch (error) {
    return requestFailure(req, error);
  }
}
