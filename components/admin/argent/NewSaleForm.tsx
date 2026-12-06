"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { PlusIcon, TrashIcon } from "@phosphor-icons/react";
import {
  PAYMENT_METHODS,
  PLAN_KINDS,
  PLAN_LABELS,
  PLAN_PRESETS,
  TRIGGERS,
  TRIGGER_LABELS,
  needsPriceApproval,
  percentTotal,
  splitAmounts,
  tierPrice,
  type PlanKind,
  type PlanStep,
  type Trigger,
} from "@/lib/ventes-3d/core";
import { cn } from "@/lib/utils";
import { callApi } from "@/components/admin/team/ui";
import { Amount, useMoney } from "./currency";
import { CabaneRoogo } from "./CabaneRoogo";
import { Field, inputClass, primaryButton } from "./shell";

const today = () => new Date().toISOString().slice(0, 10);
const num = (v: string) => {
  const n = Number(v.replace(/[\s  ]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
};

export function NewSaleForm({ people, me }: { people: { id: string; name: string }[]; me: string }) {
  const router = useRouter();
  const { format } = useMoney();
  const [f, setF] = useState({
    establishment: "",
    activity: "",
    repName: "",
    repRole: "",
    phone: "",
    email: "",
    city: "Ouagadougou",
    quartier: "",
    landmark: "",
    mapsUrl: "",
    captureDate: "",
    arrivalTime: "",
    spacesIncluded: "",
    spacesExcluded: "",
    spaceCount: "",
    pathOption: "",
    travel: "",
    packageTotal: "",
    packageReason: "",
    paymentMethod: "",
    sellerId: people.some((p) => p.id === me) ? me : "",
    signedOn: today(),
    source: "",
  });
  const [behindScenes, setBehindScenes] = useState(false);
  const [priceMode, setPriceMode] = useState<"grille" | "forfait">("grille");
  const [planKind, setPlanKind] = useState<PlanKind>("50_50");
  const [steps, setSteps] = useState<PlanStep[]>([
    { percent: 50, trigger: "signature" },
    { percent: 50, trigger: "lien_final" },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const spaces = num(f.spaceCount);
  const tier = spaces > 0 ? tierPrice(spaces, num(f.pathOption), num(f.travel)) : null;
  const total = priceMode === "forfait" ? num(f.packageTotal) : (tier ?? 0);
  const waits = priceMode === "forfait" && total > 0 && needsPriceApproval(total, tier);
  const planSteps = planKind === "personnalise" ? steps : PLAN_PRESETS[planKind];
  const amounts = useMemo(() => (total > 0 && percentTotal(planSteps) === 100 ? splitAmounts(total, planSteps.map((s) => s.percent)) : []), [total, planSteps]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await callApi<{ id: string }>("/api/admin/ventes-3d", {
        method: "POST",
        body: JSON.stringify({ ...f, behindScenes, priceMode, planKind, steps: planKind === "personnalise" ? steps : undefined }),
      });
      router.push(`/admin/ventes-3d/${res.id}?nouvelle=1`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (busy && !error) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <CabaneRoogo state="attente" size={120} label="On enregistre la vente…" />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-10">
      <header>
        <h1 className="text-[34px] font-black leading-none tracking-tight sm:text-[40px]">Nouvelle vente 3D</h1>
        <p className="mt-2 text-sm font-medium text-[#6B625B]">Le client a dit oui. On note qui, où, combien et comment il paie.</p>
      </header>

      <section className="space-y-4">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#C96A2E]">Le client</h2>
        <Field label="Établissement"><input required value={f.establishment} onChange={set("establishment")} className={inputClass} placeholder="Espace Comi" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Activité"><input value={f.activity} onChange={set("activity")} className={inputClass} placeholder="Restaurant, hôtel, salle…" /></Field>
          <Field label="Téléphone"><input value={f.phone} onChange={set("phone")} className={inputClass} inputMode="tel" placeholder="+226 …" /></Field>
          <Field label="Représentant"><input value={f.repName} onChange={set("repName")} className={inputClass} /></Field>
          <Field label="Fonction du représentant"><input value={f.repRole} onChange={set("repRole")} className={inputClass} placeholder="Gérant" /></Field>
          <Field label="E-mail"><input value={f.email} onChange={set("email")} className={inputClass} type="email" /></Field>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#C96A2E]">Le lieu et la captation</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ville"><input value={f.city} onChange={set("city")} className={inputClass} /></Field>
          <Field label="Quartier"><input value={f.quartier} onChange={set("quartier")} className={inputClass} /></Field>
          <Field label="Repère"><input value={f.landmark} onChange={set("landmark")} className={inputClass} placeholder="Près du château d’eau" /></Field>
          <Field label="Lien Google Maps"><input value={f.mapsUrl} onChange={set("mapsUrl")} className={inputClass} placeholder="https://…" /></Field>
          <Field label="Date de captation"><input type="date" value={f.captureDate} onChange={set("captureDate")} className={inputClass} /></Field>
          <Field label="Heure d’arrivée"><input type="time" value={f.arrivalTime} onChange={set("arrivalTime")} className={inputClass} /></Field>
        </div>
        <Field label="Espaces inclus"><textarea value={f.spacesIncluded} onChange={set("spacesIncluded")} rows={2} className={cn(inputClass, "h-auto py-2")} /></Field>
        <Field label="Espaces exclus"><textarea value={f.spacesExcluded} onChange={set("spacesExcluded")} rows={2} className={cn(inputClass, "h-auto py-2")} /></Field>
      </section>

      <section className="space-y-4">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#C96A2E]">Le prix</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nombre d’espaces" hint="15 000 FCFA par espace jusqu’à 5, puis 10 000 FCFA"><input value={f.spaceCount} onChange={set("spaceCount")} className={inputClass} inputMode="numeric" /></Field>
          <Field label="Option parcours (FCFA)"><input value={f.pathOption} onChange={set("pathOption")} className={inputClass} inputMode="numeric" placeholder="0" /></Field>
          <Field label="Déplacement (FCFA)"><input value={f.travel} onChange={set("travel")} className={inputClass} inputMode="numeric" placeholder="0" /></Field>
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={behindScenes} onChange={(e) => setBehindScenes(e.target.checked)} className="h-5 w-5 accent-[#C96A2E]" />
          Le client accepte qu’on filme les coulisses pour nos réseaux
        </label>
        <div role="radiogroup" aria-label="Mode de prix" className="inline-flex rounded-full bg-[#EEE6DC] p-1">
          {(["grille", "forfait"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={priceMode === m} onClick={() => setPriceMode(m)} className={cn("h-9 rounded-full px-4 text-sm font-extrabold", priceMode === m ? "bg-white shadow-sm" : "text-[#6B625B]")}>
              {m === "grille" ? "Prix de la grille" : "Forfait"}
            </button>
          ))}
        </div>
        {priceMode === "forfait" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Montant du forfait (FCFA)"><input value={f.packageTotal} onChange={set("packageTotal")} className={inputClass} inputMode="numeric" /></Field>
            <Field label="Pourquoi ce forfait"><input value={f.packageReason} onChange={set("packageReason")} className={inputClass} placeholder="Tout le site en une fois" /></Field>
          </div>
        )}
        <div className="pt-2">
          <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Prix de la vente</p>
          <Amount fcfa={total} className="mt-1 block text-[40px] font-black leading-none" />
          {tier !== null && priceMode === "forfait" && <p className="mt-1 text-sm font-semibold text-[#6B625B]">La grille donnerait {format(tier)}.</p>}
          {waits && <p className="mt-2 text-sm font-bold text-[#8E2A1E]">Sous la grille : le Fondateur devra accepter ce prix avant le contrat.</p>}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#C96A2E]">Comment il paie</h2>
        <div className="flex flex-wrap gap-2">
          {PLAN_KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={planKind === k} onClick={() => setPlanKind(k)} className={cn("h-10 rounded-full px-4 text-sm font-extrabold", planKind === k ? "bg-[#1F1A16] text-white" : "bg-[#EEE6DC] text-[#4A4540]")}>
              {PLAN_LABELS[k]}
            </button>
          ))}
        </div>
        {planKind === "personnalise" && (
          <div className="space-y-2">
            {steps.map((s, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input aria-label={`Pourcentage tranche ${i + 1}`} value={s.percent} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, percent: num(e.target.value) } : x)))} className={cn(inputClass, "w-20")} inputMode="numeric" />
                <span className="text-sm font-bold">%</span>
                <select aria-label={`Moment tranche ${i + 1}`} value={s.trigger} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, trigger: e.target.value as Trigger } : x)))} className={cn(inputClass, "w-auto")}>
                  {TRIGGERS.map((t) => <option key={t} value={t}>{TRIGGER_LABELS[t]}</option>)}
                </select>
                {s.trigger === "date" && (
                  <input type="date" aria-label={`Date tranche ${i + 1}`} value={s.dueDate ?? ""} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} className={cn(inputClass, "w-auto")} />
                )}
                {steps.length > 1 && (
                  <button type="button" aria-label="Retirer la tranche" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[#8A7F75] hover:bg-[#EEE6DC]">
                    <TrashIcon size={18} />
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setSteps((all) => [...all, { percent: 0, trigger: "date" }])} className="inline-flex h-10 items-center gap-1.5 text-sm font-extrabold text-[#C96A2E]">
              <PlusIcon size={16} weight="bold" /> Ajouter une tranche
            </button>
            <p className={cn("text-sm font-bold", percentTotal(steps) === 100 ? "text-[#245C33]" : "text-[#8E2A1E]")}>Total : {percentTotal(steps)} % sur 100 %</p>
          </div>
        )}
        {amounts.length > 0 && (
          <ol className="space-y-1.5">
            {planSteps.map((s, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 text-[15px]">
                <span className="font-semibold text-[#4A4540]">
                  {s.percent} % · {s.trigger === "date" && s.dueDate ? `le ${s.dueDate}` : TRIGGER_LABELS[s.trigger].toLowerCase()}
                </span>
                <span className="font-extrabold tabular-nums">{format(amounts[i])}</span>
              </li>
            ))}
          </ol>
        )}
        <Field label="Moyen de paiement prévu">
          <select value={f.paymentMethod} onChange={set("paymentMethod")} className={inputClass}>
            <option value="">À préciser</option>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
      </section>

      <section className="space-y-4">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#C96A2E]">Qui a vendu</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vendeur">
            <select value={f.sellerId} onChange={set("sellerId")} className={inputClass}>
              <option value="">À préciser</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Signée le"><input type="date" value={f.signedOn} onChange={set("signedOn")} className={inputClass} /></Field>
        </div>
        <Field label="Comment le client nous a trouvés"><input value={f.source} onChange={set("source")} className={inputClass} placeholder="Prospection, recommandation, réseaux…" /></Field>
      </section>

      {error && <p role="alert" className="rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">{error}</p>}
      <div className="sticky bottom-4 flex justify-end">
        <button type="submit" disabled={busy || !f.establishment.trim() || total <= 0} className={cn(primaryButton, "h-12 px-7 shadow-lg")}>
          Enregistrer la vente · {format(total)}
        </button>
      </div>
    </form>
  );
}
