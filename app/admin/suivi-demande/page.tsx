"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowClockwiseIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChartLineUpIcon,
} from "@phosphor-icons/react";
import { useStaffAccess } from "@/components/admin/StaffAccessProvider";
import { Button } from "@/components/ui/Button";
import { SCORE_BANDS } from "@/lib/demande-score";
import {
  MOVE_IN_LABELS,
  OUAGA_QUARTIERS,
  formatFcfa,
  propertyTypeLabel,
} from "@/lib/demande-options";
import {
  OPEN_QUARTIER,
  SMALL_WEEK,
  addDays,
  budgetsByType,
  dayLabel,
  filterSources,
  gaps,
  groupBy,
  inDay,
  inWeek,
  isToSort,
  requestQuartiers,
  shortDay,
  sourceCounts,
  topWithOthers,
  trend,
  weekLabel,
  weekStart,
  withPrevious,
  type DemandRow,
  type Group,
  type SupplyRow,
} from "@/lib/demand-insights";
import { DemandAccess } from "./DemandAccess";

// « Suivi de la demande »: what people ask for, today and this week, next to
// what Roogo has online. Counts only; each number opens the requests behind
// it in « Appels à biens ». PRD approved by Salif on 2026-11-29.

type View = "jour" | "semaine" | "tendance" | "acces";

const KNOWN = OUAGA_QUARTIERS as readonly string[];

const LISTING: Record<string, string> = { louer: "Louer", vendre: "Acheter" };
const BAND_LABEL: Record<string, string> = {
  today: SCORE_BANDS.today.label,
  week: SCORE_BANDS.week.label,
  auto: SCORE_BANDS.auto.label,
  none: "Sans score (équipe)",
};
const BAND_ORDER = ["today", "week", "auto", "none"];
const BAND_TONE: Record<string, string> = {
  today: "bg-primary",
  week: "bg-amber-400",
  auto: "bg-neutral-300",
  none: "bg-neutral-200",
};

const MOVE_ORDER = ["now", "this_month", "one_to_three_months", "later", "unknown"];
const moveInLabel = (k: string) => MOVE_IN_LABELS[k as keyof typeof MOVE_IN_LABELS] ?? "Non précisé";
const locationKey = (r: DemandRow) =>
  r.searcher_location === "abroad" ? r.searcher_country?.trim() || "À l'étranger" : "Au Burkina";

function href(ids: string[], label: string) {
  const short = [...new Set(ids.map((id) => id.slice(0, 8)))].join(",");
  return `/admin/demandes-de-biens?ids=${short}&suivi=${encodeURIComponent(label)}`;
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n > 1 ? many : one}`;
}

function Delta({ now, prev }: { now: number; prev?: number }) {
  if (prev === undefined) return null;
  const d = now - prev;
  return (
    <span className="whitespace-nowrap text-xs font-bold tabular-nums text-neutral-500">
      {d === 0 ? "=" : d > 0 ? `+${d}` : d} <span className="font-medium">vs {prev}</span>
    </span>
  );
}

function Bars({
  groups,
  context,
  tone = "bg-primary",
  toneFor,
  showPrev,
}: {
  groups: Group[];
  context: string;
  tone?: string;
  toneFor?: (key: string) => string;
  showPrev?: boolean;
}) {
  const max = Math.max(1, ...groups.map((g) => Math.max(g.count, g.prev ?? 0)));
  if (!groups.length) return <p className="text-sm text-neutral-400">Rien sur cette période.</p>;
  return (
    <ul className="space-y-2">
      {groups.map((g) => {
        const body = (
          <>
            <span className="truncate text-sm text-neutral-700">{g.label}</span>
            <span className="relative h-2.5 rounded-full bg-neutral-100">
              {showPrev && (g.prev ?? 0) > 0 && (
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-neutral-200"
                  style={{ width: `${((g.prev ?? 0) / max) * 100}%` }}
                />
              )}
              <span
                className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out ${toneFor?.(g.key) ?? tone}`}
                style={{ width: `${(g.count / max) * 100}%` }}
              />
            </span>
            <span className="text-right text-sm font-black tabular-nums text-neutral-900">{g.count}</span>
            {showPrev && <Delta now={g.count} prev={g.prev} />}
          </>
        );
        const grid = `grid items-center gap-3 rounded-lg px-1 py-0.5 ${
          showPrev ? "grid-cols-[minmax(0,7rem)_1fr_2rem_4.5rem] sm:grid-cols-[minmax(0,10.5rem)_1fr_2rem_4.5rem]" : "grid-cols-[minmax(0,7rem)_1fr_2rem] sm:grid-cols-[minmax(0,10.5rem)_1fr_2rem]"
        }`;
        return (
          <li key={g.key}>
            {g.count > 0 ? (
              <Link href={href(g.ids, `${g.label}, ${context}`)} className={`${grid} hover:bg-neutral-100`}>
                {body}
              </Link>
            ) : (
              <div className={grid}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="min-w-0">
      <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-neutral-500">{title}</h2>
      {note && <p className="mt-1 text-xs text-neutral-400">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Stepper({ label, onPrev, onNext, canNext }: { label: string; onPrev: () => void; onNext: () => void; canNext: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onPrev} className="rounded-full p-2 hover:bg-neutral-100" aria-label="Période précédente">
        <CaretLeftIcon size={18} weight="bold" />
      </button>
      <span className="min-w-[10rem] text-center text-sm font-bold">{label.charAt(0).toUpperCase() + label.slice(1)}</span>
      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        className="rounded-full p-2 hover:bg-neutral-100 disabled:opacity-30"
        aria-label="Période suivante"
      >
        <CaretRightIcon size={18} weight="bold" />
      </button>
    </div>
  );
}

function BigNumber({ value, label, sub, link }: { value: number; label: string; sub?: React.ReactNode; link?: string }) {
  const inner = (
    <>
      <span className="block text-4xl font-black leading-none tabular-nums text-neutral-900 sm:text-5xl">{value}</span>
      <span className="mt-1 block text-sm font-bold text-neutral-700">{label}</span>
      {sub && <span className="mt-0.5 block text-xs text-neutral-500">{sub}</span>}
    </>
  );
  return link && value > 0 ? (
    <Link href={link} className="block rounded-xl hover:bg-neutral-100">
      {inner}
    </Link>
  ) : (
    <div>{inner}</div>
  );
}

function BandStrip({ rows, context }: { rows: DemandRow[]; context: string }) {
  const groups = BAND_ORDER.map((b) => {
    const list = rows.filter((r) => r.band === b);
    return { key: b, label: BAND_LABEL[b], count: list.length, ids: list.map((r) => r.id) };
  }).filter((g) => g.count > 0);
  if (!rows.length) return <p className="text-sm text-neutral-400">Rien sur cette période.</p>;
  return (
    <div>
      <div className="flex h-4 overflow-hidden rounded-full bg-neutral-100">
        {groups.map((g) => (
          <Link
            key={g.key}
            href={href(g.ids, `${g.label}, ${context}`)}
            className={`${BAND_TONE[g.key]} transition-[width] duration-700`}
            style={{ width: `${(g.count / rows.length) * 100}%` }}
            title={`${g.label} : ${g.count}`}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
        {groups.map((g) => (
          <li key={g.key}>
            <Link href={href(g.ids, `${g.label}, ${context}`)} className="inline-flex items-center gap-2 text-sm hover:underline">
              <span className={`h-2.5 w-2.5 rounded-full ${BAND_TONE[g.key]}`} />
              <span className="text-neutral-700">{g.label}</span>
              <span className="font-black tabular-nums">{g.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SourceLine({ rows }: { rows: DemandRow[] }) {
  const c = sourceCounts(rows);
  return (
    <p className="text-xs text-neutral-500">
      {plural(c.total, "demande")} comptée{c.total > 1 ? "s" : ""} : {c.site} du site, {c.staff} saisie{c.staff > 1 ? "s" : ""} par l&apos;équipe.
    </p>
  );
}

function DayView({ rows, day, today, setDay }: { rows: DemandRow[]; day: string; today: string; setDay: (d: string) => void }) {
  const list = inDay(rows, day);
  const yesterday = inDay(rows, addDays(day, -1));
  const toSort = rows.filter(isToSort);
  const ctx = dayLabel(day);
  const q = (r: DemandRow) => requestQuartiers(r, KNOWN);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper
          label={day === today ? "Aujourd'hui" : ctx}
          onPrev={() => setDay(addDays(day, -1))}
          onNext={() => setDay(addDays(day, 1))}
          canNext={day < today}
        />
        <SourceLine rows={list} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <BigNumber
          value={list.length}
          label={day === today ? "depuis minuit" : "ce jour-là"}
          sub={<>la veille : {yesterday.length}</>}
          link={href(list.map((r) => r.id), ctx)}
        />
        <BigNumber
          value={list.filter((r) => r.band === "today").length}
          label="à appeler (70 et plus)"
          link={href(list.filter((r) => r.band === "today").map((r) => r.id), `${BAND_LABEL.today}, ${ctx}`)}
        />
        <BigNumber
          value={toSort.length}
          label="encore « À trier »"
          sub="toutes dates"
          link={href(toSort.map((r) => r.id), "À trier")}
        />
      </div>
      <Section title="Sérieux">
        <BandStrip rows={list} context={ctx} />
      </Section>
      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Quartiers">
          <Bars groups={topWithOthers(groupBy(list, q), 10)} context={ctx} />
        </Section>
        <div className="space-y-8">
          <Section title="Louer ou acheter">
            <Bars groups={groupBy(list, (r) => r.listing_type, (k) => LISTING[k] ?? k)} context={ctx} />
          </Section>
          <Section title="Type de bien">
            <Bars groups={groupBy(list, (r) => r.property_type, propertyTypeLabel)} context={ctx} />
          </Section>
        </div>
      </div>
    </div>
  );
}

function BudgetRanges({ rows, context }: { rows: DemandRow[]; context: string }) {
  const groups = budgetsByType(rows);
  if (!groups.length) return <p className="text-sm text-neutral-400">Rien sur cette période.</p>;
  return (
    <ul className="space-y-4">
      {groups.map((g) => {
        const span = Math.max(1, g.max - g.min);
        const pos = (v: number) => `${((v - g.min) / span) * 100}%`;
        return (
          <li key={g.key}>
            <Link href={href(g.ids, `${LISTING[g.listing_type] ?? g.listing_type} ${propertyTypeLabel(g.property_type)}, ${context}`)} className="block rounded-lg px-1 py-1 hover:bg-neutral-100">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-bold text-neutral-800">
                  {LISTING[g.listing_type] ?? g.listing_type} · {propertyTypeLabel(g.property_type)}
                </span>
                <span className="text-xs text-neutral-500">{plural(g.n, "demande")}</span>
              </div>
              <div className="relative mt-2 h-2.5 rounded-full bg-neutral-100">
                <span
                  className="absolute inset-y-0 rounded-full bg-primary/40"
                  style={{ left: pos(g.low), width: `calc(${pos(g.high)} - ${pos(g.low)})`, minWidth: 6 }}
                />
                <span className="absolute -top-1 h-4.5 w-1 rounded-full bg-primary" style={{ left: pos(g.median), height: 18 }} />
              </div>
              <div className="mt-1 flex justify-between text-xs tabular-nums text-neutral-500">
                <span>{formatFcfa(g.min)}</span>
                <span className="font-bold text-neutral-900">médiane {formatFcfa(g.median)}</span>
                <span>{formatFcfa(g.max)}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function GapList({ rows, supply, context }: { rows: DemandRow[]; supply: SupplyRow[]; context: string }) {
  const list = gaps(rows, supply, KNOWN).slice(0, 10);
  if (!list.length) return <p className="text-sm text-neutral-400">Rien sur cette période.</p>;
  const max = Math.max(1, ...list.map((g) => Math.max(g.requests, g.supply)));
  return (
    <ul className="space-y-2.5">
      {list.map((g) => (
        <li key={g.key}>
          <Link
            href={href(g.ids, `${g.quartier}, ${LISTING[g.listing_type] ?? g.listing_type}, ${context}`)}
            className="grid grid-cols-[1fr_auto] items-center gap-y-1.5 sm:grid-cols-[minmax(0,11rem)_1fr_auto] gap-3 rounded-lg px-1 py-0.5 hover:bg-neutral-100"
          >
            <span className="truncate text-sm text-neutral-700">
              {g.quartier} <span className="text-neutral-400">· {LISTING[g.listing_type] ?? g.listing_type}</span>
            </span>
            <span className="order-last col-span-2 space-y-1 sm:order-none sm:col-span-1">
              <span className="block h-2.5 rounded-full bg-primary" style={{ width: `${(g.requests / max) * 100}%` }} />
              <span
                className="block h-2.5 rounded-full bg-emerald-500"
                style={{ width: `${(g.supply / max) * 100}%`, minWidth: g.supply ? 6 : 0 }}
              />
            </span>
            <span className="text-right text-sm tabular-nums">
              <span className="font-black">{g.requests}</span>
              <span className="text-neutral-500"> / {g.supply} en ligne</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function WeekView({ rows, supply, week, thisWeek, setWeek }: { rows: DemandRow[]; supply: SupplyRow[]; week: string; thisWeek: string; setWeek: (w: string) => void }) {
  const list = inWeek(rows, week);
  const before = inWeek(rows, addDays(week, -7));
  const ctx = `semaine du ${weekLabel(week)}`;
  const by = (keys: (r: DemandRow) => string | string[], label?: (k: string) => string) =>
    withPrevious(groupBy(list, keys, label), groupBy(before, keys, label));
  const q = (r: DemandRow) => requestQuartiers(r, KNOWN);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper
          label={week === thisWeek ? "Cette semaine" : weekLabel(week)}
          onPrev={() => setWeek(addDays(week, -7))}
          onNext={() => setWeek(addDays(week, 7))}
          canNext={week < thisWeek}
        />
        <SourceLine rows={list} />
      </div>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <BigNumber value={list.length} label={plural(list.length, "demande").replace(/^\d+ /, "")} sub={<>semaine d&apos;avant : {before.length}</>} link={href(list.map((r) => r.id), ctx)} />
        {list.length < SMALL_WEEK && (
          <p className="max-w-sm pb-1 text-xs text-neutral-500">
            Moins de {SMALL_WEEK} demandes : lisez ces chiffres comme des signaux, pas comme une tendance.
          </p>
        )}
      </div>
      <Section title="Demande et biens en ligne, par quartier" note="Orange : demandes de la semaine. Vert : biens en ligne du même genre (louer ou acheter). Les plus gros écarts d'abord.">
        <GapList rows={list} supply={supply} context={ctx} />
      </Section>
      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Quartiers" note="Gris clair : la semaine d'avant.">
          <Bars groups={topWithOthers(by(q).filter((g) => g.count > 0 || (g.prev ?? 0) > 0), 10)} context={ctx} showPrev />
        </Section>
        <div className="space-y-8">
          <Section title="Louer ou acheter">
            <Bars groups={by((r) => r.listing_type, (k) => LISTING[k] ?? k)} context={ctx} showPrev />
          </Section>
          <Section title="Type de bien">
            <Bars groups={by((r) => r.property_type, propertyTypeLabel)} context={ctx} showPrev />
          </Section>
        </div>
        <Section title="Quand">
          <Bars
            groups={by((r) => r.move_in ?? "unknown", moveInLabel).sort((a, b) => MOVE_ORDER.indexOf(a.key) - MOVE_ORDER.indexOf(b.key))}
            context={ctx}
            showPrev
          />
        </Section>
        <Section title="Sérieux">
          <Bars
            groups={by((r) => r.band, (k) => BAND_LABEL[k] ?? k).sort((a, b) => BAND_ORDER.indexOf(a.key) - BAND_ORDER.indexOf(b.key))}
            context={ctx}
            toneFor={(k) => BAND_TONE[k]}
            showPrev
          />
        </Section>
        <Section title="D'où viennent les demandes">
          <Bars groups={by(locationKey)} context={ctx} showPrev />
        </Section>
        <Section title="Budgets" note="Barre : la moitié du milieu des budgets. Trait : la médiane.">
          <BudgetRanges rows={list} context={ctx} />
        </Section>
      </div>
    </div>
  );
}

function TrendView({ rows, thisWeek }: { rows: DemandRow[]; thisWeek: string }) {
  const [focus, setFocus] = useState("all");
  const quartiers = useMemo(
    () => groupBy(rows, (r) => requestQuartiers(r, KNOWN)).map((g) => g.key).filter((k) => k !== OPEN_QUARTIER),
    [rows],
  );
  const types = useMemo(() => groupBy(rows, (r) => r.property_type).map((g) => g.key), [rows]);
  const keep = (r: DemandRow) => {
    if (focus === "all") return true;
    const [kind, value] = focus.split("|");
    return kind === "q" ? requestQuartiers(r, KNOWN).includes(value) : r.property_type === value;
  };
  const points = trend(rows, thisWeek, 12, keep);
  const max = Math.max(1, ...points.map((p) => p.count));
  const focusLabel = focus === "all" ? "toutes les demandes" : focus.split("|")[0] === "q" ? focus.split("|")[1] : propertyTypeLabel(focus.split("|")[1]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold">12 dernières semaines</p>
        <select
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium"
        >
          <option value="all">Toutes les demandes</option>
          <optgroup label="Quartier">
            {quartiers.map((k) => (
              <option key={k} value={`q|${k}`}>
                {k}
              </option>
            ))}
          </optgroup>
          <optgroup label="Type de bien">
            {types.map((k) => (
              <option key={k} value={`t|${k}`}>
                {propertyTypeLabel(k)}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="flex h-56 items-end gap-1.5 sm:gap-3">
        {points.map((p) => {
          const bar = (
            <>
              <span className="text-xs font-black tabular-nums text-neutral-900">{p.count || ""}</span>
              <span
                className={`w-full rounded-t-lg transition-[height] duration-700 ease-out ${p.week === thisWeek ? "bg-primary" : "bg-primary/45"}`}
                style={{ height: `${(p.count / max) * 100}%`, minHeight: p.count ? 4 : 2 }}
              />
            </>
          );
          return p.count ? (
            <Link
              key={p.week}
              href={href(p.ids, `${focusLabel}, semaine du ${weekLabel(p.week)}`)}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1 rounded-t-lg hover:opacity-80"
              title={`Semaine du ${weekLabel(p.week)} : ${p.count}`}
            >
              {bar}
            </Link>
          ) : (
            <div key={p.week} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              {bar}
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 sm:gap-3">
        {points.map((p, i) => (
          <span key={p.week} className="flex-1 text-center text-[10px] text-neutral-500 sm:text-xs">
            {i % 2 === 1 || points.length < 8 ? shortDay(p.week) : ""}
          </span>
        ))}
      </div>
      <p className="text-xs text-neutral-500">Chaque barre est une semaine du lundi au dimanche. Touchez une barre pour ouvrir ses demandes.</p>
    </div>
  );
}

export default function SuiviDemandePage() {
  const { can, level } = useStaffAccess();
  const allowed = can("demand.view");
  const manages = level === "founder" || level === "director";
  const [data, setData] = useState<{ today: string; requests: DemandRow[]; supply: SupplyRow[] } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>("jour");
  const [includeStaff, setIncludeStaff] = useState(true);
  const [day, setDay] = useState("");
  const [week, setWeek] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/suivi-demande", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Chargement impossible (${res.status}).`);
      setData(body);
      setDay((d) => d || body.today);
      setWeek((w) => w || weekStart(body.today));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chargement impossible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) {
    return (
      <div className="py-20 text-center">
        <p className="text-lg font-bold">Vous n&apos;avez pas accès au suivi de la demande.</p>
        <p className="mt-1 text-sm text-neutral-500">Le Fondateur ou le Directeur peut vous le donner.</p>
      </div>
    );
  }

  const rows = data ? filterSources(data.requests, includeStaff) : [];
  const tabs: { id: View; label: string }[] = [
    { id: "jour", label: "Aujourd'hui" },
    { id: "semaine", label: "Cette semaine" },
    { id: "tendance", label: "Tendance" },
    ...(manages ? [{ id: "acces" as View, label: "Accès" }] : []),
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <ChartLineUpIcon size={32} className="text-primary" />
          <div>
            <h1 className="text-3xl font-black">Suivi de la demande</h1>
            <p className="mt-1 text-sm text-neutral-500">Ce que les gens cherchent, à côté de ce que Roogo a en ligne.</p>
          </div>
        </div>
        <Button variant="outline" onClick={load} disabled={loading} aria-label="Actualiser">
          <ArrowClockwiseIcon size={20} />
        </Button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="-mx-1 flex max-w-full gap-1 overflow-x-auto rounded-full bg-neutral-100 p-1" aria-label="Vues">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setView(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition ${
                view === t.id ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-800"
              }`}
              aria-pressed={view === t.id}
            >
              {t.label}
            </button>
          ))}
        </nav>
        {view !== "acces" && (
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            <input type="checkbox" checked={includeStaff} onChange={(e) => setIncludeStaff(e.target.checked)} className="h-4 w-4 accent-primary" />
            Inclure les demandes saisies par l&apos;équipe
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm font-bold text-red-600">
          {error}
        </p>
      )}
      {loading && !data && <p className="text-sm text-neutral-500">Chargement…</p>}

      <div className="rounded-3xl bg-white p-5 md:p-8">
        {view === "acces" && manages ? (
          <DemandAccess />
        ) : data ? (
          view === "jour" ? (
            <DayView rows={rows} day={day} today={data.today} setDay={setDay} />
          ) : view === "semaine" ? (
            <WeekView rows={rows} supply={data.supply} week={week} thisWeek={weekStart(data.today)} setWeek={setWeek} />
          ) : (
            <TrendView rows={rows} thisWeek={weekStart(data.today)} />
          )
        ) : null}
      </div>
      <p className="text-xs text-neutral-400">
        Les chiffres ne montrent ni nom ni numéro. Ouvrir un chiffre mène aux demandes dans « Appels à biens ».
      </p>
    </div>
  );
}
