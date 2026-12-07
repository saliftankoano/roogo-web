"use client";

// Accueil, money first (PRD « Accueil argent d'abord »): for the Fondateur and
// the Directeur (finances.view), the 3D money card and one grouped social
// card, above the briefing. Every amount carries its currency.

import Link from "next/link";
import gsap from "gsap";
import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, PlusIcon } from "@phosphor-icons/react";
import type { MoneySummary } from "@/lib/ventes-3d/server";
import type { FollowersSummary } from "@/lib/argent/followers-server";
import type { PeriodKind } from "@/lib/ventes-3d/core";
import { cn } from "@/lib/utils";
import { callApi, prefersReducedMotion } from "@/components/admin/team/ui";
import { NetworkIcon } from "@/app/admin/studio/calendrier/NetworkIcons";
import { Amount, CurrencyProvider, CurrencySwitch, useMoney } from "./currency";

const PERIODS: { id: PeriodKind; label: string }[] = [
  { id: "mois", label: "Mois" },
  { id: "trimestre", label: "Trimestre" },
  { id: "annee", label: "Année" },
];

const NETWORK_OF = {
  tiktok_followers: "tiktok",
  facebook_followers: "facebook",
  instagram_followers: "instagram",
  youtube_subscribers: "youtube",
} as const;

const count = (n: number) => new Intl.NumberFormat("fr-FR").format(n).replace(/ | /g, " ");

export function MoneyFirst({ summary, followers, isFounder }: { summary: MoneySummary | null; followers: FollowersSummary | null; isFounder: boolean }) {
  return (
    <CurrencyProvider initialRate={summary?.rate}>
      <div data-anim className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <MoneyCard initial={summary} isFounder={isFounder} />
        <SocialCard followers={followers} />
      </div>
    </CurrencyProvider>
  );
}

function MoneyCard({ initial, isFounder }: { initial: MoneySummary | null; isFounder: boolean }) {
  const [period, setPeriod] = useState<PeriodKind>("mois");
  const [s, setS] = useState<MoneySummary | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const { format } = useMoney();
  const bar = useRef<HTMLDivElement>(null);

  async function load(p: PeriodKind) {
    setPeriod(p);
    setError(null);
    try {
      const res = await callApi<{ summary: MoneySummary }>(`/api/admin/ventes-3d/resume?periode=${p}`);
      setS(res.summary);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const goal = s?.goal;
  const goalPct = goal?.target ? Math.min(100, Math.round((goal.collected / goal.target) * 100)) : 0;
  useEffect(() => {
    if (!bar.current || prefersReducedMotion()) return;
    const t = gsap.fromTo(bar.current, { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: "power3.out", transformOrigin: "left center", delay: 0.2 });
    return () => {
      t.kill();
    };
  }, [goalPct]);

  if (!s || !s.ready) {
    return (
      <section aria-label="Argent des visites 3D" className="rounded-[26px] bg-white px-5 py-5">
        <p className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Visites 3D</p>
        <p className="mt-2 text-sm font-semibold text-[#6E4300]">{s ? "La migration 119 est à lancer pour suivre l’argent des visites 3D." : "L’argent des visites 3D n’a pas pu se charger."}</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="argent-3d" className="rounded-[26px] bg-white px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="argent-3d" className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Visites 3D · {s.periodLabel}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Période" className="inline-flex rounded-full bg-[#F4EEE6] p-[3px]">
            {PERIODS.map((p) => (
              <button key={p.id} type="button" role="tab" aria-selected={period === p.id} onClick={() => load(p.id)} className={cn("h-9 rounded-full px-3 text-xs font-extrabold lg:h-8", period === p.id ? "bg-white text-[#C96A2E] shadow-[0_1px_3px_rgba(31,26,22,0.12)]" : "text-[#6B625B]")}>
                {p.label}
              </button>
            ))}
          </div>
          <CurrencySwitch />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4">
        <div>
          <p className="text-xs font-extrabold text-[#6B625B]">Encaissé</p>
          <Amount fcfa={s.collected} className="mt-1 block text-[34px] font-black leading-none text-[#2F7D4A] sm:text-[46px]" />
        </div>
        <div>
          <p className="text-xs font-extrabold text-[#6B625B]">À recevoir</p>
          <Amount fcfa={s.owed} className="mt-1 block text-[34px] font-black leading-none text-[#C96A2E] sm:text-[46px]" />
          <p className="mt-1 text-xs font-semibold text-[#8A7F75]">sur les contrats signés</p>
        </div>
      </div>

      <p className="mt-4 text-sm font-semibold text-[#4A4540]">
        {s.signedCount} {s.signedCount > 1 ? "visites signées" : "visite signée"} · {s.delivered} {s.delivered > 1 ? "livrées" : "livrée"} · {s.toFilm} à filmer
      </p>
      {s.next && (
        <Link href={`/admin/ventes-3d/${s.next.saleId}`} className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm font-extrabold text-[#1F1A16] hover:text-[#C96A2E]">
          {s.next.due ? "À encaisser" : "Prochain paiement"} : {format(s.next.amount)}, {s.next.establishment}, {s.next.when}
          <ArrowRightIcon size={14} weight="bold" />
        </Link>
      )}

      <div className="mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-extrabold">Objectif de {s.goal.monthLabel}</span>
          {s.goal.target ? (
            <span className="font-semibold text-[#4A4540]">{format(s.goal.collected)} sur {format(s.goal.target)}</span>
          ) : (
            <span className="font-semibold text-[#8A7F75]">{isFounder ? "à fixer" : "à fixer par le Fondateur"}</span>
          )}
        </div>
        {s.goal.target ? (
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#F4EEE6]" aria-hidden="true">
            <div ref={bar} className="h-full rounded-full bg-[#C96A2E]" style={{ width: `${goalPct}%` }} />
          </div>
        ) : null}
        {isFounder && <GoalSetter current={s.goal.target} onSaved={() => load(period)} />}
      </div>

      {s.collectedFromBookings > 0 && (
        <p className="mt-3 text-xs font-semibold text-[#8A7F75]">Dont {format(s.collectedFromBookings)} de visites 3D réservées dans l’appli.</p>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#8E2A1E]">{error}</p>}

      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/admin/ventes-3d/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-full bg-[#C96A2E] px-5 text-sm font-extrabold text-white hover:bg-[#A8521D]">
          <PlusIcon size={16} weight="bold" /> Nouvelle vente
        </Link>
        <Link href="/admin/ventes-3d" className="inline-flex h-11 items-center gap-2 rounded-full bg-[#F4EEE6] px-5 text-sm font-extrabold text-[#1F1A16] hover:bg-[#EEE6DC]">
          Toutes les ventes
        </Link>
      </div>
    </section>
  );
}

function GoalSetter({ current, onSaved }: { current: number | null; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(current ? String(current) : "");
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex min-h-10 items-center text-xs font-extrabold text-[#C96A2E]">
        {current ? "Changer l’objectif" : "Fixer l’objectif du mois"}
      </button>
    );
  }
  const month = `${new Date().toISOString().slice(0, 7)}-01`;
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await callApi("/api/admin/ventes-3d/objectif", { method: "PUT", body: JSON.stringify({ month, target: value }) });
          setOpen(false);
          onSaved();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label className="sr-only" htmlFor="objectif-3d">Objectif en FCFA</label>
      <input id="objectif-3d" value={value} onChange={(e) => setValue(e.target.value)} inputMode="numeric" placeholder="Montant en FCFA" className="h-10 w-44 rounded-xl bg-[#F6F1EA] px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-[#C96A2E]" />
      <button type="submit" className="h-10 rounded-full bg-[#1F1A16] px-4 text-xs font-extrabold text-white">Enregistrer</button>
      <button type="button" onClick={() => setOpen(false)} className="h-10 px-2 text-xs font-bold text-[#6B625B]">Annuler</button>
      {error && <span role="alert" className="w-full text-xs font-semibold text-[#8E2A1E]">{error}</span>}
    </form>
  );
}

function SocialCard({ followers }: { followers: FollowersSummary | null }) {
  return (
    <Link href="/admin/studio/ce-qui-marche" aria-label="Nos réseaux, voir ce qui marche" className="group block rounded-[26px] bg-white px-5 py-5 text-[#1F1A16] sm:px-6">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Nos réseaux</h2>
        <ArrowRightIcon size={18} weight="bold" className="text-[#6B625B] transition-transform group-hover:translate-x-1" />
      </div>
      {followers ? (
        <>
          <p className="mt-4 text-[40px] font-black leading-none tabular-nums sm:text-[46px]">{count(followers.total)}</p>
          <p className="mt-1 text-sm font-semibold text-[#4A4540]">
            abonnés au total{followers.gain30 > 0 ? `, +${count(followers.gain30)} en 30 jours` : ""}
          </p>
          <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3">
            {followers.networks.map((n) => (
              <li key={n.metric} className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F4EEE6]">
                  <NetworkIcon network={NETWORK_OF[n.metric]} size={18} label={false} />
                </span>
                <span className="min-w-0">
                  <span className="block text-base font-extrabold leading-tight tabular-nums">{n.value === null ? "Non relevé" : count(n.value)}</span>
                  {n.gain30 !== null && n.gain30 !== 0 && (
                    <span className={cn("block text-[11px] font-bold", n.gain30 > 0 ? "text-[#2F7D4A]" : "text-[#8E2A1E]")}>{n.gain30 > 0 ? "+" : ""}{count(n.gain30)} en 30 j</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {followers.bestFormat && (
            <p className="mt-5 text-sm font-semibold text-[#4A4540]">
              Ce qui marche en ce moment : <span className="font-extrabold text-[#8A4924]">{followers.bestFormat.label}</span>
              {followers.bestFormat.avgViews !== null ? `, ${count(followers.bestFormat.avgViews)} vues en moyenne sur 30 jours.` : "."}
            </p>
          )}
        </>
      ) : (
        <p className="mt-4 text-sm font-semibold text-[#4A4540]">Les abonnés n’ont pas pu se charger.</p>
      )}
    </Link>
  );
}
