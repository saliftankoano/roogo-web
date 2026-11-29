// Job applications with a deadline (public page /carrieres/<slug>, table
// job_applications, migration 104). The first role is the full-time
// real-estate salesperson announced on 2026-10-22.
//
// Pure: no "@/" imports, so the API routes, the page, the staff review and
// node:test (lib/job-applications.test.mjs) share one source. A future role
// adds one entry to JOB_ROLES; the page, the form, the server checks and the
// staff review read everything from it.
//
// Ouagadougou is UTC+0 all year, so the deadline is written in UTC.

import { z } from "zod";
import { isValidPhoneNumber, parsePhoneNumber } from "libphonenumber-js/min";

export type JobRoleQuestion = { id: string; label: string };

export type JobRoleConfig = {
  slug: string;
  title: string;
  contract: string;
  place: string;
  /** First instant applications are refused (exclusive), ISO UTC. */
  closesAt: string;
  /** How the deadline is said on the page. */
  deadlineLabel: string;
  /** Start date (YYYY-MM-DD) and how it is said. */
  startDate: string;
  startDateLabel: string;
  priorities: string[];
  plus: string;
  requirement: string;
  pay: string[];
  confirmation: string;
  /** Step 4 questions, in order. Ids are the keys of `answers` in the table. */
  questions: JobRoleQuestion[];
};

export const COMMERCIAL_IMMOBILIER_SLUG = "commercial-immobilier";

export const JOB_ROLES: Record<string, JobRoleConfig> = {
  [COMMERCIAL_IMMOBILIER_SLUG]: {
    slug: COMMERCIAL_IMMOBILIER_SLUG,
    title: "Commercial(e) en immobilier",
    contract: "Temps plein",
    place: "Ouagadougou (bureau de Karpala et terrain)",
    // Open until Wednesday 28 October 2026, 23:59 in Ouagadougou (UTC+0).
    closesAt: "2026-10-29T00:00:00.000Z",
    deadlineLabel: "mercredi 28 octobre à 23\u00a0h\u00a059",
    startDate: "2026-11-02",
    startDateLabel: "lundi 2 novembre",
    priorities: [
      "Trouver des acheteurs pour nos biens en vente et aller jusqu'à la vente.",
      "Ramener de nouveaux propriétaires et des mandats de vente.",
    ],
    plus: "À l'aise devant la caméra.",
    requirement:
      "Expérience réelle de vente exigée, idéalement en immobilier. Les candidatures de femmes sont vivement encouragées.",
    pay: [
      "Premier mois à l'essai : 55 000 FCFA.",
      "Ensuite : 75 000 FCFA par mois.",
      "Plus une prime chaque trimestre selon les résultats.",
    ],
    confirmation:
      "Ablassé te contacte si ton profil est retenu. Entretiens les 29 et 30 octobre.",
    questions: [
      {
        id: "paymentPlan",
        label:
          "Un acheteur de la diaspora adore la maison mais demande à payer en plusieurs fois. Que lui réponds-tu ?",
      },
      {
        id: "fiveBuyers",
        label:
          "Où trouverais-tu 5 acheteurs sérieux pour ce bien cette semaine ? Sois précis.",
      },
      {
        id: "otherAgency",
        label:
          "Le salaire est fixe, avec une prime chaque trimestre. Travailles-tu aujourd'hui pour une autre agence ou en indépendant ?",
      },
    ],
  },
};

export function getJobRole(slug: string | null | undefined): JobRoleConfig | null {
  if (!slug) return null;
  return Object.prototype.hasOwnProperty.call(JOB_ROLES, slug)
    ? JOB_ROLES[slug]
    : null;
}

/** What the video test shows, also stored on the application as a snapshot. */
export type VideoTestListing = {
  id: string;
  reference: string | null;
  headline: string;
  quartier: string;
  priceLabel: string;
  image: string;
  path: string;
};

// ---------------------------------------------------------------------------
// Deadline

export const APPLICATIONS_CLOSED_MESSAGE = "Les candidatures sont closes.";

/** `closesAt: null` = open until the role is taken down. */
export function isApplicationOpen(role: { closesAt: string | null }, now: Date = new Date()): boolean {
  return role.closesAt === null || now.getTime() < Date.parse(role.closesAt);
}

export type TimeLeft = { closed: boolean; days: number; hours: number; minutes: number };

export function timeLeft(role: { closesAt: string | null }, now: Date = new Date()): TimeLeft {
  if (role.closesAt === null) return { closed: false, days: Infinity, hours: 0, minutes: 0 };
  const ms = Date.parse(role.closesAt) - now.getTime();
  if (ms <= 0) return { closed: true, days: 0, hours: 0, minutes: 0 };
  const totalMinutes = Math.ceil(ms / 60_000);
  return {
    closed: false,
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    minutes: totalMinutes % 60,
  };
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

/** « Il reste 6 jours et 4 heures », « Il reste 3 heures », « Il reste 12 minutes ». */
export function formatTimeLeft(left: TimeLeft): string {
  if (left.closed) return APPLICATIONS_CLOSED_MESSAGE;
  if (!Number.isFinite(left.days)) return "Candidatures ouvertes";
  if (left.days >= 1) {
    const days = `Il reste ${plural(left.days, "jour", "jours")}`;
    return left.hours > 0 ? `${days} et ${plural(left.hours, "heure", "heures")}` : days;
  }
  if (left.hours >= 1) return `Il reste ${plural(left.hours, "heure", "heures")}`;
  return `Il reste ${plural(Math.max(1, left.minutes), "minute", "minutes")}`;
}

// ---------------------------------------------------------------------------
// Phones

// Burkina mobile ranges (WhatsApp lives on mobiles): 01-07 and 5x, 6x, 7x.
// Landlines start with 2.
const BF_MOBILE = /^(0[1-7]|[5-7]\d)\d{6}$/;

/**
 * A Burkina Faso mobile number (8 digits, with or without +226 / 00226,
 * spaces, dots or dashes) as E.164 "+226XXXXXXXX", or null. With
 * `{ mobile: false }` a landline is accepted too.
 */
export function normalizeBurkinaPhone(
  input: string | null | undefined,
  options: { mobile?: boolean } = {},
): string | null {
  if (!input) return null;
  let digits = String(input).replace(/[\s.\-()/]/g, "");
  if (digits.startsWith("+226")) digits = digits.slice(4);
  else if (digits.startsWith("00226")) digits = digits.slice(5);
  else if (digits.startsWith("226") && digits.length === 11) digits = digits.slice(3);
  if (!/^\d{8}$/.test(digits)) return null;
  if (options.mobile !== false && !BF_MOBILE.test(digits)) return null;
  try {
    if (!isValidPhoneNumber(digits, "BF")) return null;
  } catch {
    return null;
  }
  return `+226${digits}`;
}

/** Any valid phone: Burkina without prefix, or international with + or 00. */
export function normalizeAnyPhone(input: string | null | undefined): string | null {
  const bf = normalizeBurkinaPhone(input, { mobile: false });
  if (bf) return bf;
  if (!input) return null;
  let raw = String(input).replace(/[\s.\-()/]/g, "");
  if (raw.startsWith("00")) raw = `+${raw.slice(2)}`;
  if (!raw.startsWith("+")) return null;
  try {
    const parsed = parsePhoneNumber(raw);
    return parsed?.isValid() ? parsed.format("E.164") : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Files

export type UploadKind = "cv" | "video";

export const UPLOAD_RULES: Record<
  UploadKind,
  { maxBytes: number; mimeTypes: Record<string, string>; label: string }
> = {
  cv: {
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    },
    label: "CV",
  },
  video: {
    maxBytes: 150 * 1024 * 1024,
    mimeTypes: {
      "video/mp4": "mp4",
      "video/quicktime": "mov",
      "video/webm": "webm",
    },
    label: "vidéo",
  },
};

/** Mime type from the browser, or from the extension when the browser gives none. */
export function resolveUploadMime(
  kind: UploadKind,
  mime: string | null | undefined,
  fileName: string | null | undefined,
): string | null {
  const rules = UPLOAD_RULES[kind].mimeTypes;
  const type = String(mime ?? "").toLowerCase();
  if (type && rules[type]) return type;
  const ext = String(fileName ?? "").split(".").pop()?.toLowerCase() ?? "";
  const byExt: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp4: "video/mp4",
    m4v: "video/mp4",
    mov: "video/quicktime",
    qt: "video/quicktime",
    webm: "video/webm",
  };
  const guessed = byExt[ext];
  return guessed && rules[guessed] ? guessed : null;
}

export function uploadSizeError(kind: UploadKind, size: number): string | null {
  const { maxBytes, label } = UPLOAD_RULES[kind];
  if (!Number.isFinite(size) || size <= 0) return `Le fichier ${label} est vide.`;
  if (size > maxBytes) {
    return `Le fichier ${label} dépasse ${Math.round(maxBytes / 1024 / 1024)} Mo.`;
  }
  return null;
}

/** Video test length asked of candidates (seconds), with a small margin for players that round. */
export const VIDEO_MIN_SECONDS = 60;
export const VIDEO_MAX_SECONDS = 90;
const VIDEO_MARGIN_SECONDS = 2;

/** French message when an uploaded video is outside 60 to 90 s; null when it fits or the length is unknown. */
export function videoDurationError(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const rounded = Math.round(seconds);
  if (seconds < VIDEO_MIN_SECONDS - VIDEO_MARGIN_SECONDS) {
    return `Ta vidéo dure ${rounded} secondes. Il faut entre ${VIDEO_MIN_SECONDS} et ${VIDEO_MAX_SECONDS} secondes : refais-la un peu plus longue.`;
  }
  if (seconds > VIDEO_MAX_SECONDS + VIDEO_MARGIN_SECONDS) {
    return `Ta vidéo dure ${rounded} secondes. Il faut entre ${VIDEO_MIN_SECONDS} et ${VIDEO_MAX_SECONDS} secondes : raccourcis-la.`;
  }
  return null;
}

export function buildUploadPath(roleSlug: string, kind: UploadKind, id: string, mime: string): string {
  const ext = UPLOAD_RULES[kind].mimeTypes[mime];
  return `${roleSlug}/${kind}/${id}.${ext}`;
}

/** Whether a path came from our upload-url route for this role and kind. */
export function isUploadPathFor(roleSlug: string, kind: UploadKind, path: string | null | undefined): boolean {
  if (!path) return false;
  const exts = Object.values(UPLOAD_RULES[kind].mimeTypes).join("|");
  const re = new RegExp(
    `^${roleSlug.replace(/[^a-z0-9-]/g, "")}/${kind}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(${exts})$`,
  );
  return re.test(path);
}

// ---------------------------------------------------------------------------
// Video links (fallback for slow connections)

const VIDEO_LINK_HOSTS = [
  "tiktok.com",
  "youtube.com",
  "youtu.be",
  "drive.google.com",
  "facebook.com",
  "fb.watch",
];

export function isAllowedVideoLink(input: string | null | undefined): boolean {
  if (!input) return false;
  let url: URL;
  try {
    url = new URL(String(input).trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  return VIDEO_LINK_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

// ---------------------------------------------------------------------------
// Validation

export const ANSWER_MAX = 600;
export const SALE_PROPERTY_TYPES = [
  "Maison",
  "Villa",
  "Appartement",
  "Terrain",
  "Local commercial",
  "Autre",
] as const;

const text = (min: number, max: number, field: string) =>
  z
    .string({ error: `${field} manquant.` })
    .trim()
    .min(min, `${field} : ${min} caractères minimum.`)
    .max(max, `${field} : ${max} caractères maximum.`);

export const burkinaPhoneSchema = z
  .string({ error: "Numéro WhatsApp manquant." })
  .trim()
  .refine((v) => normalizeBurkinaPhone(v) !== null, {
    message: "Numéro WhatsApp invalide : 8 chiffres du Burkina, par exemple 70 12 34 56.",
  })
  .transform((v) => normalizeBurkinaPhone(v) as string);

export const stepYouSchema = z.object({
  fullName: text(3, 120, "Nom complet"),
  phone: burkinaPhoneSchema,
  quartier: text(2, 80, "Quartier"),
  email: z
    .union([z.literal(""), z.email("Adresse email invalide.").max(160)])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  cvPath: z.string({ error: "Ajoute ton CV (PDF ou photo)." }).min(1, "Ajoute ton CV (PDF ou photo)."),
});

const currentYear = () => new Date().getUTCFullYear();

export const saleSchema = z.object({
  propertyType: z.enum(SALE_PROPERTY_TYPES, { error: "Choisis le type de bien." }),
  quartier: text(2, 80, "Quartier de la vente"),
  price: z.coerce
    .number({ error: "Prix invalide." })
    .int("Prix en FCFA, sans virgule.")
    .min(100_000, "Prix : au moins 100 000 FCFA.")
    .max(50_000_000_000, "Prix trop élevé."),
  year: z.coerce
    .number({ error: "Année invalide." })
    .int()
    .min(2000, "Année : 2000 ou après.")
    .refine((y) => y <= currentYear(), { message: "Année dans le futur." }),
  buyerSource: text(5, 300, "Comment tu as trouvé l'acheteur"),
});

export const referenceSchema = z.object({
  name: text(3, 120, "Nom de la référence"),
  phone: z
    .string({ error: "Téléphone de la référence manquant." })
    .trim()
    .refine((v) => normalizeAnyPhone(v) !== null, { message: "Téléphone de la référence invalide." })
    .transform((v) => normalizeAnyPhone(v) as string),
  relation: text(3, 120, "Lien avec toi"),
});

export const stepSalesSchema = z.object({
  sales: z.array(saleSchema).min(1, "Indique au moins une vente.").max(3, "3 ventes au maximum."),
  reference: referenceSchema,
});

export function buildApplicationSchema(role: JobRoleConfig, roleSlug = role.slug) {
  const answers = z.object(
    Object.fromEntries(
      role.questions.map((q) => [q.id, text(10, ANSWER_MAX, "Ta réponse")]),
    ),
  );

  return z
    .object({
      website: z.string().optional(), // honeypot, checked by the route
      ...stepYouSchema.shape,
      ...stepSalesSchema.shape,
      videoPath: z.string().trim().optional().nullable(),
      videoUrl: z.string().trim().max(500).optional().nullable(),
      // Null only when no sale listing with photos was live to show.
      listingId: z.uuid("Bien de la vidéo invalide.").nullable(),
      answers,
      canStartOnDate: z.boolean(),
      availableFrom: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date de début invalide.")
        .optional()
        .nullable(),
      consent: z.literal(true, { error: "Coche l'accord sur l'usage de tes données." }),
    })
    .superRefine((value, ctx) => {
      if (!isUploadPathFor(roleSlug, "cv", value.cvPath)) {
        ctx.addIssue({ code: "custom", path: ["cvPath"], message: "CV introuvable : envoie-le à nouveau." });
      }
      const hasPath = Boolean(value.videoPath);
      const hasUrl = Boolean(value.videoUrl);
      if (!hasPath && !hasUrl) {
        ctx.addIssue({ code: "custom", path: ["videoPath"], message: "Ajoute ta vidéo ou colle un lien." });
      }
      if (hasPath && !isUploadPathFor(roleSlug, "video", value.videoPath)) {
        ctx.addIssue({ code: "custom", path: ["videoPath"], message: "Vidéo introuvable : envoie-la à nouveau." });
      }
      if (hasUrl && !isAllowedVideoLink(value.videoUrl)) {
        ctx.addIssue({
          code: "custom",
          path: ["videoUrl"],
          message: "Lien vidéo : TikTok, YouTube, Google Drive ou Facebook seulement.",
        });
      }
      if (!value.canStartOnDate) {
        if (!value.availableFrom) {
          ctx.addIssue({ code: "custom", path: ["availableFrom"], message: "Indique la date où tu peux commencer." });
        } else if (value.availableFrom <= role.startDate) {
          ctx.addIssue({
            code: "custom",
            path: ["availableFrom"],
            message: `Si tu peux commencer le ${role.startDateLabel}, coche la case.`,
          });
        }
      }
    });
}

export type JobApplicationInput = z.infer<ReturnType<typeof buildApplicationSchema>>;

export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Données invalides.";
}

// ---------------------------------------------------------------------------
// Duplicates: one application per phone number per role.

export const DUPLICATE_APPLICATION_MESSAGE =
  "Tu as déjà envoyé une candidature avec ce numéro. Elle est bien reçue, pas besoin de recommencer.";

/** The key the unique index (role_slug, phone) compares. */
export function applicationKey(roleSlug: string, phone: string): string | null {
  const normalized = normalizeBurkinaPhone(phone);
  return normalized ? `${roleSlug}:${normalized}` : null;
}

/** Postgres unique violation on job_applications (role_slug, phone). */
export function isDuplicateApplicationError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "23505";
}

// ---------------------------------------------------------------------------
// Staff review

export const APPLICATION_STATUSES = ["nouveau", "retenu", "entretien", "refuse"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  nouveau: "Nouveau",
  retenu: "Retenu",
  entretien: "Entretien",
  refuse: "Refusé",
};

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return typeof value === "string" && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Short questionnaire (since 2026-11-29). Candidates write to Roogo on
// WhatsApp, the team answers with the link /carrieres/postuler, the candidate
// picks a role, then answers 8 to 12 questions. No video, CV optional. Stored
// in job_applications with form = 'questionnaire' (migration 115): the
// answers go in `answers` ({questionId: value}), `sales` stays [], and the
// reference, when given, is copied to `reference`.
//
// Pay, commission and trial terms are NOT stated: not approved yet.

export type QuestionOption = { value: string; label: string };

export type QuestionnaireStep = "experience" | "situation" | "fin";

export type QuestionnaireQuestion = {
  id: string;
  step: QuestionnaireStep;
  kind: "choice" | "number" | "text" | "long" | "phone";
  label: string;
  hint?: string;
  placeholder?: string;
  options?: QuestionOption[];
  optional?: boolean;
  min?: number;
  max?: number;
  /** Shown after a number in the staff review, e.g. "FCFA". */
  unit?: string;
  /** Small heading shown above the first question of a group. */
  group?: string;
  /** Asked only when another answer has this value. */
  showIf?: { id: string; equals: string };
  /** A choice value that means this role is not for the candidate. */
  stopIf?: { equals: string; message: string };
};

export type QuestionnaireRole = {
  slug: string;
  title: string;
  /** One line under the title on the role choice. */
  pitch: string;
  /** Who we look for, said once, plainly. */
  mustHave: string;
  place: string;
  contract: string;
  /** First instant applications are refused, ISO UTC; null = open until taken down. */
  closesAt: string | null;
  questions: QuestionnaireQuestion[];
  /** Answer ids copied to the `reference` column when filled. */
  reference?: { name: string; phone: string; relation: string };
};

export const QUESTIONNAIRE_STEPS: { id: "poste" | "vous" | QuestionnaireStep; title: string }[] = [
  { id: "poste", title: "Le poste" },
  { id: "vous", title: "Vous" },
  { id: "experience", title: "Votre expérience" },
  { id: "situation", title: "Sur le terrain" },
  { id: "fin", title: "Pour finir" },
];

const YES_NO: QuestionOption[] = [
  { value: "oui", label: "Oui" },
  { value: "non", label: "Non" },
];

const START_WHEN: QuestionnaireQuestion = {
  id: "startWhen",
  step: "fin",
  kind: "choice",
  label: "Quand pouvez-vous commencer\u00a0?",
  options: [
    { value: "tout-de-suite", label: "Tout de suite" },
    { value: "deux-semaines", label: "Dans 1 ou 2 semaines" },
    { value: "un-mois", label: "Dans un mois ou plus" },
  ],
};

export const COMMERCIAL_OUAGA_SLUG = "commercial-immobilier-ouaga";
export const PROSPECTION_3D_SLUG = "prospection-visites-3d";

export const QUESTIONNAIRE_ROLES: Record<string, QuestionnaireRole> = {
  [COMMERCIAL_OUAGA_SLUG]: {
    slug: COMMERCIAL_OUAGA_SLUG,
    title: "Commercial(e) immobilier",
    pitch: "Vendre et louer les biens Roogo à Ouagadougou.",
    mustHave: "Pour les personnes qui ont déjà vendu ou loué des biens à Ouagadougou : agence immobilière, démarcheur, à votre compte.",
    place: "Ouagadougou",
    contract: "Temps plein",
    closesAt: null,
    reference: { name: "refName", phone: "refPhone", relation: "refRelation" },
    questions: [
      {
        id: "soldInOuaga",
        step: "experience",
        kind: "choice",
        label: "Avez-vous déjà vendu ou loué un bien à Ouagadougou\u00a0?",
        options: YES_NO,
        stopIf: {
          equals: "non",
          message: "Ce poste est pour les personnes qui ont déjà vendu ou loué des biens à Ouagadougou.",
        },
      },
      {
        id: "workSetting",
        step: "experience",
        kind: "choice",
        label: "Vous l'avez fait comment\u00a0?",
        options: [
          { value: "agence", label: "Dans une agence immobilière" },
          { value: "demarcheur", label: "Comme démarcheur" },
          { value: "a-mon-compte", label: "À mon compte" },
          { value: "autre", label: "Autrement" },
        ],
      },
      {
        id: "agencyName",
        step: "experience",
        kind: "text",
        label: "Nom de l'agence",
        optional: true,
        max: 120,
        showIf: { id: "workSetting", equals: "agence" },
      },
      {
        id: "dealsCount",
        step: "experience",
        kind: "number",
        label: "Combien de biens avez-vous vendus ou loués à Ouaga ces 12 derniers mois\u00a0?",
        placeholder: "Ex. 6",
        min: 0,
        max: 500,
      },
      {
        id: "lastDealType",
        step: "experience",
        group: "Le dernier bien",
        kind: "choice",
        label: "Vendu ou loué\u00a0?",
        options: [
          { value: "vente", label: "Vendu" },
          { value: "location", label: "Loué" },
        ],
      },
      {
        id: "lastDealProperty",
        group: "Le dernier bien",
        step: "experience",
        kind: "choice",
        label: "Type de bien",
        options: [
          { value: "maison", label: "Maison ou villa" },
          { value: "appartement", label: "Appartement ou studio" },
          { value: "terrain", label: "Terrain ou parcelle" },
          { value: "local", label: "Local commercial ou bureau" },
          { value: "autre", label: "Autre" },
        ],
      },
      {
        id: "lastDealQuartier",
        group: "Le dernier bien",
        step: "experience",
        kind: "text",
        label: "Quartier",
        placeholder: "Ex. Ouaga 2000",
        max: 80,
      },
      {
        id: "lastDealPrice",
        group: "Le dernier bien",
        step: "experience",
        kind: "number",
        label: "Prix en FCFA",
        hint: "Prix de vente, ou loyer par mois.",
        placeholder: "Ex. 150 000",
        unit: "FCFA",
        min: 5_000,
        max: 50_000_000_000,
      },
      {
        id: "lastDealClient",
        group: "Le dernier bien",
        step: "experience",
        kind: "text",
        label: "Comment avez-vous trouvé le client\u00a0?",
        placeholder: "Ex. un ancien client me l'a envoyé",
        max: 300,
      },
      {
        id: "refName",
        step: "situation",
        group: "Une personne qui peut confirmer",
        kind: "text",
        label: "Nom",
        hint: "Un ancien client ou une agence.",
        max: 120,
      },
      {
        id: "refPhone",
        group: "Une personne qui peut confirmer",
        step: "situation",
        kind: "phone",
        label: "Téléphone",
        placeholder: "70 12 34 56",
      },
      {
        id: "refRelation",
        group: "Une personne qui peut confirmer",
        step: "situation",
        kind: "text",
        label: "Qui est cette personne pour vous\u00a0?",
        placeholder: "Ex. client à qui j'ai loué une maison",
        max: 120,
      },
      {
        id: "followUp",
        step: "situation",
        kind: "long",
        label: "Après une visite, le client vous dit «\u00a0je vous reviens\u00a0». Que faites-vous\u00a0?",
      },
      {
        id: "camera",
        step: "situation",
        kind: "choice",
        label: "De temps en temps, on filme un bien. Êtes-vous à l'aise pour le présenter devant la caméra\u00a0?",
        options: [
          { value: "oui", label: "Oui" },
          { value: "un-peu", label: "Un peu" },
          { value: "non", label: "Non" },
        ],
      },
      START_WHEN,
    ],
  },
  [PROSPECTION_3D_SLUG]: {
    slug: PROSPECTION_3D_SLUG,
    title: "Prospection visites 3D",
    pitch: "Aller voir les hôtels, restaurants et boutiques pour leur vendre des visites virtuelles 3D (Kazedra).",
    mustHave: "Pour les personnes qui ont déjà fait de la prospection ou de la vente, à l'aise pour parler aux directeurs.",
    place: "Ouagadougou",
    contract: "Temps plein",
    closesAt: null,
    reference: { name: "refName", phone: "refPhone", relation: "refRelation" },
    questions: [
      {
        id: "hasProspected",
        step: "experience",
        kind: "choice",
        label: "Avez-vous déjà fait de la prospection ou de la vente\u00a0?",
        options: YES_NO,
        stopIf: {
          equals: "non",
          message: "Ce poste est pour les personnes qui ont déjà fait de la prospection ou de la vente.",
        },
      },
      {
        id: "whatSold",
        step: "experience",
        kind: "text",
        label: "Qu'avez-vous vendu, et à qui\u00a0?",
        placeholder: "Ex. des abonnements à des boutiques",
        max: 300,
      },
      {
        id: "years",
        step: "experience",
        kind: "choice",
        label: "Depuis combien de temps\u00a0?",
        options: [
          { value: "moins-1-an", label: "Moins d'un an" },
          { value: "1-2-ans", label: "1 à 2 ans" },
          { value: "3-ans-plus", label: "3 ans ou plus" },
        ],
      },
      {
        id: "metDirectors",
        step: "experience",
        kind: "choice",
        label: "Avez-vous déjà présenté une offre à un directeur ou un gérant d'entreprise\u00a0?",
        options: YES_NO,
      },
      {
        id: "meeting",
        step: "situation",
        kind: "long",
        label: "Comment obtenez-vous un rendez-vous avec le directeur d'un hôtel\u00a0?",
      },
      {
        id: "notNow",
        step: "situation",
        kind: "long",
        label: "Un gérant vous dit «\u00a0ce n'est pas le moment\u00a0». Que faites-vous\u00a0?",
      },
      {
        id: "visitsPerDay",
        step: "situation",
        kind: "number",
        label: "Combien d'entreprises pouvez-vous visiter en une journée\u00a0?",
        placeholder: "Ex. 10",
        min: 0,
        max: 100,
      },
      {
        id: "refName",
        step: "situation",
        group: "Une personne qui peut confirmer",
        kind: "text",
        label: "Nom",
        hint: "Un ancien patron ou client. Facultatif.",
        optional: true,
        max: 120,
      },
      {
        id: "refPhone",
        group: "Une personne qui peut confirmer",
        step: "situation",
        kind: "phone",
        label: "Téléphone",
        placeholder: "70 12 34 56",
        optional: true,
      },
      {
        id: "refRelation",
        group: "Une personne qui peut confirmer",
        step: "situation",
        kind: "text",
        label: "Qui est cette personne pour vous\u00a0?",
        placeholder: "Ex. mon ancien chef d'équipe",
        optional: true,
        max: 120,
      },
      {
        id: "fullTime",
        step: "fin",
        kind: "choice",
        label: "Êtes-vous disponible à temps plein\u00a0?",
        options: YES_NO,
      },
      START_WHEN,
    ],
  },
};

export function getQuestionnaireRole(slug: string | null | undefined): QuestionnaireRole | null {
  if (!slug) return null;
  return Object.prototype.hasOwnProperty.call(QUESTIONNAIRE_ROLES, slug) ? QUESTIONNAIRE_ROLES[slug] : null;
}

/** What every route needs about a role, whichever form it uses. */
export type AnyJobRole = { slug: string; title: string; closesAt: string | null; form: "test-video" | "questionnaire" };

export function getAnyJobRole(slug: string | null | undefined): AnyJobRole | null {
  const q = getQuestionnaireRole(slug);
  if (q) return { slug: q.slug, title: q.title, closesAt: q.closesAt, form: "questionnaire" };
  const v = getJobRole(slug);
  if (v) return { slug: v.slug, title: v.title, closesAt: v.closesAt, form: "test-video" };
  return null;
}

export type QuestionnaireAnswers = Record<string, string>;

export function isQuestionVisible(q: QuestionnaireQuestion, answers: QuestionnaireAnswers): boolean {
  return !q.showIf || (answers[q.showIf.id] ?? "") === q.showIf.equals;
}

export function questionsForStep(role: QuestionnaireRole, step: QuestionnaireStep, answers: QuestionnaireAnswers) {
  return role.questions.filter((q) => q.step === step && isQuestionVisible(q, answers));
}

/** The stop message when an answer means this role is not for the candidate. */
export function questionnaireStop(role: QuestionnaireRole, answers: QuestionnaireAnswers): string | null {
  for (const q of role.questions) {
    if (q.stopIf && isQuestionVisible(q, answers) && (answers[q.id] ?? "") === q.stopIf.equals) return q.stopIf.message;
  }
  return null;
}

export const LONG_ANSWER_MIN = 10;

const digitsOnly = (v: string) => v.replace(/[\s.  ,]/g, "");

/** One answer: the stored value, or the French message under the field. */
export function checkAnswer(q: QuestionnaireQuestion, raw: string | undefined): { value: string | null } | { error: string } {
  const v = String(raw ?? "").trim();
  if (!v) return q.optional ? { value: null } : { error: q.kind === "choice" ? "Choisissez une réponse." : "Répondez à cette question." };
  switch (q.kind) {
    case "choice":
      return q.options?.some((o) => o.value === v) ? { value: v } : { error: "Choisissez une réponse." };
    case "number": {
      const d = digitsOnly(v);
      if (!/^\d{1,12}$/.test(d)) return { error: "Écrivez un nombre, sans lettres." };
      const n = Number(d);
      if (q.min !== undefined && n < q.min) return { error: `Au moins ${q.min.toLocaleString("fr-FR")}.` };
      if (q.max !== undefined && n > q.max) return { error: "Ce nombre est trop grand." };
      return { value: String(n) };
    }
    case "phone": {
      const phone = normalizeAnyPhone(v);
      return phone ? { value: phone } : { error: "Numéro invalide : 8 chiffres, par exemple 70 12 34 56." };
    }
    case "text": {
      const max = q.max ?? 200;
      if (v.length < 2) return { error: "Répondez en quelques mots." };
      if (v.length > max) return { error: `${max} caractères au maximum.` };
      return { value: v };
    }
    case "long": {
      if (v.length < LONG_ANSWER_MIN) return { error: "Répondez en une ou deux phrases." };
      if (v.length > ANSWER_MAX) return { error: `${ANSWER_MAX} caractères au maximum.` };
      return { value: v };
    }
  }
}

/** First problem in one step, as {field, message}, or null when the step is complete. */
export function checkQuestionnaireStep(
  role: QuestionnaireRole,
  step: QuestionnaireStep,
  answers: QuestionnaireAnswers,
): { field: string; message: string } | null {
  for (const q of questionsForStep(role, step, answers)) {
    const result = checkAnswer(q, answers[q.id]);
    if ("error" in result) return { field: `answers.${q.id}`, message: result.error };
    if (q.stopIf && result.value === q.stopIf.equals) return { field: `answers.${q.id}`, message: q.stopIf.message };
  }
  if (role.reference) {
    const { name, phone, relation } = role.reference;
    const filled = [name, phone, relation].filter((id) => String(answers[id] ?? "").trim() !== "");
    const ids = [name, phone, relation];
    if (filled.length > 0 && filled.length < 3 && role.questions.some((q) => q.id === name && q.step === step)) {
      const missing = ids.find((id) => String(answers[id] ?? "").trim() === "")!;
      return { field: `answers.${missing}`, message: "Complétez la personne à contacter, ou laissez les trois cases vides." };
    }
  }
  return null;
}

/** Visible answers only, cleaned (numbers as digits, phones in E.164). */
export function cleanQuestionnaireAnswers(role: QuestionnaireRole, answers: QuestionnaireAnswers): QuestionnaireAnswers {
  const out: QuestionnaireAnswers = {};
  for (const q of role.questions) {
    if (!isQuestionVisible(q, answers)) continue;
    const result = checkAnswer(q, answers[q.id]);
    if ("value" in result && result.value !== null) out[q.id] = result.value;
  }
  return out;
}

export function buildQuestionnaireSchema(role: QuestionnaireRole) {
  return z
    .object({
      website: z.string().optional(), // honeypot, checked by the route
      fullName: stepYouSchema.shape.fullName,
      phone: stepYouSchema.shape.phone,
      quartier: stepYouSchema.shape.quartier,
      cvPath: z.string().trim().optional().nullable(),
      answers: z.record(z.string(), z.string().max(ANSWER_MAX + 50)),
      consent: z.literal(true, { error: "Cochez l'accord sur l'usage de vos données." }),
    })
    .superRefine((value, ctx) => {
      if (value.cvPath && !isUploadPathFor(role.slug, "cv", value.cvPath)) {
        ctx.addIssue({ code: "custom", path: ["cvPath"], message: "CV introuvable : envoyez-le à nouveau." });
      }
      for (const step of ["experience", "situation", "fin"] as const) {
        const problem = checkQuestionnaireStep(role, step, value.answers);
        if (problem) {
          ctx.addIssue({ code: "custom", path: problem.field.split("."), message: problem.message });
          return;
        }
      }
    })
    .transform((value) => ({ ...value, answers: cleanQuestionnaireAnswers(role, value.answers) }));
}

/** The reference column from the answers, or null when none was given. */
export function questionnaireReference(role: QuestionnaireRole, answers: QuestionnaireAnswers) {
  if (!role.reference) return null;
  const name = answers[role.reference.name];
  const phone = answers[role.reference.phone];
  const relation = answers[role.reference.relation];
  return name && phone && relation ? { name, phone, relation } : null;
}

/** An answer as the staff review shows it: option label, number with spaces and unit. */
export function formatQuestionnaireAnswer(q: QuestionnaireQuestion, value: string | undefined): string {
  if (value === undefined || value === "") return "(vide)";
  if (q.kind === "choice") return q.options?.find((o) => o.value === value)?.label ?? value;
  if (q.kind === "number") return `${Number(value).toLocaleString("fr-FR")}${q.unit ? ` ${q.unit}` : ""}`;
  return value;
}

export const QUESTIONNAIRE_DUPLICATE_MESSAGE =
  "Ce numéro a déjà envoyé une candidature pour ce poste. Elle est bien reçue, pas besoin de recommencer.";
