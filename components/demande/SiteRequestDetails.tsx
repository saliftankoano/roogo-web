import {
  CONTACT_TIME_LABELS,
  COURTYARD_LABELS,
  DOCUMENT_LABELS,
  FUNDS_READY_LABELS,
  RENT_ADVANCE_LABELS,
  MOVE_IN_LABELS,
  MUST_HAVE_LABELS,
  SEARCHER_FOR_LABELS,
  SEARCHER_LOCATION_LABELS,
  demandeReference,
  formatFcfa,
  propertyTypeLabel,
} from "@/lib/demande-options";
import type { PropertyRequest } from "@/lib/property-requests";

// Staff view of the structured search a person sent from roogobf.com/demande
// (or the same fields on any request once migration 114 has run). One fact
// per line, so the team can match a property at a glance.

const label = <T extends string>(map: Record<T, string>, value?: string | null) =>
  value ? (map[value as T] ?? value) : null;

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="grid grid-cols-[minmax(7.5rem,36%)_1fr] gap-x-4 py-1.5">
      <dt className="text-sm text-ink-muted">{term}</dt>
      <dd className="text-sm font-bold text-ink">{children}</dd>
    </div>
  );
}

export function hasSearchDetails(request: PropertyRequest) {
  return (
    request.source === "site" ||
    !!request.neighborhoods?.length ||
    !!request.must_haves?.length ||
    !!request.move_in
  );
}

export function SiteRequestDetails({ request }: { request: PropertyRequest }) {
  const isBuy = request.listing_type === "vendre";
  const rooms =
    request.min_bedrooms !== null && request.min_bedrooms !== undefined
      ? [
          `${request.min_bedrooms}${request.min_bedrooms >= 5 ? " ou plus" : ""} chambre${request.min_bedrooms > 1 ? "s" : ""}`,
          request.min_salons
            ? `${request.min_salons}${request.min_salons >= 3 ? " ou plus" : ""} salon${request.min_salons > 1 ? "s" : ""}`
            : null,
        ]
          .filter(Boolean)
          .join(", ")
      : null;
  const whatsapp = request.customer_whatsapp?.replace(/[^\d]/g, "");
  const call = request.customer_contact?.replace(/[^+\d]/g, "");
  return (
    <div className="mt-5 space-y-6">
      <section aria-labelledby="search-heading">
        <h3 id="search-heading" className="text-xs font-black uppercase tracking-[0.14em] text-brand-text">
          Ce que le client cherche
        </h3>
        <dl className="mt-2">
          <Row term="Projet">{isBuy ? "Acheter" : "Louer"}</Row>
          <Row term="Type de bien">{propertyTypeLabel(request.property_type)}</Row>
          <Row term="Pièces">{rooms}</Row>
          <Row term="Surface minimum">{request.min_area ? `${request.min_area} m²` : null}</Row>
          <Row term="Activité prévue">{request.business_activity}</Row>
          <Row term="Ville">{request.city}</Row>
          <Row term="Quartiers voulus">
            {request.neighborhoods?.length ? request.neighborhoods.join(", ") : request.neighborhood || "Ouvert"}
          </Row>
          <Row term="À éviter">{request.excluded_zones?.length ? request.excluded_zones.join(", ") : null}</Row>
          <Row term={isBuy ? "Budget total" : "Loyer maximum"}>
            {`${formatFcfa(request.budget_max)}${isBuy ? "" : " par mois"}`}
          </Row>
          <Row term={isBuy ? "Achat prévu" : "Entrée prévue"}>{label(MOVE_IN_LABELS, request.move_in)}</Row>
          <Row term="Argent prêt">{isBuy ? label(FUNDS_READY_LABELS, request.funds_ready) : null}</Row>
          <Row term="Avance possible">{isBuy ? null : label(RENT_ADVANCE_LABELS, request.rent_advance)}</Row>
          <Row term="Cour">{label(COURTYARD_LABELS, request.courtyard)}</Row>
          <Row term="Indispensable">
            {request.must_haves?.length
              ? request.must_haves.map((m) => label(MUST_HAVE_LABELS, m)).join(", ")
              : null}
          </Row>
          <Row term="Documents attendus">
            {request.documents_expected?.length
              ? request.documents_expected.map((d) => label(DOCUMENT_LABELS, d)).join(", ")
              : null}
          </Row>
        </dl>
      </section>
      <section aria-labelledby="client-heading">
        <h3 id="client-heading" className="text-xs font-black uppercase tracking-[0.14em] text-brand-text">
          Client · réservé à l’équipe
        </h3>
        <dl className="mt-2">
          <Row term="Nom">{request.customer_name}</Row>
          <Row term="Cherche">{label(SEARCHER_FOR_LABELS, request.searcher_for)}</Row>
          <Row term="Vit">
            {request.searcher_location
              ? `${label(SEARCHER_LOCATION_LABELS, request.searcher_location)}${request.searcher_country ? `, ${request.searcher_country}` : ""}`
              : null}
          </Row>
          <Row term="WhatsApp">{request.customer_whatsapp}</Row>
          <Row term="Appels">
            {request.customer_contact !== request.customer_whatsapp ? request.customer_contact : null}
          </Row>
          <Row term="Le joindre">{label(CONTACT_TIME_LABELS, request.contact_time)}</Row>
          <Row term="Son message">
            {request.customer_message ? (
              <span className="whitespace-pre-wrap font-medium">{request.customer_message}</span>
            ) : null}
          </Row>
          <Row term="Référence">{request.source === "site" ? demandeReference(request.id) : null}</Row>
          <Row term="Reçue le">
            {new Date(request.created_at).toLocaleString("fr-FR", {
              day: "numeric",
              month: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Row>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
          {whatsapp && (
            <a
              className="rounded-full bg-[#1f7a4d] px-4 py-2 text-white"
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noreferrer"
            >
              Écrire sur WhatsApp
            </a>
          )}
          {call && (
            <a className="rounded-full border border-line px-4 py-2 text-ink" href={`tel:${call}`}>
              Appeler
            </a>
          )}
        </div>
        {request.internal_notes && (
          <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-600">{request.internal_notes}</p>
        )}
      </section>
    </div>
  );
}
