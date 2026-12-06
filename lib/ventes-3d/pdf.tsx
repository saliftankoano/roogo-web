// Ventes 3D PDFs: the receipt of one instalment and the 3D contract.
//
// The contract reproduces the Word template « contrat-visite-3d-roogo.docx »
// (Salif, 2026-12-06). Only the blanks are filled from the sale, and article
// 04 lists the sale's instalments instead of the fixed 50 / 50 sentence (PRD
// « Contrat 3D généré en PDF », 3.2). Articles 05 to 09 and the closing text
// are copied word for word (3.3): change them only with a new template
// version approved by the Fondateur.

import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { TRIGGER_LABELS, frenchDate, money as screenMoney, type Trigger } from "./core";
import type { ContractFields, SaleRow, TrancheDbRow } from "./server";

Font.registerHyphenationCallback((word) => [word]);

const BRAND = "#C96A2E";
const INK = "#1F1A16";
const MUTED = "#6B625B";
const LINE = "#E4DACD";
const SOFT = "#F7F1EA";

export const PROVIDER = "Kazedra Technologies, sous la marque Roogo";

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 46, paddingHorizontal: 46, fontFamily: "Helvetica", fontSize: 9.5, color: INK, lineHeight: 1.4 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  logo: { width: 38, height: 38, marginRight: 10 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 15, lineHeight: 1.2, marginBottom: 2 },
  sub: { color: MUTED, fontSize: 9 },
  h: { fontFamily: "Helvetica-Bold", fontSize: 10, color: BRAND, marginTop: 10, marginBottom: 4 },
  row: { flexDirection: "row", marginBottom: 2 },
  label: { width: 140, color: MUTED },
  value: { flex: 1 },
  p: { marginBottom: 4, textAlign: "justify" },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4, marginVertical: 4 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  trLast: { flexDirection: "row" },
  th: { padding: 5, backgroundColor: SOFT, fontFamily: "Helvetica-Bold" },
  td: { padding: 5 },
  bold: { fontFamily: "Helvetica-Bold" },
  foot: { position: "absolute", bottom: 22, left: 46, right: 46, fontSize: 7.5, color: MUTED, flexDirection: "row", justifyContent: "space-between" },
  sigBox: { flex: 1, marginRight: 14 },
  sigLine: { height: 46, borderBottomWidth: 1, borderBottomColor: INK, marginTop: 4 },
  big: { fontFamily: "Helvetica-Bold", fontSize: 28, lineHeight: 1.15, marginTop: 4, marginBottom: 8 },
  band: { backgroundColor: SOFT, borderRadius: 8, padding: 14, marginVertical: 10 },
});

// Helvetica (a standard PDF font) has no narrow no-break space: it printed
// « 75/000FCFA ». The PDF uses the ordinary no-break space instead.
const money = (fcfa: number) => screenMoney(fcfa).replace(/\u202f/g, "\u00a0");

const dots = "..............................";
const v = (x: string | number | null | undefined) => (x === null || x === undefined || x === "" ? dots : String(x));

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </View>
  );
}

function trancheMoment(t: Pick<TrancheDbRow, "trigger" | "due_date">): string {
  if (t.trigger === "date" && t.due_date) return `Le ${frenchDate(t.due_date)}`;
  return TRIGGER_LABELS[t.trigger as Trigger];
}

function placeLine(sale: SaleRow) {
  return [sale.quartier, sale.landmark, sale.city].filter(Boolean).join(", ");
}

// ── Contract ───────────────────────────────────────────────────────────────
export function ContractPdf({
  sale,
  tranches,
  fields,
  version,
  logo,
}: {
  sale: SaleRow;
  tranches: TrancheDbRow[];
  fields: ContractFields;
  version: number | null;
  logo: string;
}) {
  const n = tranches.length;
  const planSentence =
    n === 1
      ? "Le total est payé en une fois."
      : `Le total est payé en ${n === 2 ? "deux" : n === 3 ? "trois" : n === 4 ? "quatre" : String(n)} tranches.`;
  const extra = Number(sale.path_option_fcfa) + Number(sale.travel_fcfa);
  const base = Number(sale.total_fcfa) - (sale.price_mode === "grille" ? extra : 0);
  const ref = `Réf. ${sale.reference}${version ? `, version ${version}` : ""}`;
  return (
    <Document title={`Contrat visite 3D - ${sale.establishment}`} author={PROVIDER}>
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <Image src={logo} style={s.logo} />
          <View>
            <Text style={s.title}>Contrat de prestation de visite virtuelle 3D</Text>
            <Text style={s.sub}>{ref}</Text>
          </View>
        </View>

        <Text style={s.h}>01 · LES PARTIES</Text>
        <Row label="Prestataire" value={`${PROVIDER}, Karpala, Ouagadougou`} />
        <Row label="Représenté par" value={v(fields.roogoSignatory)} />
        <Row label="Client" value={sale.establishment} />
        <Row label="Représentant" value={`${v(fields.repName)}, ${v(fields.repRole)}`} />
        <Row label="Adresse" value={v(placeLine(sale))} />
        <Row label="Téléphone" value={v(sale.phone)} />
        <Row label="E-mail" value={v(sale.email)} />

        <Text style={s.h}>02 · LA PRESTATION</Text>
        <Row label="Lieu de captation" value={v(placeLine(sale) || sale.establishment)} />
        <Row label="Date de captation" value={sale.capture_date ? `${frenchDate(sale.capture_date)}${sale.arrival_time ? `, ${sale.arrival_time}` : ""}` : dots} />
        <Row label="Espaces inclus" value={v(fields.spacesIncluded)} />
        <Row label="Espaces exclus" value={v(fields.spacesExcluded)} />
        <Row label="Visite virtuelle 3D" value="Un lien pour visiter le lieu sur téléphone" />
        <Row label="Vidéo des coulisses" value={sale.behind_scenes ? "[X] Oui   [ ] Non" : "[ ] Oui   [X] Non"} />
        <Row label="Option Le chemin" value={Number(sale.path_option_fcfa) > 0 ? `[X] Oui, ${money(Number(sale.path_option_fcfa))}` : "[ ] Oui   [X] Non"} />

        <Text style={s.h}>03 · PRIX DE LA COMMANDE</Text>
        {sale.price_mode === "grille" ? (
          <>
            <Row label="Nombre total d’espaces" value={v(sale.space_count)} />
            <Row label="Espaces" value={money(base)} />
          </>
        ) : (
          <Row label="Forfait convenu" value={money(base)} />
        )}
        <Row label="Le chemin" value={money(Number(sale.path_option_fcfa))} />
        <Row label="Déplacement" value={money(Number(sale.travel_fcfa))} />
        <View style={s.row}>
          <Text style={[s.label, s.bold, { color: INK }]}>Total à payer</Text>
          <Text style={[s.value, s.bold]}>{money(Number(sale.total_fcfa))}</Text>
        </View>
        <Text style={[s.p, { color: MUTED }]}>
          Hors de Ouagadougou, la prestation est possible seulement si le client prend en charge le déplacement, au montant convenu ci-dessus.
        </Text>

        <Text style={s.h}>04 · PAIEMENT ET DÉROULEMENT</Text>
        <Text style={s.p}>
          {planSentence} Moyen de paiement : {v(fields.paymentMethod)}.
        </Text>
        <View style={s.table}>
          <View style={s.tr}>
            <Text style={[s.th, { width: 50 }]}>Part</Text>
            <Text style={[s.th, { flex: 1 }]}>Moment</Text>
            <Text style={[s.th, { width: 110, textAlign: "right" }]}>Montant</Text>
          </View>
          {tranches.map((t, i) => (
            <View key={t.position} style={i === tranches.length - 1 ? s.trLast : s.tr}>
              <Text style={[s.td, { width: 50 }]}>{`${Number(t.percent)} %`}</Text>
              <Text style={[s.td, { flex: 1 }]}>{trancheMoment(t)}</Text>
              <Text style={[s.td, { width: 110, textAlign: "right" }]}>{money(Number(t.amount_fcfa))}</Text>
            </View>
          ))}
        </View>
        <Text style={s.p}>
          1. Visite et captation. À la date convenue page 1, Roogo visite le lieu et commence la captation. Le client donne accès aux espaces et veille à ce qu’ils soient propres, rangés et prêts pour la prise de vue avant l’arrivée de Roogo.
        </Text>
        <Text style={s.p}>
          2. Première version et corrections. Roogo recontacte le client et lui transmet un lien vers une première version de la visite. Le client communique ensuite les corrections souhaitées.
        </Text>
        <Text style={s.p}>
          3. Livraison finale. Roogo effectue les corrections convenues et remet au client le lien final de la visite. Toute prestation hors du périmètre convenu nécessite un accord écrit préalable sur son prix et son délai.
        </Text>
        <Text style={s.p}>
          Toute modification de calendrier ou annulation est réglée par accord écrit ; frais convenus : {v(fields.cancellationFees)}.
        </Text>
        <View style={s.foot} fixed>
          <Text>{`${PROVIDER} · ${ref}`}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>

      <Page size="A4" style={s.page}>
        <Text style={s.h}>05 · HÉBERGEMENT ET UTILISATION</Text>
        <Text style={s.p}>
          La visite est hébergée sur Kuula ; aucune date d’expiration n’est prévue dans ce contrat. La disponibilité du lien dépend du service et des conditions de Kuula ainsi que du compte Roogo.
        </Text>
        <Text style={s.p}>
          Roogo autorise le client à partager le lien pour présenter son établissement pendant sa mise à disposition, sans transfert exclusif des droits de Roogo ou de tiers. Le client ne peut ni revendre les fichiers ni modifier la visite sans accord écrit.
        </Text>

        <Text style={s.h}>06 · PUBLICITÉ POUR LES SERVICES ROOGO</Text>
        <Text style={s.p}>
          En signant ce contrat, le client autorise Roogo à utiliser la visite 3D et ses extraits, ainsi que le nom, l’enseigne et le logo de son établissement, pour présenter et promouvoir les services de Roogo auprès d’autres entreprises. Cette autorisation fait partie de la prestation : aucune autorisation séparée de l’établissement n’est nécessaire.
        </Text>
        <Text style={s.p}>
          Ces contenus peuvent être reproduits, montés et diffusés dans des démonstrations et des publicités, y compris payantes, sur le site de Roogo, Facebook et TikTok. La diffusion en ligne est accessible dans le monde entier. L’autorisation est accordée sans rémunération supplémentaire, pour une durée indéterminée à compter de la signature. Le présent contrat ne prévoit pas de droit de retrait au profit du client ; les droits impératifs prévus par la loi demeurent applicables.
        </Text>
        <Text style={s.p}>
          Si la case « Oui » pour la vidéo des coulisses est cochée seule en page 1, le client autorise aussi Roogo à filmer et diffuser ces images pour faire connaître son établissement et promouvoir les services de Roogo, sur les mêmes supports et aux mêmes conditions ci-dessus. Sinon, cette autorisation n’est pas donnée.
        </Text>

        <Text style={s.h}>07 · PERSONNES ET LIEUX FILMÉS</Text>
        <Text style={s.p}>
          L’accord de l’établissement ne vaut pas accord personnel des personnes filmées. Avant toute captation identifiable, Roogo recueille l’accord personnel préalable, écrit et distinct de chaque employé ou client concerné pour les usages prévus ; à défaut, la personne est évitée, et toute apparition accidentelle est supprimée ou rendue réellement non identifiable avant utilisation.
        </Text>
        <Text style={s.p}>
          Aucun mineur identifiable n’est filmé sans autorisation adaptée de ses représentants légaux. Le client signale les zones sensibles ; les documents, écrans et informations confidentiels ne doivent pas être visibles dans les images publiées.
        </Text>

        <Text style={s.h}>08 · DONNÉES ET CONFIDENTIALITÉ</Text>
        <Text style={s.p}>
          Roogo protège les données et informations non publiques obtenues pour la prestation et ne les utilise que pour les finalités convenues, sauf obligation légale. Pour exercer les droits applicables d’accès, de rectification, de suppression ou d’opposition : bonjour@roogobf.com. Les personnes concernées peuvent également saisir l’autorité compétente.
        </Text>
        <Text style={s.p}>
          L’hébergement et la diffusion peuvent impliquer des transferts de données à l’étranger. Roogo vérifie les garanties, informations et éventuelles autorisations réglementaires applicables avant tout transfert. Chaque partie protège les informations confidentielles de l’autre.
        </Text>

        <Text style={s.h}>09 · DIFFÉRENDS</Text>
        <Text style={s.p}>
          Les parties recherchent d’abord une solution amiable. À défaut, le différend relève des juridictions compétentes du Burkina Faso, sous réserve des règles impératives applicables.
        </Text>

        <Text style={s.h}>ACCORD DES PARTIES</Text>
        <Text style={s.p}>
          Le client confirme être habilité à engager l’établissement et accepte l’ensemble du contrat, notamment la clause de publicité prévue à l’article 06. Les parties complètent les conditions commerciales avant signature.
        </Text>
        <Row label="Fait à" value={v(fields.signingPlace)} />
        <Row label="Le" value={fields.signingDate ? frenchDate(fields.signingDate) : dots} />
        <View style={{ flexDirection: "row", marginTop: 12 }}>
          <View style={s.sigBox}>
            <Text style={s.bold}>Pour le client</Text>
            <Text>{`Nom et qualité : ${v(fields.repName)}, ${v(fields.repRole)}`}</Text>
            <Text style={{ color: MUTED, marginTop: 4 }}>Signature</Text>
            <View style={s.sigLine} />
          </View>
          <View style={s.sigBox}>
            <Text style={s.bold}>Pour Roogo / Kazedra Technologies</Text>
            <Text>{`Nom et qualité : ${v(fields.roogoSignatory)}`}</Text>
            <Text style={{ color: MUTED, marginTop: 4 }}>Signature</Text>
            <View style={s.sigLine} />
          </View>
        </View>
        <Text style={[s.p, { color: MUTED, marginTop: 14, fontSize: 8 }]}>
          Modèle à faire relire par un juriste burkinabè avant utilisation. Ce document ne constitue pas un avis juridique.
        </Text>
        <View style={s.foot} fixed>
          <Text>{`${PROVIDER} · ${ref}`}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

// ── Receipt ────────────────────────────────────────────────────────────────
const UNITS = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

function below100(n: number): string {
  if (n <= 16) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  const t = Math.floor(n / 10);
  let u = n % 10;
  if (t === 7 || t === 9) u += 10;
  const word = TENS[t];
  if (u === 0) return t === 8 ? "quatre-vingts" : word;
  if (u === 1 && t !== 8 && t !== 9) return `${word} et ${t === 7 ? "onze" : "un"}`;
  return `${word}-${below100(u)}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const head = h === 0 ? "" : h === 1 ? "cent" : `${UNITS[h]} cent${r === 0 ? "s" : ""}`;
  return [head, r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** French words for an amount, for the receipt line « Soixante-quinze mille francs CFA ». */
export function amountInWords(n: number): string {
  n = Math.round(n);
  if (n === 0) return "zéro";
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(`${below1000(millions)} million${millions > 1 ? "s" : ""}`);
  if (thousands) parts.push(thousands === 1 ? "mille" : `${below1000(thousands).replace(/cents$/, "cent")} mille`);
  if (rest) parts.push(below1000(rest));
  const out = parts.join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function ReceiptPdf({
  sale,
  tranche,
  tranches,
  issuedBy,
  logo,
}: {
  sale: SaleRow;
  tranche: TrancheDbRow;
  tranches: TrancheDbRow[];
  issuedBy: string | null;
  logo: string;
}) {
  const paid = Number(tranche.paid_amount_fcfa ?? 0);
  const remaining = tranches.filter((t) => !t.paid_on).reduce((sum, t) => sum + Number(t.amount_fcfa), 0);
  return (
    <Document title={`Reçu ${tranche.receipt_number ?? ""} - ${sale.establishment}`} author={PROVIDER}>
      <Page size="A4" style={[s.page, { borderTopWidth: 6, borderTopColor: BRAND }]}>
        <View style={s.head}>
          <Image src={logo} style={s.logo} />
          <View>
            <Text style={s.title}>Reçu de paiement</Text>
            <Text style={s.sub}>{`${PROVIDER} · Karpala, Ouagadougou`}</Text>
          </View>
        </View>
        <Row label="Reçu n°" value={tranche.receipt_number ?? ""} />
        <Row label="Date du paiement" value={frenchDate(tranche.paid_on)} />
        <Row label="Client" value={sale.establishment} />
        <Row label="Contrat" value={`Visite virtuelle 3D, réf. ${sale.reference}${sale.signed_on ? `, signé le ${frenchDate(sale.signed_on)}` : ""}`} />
        <View style={s.band}>
          <Text style={{ color: MUTED }}>Montant reçu</Text>
          <Text style={s.big}>{money(paid)}</Text>
          <Text>{`${amountInWords(paid)} francs CFA · Tranche ${tranche.position} sur ${tranches.length} (${Number(tranche.percent)} %), ${trancheMoment(tranche).toLowerCase()}`}</Text>
          <Text>{`Moyen de paiement : ${tranche.payment_method ?? ""}${tranche.payer_reference ? ` · Référence : ${tranche.payer_reference}` : ""}`}</Text>
        </View>
        <Text style={[s.bold, { marginBottom: 4 }]}>Où en est le contrat</Text>
        <View style={s.table}>
          <View style={s.tr}>
            <Text style={[s.th, { flex: 1 }]}>Tranche</Text>
            <Text style={[s.th, { width: 110, textAlign: "right" }]}>Montant</Text>
            <Text style={[s.th, { width: 120 }]}>Statut</Text>
          </View>
          {tranches.map((t) => (
            <View key={t.position} style={s.tr}>
              <Text style={[s.td, { flex: 1 }]}>{`${Number(t.percent)} %, ${trancheMoment(t).toLowerCase()}`}</Text>
              <Text style={[s.td, { width: 110, textAlign: "right" }]}>{money(Number(t.amount_fcfa))}</Text>
              <Text style={[s.td, { width: 120 }, t.paid_on ? { color: "#1F5E38", fontFamily: "Helvetica-Bold" } : {}]}>{t.paid_on ? "Payée" : "À venir"}</Text>
            </View>
          ))}
          <View style={s.trLast}>
            <Text style={[s.td, s.bold, { flex: 1 }]}>Total du contrat</Text>
            <Text style={[s.td, s.bold, { width: 110, textAlign: "right" }]}>{money(Number(sale.total_fcfa))}</Text>
            <Text style={[s.td, { width: 120 }]}>{remaining > 0 ? `Reste ${money(remaining)}` : "Tout est payé"}</Text>
          </View>
        </View>
        <View style={{ marginTop: 14 }}>
          <Text style={{ color: MUTED }}>Reçu établi par</Text>
          <Text style={s.bold}>{`${issuedBy ?? "L’équipe Roogo"}, pour Roogo`}</Text>
        </View>
        <View style={s.foot} fixed>
          <Text>Ce reçu confirme le paiement indiqué. Il ne remplace pas le contrat. bonjour@roogobf.com · roogobf.com</Text>
        </View>
      </Page>
    </Document>
  );
}
