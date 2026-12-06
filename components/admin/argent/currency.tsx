"use client";

// FCFA/USD reading switch (PRD « Montants en FCFA ou en USD »). The choice is
// remembered on this device; the rate comes from /api/admin/taux-usd (set by
// the Fondateur, 550 by default). Amounts are always stored in FCFA: USD is
// only a reading, rounded to the dollar, and the currency is always written.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { DEFAULT_FCFA_PER_USD, money, moneyNumber, type Currency } from "@/lib/ventes-3d/core";

const STORAGE_KEY = "roogo-admin-devise";

type MoneyContext = {
  currency: Currency;
  rate: number;
  setCurrency: (c: Currency) => void;
  /** "250 000 FCFA" or "455 USD". */
  format: (fcfa: number) => string;
  /** The number alone, for big figures where the currency sits in a smaller span. */
  number: (fcfa: number) => string;
};

const Ctx = createContext<MoneyContext | null>(null);

export function CurrencyProvider({ children, initialRate }: { children: React.ReactNode; initialRate?: number }) {
  const [currency, setCurrencyState] = useState<Currency>("FCFA");
  const [rate, setRate] = useState(initialRate ?? DEFAULT_FCFA_PER_USD);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "USD") setCurrencyState("USD");
    } catch {
      /* private mode: stay in FCFA */
    }
    if (initialRate) return;
    let cancelled = false;
    fetch("/api/admin/taux-usd")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!cancelled && body && typeof body.rate === "number") setRate(body.rate);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialRate]);

  const setCurrency = useCallback((c: Currency) => {
    setCurrencyState(c);
    try {
      window.localStorage.setItem(STORAGE_KEY, c);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<MoneyContext>(
    () => ({
      currency,
      rate,
      setCurrency,
      format: (fcfa) => money(fcfa, currency, rate),
      number: (fcfa) => moneyNumber(fcfa, currency, rate),
    }),
    [currency, rate, setCurrency],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Works outside a provider too (FCFA at the default rate). */
export function useMoney(): MoneyContext {
  const ctx = useContext(Ctx);
  if (ctx) return ctx;
  return {
    currency: "FCFA",
    rate: DEFAULT_FCFA_PER_USD,
    setCurrency: () => undefined,
    format: (fcfa) => money(fcfa),
    number: (fcfa) => moneyNumber(fcfa, "FCFA", DEFAULT_FCFA_PER_USD),
  };
}

/** Big figure with its currency in a smaller weight right after it. */
export function Amount({ fcfa, className, unitClassName }: { fcfa: number; className?: string; unitClassName?: string }) {
  const { number, currency } = useMoney();
  return (
    <span className={cn("tabular-nums", className)}>
      {number(fcfa)}
      <span className={cn("ml-1 text-[0.5em] font-bold tracking-wide opacity-70", unitClassName)}>{currency}</span>
    </span>
  );
}

export function CurrencySwitch({ className }: { className?: string }) {
  const { currency, setCurrency, rate } = useMoney();
  return (
    <div className={cn("inline-flex items-center gap-2", className)}>
      <div role="radiogroup" aria-label="Devise d’affichage" className="inline-flex rounded-full bg-[#EEE6DC] p-1">
        {(["FCFA", "USD"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={currency === c}
            onClick={() => setCurrency(c)}
            className={cn(
              "h-8 min-w-[56px] rounded-full px-3 text-xs font-extrabold transition-colors",
              currency === c ? "bg-[#1F1A16] text-white" : "text-[#6B625B] hover:text-[#1F1A16]",
            )}
          >
            {c}
          </button>
        ))}
      </div>
      {currency === "USD" && <span className="text-[11px] font-semibold text-[#6B625B]">1 USD = {rate} FCFA</span>}
    </div>
  );
}
