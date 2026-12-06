// Ventes 3D on the server (migration 119): sales, instalments, receipts,
// contract versions, monthly goals, the USD rate and the Accueil money card.
// Callers (app/api/admin/ventes-3d/*) check the level first; this file trusts
// the viewer it is given. Service role only, as for every staff table.

import { supabaseAdmin } from "@/lib/supabase-admin";
import { dayKey } from "@/lib/team-tasks/core";
import { getTeamPeople, type ServiceResult, type Viewer } from "@/lib/team-tasks/server";
import {
  DEFAULT_FCFA_PER_USD,
  STATUS_LABELS,
  TRIGGER_LABELS,
  collected,
  frenchDate,
  isInExecution,
  money,
  nextReference,
  nextTranche,
  owed,
  periodWindow,
  priceOf,
  receiptNumber,
  splitAmounts,
  statusAfterPayment,
  trancheState,
  type NewSaleInput,
  type PaymentInput,
  type PeriodKind,
  type SaleStatus,
  type TrancheRow,
  type TrancheState,
  type Trigger,
} from "./core";

export const BUCKET = "ventes-3d";
const fail = (status: number, error: string) => ({ ok: false as const, status, error });

export function isMissingTable(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|Could not find the table/i.test(error.message ?? "");
}

export class NotInstalled extends Error {
  constructor() {
    super("Les Ventes 3D ne sont pas encore installées (migration 119 à lancer).");
  }
}

function check<T>(res: { data: T | null; error: { code?: string; message?: string } | null }): T {
  if (res.error) {
    if (isMissingTable(res.error)) throw new NotInstalled();
    throw res.error;
  }
  return res.data as T;
}

// ── Rows ───────────────────────────────────────────────────────────────────
export type SaleRow = {
  id: string;
  reference: string;
  establishment: string;
  activity: string | null;
  rep_name: string | null;
  rep_role: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  quartier: string | null;
  landmark: string | null;
  maps_url: string | null;
  capture_date: string | null;
  arrival_time: string | null;
  spaces_included: string | null;
  spaces_excluded: string | null;
  space_count: number | null;
  path_option_fcfa: number;
  travel_fcfa: number;
  behind_scenes: boolean;
  price_mode: "grille" | "forfait";
  package_reason: string | null;
  tier_total_fcfa: number | null;
  total_fcfa: number;
  price_approval: "non_requis" | "en_attente" | "accepte" | "refuse";
  price_decided_by: string | null;
  price_decided_at: string | null;
  plan_kind: string;
  payment_method: string | null;
  cancellation_fees: string | null;
  seller_id: string | null;
  signed_on: string | null;
  source: string | null;
  prospect_id: string | null;
  status: SaleStatus;
  cancel_reason: string | null;
  first_version_url: string | null;
  first_version_sent_on: string | null;
  final_url: string | null;
  final_sent_on: string | null;
  signed_contract_path: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type TrancheDbRow = TrancheRow & {
  id: string;
  sale_id: string;
  payment_method: string | null;
  payer_reference: string | null;
  receipt_number: string | null;
  marked_by: string | null;
  marked_at: string | null;
};

export type TrancheView = TrancheDbRow & { state: TrancheState; stateLabel: string; triggerLabel: string };

export type SaleListItem = {
  id: string;
  reference: string;
  establishment: string;
  place: string;
  sellerName: string | null;
  sellerId: string | null;
  total: number;
  collected: number;
  owed: number;
  status: SaleStatus;
  statusLabel: string;
  inExecution: boolean;
  signedOn: string | null;
  nextLine: string;
  priceApproval: SaleRow["price_approval"];
};

export type JournalEntry = { id: string; at: string; action: string; detail: string | null; actorName: string | null };
export type ContractVersion = { id: string; version: number; created_at: string; authorName: string | null; fields: ContractFields };

export type ContractFields = {
  repName: string | null;
  repRole: string | null;
  spacesIncluded: string | null;
  spacesExcluded: string | null;
  cancellationFees: string | null;
  paymentMethod: string | null;
  signingPlace: string | null;
  signingDate: string | null;
  roogoSignatory: string | null;
};

export type SaleDetail = {
  sale: SaleRow;
  tranches: TrancheView[];
  journal: JournalEntry[];
  contracts: ContractVersion[];
  sellerName: string | null;
  collected: number;
  owed: number;
  todayKey: string;
};

const SALE_COLUMNS = "*";

async function peopleNames(viewer: Viewer): Promise<Map<string, string>> {
  const people = await getTeamPeople(viewer);
  return new Map(people.map((p) => [p.id, p.fullName]));
}

function placeOf(s: Pick<SaleRow, "city" | "quartier" | "landmark">): string {
  return [s.quartier, s.landmark, s.city].filter(Boolean).join(", ") || "Lieu à préciser";
}

function nextLineOf(sale: SaleRow, tranches: TrancheRow[], todayKey: string): string {
  if (sale.status === "annule") return `Annulée : ${sale.cancel_reason ?? ""}`.trim();
  if (sale.price_approval === "en_attente") return "Prix sous la grille : en attente du Fondateur";
  const next = nextTranche(tranches);
  if (!next) return sale.final_url ? "Lien livré, tout est payé" : "Tout est payé";
  const state = trancheState(next, sale, todayKey);
  const when = next.trigger === "date" && next.due_date ? `le ${frenchDate(next.due_date)}` : TRIGGER_LABELS[next.trigger as Trigger].toLowerCase();
  return state === "due"
    ? `À encaisser : ${money(next.amount_fcfa)}, ${when}`
    : `Prochaine tranche : ${money(next.amount_fcfa)}, ${when}`;
}

// ── List and money summary ────────────────────────────────────────────────
async function loadSalesWithTranches(): Promise<{ sales: SaleRow[]; tranches: TrancheDbRow[] }> {
  const sales = check(await supabaseAdmin.from("ventes_3d").select(SALE_COLUMNS).order("signed_on", { ascending: false, nullsFirst: false }).limit(500)) as SaleRow[];
  const ids = sales.map((s) => s.id);
  const tranches = ids.length
    ? (check(await supabaseAdmin.from("ventes_3d_tranches").select("*").in("sale_id", ids).order("position")) as TrancheDbRow[])
    : [];
  return { sales, tranches };
}

export async function listSales(viewer: Viewer, now = new Date()): Promise<SaleListItem[]> {
  const todayKey = dayKey(now);
  const [{ sales, tranches }, names] = await Promise.all([loadSalesWithTranches(), peopleNames(viewer)]);
  return sales.map((s) => {
    const own = tranches.filter((t) => t.sale_id === s.id);
    return {
      id: s.id,
      reference: s.reference,
      establishment: s.establishment,
      place: placeOf(s),
      sellerName: s.seller_id ? (names.get(s.seller_id) ?? null) : null,
      sellerId: s.seller_id,
      total: Number(s.total_fcfa),
      collected: collected(own),
      owed: owed(s, own),
      status: s.status,
      statusLabel: STATUS_LABELS[s.status],
      inExecution: isInExecution(s.status),
      signedOn: s.signed_on,
      nextLine: nextLineOf(s, own, todayKey),
      priceApproval: s.price_approval,
    };
  });
}

export type MoneySummary = {
  ready: boolean;
  period: PeriodKind;
  periodLabel: string;
  collected: number;
  collectedFromSales: number;
  collectedFromBookings: number;
  owed: number;
  signedCount: number;
  delivered: number;
  toFilm: number;
  next: { establishment: string; amount: number; when: string; saleId: string; due: boolean } | null;
  goal: { monthLabel: string; target: number | null; collected: number };
  rate: number;
};

export async function moneySummary(period: PeriodKind, now = new Date()): Promise<MoneySummary> {
  const todayKey = dayKey(now);
  const win = periodWindow(period, todayKey);
  const month = periodWindow("mois", todayKey);
  const rate = await currentRate();
  let sales: SaleRow[] = [];
  let tranches: TrancheDbRow[] = [];
  try {
    ({ sales, tranches } = await loadSalesWithTranches());
  } catch (error) {
    if (!(error instanceof NotInstalled)) throw error;
    return {
      ready: false, period, periodLabel: win.label, collected: 0, collectedFromSales: 0, collectedFromBookings: 0, owed: 0,
      signedCount: 0, delivered: 0, toFilm: 0, next: null, goal: { monthLabel: month.label, target: null, collected: 0 }, rate,
    };
  }
  // Online 3D bookings paid through PawaPay (migration 045).
  const bookings = await supabaseAdmin
    .from("bookings")
    .select("date, total_amount, created_at, payment_status")
    .eq("payment_status", "completed")
    .limit(2000);
  const paidBookings = (bookings.error ? [] : (bookings.data ?? [])) as { date: string; total_amount: number; created_at: string }[];
  const bookingPaidIn = (w: { startKey: string; endKey: string }) =>
    paidBookings.filter((b) => b.created_at.slice(0, 10) >= w.startKey && b.created_at.slice(0, 10) <= w.endKey).reduce((sum, b) => sum + Number(b.total_amount), 0);

  const live = sales.filter((s) => s.status !== "annule");
  const liveIds = new Set(live.map((s) => s.id));
  const liveTranches = tranches.filter((t) => liveIds.has(t.sale_id));
  const fromSales = collected(liveTranches, win);
  const fromBookings = bookingPaidIn(win);
  const owedTotal = live.reduce((sum, s) => sum + owed(s, tranches.filter((t) => t.sale_id === s.id)), 0);

  // Next expected payment: due ones first, then the earliest in plan order of
  // the oldest sale in execution.
  let next: MoneySummary["next"] = null;
  const candidates = live
    .filter((s) => isInExecution(s.status) && s.price_approval !== "en_attente")
    .map((s) => {
      const t = nextTranche(tranches.filter((x) => x.sale_id === s.id));
      return t ? { s, t, due: trancheState(t, s, todayKey) === "due" } : null;
    })
    .filter((x): x is { s: SaleRow; t: TrancheDbRow; due: boolean } => !!x)
    .sort((a, b) => Number(b.due) - Number(a.due) || (a.s.signed_on ?? "").localeCompare(b.s.signed_on ?? ""));
  if (candidates[0]) {
    const { s, t, due } = candidates[0];
    next = {
      establishment: s.establishment,
      amount: Number(t.amount_fcfa),
      when: t.trigger === "date" && t.due_date ? `le ${frenchDate(t.due_date)}` : TRIGGER_LABELS[t.trigger as Trigger].toLowerCase(),
      saleId: s.id,
      due,
    };
  }

  const inWin = (k: string | null) => !!k && k >= win.startKey && k <= win.endKey;
  const delivered =
    live.filter((s) => inWin(s.final_sent_on)).length + paidBookings.filter((b) => inWin(b.date) && b.date <= todayKey).length;
  const toFilm =
    live.filter((s) => s.status === "signe" && s.price_approval !== "en_attente").length + paidBookings.filter((b) => b.date > todayKey).length;
  const signedCount = sales.filter((s) => inWin(s.signed_on)).length;

  const goalRow = await supabaseAdmin.from("ventes_3d_objectifs").select("target_fcfa").eq("month", month.startKey).maybeSingle();
  const monthCollected = collected(liveTranches, month) + bookingPaidIn(month);

  return {
    ready: true,
    period,
    periodLabel: win.label,
    collected: fromSales + fromBookings,
    collectedFromSales: fromSales,
    collectedFromBookings: fromBookings,
    owed: owedTotal,
    signedCount,
    delivered,
    toFilm,
    next,
    goal: { monthLabel: month.label, target: goalRow.data ? Number(goalRow.data.target_fcfa) : null, collected: monthCollected },
    rate,
  };
}

// ── One sale ───────────────────────────────────────────────────────────────
export async function getSale(viewer: Viewer, id: string, now = new Date()): Promise<ServiceResult<SaleDetail>> {
  const todayKey = dayKey(now);
  const saleRes = await supabaseAdmin.from("ventes_3d").select(SALE_COLUMNS).eq("id", id).maybeSingle();
  const sale = check(saleRes) as SaleRow | null;
  if (!sale) return fail(404, "Vente introuvable.");
  const [tranches, journal, contracts, names] = await Promise.all([
    supabaseAdmin.from("ventes_3d_tranches").select("*").eq("sale_id", id).order("position"),
    supabaseAdmin.from("ventes_3d_journal").select("*").eq("sale_id", id).order("at", { ascending: false }).limit(200),
    supabaseAdmin.from("ventes_3d_contrats").select("*").eq("sale_id", id).order("version", { ascending: false }),
    peopleNames(viewer),
  ]);
  const rows = check(tranches) as TrancheDbRow[];
  return {
    ok: true,
    value: {
      sale,
      tranches: rows.map((t) => {
        const state = trancheState(t, sale, todayKey);
        return {
          ...t,
          amount_fcfa: Number(t.amount_fcfa),
          paid_amount_fcfa: t.paid_amount_fcfa === null ? null : Number(t.paid_amount_fcfa),
          percent: Number(t.percent),
          state,
          stateLabel: state === "payee" ? "Payée" : state === "due" ? "À encaisser" : "À venir",
          triggerLabel: t.trigger === "date" && t.due_date ? `Le ${frenchDate(t.due_date)}` : TRIGGER_LABELS[t.trigger as Trigger],
        };
      }),
      journal: (check(journal) as { id: string; at: string; action: string; detail: string | null; actor_id: string | null }[]).map((j) => ({
        id: j.id,
        at: j.at,
        action: j.action,
        detail: j.detail,
        actorName: j.actor_id ? (names.get(j.actor_id) ?? null) : null,
      })),
      contracts: (check(contracts) as { id: string; version: number; created_at: string; created_by: string | null; fields: ContractFields }[]).map((c) => ({
        id: c.id,
        version: c.version,
        created_at: c.created_at,
        authorName: c.created_by ? (names.get(c.created_by) ?? null) : null,
        fields: c.fields,
      })),
      sellerName: sale.seller_id ? (names.get(sale.seller_id) ?? null) : null,
      collected: collected(rows),
      owed: owed(sale, rows),
      todayKey,
    },
  };
}

async function log(saleId: string, viewer: Viewer, action: string, detail: string | null) {
  const { error } = await supabaseAdmin.from("ventes_3d_journal").insert({ sale_id: saleId, actor_id: viewer.id, action, detail: detail?.slice(0, 600) ?? null });
  if (error) console.error("[ventes-3d] journal insert failed", { code: error.code, message: error.message });
}

export async function createSale(viewer: Viewer, input: NewSaleInput): Promise<ServiceResult<{ id: string; reference: string }>> {
  const { tierTotal, total, approval } = priceOf(input);
  if (total <= 0) return fail(400, "Le prix doit être supérieur à zéro.");
  const refs = check(await supabaseAdmin.from("ventes_3d").select("reference").limit(5000)) as { reference: string }[];
  const reference = nextReference(refs.map((r) => r.reference));
  const insert = await supabaseAdmin
    .from("ventes_3d")
    .insert({
      reference,
      establishment: input.establishment,
      activity: input.activity,
      rep_name: input.repName,
      rep_role: input.repRole,
      phone: input.phone,
      email: input.email,
      city: input.city,
      quartier: input.quartier,
      landmark: input.landmark,
      maps_url: input.mapsUrl,
      capture_date: input.captureDate,
      arrival_time: input.arrivalTime,
      spaces_included: input.spacesIncluded,
      spaces_excluded: input.spacesExcluded,
      space_count: input.spaceCount,
      path_option_fcfa: input.pathOption,
      travel_fcfa: input.travel,
      behind_scenes: input.behindScenes,
      price_mode: input.priceMode,
      package_reason: input.packageReason,
      tier_total_fcfa: tierTotal,
      total_fcfa: total,
      price_approval: approval,
      plan_kind: input.planKind,
      payment_method: input.paymentMethod,
      seller_id: input.sellerId ?? viewer.id,
      signed_on: input.signedOn ?? dayKey(new Date()),
      source: input.source,
      prospect_id: input.prospectId,
      created_by: viewer.id,
    })
    .select("id, reference")
    .single();
  const sale = check(insert) as { id: string; reference: string };
  const amounts = splitAmounts(total, input.steps.map((s) => s.percent));
  const rows = input.steps.map((s, i) => ({
    sale_id: sale.id,
    position: i + 1,
    percent: s.percent,
    trigger: s.trigger,
    due_date: s.dueDate ?? null,
    amount_fcfa: amounts[i],
  }));
  const tr = await supabaseAdmin.from("ventes_3d_tranches").insert(rows);
  if (tr.error) {
    // No sale without its plan.
    await supabaseAdmin.from("ventes_3d").delete().eq("id", sale.id);
    throw tr.error;
  }
  await log(sale.id, viewer, "creation", `Vente créée : ${money(total)}, ${rows.length} tranche${rows.length > 1 ? "s" : ""}`);
  if (approval === "en_attente") await log(sale.id, viewer, "prix_en_attente", `Forfait sous la grille (${money(tierTotal ?? 0)}) : en attente du Fondateur`);
  if (input.prospectId) {
    await supabaseAdmin.from("staff_prospects").update({ sequence_state: "oui" }).eq("id", input.prospectId);
  }
  return { ok: true, value: sale };
}

// ── Changes on a sale ─────────────────────────────────────────────────────
export type SalePatch =
  | { action: "status"; status: SaleStatus; reason?: string | null }
  | { action: "premiere_version"; url: string; sentOn: string }
  | { action: "lien_final"; url: string; sentOn: string }
  | { action: "captation"; on: string }
  | { action: "prix"; decision: "accepte" | "refuse" }
  | { action: "vendeur"; sellerId: string }
  | { action: "contrat_signe"; path: string }
  | { action: "champs"; fields: Partial<Pick<SaleRow, "rep_name" | "rep_role" | "spaces_included" | "spaces_excluded" | "cancellation_fees" | "payment_method" | "phone" | "email">> };

export async function updateSale(viewer: Viewer, id: string, patch: SalePatch): Promise<ServiceResult<{ id: string }>> {
  const sale = check(await supabaseAdmin.from("ventes_3d").select(SALE_COLUMNS).eq("id", id).maybeSingle()) as SaleRow | null;
  if (!sale) return fail(404, "Vente introuvable.");
  const update: Partial<SaleRow> = {};
  let action: string = patch.action;
  let detail: string | null = null;
  switch (patch.action) {
    case "status": {
      if (patch.status === "annule") {
        const reason = (patch.reason ?? "").trim();
        if (!reason) return fail(400, "Donnez la raison de l’annulation.");
        update.cancel_reason = reason.slice(0, 400);
        detail = `Annulée : ${update.cancel_reason}`;
      } else {
        update.cancel_reason = null;
        detail = `Statut : ${STATUS_LABELS[patch.status]}`;
      }
      update.status = patch.status;
      break;
    }
    case "captation":
      update.capture_date = patch.on;
      if (sale.status === "signe") update.status = "captation";
      detail = `Captation faite le ${frenchDate(patch.on)}`;
      break;
    case "premiere_version":
      update.first_version_url = patch.url;
      update.first_version_sent_on = patch.sentOn;
      if (["signe", "captation"].includes(sale.status)) update.status = "premiere_version";
      detail = `Première version envoyée le ${frenchDate(patch.sentOn)}`;
      break;
    case "lien_final":
      update.final_url = patch.url;
      update.final_sent_on = patch.sentOn;
      if (sale.status !== "paye" && sale.status !== "annule") update.status = "livre";
      detail = `Lien final livré le ${frenchDate(patch.sentOn)}`;
      break;
    case "prix":
      if (!viewer.isFounder) return fail(403, "Seul le Fondateur décide d’un prix sous la grille.");
      if (sale.price_approval !== "en_attente") return fail(409, "Ce prix n’attend pas de décision.");
      update.price_approval = patch.decision;
      update.price_decided_by = viewer.id;
      update.price_decided_at = new Date().toISOString();
      detail = patch.decision === "accepte" ? `Prix accepté : ${money(Number(sale.total_fcfa))}` : "Prix refusé";
      break;
    case "vendeur":
      update.seller_id = patch.sellerId;
      detail = "Vendeur changé";
      break;
    case "contrat_signe":
      if (!patch.path.startsWith(`${id}/`)) return fail(400, "Fichier inconnu.");
      update.signed_contract_path = patch.path;
      detail = "Contrat signé ajouté";
      break;
    case "champs":
      Object.assign(update, patch.fields);
      action = "modification";
      detail = "Champs du contrat modifiés";
      break;
  }
  const res = await supabaseAdmin
    .from("ventes_3d")
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq("id", id);
  check(res);
  await log(id, viewer, action, detail);
  // After a status change, a fully paid sale stays « payé ».
  if (patch.action === "lien_final") {
    const tr = check(await supabaseAdmin.from("ventes_3d_tranches").select("*").eq("sale_id", id)) as TrancheDbRow[];
    const st = statusAfterPayment("livre", tr);
    if (st === "paye") await supabaseAdmin.from("ventes_3d").update({ status: "paye" }).eq("id", id);
  }
  return { ok: true, value: { id } };
}

export async function markPaid(
  viewer: Viewer,
  saleId: string,
  trancheId: string,
  input: PaymentInput,
): Promise<ServiceResult<{ receiptNumber: string; owed: number; amount: number }>> {
  const sale = check(await supabaseAdmin.from("ventes_3d").select("id, reference, status").eq("id", saleId).maybeSingle()) as
    | Pick<SaleRow, "id" | "reference" | "status">
    | null;
  if (!sale) return fail(404, "Vente introuvable.");
  if (sale.status === "annule") return fail(409, "Cette vente est annulée.");
  const tranche = check(await supabaseAdmin.from("ventes_3d_tranches").select("*").eq("id", trancheId).eq("sale_id", saleId).maybeSingle()) as TrancheDbRow | null;
  if (!tranche) return fail(404, "Tranche introuvable.");
  if (tranche.paid_on) return fail(409, "Cette tranche est déjà marquée payée.");
  const number = receiptNumber(sale.reference, tranche.position);
  // The filter on paid_on makes a double click harmless.
  const upd = await supabaseAdmin
    .from("ventes_3d_tranches")
    .update({
      paid_on: input.paidOn,
      paid_amount_fcfa: input.amount,
      payment_method: input.method,
      payer_reference: input.payerReference,
      receipt_number: number,
      marked_by: viewer.id,
      marked_at: new Date().toISOString(),
    })
    .eq("id", trancheId)
    .is("paid_on", null)
    .select("id");
  const changed = check(upd) as { id: string }[];
  if (!changed.length) return fail(409, "Cette tranche est déjà marquée payée.");
  const all = check(await supabaseAdmin.from("ventes_3d_tranches").select("*").eq("sale_id", saleId)) as TrancheDbRow[];
  const status = statusAfterPayment(sale.status, all);
  if (status !== sale.status) await supabaseAdmin.from("ventes_3d").update({ status, updated_at: new Date().toISOString() }).eq("id", saleId);
  await log(saleId, viewer, "paiement", `Tranche ${tranche.position} payée : ${money(input.amount)} par ${input.method}, reçu ${number}`);
  return { ok: true, value: { receiptNumber: number, owed: owed({ status }, all), amount: input.amount } };
}

// ── Contracts ──────────────────────────────────────────────────────────────
export function contractFieldsFrom(sale: SaleRow, overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    repName: sale.rep_name,
    repRole: sale.rep_role,
    spacesIncluded: sale.spaces_included,
    spacesExcluded: sale.spaces_excluded,
    cancellationFees: sale.cancellation_fees,
    paymentMethod: sale.payment_method,
    signingPlace: sale.city ?? "Ouagadougou",
    signingDate: sale.signed_on,
    roogoSignatory: null,
    ...overrides,
  };
}

export function parseContractFields(body: unknown): Partial<ContractFields> {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: Partial<ContractFields> = {};
  const keys: [keyof ContractFields, number][] = [
    ["repName", 120], ["repRole", 80], ["spacesIncluded", 600], ["spacesExcluded", 600], ["cancellationFees", 400],
    ["paymentMethod", 60], ["signingPlace", 80], ["signingDate", 10], ["roogoSignatory", 120],
  ];
  for (const [k, max] of keys) {
    if (k in b) {
      const v = typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : "";
      out[k] = v || null;
    }
  }
  if (out.signingDate && !/^\d{4}-\d{2}-\d{2}$/.test(out.signingDate)) out.signingDate = null;
  return out;
}

export async function createContractVersion(viewer: Viewer, saleId: string, overrides: Partial<ContractFields>): Promise<ServiceResult<{ version: number }>> {
  const sale = check(await supabaseAdmin.from("ventes_3d").select(SALE_COLUMNS).eq("id", saleId).maybeSingle()) as SaleRow | null;
  if (!sale) return fail(404, "Vente introuvable.");
  if (sale.price_approval === "en_attente") return fail(409, "Le prix attend l’accord du Fondateur. Le contrat sera possible après.");
  if (sale.price_approval === "refuse") return fail(409, "Le prix a été refusé. Changez le prix avant de faire le contrat.");
  const fields = contractFieldsFrom(sale, overrides);
  // The free-text parts are saved on the sale too (PRD 3.4).
  await supabaseAdmin
    .from("ventes_3d")
    .update({
      rep_name: fields.repName,
      rep_role: fields.repRole,
      spaces_included: fields.spacesIncluded,
      spaces_excluded: fields.spacesExcluded,
      cancellation_fees: fields.cancellationFees,
      payment_method: fields.paymentMethod,
      updated_at: new Date().toISOString(),
    })
    .eq("id", saleId);
  const last = check(await supabaseAdmin.from("ventes_3d_contrats").select("version").eq("sale_id", saleId).order("version", { ascending: false }).limit(1)) as { version: number }[];
  const version = (last[0]?.version ?? 0) + 1;
  check(await supabaseAdmin.from("ventes_3d_contrats").insert({ sale_id: saleId, version, fields, created_by: viewer.id }).select("id").single());
  await log(saleId, viewer, "contrat", `Contrat version ${version} créé`);
  return { ok: true, value: { version } };
}

export async function getContractVersion(saleId: string, version: number | null): Promise<{ sale: SaleRow; tranches: TrancheDbRow[]; fields: ContractFields; version: number | null } | null> {
  const sale = check(await supabaseAdmin.from("ventes_3d").select(SALE_COLUMNS).eq("id", saleId).maybeSingle()) as SaleRow | null;
  if (!sale) return null;
  const tranches = check(await supabaseAdmin.from("ventes_3d_tranches").select("*").eq("sale_id", saleId).order("position")) as TrancheDbRow[];
  let q = supabaseAdmin.from("ventes_3d_contrats").select("version, fields").eq("sale_id", saleId);
  q = version ? q.eq("version", version) : q.order("version", { ascending: false }).limit(1);
  const rows = check(await q) as { version: number; fields: ContractFields }[];
  const row = rows[0];
  return { sale, tranches, fields: row ? row.fields : contractFieldsFrom(sale), version: row?.version ?? null };
}

// ── Files (private bucket) ────────────────────────────────────────────────
export async function signedUploadFor(saleId: string, ext: string): Promise<ServiceResult<{ path: string; token: string; signedUrl: string }>> {
  const safe = ["pdf", "jpg", "jpeg", "png", "webp"].includes(ext) ? ext : null;
  if (!safe) return fail(400, "Formats acceptés : PDF, JPEG, PNG ou WebP.");
  const path = `${saleId}/contrat-signe-${Date.now()}.${safe}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail(500, "Le dépôt du fichier n’a pas pu commencer.");
  return { ok: true, value: { path, token: data.token, signedUrl: data.signedUrl } };
}

export async function signedReadUrl(path: string, seconds = 60 * 60): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error) return null;
  return data?.signedUrl ?? null;
}

/** Stores a generated PDF and returns a signed link valid 7 days (WhatsApp). */
export async function sharePdf(saleId: string, name: string, bytes: Uint8Array): Promise<string | null> {
  const path = `${saleId}/partage/${Date.now()}-${name.replace(/[^a-zA-Z0-9_.-]+/g, "-").slice(0, 80)}.pdf`;
  const up = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error) {
    console.error("[ventes-3d] share upload failed", { message: up.error.message });
    return null;
  }
  return signedReadUrl(path, 7 * 24 * 3600);
}

// ── Goals and the USD rate ────────────────────────────────────────────────
export async function setMonthGoal(viewer: Viewer, monthKey: string, target: number): Promise<ServiceResult<{ month: string }>> {
  if (!/^\d{4}-\d{2}-01$/.test(monthKey)) return fail(400, "Mois invalide.");
  if (!Number.isFinite(target) || target <= 0) return fail(400, "Indiquez un objectif en FCFA.");
  check(
    await supabaseAdmin
      .from("ventes_3d_objectifs")
      .upsert({ month: monthKey, target_fcfa: Math.round(target), set_by: viewer.id, updated_at: new Date().toISOString() })
      .select("month")
      .single(),
  );
  return { ok: true, value: { month: monthKey } };
}

export async function currentRate(): Promise<number> {
  const { data, error } = await supabaseAdmin.from("taux_usd").select("fcfa_per_usd").order("set_at", { ascending: false }).limit(1);
  if (error || !data?.length) return DEFAULT_FCFA_PER_USD;
  return Number(data[0].fcfa_per_usd) || DEFAULT_FCFA_PER_USD;
}

export type RateHistory = { ready: boolean; rate: number; history: { rate: number; at: string; who: string | null; note: string | null }[] };

export async function rateHistory(viewer: Viewer): Promise<RateHistory> {
  const res = await supabaseAdmin.from("taux_usd").select("fcfa_per_usd, set_at, set_by, note").order("set_at", { ascending: false }).limit(50);
  if (res.error) {
    if (isMissingTable(res.error)) return { ready: false, rate: DEFAULT_FCFA_PER_USD, history: [] };
    throw res.error;
  }
  const names = await peopleNames(viewer);
  const rows = res.data ?? [];
  return {
    ready: true,
    rate: rows[0] ? Number(rows[0].fcfa_per_usd) : DEFAULT_FCFA_PER_USD,
    history: rows.map((r) => ({ rate: Number(r.fcfa_per_usd), at: r.set_at, who: r.set_by ? (names.get(r.set_by) ?? null) : null, note: r.note })),
  };
}

export async function setRate(viewer: Viewer, rate: number): Promise<ServiceResult<{ rate: number }>> {
  check(await supabaseAdmin.from("taux_usd").insert({ fcfa_per_usd: rate, set_by: viewer.id }).select("id").single());
  return { ok: true, value: { rate } };
}
