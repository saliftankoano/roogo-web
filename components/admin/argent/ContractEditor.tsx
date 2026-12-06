"use client";

import { useState } from "react";
import { DownloadSimpleIcon, WhatsappLogoIcon } from "@phosphor-icons/react";
import { PAYMENT_METHODS, frenchDate, money } from "@/lib/ventes-3d/core";
import type { ContractFields, SaleRow } from "@/lib/ventes-3d/server";
import { cn } from "@/lib/utils";
import { callApi } from "@/components/admin/team/ui";
import { CabaneRoogo } from "./CabaneRoogo";
import { Field, inputClass, primaryButton, secondaryButton } from "./shell";
import { whatsappLink } from "./whatsapp";

type Line = { position: number; percent: number; label: string; amount: number };

// The contract is always written in FCFA (the legal amount), whatever the
// reading currency of the page.
export function ContractEditor({ sale, tranches, initial, latestVersion }: { sale: SaleRow; tranches: Line[]; initial: ContractFields; latestVersion: number | null }) {
  const [f, setF] = useState<ContractFields>(initial);
  const [version, setVersion] = useState<number | null>(latestVersion);
  const [phase, setPhase] = useState<"edit" | "attente" | "pret">(latestVersion ? "pret" : "edit");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = sale.price_approval === "en_attente" || sale.price_approval === "refuse";
  const set = (k: keyof ContractFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setF((s) => ({ ...s, [k]: e.target.value || null }));
    setDirty(true);
  };

  async function save() {
    setPhase("attente");
    setError(null);
    try {
      const res = await callApi<{ version: number }>(`/api/admin/ventes-3d/${sale.id}/contrat`, { method: "POST", body: JSON.stringify({ fields: f }) });
      setVersion(res.version);
      setDirty(false);
      setPhase("pret");
    } catch (err) {
      setError((err as Error).message);
      setPhase("edit");
    }
  }

  async function share() {
    try {
      const res = await callApi<{ url: string }>(`/api/admin/ventes-3d/${sale.id}/contrat?version=${version}&partage=1`);
      window.open(whatsappLink(sale.phone, `Bonjour, voici le contrat de votre visite 3D Roogo pour ${sale.establishment} : ${res.url}`), "_blank", "noopener");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const pdf = version ? `/api/admin/ventes-3d/${sale.id}/contrat?version=${version}` : null;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-5">
        <header>
          <h1 className="text-[32px] font-black leading-none tracking-tight">Contrat</h1>
          <p className="mt-2 text-sm font-medium text-[#6B625B]">
            Le prix, les tranches et les articles 05 à 09 viennent de la vente et du modèle. Ici on complète le reste.
          </p>
        </header>
        {blocked && (
          <p role="alert" className="rounded-2xl bg-[#FCEFD4] px-4 py-3 text-sm font-semibold text-[#6E4300]">
            {sale.price_approval === "en_attente" ? "Le prix attend l’accord du Fondateur. Le contrat sera possible après." : "Le prix a été refusé. Changez le prix avant de faire le contrat."}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Représentant du client"><input value={f.repName ?? ""} onChange={set("repName")} className={inputClass} /></Field>
          <Field label="Fonction"><input value={f.repRole ?? ""} onChange={set("repRole")} className={inputClass} /></Field>
        </div>
        <Field label="Espaces inclus"><textarea rows={3} value={f.spacesIncluded ?? ""} onChange={set("spacesIncluded")} className={cn(inputClass, "h-auto py-2")} /></Field>
        <Field label="Espaces exclus"><textarea rows={2} value={f.spacesExcluded ?? ""} onChange={set("spacesExcluded")} className={cn(inputClass, "h-auto py-2")} /></Field>
        <Field label="Frais en cas d’annulation"><textarea rows={2} value={f.cancellationFees ?? ""} onChange={set("cancellationFees")} className={cn(inputClass, "h-auto py-2")} /></Field>
        <Field label="Moyen de paiement">
          <select value={f.paymentMethod ?? ""} onChange={set("paymentMethod")} className={inputClass}>
            <option value="">À préciser</option>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fait à"><input value={f.signingPlace ?? ""} onChange={set("signingPlace")} className={inputClass} /></Field>
          <Field label="Le"><input type="date" value={f.signingDate ?? ""} onChange={set("signingDate")} className={inputClass} /></Field>
        </div>
        <Field label="Signataire pour Roogo"><input value={f.roogoSignatory ?? ""} onChange={set("roogoSignatory")} className={inputClass} /></Field>
        {error && <p role="alert" className="rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={blocked || phase === "attente" || (!dirty && phase === "pret")} onClick={save} className={primaryButton}>
            {version ? `Créer la version ${version + 1}` : "Créer le contrat"}
          </button>
          {pdf && phase === "pret" && (
            <>
              <a href={`${pdf}&telecharger=1`} className={secondaryButton}><DownloadSimpleIcon size={18} weight="bold" /> PDF</a>
              <button type="button" onClick={share} className={secondaryButton}><WhatsappLogoIcon size={18} weight="bold" /> WhatsApp</button>
            </>
          )}
        </div>
      </div>

      <div className="lg:sticky lg:top-24 lg:self-start">
        {phase === "attente" ? (
          <div className="flex min-h-[520px] items-center justify-center rounded-[22px] bg-white">
            <CabaneRoogo state="attente" size={110} label="On écrit le contrat…" />
          </div>
        ) : pdf && !dirty ? (
          <iframe key={version} title={`Contrat version ${version}`} src={pdf} className="h-[78vh] min-h-[520px] w-full rounded-[22px] bg-white" />
        ) : (
          <Preview sale={sale} f={f} tranches={tranches} />
        )}
      </div>
    </div>
  );
}

function Preview({ sale, f, tranches }: { sale: SaleRow; f: ContractFields; tranches: Line[] }) {
  const blank = (v: string | null | undefined) => v || <span className="rounded bg-[#FCEFD4] px-1 text-[#6E4300]">à compléter</span>;
  return (
    <article aria-label="Aperçu du contrat" className="rounded-[22px] bg-white px-7 py-8 text-[13px] leading-relaxed text-[#1F1A16]">
      <p className="text-center font-sans text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#C96A2E]">Aperçu, la version PDF fait foi</p>
      <h2 className="mt-3 text-center font-sans text-lg font-black">Contrat de prestation : visite virtuelle 3D</h2>
      <p className="mt-5"><b>Entre</b> Kazedra Technologies, sous la marque Roogo, représentée par {blank(f.roogoSignatory)},</p>
      <p><b>et</b> {sale.establishment}, représenté par {blank(f.repName)}{f.repRole ? `, ${f.repRole}` : ""}.</p>
      <h3 className="mt-4 font-sans text-[12px] font-extrabold uppercase tracking-[0.06em]">Espaces</h3>
      <p>Inclus : {blank(f.spacesIncluded)}</p>
      <p>Exclus : {f.spacesExcluded || "aucun"}</p>
      <h3 className="mt-4 font-sans text-[12px] font-extrabold uppercase tracking-[0.06em]">Article 04 : prix et paiement</h3>
      <p>Prix total : <b>{money(Number(sale.total_fcfa))}</b>, payé par {blank(f.paymentMethod)}.</p>
      <table className="mt-2 w-full font-sans text-[12px]">
        <tbody>
          {tranches.map((t) => (
            <tr key={t.position}>
              <td className="py-1 pr-2">Tranche {t.position}</td>
              <td className="py-1 pr-2">{t.percent} %</td>
              <td className="py-1 pr-2">{t.label}</td>
              <td className="py-1 text-right font-bold tabular-nums">{money(t.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="mt-4 font-sans text-[12px] font-extrabold uppercase tracking-[0.06em]">Annulation</h3>
      <p>{blank(f.cancellationFees)}</p>
      <p className="mt-4 text-[#6B625B]">Articles 05 à 09 : texte du modèle, repris tel quel dans le PDF.</p>
      <p className="mt-6">Fait à {blank(f.signingPlace)}, le {f.signingDate ? frenchDate(f.signingDate) : blank(null)}.</p>
    </article>
  );
}
