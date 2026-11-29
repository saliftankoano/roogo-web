// « Suivi de la demande »: requests added up by day, by week and over 12
// weeks, next to the listings online (PRD « Suivi de la demande, jour et
// semaine », approved by Salif on 2026-11-29). Counts only: rows carry no
// name or phone number, and every count keeps the ids behind it so staff can
// open exactly those requests in « Appels à biens ».
//
// No imports: the staff page and node:test run the same code.
// Ouagadougou is UTC+0 all year, so a day is the UTC date of created_at and a
// week runs Monday to Sunday in UTC.

export type DemandBand = "today" | "week" | "auto" | "none";

/** One request, without personal details (built by /api/admin/suivi-demande). */
export type DemandRow = {
  id: string;
  created_at: string;
  source: string | null;
  status: string | null;
  listing_type: string;
  property_type: string;
  city: string | null;
  neighborhoods: string[] | null;
  neighborhood?: string | null;
  budget_max: number | null;
  move_in: string | null;
  searcher_location: string | null;
  searcher_country: string | null;
  band: DemandBand;
};

/** One listing online. */
export type SupplyRow = {
  listing_type: string | null;
  property_type: string | null;
  city: string | null;
  quartier: string | null;
};

export type Group = { key: string; label: string; count: number; ids: string[]; prev?: number };

export const SMALL_WEEK = 10;
export const OPEN_QUARTIER = "Quartier ouvert";
export const OTHER = "Autres";

const DAY_MS = 86_400_000;

export function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

export function addDays(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday of the week holding `key` (YYYY-MM-DD). */
export function weekStart(key: string): string {
  const day = new Date(`${key}T00:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(key, -((day + 6) % 7));
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Quartier as the page groups it: the form's fixed list for Ouagadougou (free
 * text goes to « Autres »), the city name elsewhere.
 */
export function quartierKey(raw: string | null | undefined, city: string | null | undefined, known: readonly string[]): string {
  const c = (city ?? "").trim();
  if (c && fold(c) !== "ouagadougou") return c;
  if (!raw?.trim()) return OPEN_QUARTIER;
  const f = fold(raw);
  return known.find((q) => fold(q) === f) ?? OTHER;
}

/** Quartiers a request names (one request can name several). */
export function requestQuartiers(row: DemandRow, known: readonly string[]): string[] {
  const list = row.neighborhoods?.length ? row.neighborhoods : row.neighborhood ? [row.neighborhood] : [];
  if (!list.length) return [quartierKey(null, row.city, known)];
  return [...new Set(list.map((q) => quartierKey(q, row.city, known)))];
}

export function groupBy(
  rows: DemandRow[],
  keys: (row: DemandRow) => string | string[],
  label: (key: string) => string = (k) => k,
): Group[] {
  const map = new Map<string, Group>();
  for (const row of rows) {
    const list = keys(row);
    for (const key of Array.isArray(list) ? list : [list]) {
      const g = map.get(key) ?? { key, label: label(key), count: 0, ids: [] };
      g.count += 1;
      g.ids.push(row.id);
      map.set(key, g);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}

/** Adds last period's number to each group, and the groups that only existed last period. */
export function withPrevious(current: Group[], previous: Group[]): Group[] {
  const prev = new Map(previous.map((g) => [g.key, g.count]));
  const out = current.map((g) => ({ ...g, prev: prev.get(g.key) ?? 0 }));
  for (const g of previous) {
    if (!out.some((o) => o.key === g.key)) out.push({ ...g, count: 0, ids: [], prev: g.count });
  }
  return out;
}

/** Keeps the top `n` groups and folds the rest into « Autres ». */
export function topWithOthers(groups: Group[], n: number): Group[] {
  if (groups.length <= n) return groups;
  const head = groups.slice(0, n);
  const rest = groups.slice(n);
  const other = head.find((g) => g.key === OTHER) ?? { key: OTHER, label: OTHER, count: 0, ids: [] as string[], prev: 0 };
  const merged: Group = {
    ...other,
    count: other.count + rest.reduce((s, g) => s + g.count, 0),
    ids: [...new Set([...other.ids, ...rest.flatMap((g) => g.ids)])],
    prev: (other.prev ?? 0) + rest.reduce((s, g) => s + (g.prev ?? 0), 0),
  };
  return [...head.filter((g) => g.key !== OTHER), merged];
}

export function inDay(rows: DemandRow[], key: string) {
  return rows.filter((r) => dayKey(r.created_at) === key);
}

export function inWeek(rows: DemandRow[], start: string) {
  const end = addDays(start, 7);
  return rows.filter((r) => {
    const d = dayKey(r.created_at);
    return d >= start && d < end;
  });
}

export function filterSources(rows: DemandRow[], includeStaff: boolean) {
  return includeStaff ? rows : rows.filter((r) => r.source === "site");
}

export function sourceCounts(rows: DemandRow[]) {
  const site = rows.filter((r) => r.source === "site").length;
  return { total: rows.length, site, staff: rows.length - site };
}

export const isToSort = (r: DemandRow) => r.status === "new";

/** Median and middle half of a list of budgets. */
export function budgetRange(values: number[]) {
  const v = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (p: number) => {
    const i = (v.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return Math.round(v[lo] + (v[hi] - v[lo]) * (i - lo));
  };
  return { n: v.length, low: at(0.25), median: at(0.5), high: at(0.75), min: v[0], max: v[v.length - 1] };
}

export type BudgetGroup = { key: string; listing_type: string; property_type: string; ids: string[] } & NonNullable<
  ReturnType<typeof budgetRange>
>;

export function budgetsByType(rows: DemandRow[]): BudgetGroup[] {
  const map = new Map<string, DemandRow[]>();
  for (const r of rows) {
    const key = `${r.listing_type}:${r.property_type}`;
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  const out: BudgetGroup[] = [];
  for (const [key, list] of map) {
    const range = budgetRange(list.map((r) => Number(r.budget_max)));
    if (!range) continue;
    const [listing_type, property_type] = key.split(":");
    out.push({ key, listing_type, property_type, ids: list.map((r) => r.id), ...range });
  }
  return out.sort((a, b) => b.n - a.n);
}

export type Gap = {
  key: string;
  quartier: string;
  listing_type: string;
  requests: number;
  supply: number;
  ids: string[];
};

/**
 * Per quartier and rent or buy: requests of the week next to listings online
 * of the same kind, largest gaps first. « Quartier ouvert » is left out (no
 * place to compare).
 */
export function gaps(rows: DemandRow[], supply: SupplyRow[], known: readonly string[]): Gap[] {
  const map = new Map<string, Gap>();
  for (const r of rows) {
    for (const q of requestQuartiers(r, known)) {
      if (q === OPEN_QUARTIER) continue;
      const key = `${r.listing_type}:${q}`;
      const g = map.get(key) ?? { key, quartier: q, listing_type: r.listing_type, requests: 0, supply: 0, ids: [] };
      g.requests += 1;
      g.ids.push(r.id);
      map.set(key, g);
    }
  }
  for (const s of supply) {
    const q = quartierKey(s.quartier, s.city, known);
    const g = map.get(`${s.listing_type}:${q}`);
    if (g) g.supply += 1;
  }
  return [...map.values()].sort(
    (a, b) => b.requests - b.supply - (a.requests - a.supply) || b.requests - a.requests || a.quartier.localeCompare(b.quartier, "fr"),
  );
}

export type TrendPoint = { week: string; count: number; ids: string[] };

/** Requests per week for the `weeks` weeks ending with the week of `lastWeek`. */
export function trend(rows: DemandRow[], lastWeek: string, weeks = 12, keep: (r: DemandRow) => boolean = () => true): TrendPoint[] {
  const points: TrendPoint[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const week = addDays(weekStart(lastWeek), -7 * i);
    const list = inWeek(rows, week).filter(keep);
    points.push({ week, count: list.length, ids: list.map((r) => r.id) });
  }
  return points;
}

const FR_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const FR_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** « dimanche 29 nov. » */
export function dayLabel(key: string) {
  const d = new Date(`${key}T00:00:00Z`);
  return `${FR_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${FR_MONTHS[d.getUTCMonth()]}`;
}

/** « 23 au 29 nov. » */
export function weekLabel(start: string) {
  const a = new Date(`${start}T00:00:00Z`);
  const b = new Date(`${addDays(start, 6)}T00:00:00Z`);
  const left = a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}` : `${a.getUTCDate()} ${FR_MONTHS[a.getUTCMonth()]}`;
  return `${left} au ${b.getUTCDate()} ${FR_MONTHS[b.getUTCMonth()]}`;
}

/** « 23 nov. », for the trend axis. */
export function shortDay(key: string) {
  const d = new Date(`${key}T00:00:00Z`);
  return `${d.getUTCDate()} ${FR_MONTHS[d.getUTCMonth()]}`;
}
