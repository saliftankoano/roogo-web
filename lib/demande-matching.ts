// Free alert when a property fits a request sent from roogobf.com/demande
// (vault PRD « Alerte gratuite quand un bien correspond à la demande »,
// approved by Salif 2026-11-29, version 1: requirements 2.1, 2.2, 2.4, 2.5,
// 2.6). Exact matches only, no near matches. There is no WhatsApp API: staff
// send each message with a prefilled wa.me link.
//
// No dependencies and no "@/" imports: node tests import this file directly,
// the server code (lib/demande-matching-server.ts) and the staff page reuse it.

/** A request keeps matching this many days after it was sent, unless extended. */
export const MATCHING_WINDOW_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MatchableRequest = {
  id: string;
  source?: string | null;
  status: string;
  listing_type: string;
  property_type: string;
  city: string;
  neighborhoods?: string[] | null;
  excluded_zones?: string[] | null;
  min_bedrooms?: number | null;
  budget_max: number | string | null;
  created_at: string;
  matching_until?: string | null;
  matching_stopped_at?: string | null;
};

export type MatchableProperty = {
  id: string;
  status: string | null;
  is_test?: boolean | null;
  listing_type: string | null;
  property_type: string | null;
  city: string | null;
  quartier: string | null;
  price: number | string | null;
  bedrooms: number | string | null;
  frequence?: string | null;
  period?: string | null;
};

/** Same reading of text as lib/matching-property-notifications.ts. */
export function normalizeText(value: unknown) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Same reading of numbers as lib/matching-property-notifications.ts. */
export function readNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/\s/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Words only: « Patte d'Oie » and « patte d oie » read the same. */
function placeWords(value: unknown) {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Request property types (lib/property-requests.ts) to listing types
 * (lib/constants.ts PROPERTY_TYPE_IDS). « Autre » never matches.
 */
export const REQUEST_TYPE_TO_LISTING_TYPES: Record<string, readonly string[]> = {
  Maison: ["maison"],
  Villa: ["villa"],
  Appartement: ["appartement"],
  "Chambre-salon": ["celibatorium"],
  Studio: ["celibatorium"],
  Terrain: ["terrain"],
  Commerce: ["commercial"],
  Bureau: ["commercial"],
};

/**
 * properties.city stores the picker id ("ouaga"), requests store the label
 * ("Ouagadougou"). Copy of CITY_OPTIONS in lib/validations.ts (a test keeps
 * the two in step).
 */
export const CITY_IDS_BY_LABEL: Record<string, string> = {
  Ouagadougou: "ouaga",
  "Bobo-Dioulasso": "bobo",
  Banfora: "banfora",
  "Pô": "po",
  "Cinkassé": "cinkasse",
  Kaya: "kaya",
  Koudougou: "koudougou",
  Manga: "manga",
  Ouahigouya: "ouahigouya",
  Tenkodogo: "tenkodogo",
  Yako: "yako",
  "Dédougou": "dedougou",
  "Koupéla": "koupela",
  Zorgho: "zorgho",
};

/** One key per city, whether given as the id or the label. */
export function cityKey(value: unknown) {
  const text = placeWords(value);
  if (!text) return "";
  for (const [label, id] of Object.entries(CITY_IDS_BY_LABEL)) {
    if (text === placeWords(label) || text === id) return id;
  }
  return text;
}

/** A quartier fits when it is the same, or the listing's quartier contains it as whole words. */
export function quartierFits(propertyQuartier: unknown, wanted: unknown) {
  const place = placeWords(propertyQuartier);
  const want = placeWords(wanted);
  if (!place || !want) return false;
  return place === want || ` ${place} `.includes(` ${want} `);
}

function isDailyRental(property: MatchableProperty) {
  const frequence = normalizeText(property.frequence);
  const period = normalizeText(property.period);
  return (
    frequence === "journalier" ||
    ["day", "daily", "jour", "jours", "nuit", "nuits"].includes(period)
  );
}

/** Last moment the request keeps matching: matching_until, or sent + 60 days. */
export function matchingEndsAt(request: Pick<MatchableRequest, "created_at" | "matching_until">) {
  if (request.matching_until) return new Date(request.matching_until);
  return new Date(new Date(request.created_at).getTime() + MATCHING_WINDOW_DAYS * DAY_MS);
}

/** New end date for « Prolonger de 60 jours »: 60 days after today or after the current end, whichever is later. */
export function extendedMatchingUntil(
  request: Pick<MatchableRequest, "created_at" | "matching_until">,
  now = new Date(),
) {
  const from = Math.max(matchingEndsAt(request).getTime(), now.getTime());
  return new Date(from + MATCHING_WINDOW_DAYS * DAY_MS);
}

/** Whether a request still takes part in matching (2.5, 2.6). */
export function isRequestMatching(request: MatchableRequest, now = new Date()) {
  if (request.source !== "site") return false;
  if (request.status === "closed") return false;
  if (request.matching_stopped_at) return false;
  return now.getTime() < matchingEndsAt(request).getTime();
}

/** Why a property does not fit a request, or null when it fits (2.1). */
export function mismatchReason(
  request: MatchableRequest,
  property: MatchableProperty,
): string | null {
  if (property.status !== "en_ligne" || property.is_test) return "not_online";
  if (request.listing_type !== property.listing_type) return "listing_type";
  if (property.listing_type === "louer" && isDailyRental(property)) return "daily_rental";
  if (!cityKey(request.city) || cityKey(request.city) !== cityKey(property.city)) return "city";

  const wanted = (request.neighborhoods ?? []).filter((q) => placeWords(q));
  if (wanted.length && !wanted.some((q) => quartierFits(property.quartier, q))) return "quartier";
  if ((request.excluded_zones ?? []).some((q) => quartierFits(property.quartier, q))) return "excluded_zone";

  const types = REQUEST_TYPE_TO_LISTING_TYPES[request.property_type] ?? [];
  if (!types.includes(normalizeText(property.property_type))) return "property_type";

  const minBedrooms = readNumber(request.min_bedrooms);
  if (minBedrooms !== null && minBedrooms > 0) {
    const bedrooms = readNumber(property.bedrooms);
    if (bedrooms === null || bedrooms < minBedrooms) return "bedrooms";
  }

  const budget = readNumber(request.budget_max);
  const price = readNumber(property.price);
  if (budget === null || price === null || price <= 0 || price > budget) return "budget";
  return null;
}

/** Requests that are still matching and that the property fits. */
export function matchingRequests<T extends MatchableRequest>(
  requests: T[],
  property: MatchableProperty,
  now = new Date(),
) {
  return requests.filter(
    (request) => isRequestMatching(request, now) && mismatchReason(request, property) === null,
  );
}

/** WhatsApp digits for wa.me: 8 local digits get the Burkina prefix 226. */
export function whatsappDigits(value: unknown) {
  if (typeof value !== "string") return "";
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `226${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

/** Start of the day in Ouagadougou (UTC, no daylight saving). */
export function startOfBurkinaDay(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export const STOP_LINE = "Répondez STOP pour ne plus recevoir de messages.";

export type SentMatch = { property_id: string; sent_at: string | null };

/**
 * Why staff cannot send this match now, as a French sentence, or null (2.4,
 * 2.5). `sentToRequester` holds every match already sent to the same WhatsApp
 * number, across all of that person's requests.
 */
export function sendBlockReason(input: {
  stoppedAt: string | null | undefined;
  whatsapp: string | null | undefined;
  propertyOnline: boolean;
  matchSentAt: string | null | undefined;
  propertyId: string;
  sentToRequester: SentMatch[];
  now?: Date;
}): string | null {
  if (input.matchSentAt) return "Ce bien a déjà été envoyé à cette personne.";
  if (input.stoppedAt) return "La personne a répondu STOP. Aucun message ne lui est plus envoyé.";
  if (!whatsappDigits(input.whatsapp)) return "Pas de numéro WhatsApp valide sur cette demande.";
  if (!input.propertyOnline) return "Cette annonce n'est plus en ligne.";
  const sent = input.sentToRequester.filter((row) => row.sent_at);
  if (sent.some((row) => row.property_id === input.propertyId))
    return "Ce bien a déjà été envoyé à cette personne.";
  const dayStart = startOfBurkinaDay(input.now).getTime();
  if (sent.some((row) => new Date(row.sent_at as string).getTime() >= dayStart))
    return "Un message a déjà été envoyé à cette personne aujourd'hui. Réessayez demain.";
  return null;
}

const TYPE_LABELS: Record<string, string> = {
  maison: "une maison",
  villa: "une villa",
  appartement: "un appartement",
  celibatorium: "un célibatorium",
  terrain: "une parcelle",
  commercial: "un local commercial",
};

/**
 * Prefilled WhatsApp message in simple French. Only the public link, the
 * type and the quartier: never the owner's phone or the exact location.
 */
export function matchMessage(input: {
  customerName?: string | null;
  propertyType: string | null;
  quartier?: string | null;
  listingType: string | null;
  url: string;
}) {
  const firstName = (input.customerName ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Bonjour ${firstName},` : "Bonjour,";
  const type = TYPE_LABELS[normalizeText(input.propertyType)] ?? "un bien";
  const action = input.listingType === "vendre" ? "à vendre" : "à louer";
  const place = (input.quartier ?? "").trim();
  return [
    `${greeting} c'est Roogo.`,
    `Un bien qui correspond à votre demande est maintenant sur Roogo : ${type} ${action}${place ? ` à ${place}` : ""}.`,
    `Voici l'annonce : ${input.url}`,
    "",
    STOP_LINE,
  ].join("\n");
}

export function whatsappLink(whatsapp: string | null | undefined, message: string) {
  const digits = whatsappDigits(whatsapp);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
}

/** Public listing page on roogobf.com. */
export function publicListingUrl(property: { id: string; slug?: string | null }) {
  return `https://www.roogobf.com/proprietes/${property.slug || property.id}`;
}

/**
 * The matches table or the new columns are missing (migration 119 not run
 * yet): Postgres 42P01/42703, PostgREST PGRST205/PGRST204.
 */
export function isMissingSchema(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "42P01" || code === "42703" || code === "PGRST205" || code === "PGRST204";
}
