"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { MagnifyingGlassIcon, PlusIcon } from "@phosphor-icons/react";
import type { SaleListItem } from "@/lib/ventes-3d/server";
import { cn } from "@/lib/utils";
import { useEntrance } from "@/components/admin/team/ui";
import { Amount, CurrencySwitch, useMoney } from "./currency";
import { inputClass, primaryButton } from "./shell";

type Tab = "toutes" | "execution" | "payees" | "annulees";
const TABS: { id: Tab; label: string }[] = [
  { id: "toutes", label: "Toutes" },
  { id: "execution", label: "En cours" },
  { id: "payees", label: "Payées" },
  { id: "annulees", label: "Annulées" },
];

const STATUS_TONE: Record<SaleListItem["status"], string> = {
  signe: "bg-[#E1EFF8] text-[#1F5F80]",
  captation: "bg-[#F7E4D3] text-[#8A4924]",
  premiere_version: "bg-[#F7E4D3] text-[#8A4924]",
  livre: "bg-[#FCEFD4] text-[#6E4300]",
  paye: "bg-[#E3F1E6] text-[#245C33]",
  annule: "bg-[#EEEBE7] text-[#4A4540]",
};

export function SalesList({ sales, yearCollected, yearLabel }: { sales: SaleListItem[]; yearCollected: number; yearLabel: string }) {
  const [tab, setTab] = useState<Tab>("toutes");
  const [seller, setSeller] = useState("");
  const [query, setQuery] = useState("");
  const { format } = useMoney();
  const root = useRef<HTMLDivElement>(null);

  const sellers = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sales) if (s.sellerId && s.sellerName) map.set(s.sellerId, s.sellerName);
    return [...map.entries()];
  }, [sales]);

  const shown = sales.filter((s) => {
    if (tab === "execution" && !s.inExecution) return false;
    if (tab === "payees" && s.status !== "paye") return false;
    if (tab === "annulees" && s.status !== "annule") return false;
    if (seller && s.sellerId !== seller) return false;
    const q = query.trim().toLowerCase();
    if (q && !`${s.establishment} ${s.place} ${s.reference}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const owed = sales.reduce((a, s) => a + s.owed, 0);
  const signed = sales.filter((s) => s.status !== "annule").length;
  useEntrance(root, "[data-enter]", [tab, seller, query]);

  return (
    <div ref={root}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Visites 3D</p>
          <h1 className="mt-1 text-[34px] font-black leading-none tracking-tight sm:text-[44px]">Ventes 3D</h1>
        </div>
        <div className="flex items-center gap-3">
          <CurrencySwitch />
          <Link href="/admin/ventes-3d/nouvelle" className={primaryButton}>
            <PlusIcon size={18} weight="bold" /> Nouvelle vente
          </Link>
        </div>
      </header>

      <section aria-label="Totaux" className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Encaissé, {yearLabel}</p>
          <Amount fcfa={yearCollected} className="mt-1 block text-[34px] font-black leading-none text-[#2F7D4A] sm:text-[44px]" />
        </div>
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">À recevoir</p>
          <Amount fcfa={owed} className="mt-1 block text-[34px] font-black leading-none text-[#C96A2E] sm:text-[44px]" />
        </div>
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Ventes signées</p>
          <p className="mt-1 text-[34px] font-black leading-none sm:text-[44px]">{signed}</p>
        </div>
      </section>

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Statut" className="inline-flex flex-wrap gap-1 rounded-full bg-[#EEE6DC] p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn("h-9 rounded-full px-4 text-sm font-extrabold", tab === t.id ? "bg-white text-[#1F1A16] shadow-sm" : "text-[#6B625B]")}
            >
              {t.label}
            </button>
          ))}
        </div>
        {sellers.length > 1 && (
          <select aria-label="Vendeur" value={seller} onChange={(e) => setSeller(e.target.value)} className={cn(inputClass, "h-11 w-auto")}>
            <option value="">Tous les vendeurs</option>
            {sellers.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        )}
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">Chercher</span>
          <MagnifyingGlassIcon size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A7F75]" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Établissement, quartier, V3D-…" className={cn(inputClass, "pl-10")} />
        </label>
      </div>

      <ul className="mt-6 space-y-3">
        {shown.map((s) => {
          const pct = s.total > 0 ? Math.min(100, Math.round((s.collected / s.total) * 100)) : 0;
          return (
            <li key={s.id} data-enter>
              <Link href={`/admin/ventes-3d/${s.id}`} className="block rounded-[22px] bg-white px-5 py-4 transition-transform hover:-translate-y-0.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold tracking-[0.06em] text-[#8A7F75]">{s.reference}{s.sellerName ? ` · ${s.sellerName}` : ""}</p>
                    <p className="truncate text-lg font-extrabold">{s.establishment}</p>
                    <p className="truncate text-sm font-medium text-[#6B625B]">{s.place}</p>
                  </div>
                  <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-extrabold", STATUS_TONE[s.status])}>{s.statusLabel}</span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#EEE6DC]" aria-hidden="true">
                  <div className="h-full rounded-full bg-[#2F7D4A]" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-bold">
                    {format(s.collected)} <span className="font-medium text-[#6B625B]">sur {format(s.total)}</span>
                  </span>
                  <span className={cn("font-semibold", s.priceApproval === "en_attente" ? "text-[#8E2A1E]" : "text-[#6B625B]")}>{s.nextLine}</span>
                </div>
              </Link>
            </li>
          );
        })}
        {shown.length === 0 && <li className="py-10 text-center text-sm font-semibold text-[#6B625B]">Aucune vente ici.</li>}
      </ul>
    </div>
  );
}
