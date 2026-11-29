// Seriousness score of a request sent from roogobf.com/demande: 0 to 100,
// with the points of each part, so the team calls the most serious people
// first. Points and bands approved by Salif on 2026-11-29 (vault PRD « Score
// de sérieux des demandes du site »). Internal only: never shown to the
// requester, owners or agents.
//
// The only place the rules live (requirement 1.8). No imports, so the form
// API, the staff list and the tests all run the same code.

export const SCORE_RULES_VERSION = "2026-11-29.1";

export type ScoreBand = "today" | "week" | "auto";

export const SCORE_BANDS: Record<ScoreBand, { label: string; min: number; hint: string }> = {
  today: { label: "À appeler aujourd'hui", min: 70, hint: "Un appel le jour même." },
  week: { label: "Cette semaine", min: 40, hint: "Réponse WhatsApp le jour même, appel dans la semaine." },
  auto: { label: "Suivi automatique", min: 0, hint: "Réponse WhatsApp, pas d'appel sauf si un bien correspond." },
};
export const SCORE_BAND_ORDER: ScoreBand[] = ["today", "week", "auto"];

export type ScorePartKey = "urgence" | "argent" | "budget" | "precision" | "joignable";

export const SCORE_PARTS: Record<ScorePartKey, { label: string; max: number }> = {
  urgence: { label: "Urgence", max: 35 },
  argent: { label: "Argent prêt", max: 25 },
  budget: { label: "Budget réaliste", max: 15 },
  precision: { label: "Précision", max: 15 },
  joignable: { label: "Joignable", max: 10 },
};
export const SCORE_PART_ORDER: ScorePartKey[] = ["urgence", "argent", "budget", "precision", "joignable"];

export type ScoreParts = Record<ScorePartKey, number>;

/** Fields of a property_requests row the score reads. */
export type ScorableRequest = {
  listing_type: string;
  property_type: string;
  budget_max: number;
  move_in?: string | null;
  funds_ready?: string | null;
  rent_advance?: string | null;
  neighborhoods?: string[] | null;
  excluded_zones?: string[] | null;
  must_haves?: string[] | null;
  customer_message?: string | null;
  customer_whatsapp?: string | null;
  customer_contact?: string | null;
  contact_time?: string | null;
};

/**
 * Lowest realistic budget per « louer:Maison », « vendre:Villa »...
 * Set by Salif later; empty means every budget gets the neutral points.
 */
export type BudgetFloors = Partial<Record<string, number>>;

export type RequestScore = {
  score: number;
  band: ScoreBand;
  parts: ScoreParts;
  reason: string;
  rules_version: string;
};

const URGENCE: Record<string, number> = { now: 35, this_month: 30, one_to_three_months: 15, later: 0 };
const FUNDS: Record<string, number> = { now: 25, within_three_months: 12, later: 0 };
const ADVANCE: Record<string, number> = { three_plus: 25, two: 18, one: 10 };
const NEUTRAL_MONEY = 12;
const NEUTRAL_BUDGET = 8;

const isPhone = (value?: string | null) => !!value && /^\+\d{8,15}$/.test(value.replace(/[\s.-]/g, ""));
const digits = (value?: string | null) => (value ?? "").replace(/\D/g, "");

export function bandFor(score: number): ScoreBand {
  if (score >= SCORE_BANDS.today.min) return "today";
  if (score >= SCORE_BANDS.week.min) return "week";
  return "auto";
}

function budgetPoints(request: ScorableRequest, floors: BudgetFloors): number {
  const floor = floors[`${request.listing_type}:${request.property_type}`];
  if (!floor || floor <= 0) return NEUTRAL_BUDGET;
  if (request.budget_max >= floor) return 15;
  if (request.budget_max >= floor * 0.8) return 8;
  return 0;
}

function reasonFor(request: ScorableRequest): string {
  const buy = request.listing_type === "vendre";
  const when: Record<string, string> = buy
    ? {
        now: "Veut acheter tout de suite",
        this_month: "Veut acheter ce mois-ci",
        one_to_three_months: "Achat dans 1 à 3 mois",
        later: "Regarde pour plus tard",
      }
    : {
        now: "Veut emménager tout de suite",
        this_month: "Emménage ce mois-ci",
        one_to_three_months: "Emménage dans 1 à 3 mois",
        later: "Regarde pour plus tard",
      };
  const money: Record<string, string> = buy
    ? { now: "argent prêt", within_three_months: "argent dans moins de 3 mois", later: "argent plus tard" }
    : { three_plus: "3 mois d'avance ou plus", two: "2 mois d'avance", one: "1 mois d'avance" };
  const moneyKey = buy ? request.funds_ready : request.rent_advance;
  const bits = [
    (request.move_in && when[request.move_in]) || "Date non précisée",
    (moneyKey && money[moneyKey]) || (buy ? "argent non précisé" : "avance non précisée"),
  ];
  if (!request.neighborhoods?.length) bits.push("quartier ouvert");
  return bits.join(", ");
}

export function scoreRequest(request: ScorableRequest, floors: BudgetFloors = {}): RequestScore {
  const buy = request.listing_type === "vendre";
  const moneyKey = buy ? request.funds_ready : request.rent_advance;
  const moneyTable = buy ? FUNDS : ADVANCE;

  const hasMessage = !!request.customer_message?.trim();
  const whatsapp = request.customer_whatsapp ?? null;
  const secondNumber =
    isPhone(request.customer_contact) && digits(request.customer_contact) !== digits(whatsapp);

  const parts: ScoreParts = {
    urgence: request.move_in ? (URGENCE[request.move_in] ?? 0) : 0,
    argent: moneyKey && moneyKey in moneyTable ? moneyTable[moneyKey] : NEUTRAL_MONEY,
    budget: budgetPoints(request, floors),
    precision:
      (request.neighborhoods?.length ? 5 : 0) +
      (request.must_haves?.length || hasMessage ? 4 : 0) +
      (request.excluded_zones?.length ? 3 : 0) +
      // Rooms are always given: the form requires them where they apply.
      3,
    joignable:
      (isPhone(whatsapp) ? 6 : 0) +
      (secondNumber ? 2 : 0) +
      // « N'importe quand » is not a best time to call.
      (request.contact_time && request.contact_time !== "any" ? 2 : 0),
  };
  const score = SCORE_PART_ORDER.reduce((sum, key) => sum + parts[key], 0);
  return { score, band: bandFor(score), parts, reason: reasonFor(request), rules_version: SCORE_RULES_VERSION };
}

/** Columns written on property_requests (migration 117). */
export function scoreColumns(result: RequestScore) {
  return {
    seriousness_score: result.score,
    seriousness_parts: result.parts,
    seriousness_reason: result.reason,
    seriousness_rules_version: result.rules_version,
  };
}

type StoredScore = {
  source?: string | null;
  seriousness_score?: number | null;
  seriousness_parts?: Partial<ScoreParts> | null;
  seriousness_reason?: string | null;
  seriousness_rules_version?: string | null;
};

/**
 * Score of a site request as the staff list shows it: the stored one, or,
 * for requests saved before migration 117, computed from the row. Staff-made
 * requests are not scored (PRD open question 5).
 */
export function requestScore(request: ScorableRequest & StoredScore): RequestScore | null {
  if (request.source !== "site") return null;
  const stored = request.seriousness_parts;
  if (typeof request.seriousness_score === "number" && stored) {
    const parts = Object.fromEntries(SCORE_PART_ORDER.map((k) => [k, Number(stored[k] ?? 0)])) as ScoreParts;
    return {
      score: request.seriousness_score,
      band: bandFor(request.seriousness_score),
      parts,
      reason: request.seriousness_reason ?? reasonFor(request),
      rules_version: request.seriousness_rules_version ?? SCORE_RULES_VERSION,
    };
  }
  return scoreRequest(request);
}

/** Site requests by score, highest first, newest first on a tie; then the rest by date. */
export function compareByScore<T extends ScorableRequest & StoredScore & { created_at: string }>(a: T, b: T) {
  const sa = requestScore(a)?.score ?? -1;
  const sb = requestScore(b)?.score ?? -1;
  if (sa !== sb) return sb - sa;
  return b.created_at.localeCompare(a.created_at);
}
