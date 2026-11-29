import { z } from "zod";
import {
  BEDROOM_CHOICES,
  BUDGET_LIMITS,
  BUY_PROPERTY_TYPES,
  CONTACT_TIME_VALUES,
  COURTYARD_LABELS,
  COURTYARD_VALUES,
  DOCUMENT_LABELS,
  DOCUMENT_VALUES,
  FUNDS_READY_VALUES,
  RENT_ADVANCE_VALUES,
  MOVE_IN_LABELS,
  MOVE_IN_VALUES,
  MUST_HAVE_LABELS,
  MUST_HAVE_VALUES,
  RENT_PROPERTY_TYPES,
  SALON_CHOICES,
  SEARCHER_FOR_VALUES,
  SEARCHER_LOCATION_VALUES,
  asksArea,
  asksCourtyard,
  asksRooms,
  formatFcfa,
  mustHavesFor,
  normalizePhone,
  propertyTypeLabel,
  type DemandeListingType,
} from "./demande-options";

// Public « demande spécifique » (roogobf.com/demande): what a visitor sends
// without an account, and how it becomes a row of property_requests with
// status 'new' (« À trier ») for the team. Questions that do not apply to the
// chosen rent/buy branch are dropped here, whatever the client sent.

const place = z.string().trim().min(2, "Quartier trop court.").max(80, "Quartier trop long.");
const phone = (message: string) =>
  z.string({ message }).trim().max(40).transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return normalized;
  });

export const publicDemandeSchema = z
  .object({
    listing_type: z.enum(["louer", "vendre"], { message: "Choisissez louer ou acheter." }),
    property_type: z.string({ message: "Choisissez le type de bien." }),
    bedrooms: z.number().int().min(1).max(Math.max(...BEDROOM_CHOICES)).nullable().default(null),
    salons: z.number().int().min(0).max(Math.max(...SALON_CHOICES)).nullable().default(null),
    min_area: z.number().positive().max(10_000_000).nullable().default(null),
    business_activity: z.string().trim().max(200).default(""),
    city: z.string({ message: "Indiquez la ville." }).trim().min(2, "Indiquez la ville.").max(100),
    neighborhoods: z.array(place).max(10, "10 quartiers au plus.").default([]),
    excluded_zones: z.array(place).max(10, "10 zones au plus.").default([]),
    budget_max: z.number({ message: "Indiquez votre budget." }).int().positive(),
    move_in: z.enum(MOVE_IN_VALUES, { message: "Dites-nous quand." }),
    funds_ready: z.enum(FUNDS_READY_VALUES).nullable().default(null),
    rent_advance: z.enum(RENT_ADVANCE_VALUES).nullable().default(null),
    must_haves: z.array(z.enum(MUST_HAVE_VALUES as [string, ...string[]])).max(15).default([]),
    courtyard: z.enum(COURTYARD_VALUES).nullable().default(null),
    documents_expected: z.array(z.enum(DOCUMENT_VALUES)).max(DOCUMENT_VALUES.length).default([]),
    searcher_for: z.enum(SEARCHER_FOR_VALUES, { message: "Dites-nous pour qui." }),
    searcher_location: z.enum(SEARCHER_LOCATION_VALUES, { message: "Dites-nous où vous vivez." }),
    searcher_country: z.string().trim().max(80).default(""),
    customer_name: z.string({ message: "Indiquez votre nom et prénom." }).trim().min(2, "Indiquez votre nom et prénom.").max(80, "Nom trop long."),
    whatsapp: phone("Numéro WhatsApp invalide. Exemple : 70 12 34 56, ou +33 6 12 34 56 78."),
    call_phone: z
      .string()
      .trim()
      .max(40)
      .default("")
      .transform((value, ctx) => {
        if (!value) return null;
        const normalized = normalizePhone(value);
        if (!normalized) {
          ctx.addIssue({ code: "custom", message: "Numéro pour les appels invalide." });
          return z.NEVER;
        }
        return normalized;
      }),
    contact_time: z.enum(CONTACT_TIME_VALUES, { message: "Dites-nous quand vous joindre." }),
    message: z.string().trim().max(1000, "Message trop long (1000 caractères au plus).").default(""),
  })
  .superRefine((v, ctx) => {
    const types: readonly { value: string }[] =
      v.listing_type === "louer" ? RENT_PROPERTY_TYPES : BUY_PROPERTY_TYPES;
    if (!types.some((t) => t.value === v.property_type)) {
      ctx.addIssue({ code: "custom", path: ["property_type"], message: "Choisissez le type de bien." });
    }
    if (asksRooms(v.property_type)) {
      if (v.bedrooms === null)
        ctx.addIssue({ code: "custom", path: ["bedrooms"], message: "Combien de chambres ?" });
      if (v.salons === null)
        ctx.addIssue({ code: "custom", path: ["salons"], message: "Combien de salons ?" });
    }
    const limits = BUDGET_LIMITS[v.listing_type];
    if (v.budget_max < limits.min || v.budget_max > limits.max) {
      ctx.addIssue({
        code: "custom",
        path: ["budget_max"],
        message:
          v.listing_type === "louer"
            ? `Le loyer doit être entre ${formatFcfa(limits.min)} et ${formatFcfa(limits.max)} par mois.`
            : `Le budget doit être d'au moins ${formatFcfa(limits.min)}.`,
      });
    }
    if (v.listing_type === "louer" && !v.rent_advance) {
      ctx.addIssue({ code: "custom", path: ["rent_advance"], message: "Combien de mois d'avance pouvez-vous payer ?" });
    }
    if (v.listing_type === "vendre") {
      if (!v.funds_ready)
        ctx.addIssue({ code: "custom", path: ["funds_ready"], message: "Votre argent est-il prêt ?" });
      if (!v.documents_expected.length)
        ctx.addIssue({ code: "custom", path: ["documents_expected"], message: "Choisissez au moins un document." });
    }
    if (v.searcher_location === "abroad" && v.searcher_country.length < 2) {
      ctx.addIssue({ code: "custom", path: ["searcher_country"], message: "Dans quel pays vivez-vous ?" });
    }
  });

export type PublicDemandeInput = z.input<typeof publicDemandeSchema>;
export type PublicDemande = z.output<typeof publicDemandeSchema>;

const uniq = <T,>(items: T[]) => [...new Set(items)];
// « Eau courante (ONEA) » -> « eau courante (ONEA) »: only the first letter.
const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase("fr-FR") + text.slice(1);
const roomsText = (bedrooms: number | null, salons: number | null) => {
  if (bedrooms === null) return "";
  const b = `${bedrooms}${bedrooms >= 5 ? "+" : ""} chambre${bedrooms > 1 ? "s" : ""}`;
  const s = salons ? `${salons}${salons >= 3 ? "+" : ""} salon${salons > 1 ? "s" : ""}` : "";
  return [b, s].filter(Boolean).join(", ");
};

/**
 * The property_requests row for a public demande. Only fields that apply to
 * the chosen branch are kept. Title and description are built from public
 * fields only (no name, no number): staff can reuse them when opening the
 * call to owners and agents, and the Studio brief reads them.
 */
export function toPropertyRequestRow(input: PublicDemande) {
  const listingType = input.listing_type as DemandeListingType;
  const type = input.property_type;
  const rooms = asksRooms(type);
  const isChambreSalon = type === "Chambre-salon";
  const bedrooms = rooms ? input.bedrooms : isChambreSalon ? 1 : null;
  const salons = rooms ? input.salons : isChambreSalon ? 1 : null;
  const allowedMustHaves = new Set<string>(mustHavesFor(type).map((m) => m.value));
  const mustHaves = uniq(input.must_haves).filter((m) => allowedMustHaves.has(m));
  const neighborhoods = uniq(input.neighborhoods);
  const excluded = uniq(input.excluded_zones).filter((z) => !neighborhoods.includes(z));
  const courtyard = asksCourtyard(listingType, type) ? (input.courtyard ?? "any") : null;
  const isBuy = listingType === "vendre";
  const documents = isBuy
    ? input.documents_expected.includes("any")
      ? ["any" as const]
      : uniq(input.documents_expected)
    : [];
  const area = asksArea(type) ? input.min_area : null;
  const activity = type === "Commerce" ? input.business_activity : "";
  const where = neighborhoods[0] || input.city;

  const title = [
    isBuy ? "Achat" : "Location",
    propertyTypeLabel(type).toLocaleLowerCase("fr-FR"),
    roomsText(rooms ? bedrooms : null, rooms ? salons : null),
  ]
    .filter(Boolean)
    .join(" ")
    .concat(`, ${where}`)
    .slice(0, 160);

  const lines = [
    `${propertyTypeLabel(type)}${roomsText(bedrooms, salons) ? ` (${roomsText(bedrooms, salons)})` : ""} ${isBuy ? "à acheter" : "à louer"} à ${input.city}.`,
    neighborhoods.length ? `Quartiers souhaités : ${neighborhoods.join(", ")}.` : "Quartier : ouvert.",
    excluded.length ? `À éviter : ${excluded.join(", ")}.` : "",
    `Budget : jusqu'à ${formatFcfa(input.budget_max)}${isBuy ? ", au comptant" : " par mois"}.`,
    `${isBuy ? "Achat" : "Entrée"} : ${lowerFirst(MOVE_IN_LABELS[input.move_in])}.`,
    area ? `Surface : ${area} m² au moins.` : "",
    activity ? `Activité prévue : ${activity}.` : "",
    courtyard && courtyard !== "any" ? `${COURTYARD_LABELS[courtyard]}.` : "",
    mustHaves.length
      ? `Indispensable : ${mustHaves.map((m) => lowerFirst(MUST_HAVE_LABELS[m as keyof typeof MUST_HAVE_LABELS])).join(", ")}.`
      : "",
    documents.length && documents[0] !== "any"
      ? `Documents attendus : ${documents.map((d) => DOCUMENT_LABELS[d]).join(", ")}.`
      : "",
  ].filter(Boolean);

  return {
    source: "site" as const,
    status: "new" as const,
    created_by: null,
    title,
    description: lines.join("\n").slice(0, 4000),
    listing_type: listingType,
    property_type: type,
    city: input.city,
    neighborhood: neighborhoods.join(", ").slice(0, 160),
    neighborhoods,
    excluded_zones: excluded,
    budget_min: null,
    budget_max: input.budget_max,
    min_area: area,
    min_bedrooms: bedrooms,
    min_salons: salons,
    business_activity: activity || null,
    move_in: input.move_in,
    funds_ready: isBuy ? input.funds_ready : null,
    rent_advance: isBuy ? null : input.rent_advance,
    must_haves: mustHaves,
    courtyard,
    documents_expected: documents,
    searcher_for: input.searcher_for,
    searcher_location: input.searcher_location,
    searcher_country: input.searcher_location === "abroad" ? input.searcher_country : null,
    customer_name: input.customer_name,
    customer_contact: input.call_phone ?? input.whatsapp,
    customer_whatsapp: input.whatsapp,
    contact_time: input.contact_time,
    customer_message: input.message || null,
    commission_rate: null,
    commission_terms: null,
    internal_notes: "",
  };
}

/** First validation message, for the form. */
export function firstDemandeIssue(error: z.ZodError) {
  const issue = error.issues[0];
  return { message: issue?.message ?? "Vérifiez le formulaire.", field: issue?.path.join(".") ?? "" };
}
