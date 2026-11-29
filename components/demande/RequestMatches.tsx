"use client";

import { useCallback, useEffect, useState } from "react";
import { WhatsappLogoIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { getPropertyTypeLabel } from "@/lib/property-url";

// Staff only: listings that fit a site request and the one-tap WhatsApp send
// (vault PRD « Alerte gratuite quand un bien correspond à la demande »). The
// rules are enforced by /api/property-requests/[id]/matches; this view only
// shows them.

type Match = {
  id: string;
  property_id: string;
  created_at: string;
  sent_at: string | null;
  property: {
    id: string;
    title: string | null;
    status: string | null;
    listing_type: string | null;
    property_type: string | null;
    quartier: string | null;
    price: number | null;
    bedrooms: number | null;
  } | null;
  public_url: string | null;
  whatsapp_url: string | null;
  blocked_reason: string | null;
};

type MatchesState = {
  ready: boolean;
  matching_active?: boolean;
  matching_ends_at?: string;
  matching_stopped_at?: string | null;
  matches: Match[];
  whatsapp_url?: string;
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const time = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

async function call(url: string, init?: RequestInit): Promise<MatchesState> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "Opération impossible.");
  if (!data) throw new Error("Réponse du serveur invalide. Veuillez réessayer.");
  return data as MatchesState;
}

export function matchCountLabel(count: number) {
  return count === 1 ? "1 bien correspond" : `${count} biens correspondent`;
}

export function RequestMatches({
  requestId,
  onChanged,
}: {
  requestId: string;
  /** Called after STOP or an extension, which change the request row. */
  onChanged?: () => void;
}) {
  const [state, setState] = useState<MatchesState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const url = `/api/property-requests/${requestId}/matches`;

  const load = useCallback(async () => {
    setError("");
    try {
      setState(await call(url));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chargement impossible.");
    }
  }, [url]);

  useEffect(() => {
    setState(null);
    setConfirmStop(false);
    void load();
  }, [load]);

  async function act(
    key: string,
    body: Record<string, string>,
    whatsappWindow?: Window | null,
  ) {
    setBusy(key);
    setError("");
    try {
      const next = await call(url, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setState(next);
      if (whatsappWindow && next.whatsapp_url) {
        whatsappWindow.opener = null;
        whatsappWindow.location.href = next.whatsapp_url;
      }
      // STOP and the extension change the request itself (its version).
      if (body.action !== "sent") onChanged?.();
    } catch (e) {
      whatsappWindow?.close();
      setError(e instanceof Error ? e.message : "Opération impossible.");
    } finally {
      setBusy(null);
      setConfirmStop(false);
    }
  }

  // The tab opens on the tap itself (a tab opened after the server answers
  // is blocked by browsers), then goes to WhatsApp once the send is recorded.
  function send(match: Match) {
    const whatsappWindow = window.open("", "_blank");
    void act(match.id, { action: "sent", match_id: match.id }, whatsappWindow);
  }

  if (!state)
    return (
      <section className="mt-5" aria-label="Biens qui correspondent">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : (
          <p role="status" className="text-sm text-neutral-500">
            Recherche des biens qui correspondent…
          </p>
        )}
      </section>
    );

  if (!state.ready)
    return (
      <section className="mt-5" aria-label="Biens qui correspondent">
        <p className="text-sm text-neutral-500">
          Les correspondances avec les annonces arrivent bientôt (migration 118
          à lancer).
        </p>
      </section>
    );

  const count = state.matches.length;
  const stopped = state.matching_stopped_at;
  return (
    <section className="mt-6" aria-label="Biens qui correspondent">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-black">
          {count ? matchCountLabel(count) : "Aucun bien ne correspond pour l’instant"}
        </h3>
        <p className="text-sm text-neutral-500">
          {stopped
            ? `La personne a répondu STOP le ${day(stopped)}. Plus aucun message.`
            : state.matching_active
              ? `Recherche active jusqu’au ${day(state.matching_ends_at!)}`
              : `Recherche terminée le ${day(state.matching_ends_at!)}`}
        </p>
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        Un message par jour au plus à cette personne, jamais deux fois le même
        bien.
      </p>

      {count > 0 && (
        <ul className="mt-3 space-y-2">
          {state.matches.map((match) => {
            const p = match.property;
            return (
              <li
                key={match.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-neutral-50 p-4"
              >
                <div className="min-w-0">
                  <p className="font-bold">
                    {p
                      ? `${getPropertyTypeLabel(p.property_type ?? undefined) || "Bien"}${p.quartier ? ` à ${p.quartier}` : ""}`
                      : "Annonce supprimée"}
                  </p>
                  {p && (
                    <p className="text-sm text-neutral-500">
                      {p.price !== null
                        ? `${p.price.toLocaleString("fr-FR")} FCFA${p.listing_type === "louer" ? "/mois" : ""}`
                        : "Prix non indiqué"}
                      {p.bedrooms ? ` · ${p.bedrooms} chambres` : ""}
                      {p.status !== "en_ligne" ? " · plus en ligne" : ""}
                    </p>
                  )}
                  {match.public_url && (
                    <a
                      href={match.public_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block break-all text-sm font-bold text-primary"
                    >
                      Voir l’annonce publique
                    </a>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 text-right">
                  {match.sent_at ? (
                    <p className="text-sm font-bold text-neutral-600">
                      Envoyé le {time(match.sent_at)}
                    </p>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        onClick={() => send(match)}
                        disabled={!!busy || !!match.blocked_reason}
                      >
                        <WhatsappLogoIcon size={18} className="mr-2" />
                        {busy === match.id ? "Envoi…" : "Envoyer sur WhatsApp"}
                      </Button>
                      {match.blocked_reason && (
                        <p className="max-w-60 text-xs text-neutral-500">
                          {match.blocked_reason}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!stopped && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => act("extend", { action: "extend" })}
            disabled={!!busy}
          >
            {busy === "extend" ? "Prolongation…" : "Prolonger de 60 jours"}
          </Button>
          {confirmStop ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => act("stop", { action: "stop" })}
                disabled={!!busy}
              >
                {busy === "stop" ? "Enregistrement…" : "Oui, plus aucun message"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirmStop(false)}
                disabled={!!busy}
              >
                Annuler
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmStop(true)}
              disabled={!!busy}
            >
              La personne a répondu STOP
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
