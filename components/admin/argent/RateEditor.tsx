"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { frenchDate, money, parseRate } from "@/lib/ventes-3d/core";
import { callApi } from "@/components/admin/team/ui";
import { Field, inputClass, primaryButton } from "./shell";

const EXAMPLE = 250_000;

export function RateEditor({ rate, history }: { rate: number; history: { rate: number; at: string; who: string | null }[] }) {
  const router = useRouter();
  const [value, setValue] = useState(String(rate));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const next = parseRate(value);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (next === null) return;
    setBusy(true);
    setError(null);
    try {
      await callApi("/api/admin/taux-usd", { method: "POST", body: JSON.stringify({ rate: next }) });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-10">
      <header>
        <p className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Devise</p>
        <h1 className="mt-1 text-[34px] font-black leading-none tracking-tight sm:text-[44px]">1 USD = {rate} FCFA</h1>
        <p className="mt-3 text-[15px] font-medium text-[#6B625B]">
          Les montants restent en FCFA. Ce taux sert seulement à les lire en USD, arrondis au dollar. Exemple : {money(EXAMPLE)} = {money(EXAMPLE, "USD", rate)}.
        </p>
      </header>

      <form onSubmit={save} className="space-y-4">
        <Field label="Nouveau taux (FCFA pour 1 USD)" hint="Entre 100 et 2 000.">
          <input value={value} onChange={(e) => { setValue(e.target.value); setSaved(false); }} inputMode="numeric" className={inputClass} />
        </Field>
        {next !== null && next !== rate && (
          <p className="text-sm font-semibold text-[#4A4540]">Avec ce taux, {money(EXAMPLE)} se lira {money(EXAMPLE, "USD", next)}.</p>
        )}
        {error && <p role="alert" className="rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">{error}</p>}
        {saved && <p role="status" className="text-sm font-bold text-[#245C33]">Taux enregistré. Toute l’équipe le voit au prochain chargement.</p>}
        <button type="submit" disabled={busy || next === null || next === rate} className={primaryButton}>Enregistrer le taux</button>
      </form>

      {history.length > 0 && (
        <section>
          <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Historique</h2>
          <ol className="mt-3 space-y-2">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-base font-extrabold">1 USD = {h.rate} FCFA</span>
                <span className="font-medium text-[#6B625B]">{frenchDate(h.at.slice(0, 10))}{h.who ? `, ${h.who}` : ", valeur de départ"}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
