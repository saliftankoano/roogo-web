"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CheckIcon,
  SpinnerGapIcon,
  WhatsappLogoIcon,
} from "@phosphor-icons/react";
import {
  ANSWER_MAX,
  QUESTIONNAIRE_ROLES,
  QUESTIONNAIRE_STEPS,
  buildQuestionnaireSchema,
  checkQuestionnaireStep,
  firstIssueMessage,
  getQuestionnaireRole,
  isApplicationOpen,
  questionnaireStop,
  questionsForStep,
  stepYouSchema,
  type QuestionnaireAnswers,
  type QuestionnaireQuestion,
  type QuestionnaireRole,
  type QuestionnaireStep,
} from "@/lib/job-applications";
import { FilePicker, UploadFailure, prepareCv, uploadFile, type UploadState, type UploadedFile } from "./JobApplicationFlow";

// Short application questionnaire (/carrieres/postuler). Five small steps,
// mobile first: most candidates are on Android phones over mobile data, so
// no video and the CV is optional. The draft stays in this browser until it
// is sent. Questions come from QUESTIONNAIRE_ROLES (lib/job-applications.ts).

export const ROOGO_WHATSAPP_DISPLAY = "67 00 61 16";
export const ROOGO_WHATSAPP_LINK = "https://wa.me/22667006116";

type StepIndex = 0 | 1 | 2 | 3 | 4;
const LAST_STEP: StepIndex = 4;
const ROLE_STEPS: Record<number, QuestionnaireStep> = { 2: "experience", 3: "situation", 4: "fin" };

type Draft = {
  step: StepIndex;
  role: string;
  fullName: string;
  phone: string;
  quartier: string;
  answers: Record<string, QuestionnaireAnswers>;
  cv: UploadedFile | null;
  consent: boolean;
};

const STORAGE_KEY = "roogo:candidature:postuler:v1";
const sentKey = (slug: string) => `roogo:candidature:${slug}:envoyee`;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // private mode or full storage: the form still works, it just won't resume
  }
}

const inputClass =
  "mt-2 block w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-3 text-base text-neutral-900 placeholder:text-neutral-400 focus:border-[#c96a2e] focus:outline-none focus:ring-2 focus:ring-[#c96a2e]/20";

function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1.5 text-sm font-medium text-red-700">
      {message}
    </p>
  );
}

function Question({
  q,
  value,
  error,
  onChange,
}: {
  q: QuestionnaireQuestion;
  value: string;
  error?: string | null;
  onChange: (value: string) => void;
}) {
  const id = `q-${q.id}`;
  const label = (
    <span className="block text-[15px] font-bold leading-6 text-neutral-900">
      {q.label}
      {q.optional ? <span className="ml-1 font-medium text-neutral-500">(facultatif)</span> : null}
    </span>
  );
  const hint = q.hint ? <span className="mt-0.5 block text-sm text-neutral-500">{q.hint}</span> : null;

  if (q.kind === "choice") {
    const short = (q.options ?? []).every((o) => o.label.length <= 8);
    return (
      <fieldset id={id} className="scroll-mt-28">
        <legend className="contents">{label}</legend>
        {hint}
        <div className={`mt-2.5 grid gap-2 ${short ? "grid-cols-2" : "grid-cols-1"}`}>
          {(q.options ?? []).map((o) => {
            const selected = value === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(o.value)}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-base font-semibold transition-colors duration-200 ${
                  selected
                    ? "border-[#c96a2e] bg-[#c96a2e]/[0.07] text-neutral-900"
                    : "border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400"
                }`}
              >
                {o.label}
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 ${
                    selected ? "border-[#c96a2e] bg-[#c96a2e] text-white" : "border-neutral-300"
                  }`}
                  aria-hidden
                >
                  {selected ? <CheckIcon size={12} weight="bold" /> : null}
                </span>
              </button>
            );
          })}
        </div>
        <FieldError message={error} />
      </fieldset>
    );
  }

  if (q.kind === "long") {
    return (
      <label id={id} className="block scroll-mt-28">
        {label}
        {hint}
        <textarea
          className={`${inputClass} min-h-28 resize-y`}
          value={value}
          maxLength={ANSWER_MAX}
          onChange={(e) => onChange(e.target.value)}
          placeholder={q.placeholder}
        />
        <FieldError message={error} />
      </label>
    );
  }

  return (
    <label id={id} className="block scroll-mt-28">
      {label}
      {hint}
      <input
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={q.placeholder}
        maxLength={q.kind === "text" ? q.max ?? 200 : 24}
        inputMode={q.kind === "number" ? "numeric" : q.kind === "phone" ? "tel" : "text"}
      />
      <FieldError message={error} />
    </label>
  );
}

export function QuestionnaireConfirmation({ roleTitle, phone }: { roleTitle: string; phone: string }) {
  const reduce = useReducedMotion();
  const steps = [
    "L'équipe Roogo lit chaque candidature.",
    `Si votre profil correspond, on vous écrit sur WhatsApp${phone ? ` au ${phone}` : ""} pour un entretien.`,
    "Inutile de renvoyer le formulaire. Une question\u00a0? Écrivez-nous sur WhatsApp.",
  ];
  return (
    <div>
      <motion.div
        initial={reduce ? false : { scale: 0.98, opacity: 0, y: 8 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <CheckCircleIcon size={56} weight="fill" className="text-emerald-600" />
      </motion.div>
      <h2 className="mt-4 text-[1.75rem] font-extrabold leading-tight tracking-tight">Candidature envoyée.</h2>
      <p className="mt-1 text-base text-neutral-600">{roleTitle}</p>

      <p className="mt-8 text-xs font-bold uppercase tracking-[0.16em] text-[#c96a2e]">La suite</p>
      <ol className="mt-3 space-y-5">
        {steps.map((text, i) => (
          <motion.li
            key={text}
            className="flex gap-4"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: reduce ? 0 : 0.15 + i * 0.1, ease: "easeOut" }}
          >
            <span className="text-2xl font-extrabold leading-7 text-[#c96a2e]">{i + 1}</span>
            <span className="text-base leading-7 text-neutral-800">{text}</span>
          </motion.li>
        ))}
      </ol>

      <a
        href={ROOGO_WHATSAPP_LINK}
        target="_blank"
        rel="noopener"
        className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1f9d55] px-5 py-3.5 text-base font-bold text-white hover:bg-[#178246] sm:w-auto"
      >
        <WhatsappLogoIcon size={20} weight="fill" />
        WhatsApp Roogo : {ROOGO_WHATSAPP_DISPLAY}
      </a>
    </div>
  );
}

function newDraft(initialRole: string | null): Draft {
  return {
    step: 0,
    role: initialRole ?? "",
    fullName: "",
    phone: "",
    quartier: "",
    answers: {},
    cv: null,
    consent: false,
  };
}

export function QuestionnaireFlow({ initialRole }: { initialRole: string | null }) {
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState<Draft>(() => newDraft(initialRole));
  const [loaded, setLoaded] = useState(false);
  const [sentRole, setSentRole] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cvState, setCvState] = useState<UploadState>({ status: "idle" });
  const [website, setWebsite] = useState(""); // honeypot
  const lastCv = useRef<File | null>(null);
  const abort = useRef<AbortController | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Restore the draft saved in this browser. A role in the link wins.
  useEffect(() => {
    const saved = readStorage(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Partial<Draft>;
        setDraft((d) => {
          const next = { ...d, ...parsed };
          if (initialRole && parsed.role !== initialRole) return { ...next, role: initialRole, step: 0 };
          return next;
        });
      } catch {
        writeStorage(STORAGE_KEY, null);
      }
    }
    setLoaded(true);
  }, [initialRole]);

  useEffect(() => {
    if (loaded && !sentRole) writeStorage(STORAGE_KEY, JSON.stringify(draft));
  }, [draft, loaded, sentRole]);

  const update = useCallback((patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch })), []);

  const role: QuestionnaireRole | null = getQuestionnaireRole(draft.role);
  const answers = (role && draft.answers[role.slug]) || {};
  const setAnswer = (id: string, value: string) => {
    if (!role) return;
    setErrors((e) => ({ ...e, [`answers.${id}`]: "" }));
    setDraft((d) => ({ ...d, answers: { ...d.answers, [role.slug]: { ...(d.answers[role.slug] ?? {}), [id]: value } } }));
  };

  const scrollTop = () => topRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });

  const goTo = (step: StepIndex) => {
    setErrors({});
    setFormError(null);
    update({ step });
    scrollTop();
  };

  const showError = (field: string, message: string) => {
    setErrors({ [field]: message });
    const el = document.getElementById(field.startsWith("answers.") ? `q-${field.slice(8)}` : `f-${field}`);
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  async function startCvUpload(file: File) {
    if (!role) return;
    lastCv.current = file;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      setCvState({ status: "uploading", fraction: 0, name: file.name });
      const { blob, type, name } = await prepareCv(file);
      if (blob.size > 10 * 1024 * 1024) throw new UploadFailure("Le CV dépasse 10 Mo.", false);
      const path = await uploadFile(role.slug, "cv", blob, name, type, (fraction) => setCvState({ status: "uploading", fraction, name }), controller.signal);
      update({ cv: { path, name, size: blob.size } });
      setCvState({ status: "idle" });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const message = err instanceof Error ? err.message : "Envoi impossible.";
      setCvState({ status: "error", message, retryable: err instanceof UploadFailure ? err.retryable : true });
    }
  }

  async function next() {
    setFormError(null);
    if (draft.step === 0) {
      if (!role) return showError("role", "Choisissez le poste.");
      return goTo(1);
    }
    if (draft.step === 1) {
      const result = stepYouSchema.pick({ fullName: true, phone: true, quartier: true }).safeParse(draft);
      if (!result.success) {
        const issue = result.error.issues[0];
        return showError(String(issue?.path[0] ?? "fullName"), firstIssueMessage(result.error).replace(" : 3 caractères minimum.", " : écrivez votre nom et prénom."));
      }
      setBusy(true);
      try {
        const res = await fetch("/api/careers/job-applications/check-phone", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: draft.role, phone: draft.phone }),
        });
        const body = (await res.json().catch(() => ({}))) as { alreadyApplied?: boolean; message?: string };
        if (body.alreadyApplied) return showError("phone", body.message ?? "Ce numéro a déjà postulé.");
      } catch {
        // offline: the server checks again on submit
      } finally {
        setBusy(false);
      }
      return goTo(2);
    }
    if (!role) return goTo(0);
    const step = ROLE_STEPS[draft.step];
    const problem = checkQuestionnaireStep(role, step, answers);
    if (problem) return showError(problem.field, problem.message);
    if (draft.step < LAST_STEP) return goTo((draft.step + 1) as StepIndex);
    return submit();
  }

  async function submit() {
    if (!role) return;
    if (cvState.status === "uploading") return setFormError("Attendez la fin de l'envoi du CV.");
    const payload = {
      role: role.slug,
      website,
      fullName: draft.fullName,
      phone: draft.phone,
      quartier: draft.quartier,
      cvPath: draft.cv?.path ?? null,
      answers,
      consent: draft.consent,
    };
    const check = buildQuestionnaireSchema(role).safeParse(payload);
    if (!check.success) {
      const field = check.error.issues[0]?.path.join(".") ?? "";
      if (field === "consent") return showError("consent", firstIssueMessage(check.error));
      return setFormError(firstIssueMessage(check.error));
    }

    setBusy(true);
    try {
      const res = await fetch("/api/careers/job-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; field?: string };
      if (!res.ok || !body.success) {
        if (body.field === "cvPath") update({ cv: null });
        return setFormError(body.error ?? `Envoi impossible (${res.status}). Réessayez.`);
      }
      writeStorage(STORAGE_KEY, null);
      writeStorage(sentKey(role.slug), new Date().toISOString());
      setSentRole(role.slug);
      scrollTop();
    } catch {
      setFormError("Pas de connexion. Vos réponses sont gardées sur ce téléphone : réessayez quand le réseau revient.");
    } finally {
      setBusy(false);
    }
  }

  if (sentRole) {
    return (
      <div ref={topRef} className="scroll-mt-24">
        <QuestionnaireConfirmation roleTitle={getQuestionnaireRole(sentRole)?.title ?? ""} phone={draft.phone} />
      </div>
    );
  }

  const step = draft.step;
  const stop = role && step >= 2 ? questionnaireStop(role, answers) : null;
  const otherRole = Object.values(QUESTIONNAIRE_ROLES).find((r) => r.slug !== draft.role && isApplicationOpen(r));
  const openRoles = Object.values(QUESTIONNAIRE_ROLES).filter((r) => isApplicationOpen(r));

  let lastGroup: string | undefined;

  return (
    <div ref={topRef} className="scroll-mt-24">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-neutral-500">
          Étape {step + 1} sur {QUESTIONNAIRE_STEPS.length}
        </p>
        <p className="text-sm font-bold text-neutral-900">{QUESTIONNAIRE_STEPS[step].title}</p>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200" aria-hidden>
        <motion.div
          className="h-full rounded-full bg-[#c96a2e]"
          initial={false}
          animate={{ width: `${((step + 1) / QUESTIONNAIRE_STEPS.length) * 100}%` }}
          transition={{ duration: reduce ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>

      {/* Honeypot: hidden from people, bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Site web
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
        </label>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${step}-${draft.role}`}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -16 }}
          transition={{ duration: 0.25, ease: "easeOut" }}
          className="mt-7 space-y-7"
        >
          {step === 0 ? (
            <div id="f-role" className="scroll-mt-28">
              <p className="text-[15px] font-bold text-neutral-900">Quel poste vous intéresse ?</p>
              <div className="mt-3 space-y-3" role="radiogroup">
                {openRoles.map((r) => {
                  const selected = draft.role === r.slug;
                  return (
                    <button
                      key={r.slug}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setErrors({});
                        update({ role: r.slug });
                      }}
                      className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition-colors duration-200 ${
                        selected ? "border-[#c96a2e] bg-[#c96a2e]/[0.07]" : "border-neutral-300 bg-white hover:border-neutral-400"
                      }`}
                    >
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 ${
                          selected ? "border-[#c96a2e] bg-[#c96a2e] text-white" : "border-neutral-300"
                        }`}
                        aria-hidden
                      >
                        {selected ? <CheckIcon size={12} weight="bold" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-lg font-extrabold leading-snug text-neutral-900">{r.title}</span>
                        <span className="mt-1 block text-[15px] leading-6 text-neutral-700">{r.pitch}</span>
                        <span className="mt-1.5 block text-sm leading-5 text-neutral-500">{r.mustHave}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <FieldError message={errors.role} />
            </div>
          ) : null}

          {step === 1 ? (
            <>
              <label id="f-fullName" className="block scroll-mt-28">
                <span className="block text-[15px] font-bold text-neutral-900">Nom et prénom</span>
                <input className={inputClass} value={draft.fullName} onChange={(e) => update({ fullName: e.target.value })} autoComplete="name" />
                <FieldError message={errors.fullName} />
              </label>
              <label id="f-phone" className="block scroll-mt-28">
                <span className="block text-[15px] font-bold text-neutral-900">Numéro WhatsApp</span>
                <span className="mt-2 flex items-stretch overflow-hidden rounded-xl border border-neutral-300 bg-white focus-within:border-[#c96a2e] focus-within:ring-2 focus-within:ring-[#c96a2e]/20">
                  <span className="flex items-center bg-neutral-100 px-3 text-base font-semibold text-neutral-600">+226</span>
                  <input
                    className="w-full px-3.5 py-3 text-base text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
                    value={draft.phone}
                    onChange={(e) => update({ phone: e.target.value })}
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder="70 12 34 56"
                  />
                </span>
                <FieldError message={errors.phone} />
              </label>
              <label id="f-quartier" className="block scroll-mt-28">
                <span className="block text-[15px] font-bold text-neutral-900">Quartier où vous habitez</span>
                <input className={inputClass} value={draft.quartier} onChange={(e) => update({ quartier: e.target.value })} placeholder="Ex. Karpala" />
                <FieldError message={errors.quartier} />
              </label>
            </>
          ) : null}

          {step >= 2 && role
            ? questionsForStep(role, ROLE_STEPS[step], answers).map((q) => {
                const heading = q.group && q.group !== lastGroup ? q.group : null;
                lastGroup = q.group;
                return (
                  <div key={q.id} className={heading ? "pt-3" : undefined}>
                    {heading ? (
                      <p className="mb-4 text-xs font-bold uppercase tracking-[0.16em] text-[#c96a2e]">{heading}</p>
                    ) : null}
                    <Question q={q} value={answers[q.id] ?? ""} error={errors[`answers.${q.id}`]} onChange={(v) => setAnswer(q.id, v)} />
                    {stop && q.stopIf && answers[q.id] === q.stopIf.equals ? (
                      <div className="mt-4">
                        <p className="text-base leading-7 text-neutral-800">{stop}</p>
                        {otherRole ? (
                          <button
                            type="button"
                            onClick={() => goTo(0)}
                            className="mt-2 inline-flex items-center gap-1.5 text-base font-bold text-[#8a4924] underline underline-offset-4"
                          >
                            Voir l&apos;autre poste : {otherRole.title}
                            <ArrowRightIcon size={16} weight="bold" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })
            : null}

          {step === LAST_STEP ? (
            <>
              <div>
                <span className="block text-[15px] font-bold text-neutral-900">
                  CV <span className="font-medium text-neutral-500">(facultatif)</span>
                </span>
                <span className="mt-0.5 block text-sm text-neutral-500">PDF ou photo, 10 Mo au maximum.</span>
                <FilePicker
                  kind="cv"
                  accept="application/pdf,image/*"
                  uploaded={draft.cv}
                  state={cvState}
                  onPick={(file) => void startCvUpload(file)}
                  onRetry={() => lastCv.current && void startCvUpload(lastCv.current)}
                  onRemove={() => update({ cv: null })}
                  label="le CV"
                  emptyText="Ajouter un CV ou une photo du CV"
                />
              </div>
              <label id="f-consent" className="flex scroll-mt-28 items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#c96a2e]"
                  checked={draft.consent}
                  onChange={(e) => {
                    setErrors({});
                    update({ consent: e.target.checked });
                  }}
                />
                <span className="text-[15px] leading-6 text-neutral-700">
                  J&apos;accepte que Roogo utilise ces informations uniquement pour ce recrutement.
                </span>
              </label>
              <FieldError message={errors.consent} />
            </>
          ) : null}
        </motion.div>
      </AnimatePresence>

      {formError ? (
        <p role="alert" className="mt-6 text-base font-medium text-red-700">
          {formError}
        </p>
      ) : null}

      <div className="mt-8 flex items-center gap-3">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => goTo((step - 1) as StepIndex)}
            className="inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border border-neutral-300 text-neutral-700 hover:bg-white"
            aria-label="Retour"
          >
            <ArrowLeftIcon size={18} weight="bold" />
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy || cvState.status === "uploading" || Boolean(stop)}
          onClick={() => void next()}
          className="inline-flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#c96a2e] px-5 text-base font-bold text-white transition-colors duration-200 hover:bg-[#8a4924] disabled:opacity-50"
        >
          {busy ? <SpinnerGapIcon size={18} className="animate-spin" /> : null}
          {step === LAST_STEP ? "Envoyer ma candidature" : "Continuer"}
          {step < LAST_STEP && !busy ? <ArrowRightIcon size={18} weight="bold" /> : null}
        </button>
      </div>
      <p className="mt-3 text-center text-xs text-neutral-500">Vos réponses restent sur ce téléphone jusqu&apos;à l&apos;envoi.</p>
    </div>
  );
}
