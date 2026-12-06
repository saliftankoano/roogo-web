// Ventes 3D: business 3D sales with a payment plan (migration 119).
// Pure rules only (no imports), so the browser, the server and node:test
// share one source: the price tier, the plan presets, instalment amounts,
// statuses and their labels, validation of a new sale, money totals.
//
// PRDs « Ventes 3D enregistrées avec échéancier » and « Accueil centré sur
// l'argent » (vault 06 Product and technology, 2026-12-06).

// ── Price tier in force (vault « Visites 3D », 2026-12-06) ────────────────
export const TIER_FIRST_SPACES = 5;
export const TIER_FIRST_PRICE = 15_000;
export const TIER_NEXT_PRICE = 10_000;

/** 15 000 FCFA per space for spaces 1 to 5, 10 000 from the 6th, plus options. */
export function tierPrice(spaceCount: number, pathOption = 0, travel = 0): number {
  const n = Math.max(0, Math.floor(spaceCount));
  const first = Math.min(n, TIER_FIRST_SPACES) * TIER_FIRST_PRICE;
  const next = Math.max(0, n - TIER_FIRST_SPACES) * TIER_NEXT_PRICE;
  return first + next + Math.max(0, pathOption) + Math.max(0, travel);
}

/** A package below the tier waits for the founder; at or above it does not. */
export function needsPriceApproval(total: number, tierTotal: number | null): boolean {
  if (tierTotal === null || tierTotal <= 0) return false;
  return total < tierTotal;
}

// ── Triggers, plans, statuses ──────────────────────────────────────────────
export const TRIGGERS = ["signature", "captation", "premiere_version", "lien_final", "date"] as const;
export type Trigger = (typeof TRIGGERS)[number];

export const TRIGGER_LABELS: Record<Trigger, string> = {
  signature: "À la signature",
  captation: "Avant la captation",
  premiere_version: "À l’envoi de la première version",
  lien_final: "À la livraison du lien final",
  date: "À une date",
};

export const PLAN_KINDS = ["50_50", "30_30_40", "livraison", "personnalise"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_LABELS: Record<PlanKind, string> = {
  "50_50": "50 / 50",
  "30_30_40": "30 / 30 / 40",
  livraison: "Tout à la livraison",
  personnalise: "Personnalisé",
};

export type PlanStep = { percent: number; trigger: Trigger; dueDate?: string | null };

export const PLAN_PRESETS: Record<Exclude<PlanKind, "personnalise">, PlanStep[]> = {
  // The template's article 04.
  "50_50": [
    { percent: 50, trigger: "captation" },
    { percent: 50, trigger: "lien_final" },
  ],
  // Espace Comi, 2026-12-05.
  "30_30_40": [
    { percent: 30, trigger: "signature" },
    { percent: 30, trigger: "premiere_version" },
    { percent: 40, trigger: "lien_final" },
  ],
  livraison: [{ percent: 100, trigger: "lien_final" }],
};

export const STATUSES = ["signe", "captation", "premiere_version", "livre", "paye", "annule"] as const;
export type SaleStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<SaleStatus, string> = {
  signe: "Signé",
  captation: "Captation faite",
  premiere_version: "Première version envoyée",
  livre: "Lien final livré",
  paye: "Payé en entier",
  annule: "Annulé",
};

/** « En exécution »: signed, not cancelled, not fully paid. */
export function isInExecution(status: SaleStatus): boolean {
  return status !== "paye" && status !== "annule";
}

export const PAYMENT_METHODS = ["Orange Money", "Moov Money", "Espèces", "Virement", "Chèque"] as const;

// ── Amounts ────────────────────────────────────────────────────────────────
/**
 * Splits the total by the plan's percentages into whole francs. Rounding goes
 * down on every instalment but the last, which takes the remainder, so the
 * instalments always add up to the total.
 */
export function splitAmounts(total: number, percents: number[]): number[] {
  if (!percents.length) return [];
  const out: number[] = [];
  let used = 0;
  percents.forEach((p, i) => {
    if (i === percents.length - 1) {
      out.push(total - used);
    } else {
      const amount = Math.floor((total * p) / 100);
      out.push(amount);
      used += amount;
    }
  });
  return out;
}

export function percentTotal(steps: { percent: number }[]): number {
  return Math.round(steps.reduce((sum, s) => sum + s.percent, 0) * 100) / 100;
}

export function receiptNumber(reference: string, position: number): string {
  return `${reference}-${position}`;
}

export function nextReference(existing: string[]): string {
  let max = 0;
  for (const ref of existing) {
    const m = /^V3D-(\d+)$/.exec(ref);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `V3D-${String(max + 1).padStart(3, "0")}`;
}

// ── Instalment state ───────────────────────────────────────────────────────
export type TrancheRow = {
  position: number;
  percent: number;
  trigger: Trigger;
  due_date: string | null;
  amount_fcfa: number;
  paid_on: string | null;
  paid_amount_fcfa: number | null;
};

export type SaleProgress = {
  status: SaleStatus;
  capture_date: string | null;
  first_version_sent_on: string | null;
  final_sent_on: string | null;
  signed_on: string | null;
};

/** Has the event that makes this instalment due happened? */
export function triggerReached(t: Pick<TrancheRow, "trigger" | "due_date">, sale: SaleProgress, todayKey: string): boolean {
  switch (t.trigger) {
    case "signature":
      return true;
    case "captation":
      // Paid before the shoot: due from signing.
      return true;
    case "premiere_version":
      return !!sale.first_version_sent_on;
    case "lien_final":
      return !!sale.final_sent_on;
    case "date":
      return !!t.due_date && t.due_date <= todayKey;
  }
}

export type TrancheState = "payee" | "due" | "a_venir";

export function trancheState(t: TrancheRow, sale: SaleProgress, todayKey: string): TrancheState {
  if (t.paid_on) return "payee";
  return triggerReached(t, sale, todayKey) ? "due" : "a_venir";
}

export const TRANCHE_STATE_LABELS: Record<TrancheState, string> = {
  payee: "Payée",
  due: "À encaisser",
  a_venir: "À venir",
};

/** What is still owed on a signed sale; a cancelled sale owes nothing. */
export function owed(sale: { status: SaleStatus }, tranches: TrancheRow[]): number {
  if (sale.status === "annule") return 0;
  return tranches.filter((t) => !t.paid_on).reduce((sum, t) => sum + t.amount_fcfa, 0);
}

export function collected(tranches: TrancheRow[], window?: { startKey: string; endKey: string }): number {
  return tranches
    .filter((t) => t.paid_on && (!window || (t.paid_on >= window.startKey && t.paid_on <= window.endKey)))
    .reduce((sum, t) => sum + (t.paid_amount_fcfa ?? 0), 0);
}

/** The first unpaid instalment, in plan order. */
export function nextTranche<T extends TrancheRow>(tranches: T[]): T | null {
  return [...tranches].sort((a, b) => a.position - b.position).find((t) => !t.paid_on) ?? null;
}

/** All instalments paid: the sale is « payé » unless cancelled. */
export function statusAfterPayment(current: SaleStatus, tranches: TrancheRow[]): SaleStatus {
  if (current === "annule") return current;
  return tranches.length > 0 && tranches.every((t) => t.paid_on) ? "paye" : current;
}

// ── Periods (month, quarter, year), day keys "YYYY-MM-DD" ─────────────────
export type PeriodKind = "mois" | "trimestre" | "annee";

export function periodWindow(kind: PeriodKind, todayKey: string): { startKey: string; endKey: string; label: string } {
  const y = Number(todayKey.slice(0, 4));
  const m = Number(todayKey.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  if (kind === "mois") {
    return { startKey: `${y}-${pad(m)}-01`, endKey: `${y}-${pad(m)}-${pad(lastDay(y, m))}`, label: `${MONTHS[m - 1]} ${y}` };
  }
  if (kind === "trimestre") {
    const q = Math.floor((m - 1) / 3);
    const sm = q * 3 + 1;
    return { startKey: `${y}-${pad(sm)}-01`, endKey: `${y}-${pad(sm + 2)}-${pad(lastDay(y, sm + 2))}`, label: `T${q + 1} ${y}` };
  }
  return { startKey: `${y}-01-01`, endKey: `${y}-12-31`, label: String(y) };
}

export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function frenchDate(key: string | null | undefined): string {
  if (!key || !/^\d{4}-\d{2}-\d{2}/.test(key)) return "";
  const d = Number(key.slice(8, 10));
  const m = Number(key.slice(5, 7));
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${key.slice(0, 4)}`;
}

// ── Validation of a new sale ──────────────────────────────────────────────
export type NewSaleInput = {
  establishment: string;
  activity: string | null;
  repName: string | null;
  repRole: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  quartier: string | null;
  landmark: string | null;
  mapsUrl: string | null;
  captureDate: string | null;
  arrivalTime: string | null;
  spacesIncluded: string | null;
  spacesExcluded: string | null;
  spaceCount: number | null;
  pathOption: number;
  travel: number;
  behindScenes: boolean;
  priceMode: "grille" | "forfait";
  packageTotal: number | null;
  packageReason: string | null;
  planKind: PlanKind;
  steps: PlanStep[];
  paymentMethod: string | null;
  sellerId: string | null;
  signedOn: string | null;
  source: string | null;
  prospectId: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function wholeNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/[\s  ]/g, ""));
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  return null;
}

export function parseSteps(value: unknown): { error: string } | { value: PlanStep[] } {
  if (!Array.isArray(value) || value.length === 0) return { error: "Ajoutez au moins une tranche." };
  if (value.length > 12) return { error: "Douze tranches au plus." };
  const steps: PlanStep[] = [];
  for (const raw of value) {
    const r = raw as Record<string, unknown>;
    const percent = typeof r.percent === "number" ? r.percent : Number(r.percent);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return { error: "Chaque tranche doit avoir un pourcentage entre 1 et 100." };
    if (!TRIGGERS.includes(r.trigger as Trigger)) return { error: "Choisissez le moment de chaque tranche." };
    const dueDate = r.trigger === "date" ? (typeof r.dueDate === "string" && DAY.test(r.dueDate) ? r.dueDate : null) : null;
    if (r.trigger === "date" && !dueDate) return { error: "Indiquez la date de la tranche." };
    steps.push({ percent: Math.round(percent * 100) / 100, trigger: r.trigger as Trigger, dueDate });
  }
  if (percentTotal(steps) !== 100) return { error: `Les tranches font ${percentTotal(steps)} %, il faut 100 %.` };
  return { value: steps };
}

export function parseNewSale(body: unknown): { error: string } | { value: NewSaleInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const establishment = text(b.establishment, 160);
  if (!establishment) return { error: "Indiquez le nom de l’établissement." };
  const mapsUrl = text(b.mapsUrl, 500);
  if (mapsUrl && !/^https?:\/\//i.test(mapsUrl)) return { error: "Le lien Google Maps doit commencer par https://" };
  const captureDate = text(b.captureDate, 10);
  if (captureDate && !DAY.test(captureDate)) return { error: "Date de captation invalide." };
  const signedOn = text(b.signedOn, 10);
  if (signedOn && !DAY.test(signedOn)) return { error: "Date de signature invalide." };
  const arrivalTime = text(b.arrivalTime, 5);
  if (arrivalTime && !/^[0-2]\d:[0-5]\d$/.test(arrivalTime)) return { error: "Heure d’arrivée invalide (ex. 09:00)." };
  const email = text(b.email, 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Adresse e-mail invalide." };
  const spaceCount = wholeNumber(b.spaceCount);
  if (spaceCount !== null && (spaceCount < 1 || spaceCount > 200)) return { error: "Nombre d’espaces entre 1 et 200." };
  const pathOption = Math.max(0, wholeNumber(b.pathOption) ?? 0);
  const travel = Math.max(0, wholeNumber(b.travel) ?? 0);
  const priceMode = b.priceMode === "forfait" ? "forfait" : "grille";
  const packageTotal = wholeNumber(b.packageTotal);
  const packageReason = text(b.packageReason, 400);
  if (priceMode === "grille" && !spaceCount) return { error: "Indiquez le nombre d’espaces pour le prix de la grille." };
  if (priceMode === "forfait") {
    if (!packageTotal || packageTotal <= 0) return { error: "Indiquez le montant du forfait." };
    if (!packageReason) return { error: "Expliquez en une ligne pourquoi ce forfait." };
  }
  if (!PLAN_KINDS.includes(b.planKind as PlanKind)) return { error: "Choisissez l’échéancier." };
  const planKind = b.planKind as PlanKind;
  let steps: PlanStep[];
  if (planKind === "personnalise") {
    const parsed = parseSteps(b.steps);
    if ("error" in parsed) return parsed;
    steps = parsed.value;
  } else {
    steps = PLAN_PRESETS[planKind];
  }
  const sellerId = typeof b.sellerId === "string" && UUID.test(b.sellerId) ? b.sellerId : null;
  const prospectId = typeof b.prospectId === "string" && UUID.test(b.prospectId) ? b.prospectId : null;
  return {
    value: {
      establishment,
      activity: text(b.activity, 80),
      repName: text(b.repName, 120),
      repRole: text(b.repRole, 80),
      phone: text(b.phone, 40),
      email,
      city: text(b.city, 80),
      quartier: text(b.quartier, 80),
      landmark: text(b.landmark, 160),
      mapsUrl,
      captureDate,
      arrivalTime,
      spacesIncluded: text(b.spacesIncluded, 600),
      spacesExcluded: text(b.spacesExcluded, 600),
      spaceCount,
      pathOption,
      travel,
      behindScenes: b.behindScenes === true,
      priceMode,
      packageTotal: priceMode === "forfait" ? packageTotal : null,
      packageReason: priceMode === "forfait" ? packageReason : null,
      planKind,
      steps,
      paymentMethod: text(b.paymentMethod, 60),
      sellerId,
      signedOn,
      source: text(b.source, 160),
      prospectId,
    },
  };
}

/** Totals a new sale will carry: tier price, the price charged, approval state. */
export function priceOf(input: Pick<NewSaleInput, "spaceCount" | "pathOption" | "travel" | "priceMode" | "packageTotal">) {
  const tierTotal = input.spaceCount ? tierPrice(input.spaceCount, input.pathOption, input.travel) : null;
  const total = input.priceMode === "forfait" ? (input.packageTotal ?? 0) : (tierTotal ?? 0);
  const approval: "non_requis" | "en_attente" = input.priceMode === "forfait" && needsPriceApproval(total, tierTotal) ? "en_attente" : "non_requis";
  return { tierTotal, total, approval };
}

// ── Payment marking ────────────────────────────────────────────────────────
export type PaymentInput = { paidOn: string; amount: number; method: string; payerReference: string | null };

export function parsePayment(body: unknown, expected: number): { error: string } | { value: PaymentInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const paidOn = typeof b.paidOn === "string" && DAY.test(b.paidOn) ? b.paidOn : null;
  if (!paidOn) return { error: "Indiquez la date du paiement." };
  const amount = wholeNumber(b.amount);
  if (!amount || amount <= 0) return { error: "Indiquez le montant reçu." };
  if (amount > expected * 2) return { error: "Ce montant dépasse de loin la tranche. Vérifiez le chiffre." };
  const method = text(b.method, 60);
  if (!method) return { error: "Choisissez le moyen de paiement." };
  return { value: { paidOn, amount, method, payerReference: text(b.payerReference, 120) } };
}

// ── Money formatting with the FCFA / USD switch ───────────────────────────
export const DEFAULT_FCFA_PER_USD = 550;
export type Currency = "FCFA" | "USD";

export function groupThousands(n: number): string {
  const sign = n < 0 ? "-" : "";
  return sign + String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** The number alone, in the chosen currency (USD rounded to whole dollars). */
export function moneyNumber(fcfa: number, currency: Currency, rate: number): string {
  if (currency === "USD") return groupThousands(fcfa / (rate > 0 ? rate : DEFAULT_FCFA_PER_USD));
  return groupThousands(fcfa);
}

/** The number with its currency: « 250 000 FCFA » or « 455 USD ». */
export function money(fcfa: number, currency: Currency = "FCFA", rate = DEFAULT_FCFA_PER_USD): string {
  return `${moneyNumber(fcfa, currency, rate)} ${currency}`;
}

/** A rate the founder may set: a whole number from 100 to 2 000. */
export function parseRate(value: unknown): number | null {
  const n = wholeNumber(value);
  return n !== null && n >= 100 && n <= 2000 ? n : null;
}
