// Options of the public « demande spécifique » form (roogobf.com/demande) and
// their French labels. No dependencies: the form loads this on the phone, the
// API validates against it, and the staff view prints the labels.
// Sales are cash only (Salif, 2026-10-16): no option here asks about or
// mentions financing.

export type DemandeListingType = "louer" | "vendre";

export type DemandeOption<T extends string = string> = {
  value: T;
  label: string;
};

/** Values are the stored `property_requests.property_type`. */
export const RENT_PROPERTY_TYPES = [
  { value: "Maison", label: "Maison" },
  { value: "Chambre-salon", label: "Chambre-salon" },
  { value: "Studio", label: "Studio" },
  { value: "Appartement", label: "Appartement" },
  { value: "Commerce", label: "Local commercial" },
  { value: "Bureau", label: "Bureau" },
] as const satisfies readonly DemandeOption[];

export const BUY_PROPERTY_TYPES = [
  { value: "Maison", label: "Maison" },
  { value: "Villa", label: "Villa" },
  { value: "Terrain", label: "Parcelle" },
] as const satisfies readonly DemandeOption[];

export function propertyTypeOptions(listingType: DemandeListingType) {
  return listingType === "louer" ? RENT_PROPERTY_TYPES : BUY_PROPERTY_TYPES;
}

/** Label shown to people and staff (« Terrain » is a « Parcelle »). */
export function propertyTypeLabel(value: string): string {
  if (value === "Terrain") return "Parcelle";
  if (value === "Commerce") return "Local commercial";
  return value;
}

/** Types where we ask bedrooms and salons. */
export function asksRooms(propertyType: string) {
  return ["Maison", "Villa", "Appartement"].includes(propertyType);
}

/** Types where a surface is useful (optional). */
export function asksArea(propertyType: string) {
  return ["Terrain", "Commerce", "Bureau"].includes(propertyType);
}

/** Rent of a place to live in, where a shared courtyard is common. */
export function asksCourtyard(listingType: DemandeListingType, propertyType: string) {
  return listingType === "louer" && ["Maison", "Chambre-salon", "Studio"].includes(propertyType);
}

export const BEDROOM_CHOICES = [1, 2, 3, 4, 5] as const; // 5 = 5 ou plus
export const SALON_CHOICES = [1, 2, 3] as const; // 3 = 3 ou plus

export const CITIES = [
  "Ouagadougou",
  "Bobo-Dioulasso",
  "Koudougou",
  "Ouahigouya",
] as const;

/** Quick picks for Ouagadougou; anyone can type another quartier. */
export const OUAGA_QUARTIERS = [
  "Ouaga 2000",
  "Patte d'Oie",
  "Tampouy",
  "Karpala",
  "Balkuy",
  "Zogona",
  "Dassasgho",
  "Pissy",
  "Gounghin",
  "Tanghin",
  "Somgandé",
  "Cissin",
  "Wemtenga",
  "Saaba",
  "Zagtouli",
  "Nagrin",
] as const;

export const MOVE_IN_VALUES = ["now", "this_month", "one_to_three_months", "later"] as const;
export type MoveIn = (typeof MOVE_IN_VALUES)[number];
export const MOVE_IN_LABELS: Record<MoveIn, string> = {
  now: "Tout de suite",
  this_month: "Ce mois-ci",
  one_to_three_months: "Dans 1 à 3 mois",
  later: "Plus tard, je regarde",
};

export const FUNDS_READY_VALUES = ["now", "within_three_months", "later"] as const;
export type FundsReady = (typeof FUNDS_READY_VALUES)[number];
export const FUNDS_READY_LABELS: Record<FundsReady, string> = {
  now: "Oui, il est prêt",
  within_three_months: "Dans moins de 3 mois",
  later: "Plus tard",
};

/** Rentals only: months of rent the person can pay up front (avance). */
export const RENT_ADVANCE_VALUES = ["one", "two", "three_plus"] as const;
export type RentAdvance = (typeof RENT_ADVANCE_VALUES)[number];
export const RENT_ADVANCE_LABELS: Record<RentAdvance, string> = {
  one: "1 mois",
  two: "2 mois",
  three_plus: "3 mois ou plus",
};

export const COURTYARD_VALUES = ["unique", "commune", "any"] as const;
export type Courtyard = (typeof COURTYARD_VALUES)[number];
export const COURTYARD_LABELS: Record<Courtyard, string> = {
  unique: "Cour unique",
  commune: "Cour commune",
  any: "Peu importe",
};

export const DOCUMENT_VALUES = ["puh", "titre_foncier", "attestation", "any"] as const;
export type DocumentExpected = (typeof DOCUMENT_VALUES)[number];
export const DOCUMENT_LABELS: Record<DocumentExpected, string> = {
  puh: "PUH (Permis urbain d'habiter)",
  titre_foncier: "Titre foncier",
  attestation: "Attestation d'attribution",
  any: "Je ne sais pas encore",
};

type MustHaveContext = "home" | "commerce" | "land";

export function mustHaveContext(propertyType: string): MustHaveContext {
  if (propertyType === "Terrain") return "land";
  if (propertyType === "Commerce" || propertyType === "Bureau") return "commerce";
  return "home";
}

export const MUST_HAVES = [
  { value: "goudron", label: "Route goudronnée", for: ["home", "commerce", "land"] },
  { value: "eau", label: "Eau courante (ONEA)", for: ["home", "commerce", "land"] },
  { value: "electricite", label: "Électricité (SONABEL)", for: ["home", "commerce", "land"] },
  { value: "compteur", label: "Compteur à part", for: ["home", "commerce"] },
  { value: "parking", label: "Parking pour voiture", for: ["home", "commerce"] },
  { value: "douche_interne", label: "Douche à l'intérieur", for: ["home"] },
  { value: "cloture", label: "Cour clôturée", for: ["home", "land"] },
  { value: "toilettes", label: "Toilettes", for: ["commerce"] },
] as const satisfies readonly (DemandeOption & { for: readonly MustHaveContext[] })[];
export type MustHave = (typeof MUST_HAVES)[number]["value"];
export const MUST_HAVE_VALUES = MUST_HAVES.map((m) => m.value) as MustHave[];
export const MUST_HAVE_LABELS = Object.fromEntries(
  MUST_HAVES.map((m) => [m.value, m.label]),
) as Record<MustHave, string>;

export function mustHavesFor(propertyType: string) {
  const context = mustHaveContext(propertyType);
  return MUST_HAVES.filter((m) => (m.for as readonly string[]).includes(context));
}

export const SEARCHER_FOR_VALUES = ["self", "relative"] as const;
export type SearcherFor = (typeof SEARCHER_FOR_VALUES)[number];
export const SEARCHER_FOR_LABELS: Record<SearcherFor, string> = {
  self: "Pour moi",
  relative: "Pour un proche",
};

export const SEARCHER_LOCATION_VALUES = ["burkina", "abroad"] as const;
export type SearcherLocation = (typeof SEARCHER_LOCATION_VALUES)[number];
export const SEARCHER_LOCATION_LABELS: Record<SearcherLocation, string> = {
  burkina: "Au Burkina",
  abroad: "Hors du Burkina",
};

export const CONTACT_TIME_VALUES = ["morning", "noon", "afternoon", "evening", "any"] as const;
export type ContactTime = (typeof CONTACT_TIME_VALUES)[number];
export const CONTACT_TIME_LABELS: Record<ContactTime, string> = {
  morning: "Le matin",
  noon: "À midi",
  afternoon: "L'après-midi",
  evening: "Le soir, avant 21 h",
  any: "N'importe quand",
};

export const BUDGET_LIMITS = {
  louer: { min: 5_000, max: 50_000_000 },
  vendre: { min: 100_000, max: 100_000_000_000 },
} as const;

/** « 75 000 FCFA » with plain spaces (readable on any phone font). */
export function formatFcfa(value: number): string {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
    .format(value)
    .replace(/[  ]/g, " ")} FCFA`;
}

/**
 * A Burkina number typed with 8 digits gets +226. Numbers with an
 * international prefix (00 or +) are kept. Returns null if it is not a phone.
 */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (/^\d{8}$/.test(digits)) return `+226${digits}`;
  if (/^226\d{8}$/.test(digits)) return `+${digits}`;
  if (/^\+\d{8,15}$/.test(digits)) return digits;
  return null;
}

/** Short reference the person can quote: « D-3F2A9C ». */
export function demandeReference(id: string): string {
  return `D-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}
