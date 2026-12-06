"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowSquareOutIcon, CheckIcon, DownloadSimpleIcon, FileArrowUpIcon, FilePdfIcon, WhatsappLogoIcon, XIcon } from "@phosphor-icons/react";
import { PAYMENT_METHODS, frenchDate } from "@/lib/ventes-3d/core";
import type { SaleDetail, TrancheView } from "@/lib/ventes-3d/server";
import { cn } from "@/lib/utils";
import { animateOpen, callApi, useEntrance } from "@/components/admin/team/ui";
import { Amount, CurrencySwitch, useMoney } from "./currency";
import { CabaneRoogo } from "./CabaneRoogo";
import { Field, inputClass, primaryButton, secondaryButton } from "./shell";
import { whatsappLink } from "./whatsapp";

const today = () => new Date().toISOString().slice(0, 10);

const STATE_TONE: Record<TrancheView["state"], string> = {
  payee: "bg-[#E3F1E6] text-[#245C33]",
  due: "bg-[#FBE3DF] text-[#8E2A1E]",
  a_venir: "bg-[#EEEBE7] text-[#4A4540]",
};

type Step = { key: string; label: string; done: boolean; date: string | null };

export function SaleDetailView({ detail, isFounder, people }: { detail: SaleDetail; isFounder: boolean; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { sale, tranches, journal, contracts } = detail;
  const { format } = useMoney();
  const root = useRef<HTMLDivElement>(null);
  const [paying, setPaying] = useState<TrancheView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justCreated, setJustCreated] = useState(params.get("nouvelle") === "1");
  useEntrance(root, "[data-enter]", []);

  useEffect(() => {
    if (!justCreated) return;
    const t = setTimeout(() => setJustCreated(false), 2600);
    return () => clearTimeout(t);
  }, [justCreated]);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await callApi(`/api/admin/ventes-3d/${sale.id}`, { method: "PATCH", body: JSON.stringify(body) });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const steps: Step[] = [
    { key: "signe", label: "Signée", done: true, date: sale.signed_on },
    { key: "captation", label: "Captation", done: !!sale.capture_date && sale.capture_date <= detail.todayKey, date: sale.capture_date },
    { key: "premiere_version", label: "Première version", done: !!sale.first_version_sent_on, date: sale.first_version_sent_on },
    { key: "livre", label: "Lien final", done: !!sale.final_sent_on, date: sale.final_sent_on },
    { key: "paye", label: "Payée", done: sale.status === "paye", date: null },
  ];
  const cancelled = sale.status === "annule";
  const pct = sale.total_fcfa > 0 ? Math.min(100, Math.round((detail.collected / Number(sale.total_fcfa)) * 100)) : 0;

  return (
    <div ref={root} className="space-y-10">
      {justCreated && (
        <div className="flex justify-center" data-enter>
          <CabaneRoogo state="succes" size={96} label={`Vente ${sale.reference} enregistrée`} />
        </div>
      )}

      <header data-enter>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] font-extrabold tracking-[0.06em] text-[#8A7F75]">
            {sale.reference}
            {detail.sellerName ? ` · vendue par ${detail.sellerName}` : ""}
          </p>
          <CurrencySwitch />
        </div>
        <h1 className="mt-1 text-[34px] font-black leading-[1.05] tracking-tight sm:text-[44px]">{sale.establishment}</h1>
        <p className="mt-1 text-[15px] font-medium text-[#6B625B]">{[sale.quartier, sale.landmark, sale.city].filter(Boolean).join(", ") || "Lieu à préciser"}</p>
        <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Prix</p>
            <Amount fcfa={Number(sale.total_fcfa)} className="mt-1 block text-[30px] font-black leading-none" />
          </div>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Encaissé</p>
            <Amount fcfa={detail.collected} className="mt-1 block text-[30px] font-black leading-none text-[#2F7D4A]" />
          </div>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">À recevoir</p>
            <Amount fcfa={detail.owed} className="mt-1 block text-[30px] font-black leading-none text-[#C96A2E]" />
          </div>
        </div>
        <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[#EEE6DC]" aria-hidden="true">
          <div className="h-full rounded-full bg-[#2F7D4A] transition-[width] duration-700" style={{ width: `${pct}%` }} />
        </div>
        {cancelled && <p className="mt-4 text-sm font-bold text-[#8E2A1E]">Vente annulée{sale.cancel_reason ? ` : ${sale.cancel_reason}` : ""}.</p>}
      </header>

      {sale.price_approval === "en_attente" && (
        <section data-enter className="rounded-[22px] bg-[#FCEFD4] px-5 py-4">
          <p className="font-extrabold text-[#6E4300]">Prix sous la grille : {format(Number(sale.total_fcfa))} au lieu de {format(Number(sale.tier_total_fcfa ?? 0))}.</p>
          {sale.package_reason && <p className="mt-1 text-sm font-medium text-[#6E4300]">Raison : {sale.package_reason}</p>}
          {isFounder ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => patch({ action: "prix", decision: "accepte" })} className={primaryButton}>Accepter ce prix</button>
              <button type="button" disabled={busy} onClick={() => patch({ action: "prix", decision: "refuse" })} className={secondaryButton}>Refuser</button>
            </div>
          ) : (
            <p className="mt-1 text-sm font-semibold text-[#6E4300]">En attente du Fondateur. Le contrat se fera après sa réponse.</p>
          )}
        </section>
      )}
      {sale.price_approval === "refuse" && (
        <p data-enter className="rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E]">Le Fondateur a refusé ce prix. Revoyez le forfait avec le client.</p>
      )}

      <section data-enter aria-label="Avancement">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Avancement</h2>
        <ol className="mt-4 grid grid-cols-5 gap-1">
          {steps.map((s) => (
            <li key={s.key} className="flex flex-col items-center text-center">
              <span className={cn("flex h-9 w-9 items-center justify-center rounded-full", s.done ? "bg-[#2F7D4A] text-white" : "bg-[#EEE6DC] text-[#A59A8F]")}>
                {s.done ? <CheckIcon size={16} weight="bold" /> : <span className="h-2 w-2 rounded-full bg-current" />}
              </span>
              <span className="mt-2 text-[12px] font-extrabold leading-tight">{s.label}</span>
              {s.date && <span className="text-[11px] font-medium text-[#8A7F75]">{frenchDate(s.date)}</span>}
            </li>
          ))}
        </ol>
        {!cancelled && <ProgressActions sale={sale} busy={busy} patch={patch} />}
      </section>

      <section data-enter aria-label="Tranches">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Tranches</h2>
        <ul className="mt-3 space-y-3">
          {tranches.map((t) => (
            <li key={t.id} className="rounded-[22px] bg-white px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#6B625B]">
                    Tranche {t.position} · {t.percent} % · {t.trigger === "date" && t.due_date ? `le ${frenchDate(t.due_date)}` : t.triggerLabel.toLowerCase()}
                  </p>
                  <Amount fcfa={Number(t.amount_fcfa)} className="text-2xl font-black" />
                </div>
                <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-extrabold", STATE_TONE[t.state])}>{t.stateLabel}</span>
              </div>
              {t.paid_on ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <p className="mr-auto text-sm font-semibold text-[#245C33]">
                    Reçu {t.receipt_number} · {format(Number(t.paid_amount_fcfa ?? t.amount_fcfa))} le {frenchDate(t.paid_on)}
                    {t.payment_method ? `, ${t.payment_method}` : ""}
                  </p>
                  <ReceiptLinks saleId={sale.id} tranche={t} phone={sale.phone} establishment={sale.establishment} />
                </div>
              ) : (
                !cancelled && (
                  <button type="button" onClick={() => setPaying(t)} className={cn(t.state === "due" ? primaryButton : secondaryButton, "mt-3")}>
                    Marquer payé et faire le reçu
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      </section>

      <section data-enter aria-label="Contrat">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Contrat</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/admin/ventes-3d/${sale.id}/contrat`} className={primaryButton}>
            <FilePdfIcon size={18} weight="bold" /> {contracts.length ? "Modifier le contrat" : "Préparer le contrat"}
          </Link>
          <SignedContract saleId={sale.id} hasFile={!!sale.signed_contract_path} onUploaded={(path) => patch({ action: "contrat_signe", path })} />
        </div>
        {contracts.length > 0 && (
          <ul className="mt-4 space-y-1.5">
            {contracts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                <a href={`/api/admin/ventes-3d/${sale.id}/contrat?version=${c.version}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 font-extrabold text-[#C96A2E]">
                  Version {c.version} <ArrowSquareOutIcon size={14} />
                </a>
                <span className="font-medium text-[#6B625B]">{frenchDate(c.created_at.slice(0, 10))}{c.authorName ? `, ${c.authorName}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details data-enter className="group">
        <summary className="inline-flex min-h-10 cursor-pointer list-none items-center text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Client, lieu et vendeur</summary>
        <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Info label="Représentant" value={[sale.rep_name, sale.rep_role].filter(Boolean).join(", ")} />
          <Info label="Téléphone" value={sale.phone} />
          <Info label="E-mail" value={sale.email} />
          <Info label="Heure d’arrivée" value={sale.arrival_time} />
          <Info label="Espaces inclus" value={sale.spaces_included} />
          <Info label="Espaces exclus" value={sale.spaces_excluded} />
          <Info label="Moyen de paiement prévu" value={sale.payment_method} />
          <Info label="Source" value={sale.source} />
          {sale.maps_url && (
            <div>
              <dt className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#8A7F75]">Carte</dt>
              <dd><a href={sale.maps_url} target="_blank" rel="noreferrer" className="font-bold text-[#C96A2E]">Ouvrir Google Maps</a></dd>
            </div>
          )}
          <div>
            <dt className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#8A7F75]">Vendeur</dt>
            <dd>
              <select aria-label="Vendeur" value={sale.seller_id ?? ""} disabled={busy} onChange={(e) => e.target.value && patch({ action: "vendeur", sellerId: e.target.value })} className={cn(inputClass, "mt-1 h-10")}>
                <option value="">À préciser</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </dd>
          </div>
        </dl>
      </details>

      {journal.length > 0 && (
        <section data-enter aria-label="Journal">
          <h2 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#6B625B]">Journal</h2>
          <ol className="mt-3 space-y-2">
            {journal.map((j) => (
              <li key={j.id} className="text-sm">
                <span className="font-bold">{j.action}</span>
                {j.detail ? <span className="font-medium text-[#4A4540]"> · {j.detail}</span> : null}
                <span className="block text-xs font-medium text-[#8A7F75]">{frenchDate(j.at.slice(0, 10))}{j.actorName ? `, ${j.actorName}` : ""}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {!cancelled && sale.status !== "paye" && <CancelSale busy={busy} onCancel={(reason) => patch({ action: "status", status: "annule", reason })} />}

      {error && <p role="alert" className="sticky bottom-4 rounded-2xl bg-[#FBE3DF] px-4 py-3 text-sm font-semibold text-[#8E2A1E] shadow-lg">{error}</p>}

      {paying && (
        <PaymentDialog
          saleId={sale.id}
          tranche={paying}
          phone={sale.phone}
          establishment={sale.establishment}
          onClose={(changed) => {
            setPaying(null);
            if (changed) router.refresh();
          }}
        />
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#8A7F75]">{label}</dt>
      <dd className="font-semibold">{value || "Non renseigné"}</dd>
    </div>
  );
}

function ProgressActions({ sale, busy, patch }: { sale: SaleDetail["sale"]; busy: boolean; patch: (b: Record<string, unknown>) => void }) {
  const [open, setOpen] = useState<null | "captation" | "premiere_version" | "lien_final">(null);
  const [url, setUrl] = useState("");
  const [date, setDate] = useState(today());
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => animateOpen(panel.current), [open]);

  const actions: { id: "captation" | "premiere_version" | "lien_final"; label: string; show: boolean }[] = [
    { id: "captation", label: sale.capture_date ? "Changer la date de captation" : "Date de captation", show: !sale.first_version_sent_on },
    { id: "premiere_version", label: "Envoyer la première version", show: !sale.first_version_sent_on },
    { id: "lien_final", label: "Livrer le lien final", show: !sale.final_sent_on },
  ];
  return (
    <div className="mt-5">
      <div className="flex flex-wrap gap-2">
        {actions.filter((a) => a.show).map((a) => (
          <button key={a.id} type="button" onClick={() => { setOpen(open === a.id ? null : a.id); setUrl(""); setDate(a.id === "captation" ? (sale.capture_date ?? today()) : today()); }} className={cn(secondaryButton, open === a.id && "bg-[#1F1A16] text-white hover:bg-[#1F1A16]")}>
            {a.label}
          </button>
        ))}
      </div>
      {sale.final_url && (
        <a href={sale.final_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-1 text-sm font-extrabold text-[#C96A2E]">
          Voir la visite livrée <ArrowSquareOutIcon size={14} />
        </a>
      )}
      {open && (
        <div ref={panel} className="mt-4 space-y-3">
          {open !== "captation" && (
            <Field label={open === "lien_final" ? "Lien Kuula de la visite finale" : "Lien de la première version"}>
              <input value={url} onChange={(e) => setUrl(e.target.value)} className={inputClass} placeholder="https://kuula.co/share/…" />
            </Field>
          )}
          <Field label={open === "captation" ? "Date de captation" : "Envoyé le"}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </Field>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              patch(open === "captation" ? { action: "captation", on: date } : { action: open, url, sentOn: date });
              setOpen(null);
            }}
            className={primaryButton}
          >
            Enregistrer
          </button>
        </div>
      )}
    </div>
  );
}

function ReceiptLinks({ saleId, tranche, phone, establishment }: { saleId: string; tranche: TrancheView; phone: string | null; establishment: string }) {
  const [sharing, setSharing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const base = `/api/admin/ventes-3d/${saleId}/recu/${tranche.id}`;
  async function share() {
    setSharing(true);
    setErr(null);
    try {
      const res = await callApi<{ url: string }>(`${base}?partage=1`);
      const text = `Bonjour, voici votre reçu Roogo ${tranche.receipt_number} pour la visite 3D de ${establishment} : ${res.url}`;
      window.open(whatsappLink(phone, text), "_blank", "noopener");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSharing(false);
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <a href={`${base}?telecharger=1`} className={cn(secondaryButton, "h-10 px-4")}>
        <DownloadSimpleIcon size={16} weight="bold" /> Reçu
      </a>
      <button type="button" disabled={sharing} onClick={share} className={cn(secondaryButton, "h-10 px-4")}>
        <WhatsappLogoIcon size={16} weight="bold" /> WhatsApp
      </button>
      {err && <span role="alert" className="text-xs font-semibold text-[#8E2A1E]">{err}</span>}
    </span>
  );
}

function PaymentDialog({ saleId, tranche, phone, establishment, onClose }: { saleId: string; tranche: TrancheView; phone: string | null; establishment: string; onClose: (changed: boolean) => void }) {
  const { format } = useMoney();
  const [paidOn, setPaidOn] = useState(today());
  const [amount, setAmount] = useState(String(tranche.amount_fcfa));
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [reference, setReference] = useState("");
  const [phase, setPhase] = useState<"form" | "attente" | "succes">("form");
  const [receipt, setReceipt] = useState<{ number: string; trancheId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPhase("attente");
    setError(null);
    try {
      const res = await callApi<{ receiptNumber?: string }>(`/api/admin/ventes-3d/${saleId}/tranches/${tranche.id}`, {
        method: "POST",
        body: JSON.stringify({ paidOn, amount, method, payerReference: reference }),
      });
      setReceipt({ number: res.receiptNumber ?? "", trancheId: tranche.id });
      setPhase("succes");
    } catch (err) {
      setError((err as Error).message);
      setPhase("form");
    }
  }

  const base = `/api/admin/ventes-3d/${saleId}/recu/${tranche.id}`;
  async function share() {
    try {
      const res = await callApi<{ url: string }>(`${base}?partage=1`);
      const text = `Bonjour, voici votre reçu Roogo ${receipt?.number ?? ""} pour la visite 3D de ${establishment} : ${res.url}`;
      window.open(whatsappLink(phone, text), "_blank", "noopener");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        onClose(phase === "succes");
      }}
      className="m-auto w-[min(92vw,440px)] rounded-[28px] bg-[#FBF8F4] p-0 text-[#1F1A16] backdrop:bg-[#1F1A16]/50"
    >
      <div className="relative px-6 pb-6 pt-5">
        <button type="button" aria-label="Fermer" onClick={() => onClose(phase === "succes")} className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-[#6B625B] hover:bg-[#EEE6DC]">
          <XIcon size={18} weight="bold" />
        </button>
        {phase === "form" && (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-[#6B625B]">Tranche {tranche.position} · {establishment}</p>
              <p className="text-2xl font-black">{format(Number(tranche.amount_fcfa))}</p>
            </div>
            <Field label="Payé le"><input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} /></Field>
            <Field label="Montant reçu (FCFA)"><input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className={inputClass} /></Field>
            <Field label="Moyen de paiement">
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
                {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Référence de la transaction" hint="Facultatif : numéro Orange Money, chèque…"><input value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} /></Field>
            {error && <p role="alert" className="rounded-xl bg-[#FBE3DF] px-3 py-2 text-sm font-semibold text-[#8E2A1E]">{error}</p>}
            <button type="submit" className={cn(primaryButton, "h-12 w-full")}>Marquer payé et faire le reçu</button>
          </form>
        )}
        {phase === "attente" && (
          <div className="flex min-h-[260px] items-center justify-center">
            <CabaneRoogo state="attente" size={110} label="On prépare le reçu…" />
          </div>
        )}
        {phase === "succes" && (
          <div className="flex flex-col items-center pt-4 text-center">
            <CabaneRoogo state="succes" size={110} />
            <p className="mt-4 text-xl font-black">Payé. Reçu {receipt?.number}</p>
            <p className="mt-1 text-sm font-medium text-[#6B625B]">Envoyez-le au client tout de suite.</p>
            <div className="mt-5 flex w-full flex-col gap-2">
              <button type="button" onClick={share} className={cn(primaryButton, "h-12 w-full")}>
                <WhatsappLogoIcon size={18} weight="bold" /> Envoyer par WhatsApp
              </button>
              <a href={`${base}?telecharger=1`} className={cn(secondaryButton, "h-12 w-full")}>
                <DownloadSimpleIcon size={18} weight="bold" /> Télécharger le reçu
              </a>
            </div>
            {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#8E2A1E]">{error}</p>}
          </div>
        )}
      </div>
    </dialog>
  );
}

function SignedContract({ saleId, hasFile, onUploaded }: { saleId: string; hasFile: boolean; onUploaded: (path: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "upload" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) {
      setState("error");
      setMessage("Le fichier dépasse 10 Mo.");
      return;
    }
    setState("upload");
    setMessage(null);
    try {
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      const slot = await callApi<{ path: string; signedUrl: string }>(`/api/admin/ventes-3d/${saleId}/document`, { method: "POST", body: JSON.stringify({ ext }) });
      const put = await fetch(slot.signedUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" } });
      if (!put.ok) throw new Error(`Envoi refusé (${put.status}). PDF, JPEG, PNG ou WebP, 10 Mo au plus.`);
      onUploaded(slot.path);
      setState("idle");
    } catch (err) {
      setState("error");
      setMessage((err as Error).message);
    }
  }

  async function open() {
    try {
      const res = await callApi<{ url: string }>(`/api/admin/ventes-3d/${saleId}/document`);
      window.open(res.url, "_blank", "noopener");
    } catch (err) {
      setState("error");
      setMessage((err as Error).message);
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <button type="button" disabled={state === "upload"} onClick={() => input.current?.click()} className={secondaryButton}>
        <FileArrowUpIcon size={18} weight="bold" /> {state === "upload" ? "Envoi…" : hasFile ? "Remplacer le contrat signé" : "Ajouter le contrat signé"}
      </button>
      {hasFile && (
        <button type="button" onClick={open} className={secondaryButton}>
          Voir le contrat signé
        </button>
      )}
      {message && <p role="alert" className="w-full text-sm font-semibold text-[#8E2A1E]">{message}</p>}
    </>
  );
}

function CancelSale({ busy, onCancel }: { busy: boolean; onCancel: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center text-sm font-bold text-[#8A7F75] hover:text-[#8E2A1E]">
        Annuler cette vente
      </button>
    );
  }
  return (
    <div className="space-y-3">
      <Field label="Pourquoi la vente est annulée"><input value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} /></Field>
      <div className="flex gap-2">
        <button type="button" disabled={busy || !reason.trim()} onClick={() => onCancel(reason)} className={cn(primaryButton, "bg-[#8E2A1E] hover:bg-[#6F2016]")}>Annuler la vente</button>
        <button type="button" onClick={() => setOpen(false)} className={secondaryButton}>Garder</button>
      </div>
    </div>
  );
}
