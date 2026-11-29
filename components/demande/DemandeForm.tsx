"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BEDROOM_CHOICES,
  BUDGET_LIMITS,
  CITIES,
  CONTACT_TIME_LABELS,
  CONTACT_TIME_VALUES,
  COURTYARD_LABELS,
  COURTYARD_VALUES,
  DOCUMENT_LABELS,
  DOCUMENT_VALUES,
  FUNDS_READY_LABELS,
  FUNDS_READY_VALUES,
  RENT_ADVANCE_LABELS,
  RENT_ADVANCE_VALUES,
  MOVE_IN_LABELS,
  MOVE_IN_VALUES,
  OUAGA_QUARTIERS,
  SALON_CHOICES,
  SEARCHER_FOR_LABELS,
  SEARCHER_FOR_VALUES,
  SEARCHER_LOCATION_LABELS,
  SEARCHER_LOCATION_VALUES,
  asksArea,
  asksCourtyard,
  asksRooms,
  formatFcfa,
  mustHavesFor,
  normalizePhone,
  propertyTypeOptions,
  type DemandeListingType,
} from "@/lib/demande-options";

// Public « demande spécifique » form (roogobf.com/demande). Light on purpose:
// no animation library, no validation library on the phone (the API checks
// everything again). Answers are kept on the phone until sent, so a dropped
// connection loses nothing.

type Form = {
  listing_type: DemandeListingType | "";
  property_type: string;
  bedrooms: number | null;
  salons: number | null;
  min_area: string;
  business_activity: string;
  city_choice: string;
  other_city: string;
  neighborhoods: string[];
  excluded_zones: string[];
  budget: string;
  move_in: string;
  funds_ready: string;
  rent_advance: string;
  must_haves: string[];
  courtyard: string;
  documents_expected: string[];
  searcher_for: string;
  searcher_location: string;
  searcher_country: string;
  customer_name: string;
  whatsapp: string;
  call_phone: string;
  contact_time: string;
  message: string;
  website: string;
};

const EMPTY: Form = {
  listing_type: "",
  property_type: "",
  bedrooms: null,
  salons: null,
  min_area: "",
  business_activity: "",
  city_choice: "Ouagadougou",
  other_city: "",
  neighborhoods: [],
  excluded_zones: [],
  budget: "",
  move_in: "",
  funds_ready: "",
  rent_advance: "",
  must_haves: [],
  courtyard: "",
  documents_expected: [],
  searcher_for: "",
  searcher_location: "",
  searcher_country: "",
  customer_name: "",
  whatsapp: "",
  call_phone: "",
  contact_time: "",
  message: "",
  website: "",
};

const STORAGE_KEY = "roogo-demande-v1";
const STEPS = ["Votre projet", "Où", "Budget", "Vos besoins", "Vous"] as const;

const RENT_BUDGETS = [25_000, 50_000, 75_000, 100_000, 150_000, 250_000];
const BUY_BUDGETS = [5_000_000, 10_000_000, 15_000_000, 25_000_000, 50_000_000, 100_000_000];
const shortFcfa = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("fr-FR")} M` : `${(n / 1000).toLocaleString("fr-FR")} 000`;

const digits = (value: string) => value.replace(/\D/g, "");
const groupDigits = (value: string) => digits(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-12 rounded-full border px-4 py-2.5 text-[15px] font-bold transition-[background-color,color,border-color,transform] duration-200 ease-out active:scale-[0.97] ${
        selected
          ? "border-primary bg-primary text-white"
          : "border-line bg-white text-ink hover:border-primary"
      }`}
    >
      {children}
    </button>
  );
}

function Question({
  label,
  hint,
  error,
  children,
  id,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <fieldset className="mt-8 first:mt-0" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-lg font-black text-ink">{label}</legend>
      {hint && <p className="mt-1 text-sm text-ink-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm font-bold text-danger-strong">
          {error}
        </p>
      )}
    </fieldset>
  );
}

const inputClass =
  "block min-h-12 w-full rounded-2xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink outline-none transition-colors focus:border-primary";

function TextLine({
  label,
  hint,
  error,
  id,
  ...props
}: {
  label: string;
  hint?: string;
  error?: string;
  id: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="mt-6 first:mt-0">
      <label htmlFor={id} className="block text-lg font-black text-ink">
        {label}
      </label>
      {hint && <p className="mt-1 text-sm text-ink-muted">{hint}</p>}
      <input id={id} className={`${inputClass} mt-3`} aria-invalid={!!error} {...props} />
      {error && (
        <p role="alert" className="mt-2 text-sm font-bold text-danger-strong">
          {error}
        </p>
      )}
    </div>
  );
}

function PlaceList({
  id,
  values,
  onChange,
  suggestions,
  placeholder,
}: {
  id: string;
  values: string[];
  onChange: (update: (values: string[]) => string[]) => void;
  suggestions: readonly string[];
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const value = raw.trim().replace(/\s+/g, " ");
    if (value.length < 2) return;
    onChange((current) =>
      current.length >= 10 ||
      current.some((v) => v.toLocaleLowerCase("fr-FR") === value.toLocaleLowerCase("fr-FR"))
        ? current
        : [...current, value],
    );
    setDraft("");
  };
  const toggle = (value: string) =>
    values.includes(value) ? onChange((current) => current.filter((v) => v !== value)) : add(value);
  const custom = values.filter((v) => !suggestions.includes(v));
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((q) => (
          <Chip key={q} selected={values.includes(q)} onClick={() => toggle(q)}>
            {q}
          </Chip>
        ))}
        {custom.map((q) => (
          <Chip key={q} selected onClick={() => toggle(q)}>
            {q} <span aria-hidden="true">×</span>
            <span className="sr-only">, retirer</span>
          </Chip>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }}
          placeholder={placeholder}
          maxLength={80}
          autoComplete="off"
          enterKeyHint="done"
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => add(draft)}
          disabled={draft.trim().length < 2}
          className="min-h-12 shrink-0 rounded-2xl bg-ink px-4 text-[15px] font-bold text-white transition-opacity disabled:opacity-40"
        >
          Ajouter
        </button>
      </div>
    </div>
  );
}

type Errors = Partial<Record<keyof Form | "budget_max" | "city", string>>;

function validate(step: number, f: Form): Errors {
  const e: Errors = {};
  const buy = f.listing_type === "vendre";
  if (step === 0) {
    if (!f.listing_type) e.listing_type = "Choisissez louer ou acheter.";
    if (!f.property_type) e.property_type = "Choisissez le type de bien.";
    if (asksRooms(f.property_type)) {
      if (f.bedrooms === null) e.bedrooms = "Combien de chambres ?";
      if (f.salons === null) e.salons = "Combien de salons ?";
    }
  }
  if (step === 1) {
    if (f.city_choice === "autre" && f.other_city.trim().length < 2) e.other_city = "Indiquez la ville.";
  }
  if (step === 2) {
    const n = Number(digits(f.budget));
    const limits = BUDGET_LIMITS[buy ? "vendre" : "louer"];
    if (!n) e.budget = "Indiquez votre budget.";
    else if (n < limits.min)
      e.budget = `Le budget doit être d'au moins ${formatFcfa(limits.min)}${buy ? "" : " par mois"}.`;
    else if (n > limits.max) e.budget = "Ce montant semble trop élevé. Vérifiez les zéros.";
    if (!f.move_in) e.move_in = "Dites-nous quand.";
    if (buy && !f.funds_ready) e.funds_ready = "Choisissez une réponse.";
    if (!buy && !f.rent_advance) e.rent_advance = "Choisissez une réponse.";
  }
  if (step === 3) {
    if (buy && !f.documents_expected.length) e.documents_expected = "Choisissez au moins une réponse.";
  }
  if (step === 4) {
    if (!f.searcher_for) e.searcher_for = "Choisissez une réponse.";
    if (!f.searcher_location) e.searcher_location = "Choisissez une réponse.";
    if (f.searcher_location === "abroad" && f.searcher_country.trim().length < 2)
      e.searcher_country = "Dans quel pays vivez-vous ?";
    if (f.customer_name.trim().length < 2) e.customer_name = "Indiquez votre nom et prénom.";
    if (!normalizePhone(f.whatsapp))
      e.whatsapp = "Numéro invalide. Exemple : 70 12 34 56, ou +33 6 12 34 56 78 hors du Burkina.";
    if (f.call_phone.trim() && !normalizePhone(f.call_phone)) e.call_phone = "Numéro invalide.";
    if (!f.contact_time) e.contact_time = "Choisissez un moment.";
  }
  return e;
}

const FIELD_STEP: Record<string, number> = {
  listing_type: 0,
  property_type: 0,
  bedrooms: 0,
  salons: 0,
  city: 1,
  neighborhoods: 1,
  excluded_zones: 1,
  budget_max: 2,
  move_in: 2,
  funds_ready: 2,
  rent_advance: 2,
  documents_expected: 3,
  must_haves: 3,
  courtyard: 3,
};

export function DemandeForm() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [done, setDone] = useState<{ reference: string | null; name: string; whatsapp: string } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { form?: Partial<Form>; step?: number };
        if (parsed.form) setForm({ ...EMPTY, ...parsed.form, website: "" });
        if (typeof parsed.step === "number") setStep(Math.min(Math.max(parsed.step, 0), STEPS.length - 1));
      }
    } catch {
      // Private mode or blocked storage: start empty.
    }
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current || done) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ form, step }));
    } catch {
      // Storage unavailable: the form still works.
    }
  }, [form, step, done]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };
  const toggleIn = (key: "must_haves" | "documents_expected", value: string) =>
    setForm((f) => {
      let list = f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value];
      if (key === "documents_expected") {
        // « Je ne sais pas encore » excludes the precise documents.
        list = value === "any" ? (list.includes("any") ? ["any"] : []) : list.filter((v) => v !== "any");
      }
      setErrors((e) => ({ ...e, [key]: undefined }));
      return { ...f, [key]: list };
    });

  const buy = form.listing_type === "vendre";
  const city = form.city_choice === "autre" ? form.other_city.trim() : form.city_choice;
  const scrollTop = () => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  const chooseListing = (value: DemandeListingType) =>
    setForm((f) => {
      if (f.listing_type === value) return f;
      const keepType = propertyTypeOptions(value).some((t) => t.value === f.property_type);
      return {
        ...f,
        listing_type: value,
        property_type: keepType ? f.property_type : "",
        budget: "",
        must_haves: [],
      };
    });
  const chooseType = (value: string) =>
    setForm((f) => ({
      ...f,
      property_type: value,
      bedrooms: asksRooms(value) ? (f.bedrooms ?? 2) : null,
      salons: asksRooms(value) ? (f.salons ?? 1) : null,
      must_haves: f.must_haves.filter((m) => mustHavesFor(value).some((o) => o.value === m)),
    }));

  const next = () => {
    const e = validate(step, form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    scrollTop();
  };
  const back = () => {
    setErrors({});
    setStep((s) => Math.max(s - 1, 0));
    scrollTop();
  };

  async function submit() {
    const e = validate(4, form);
    setErrors(e);
    if (Object.keys(e).length || sending) return;
    setSending(true);
    setSendError("");
    try {
      const res = await fetch("/api/demandes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listing_type: form.listing_type,
          property_type: form.property_type,
          bedrooms: form.bedrooms,
          salons: form.salons,
          min_area: digits(form.min_area) ? Number(digits(form.min_area)) : null,
          business_activity: form.business_activity,
          city,
          neighborhoods: form.neighborhoods,
          excluded_zones: form.excluded_zones,
          budget_max: Number(digits(form.budget)),
          move_in: form.move_in,
          funds_ready: buy ? form.funds_ready || null : null,
          rent_advance: buy ? null : form.rent_advance || null,
          must_haves: form.must_haves,
          courtyard: asksCourtyard(form.listing_type || "louer", form.property_type) ? form.courtyard || "any" : null,
          documents_expected: buy ? form.documents_expected : [],
          searcher_for: form.searcher_for,
          searcher_location: form.searcher_location,
          searcher_country: form.searcher_country,
          customer_name: form.customer_name,
          whatsapp: form.whatsapp,
          call_phone: form.call_phone,
          contact_time: form.contact_time,
          message: form.message,
          website: form.website,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string; field?: string; reference?: string | null }
        | null;
      if (!res.ok || !data?.success) {
        const field = data?.field?.split(".")[0];
        if (field && field in FIELD_STEP) {
          setStep(FIELD_STEP[field]);
          setErrors({ [field === "budget_max" ? "budget" : field]: data?.error });
          scrollTop();
        }
        setSendError(
          data?.error ||
            (res.status === 0 || !res.status
              ? "Pas de connexion. Vos réponses sont gardées, réessayez."
              : "Envoi impossible. Vos réponses sont gardées, réessayez."),
        );
        return;
      }
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {}
      setDone({
        reference: data.reference ?? null,
        name: form.customer_name.trim().split(/\s+/)[0] ?? "",
        whatsapp: normalizePhone(form.whatsapp) ?? form.whatsapp,
      });
      scrollTop();
    } catch {
      setSendError("Pas de connexion. Vos réponses sont gardées sur ce téléphone, réessayez.");
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <div ref={topRef} className="animate-[studio-rise_360ms_ease-out] scroll-mt-28">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-brand-text">Demande envoyée</p>
        <h1 className="mt-3 text-4xl font-black leading-[1.02] tracking-tight text-ink sm:text-5xl">
          Merci{done.name ? ` ${done.name}` : ""}, c’est bien reçu.
        </h1>
        {done.reference && (
          <p className="mt-5 text-ink-body">
            Votre numéro de demande
            <span className="mt-1 block text-3xl font-black tracking-wide text-ink">{done.reference}</span>
          </p>
        )}
        <h2 className="mt-10 text-xs font-black uppercase tracking-[0.16em] text-ink-muted">La suite</h2>
        <ol className="mt-4 space-y-5">
          {[
            "L’équipe Roogo lit votre demande et cherche parmi les biens et les propriétaires que nous connaissons.",
            `Quand un bien correspond, nous vous écrivons sur WhatsApp au ${done.whatsapp}.`,
            "Pas besoin d’appeler : votre demande est déjà dans notre liste.",
          ].map((text, i) => (
            <li key={i} className="flex gap-4">
              <span className="w-6 shrink-0 text-3xl font-black leading-none text-primary">{i + 1}</span>
              <span className="pt-1 text-base font-semibold leading-relaxed text-ink">{text}</span>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/proprietes"
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-ink px-6 font-black text-white"
          >
            Voir les biens déjà en ligne
          </Link>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY);
              setStep(0);
              setDone(null);
            }}
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-line px-6 font-black text-ink"
          >
            Faire une autre demande
          </button>
        </div>
      </div>
    );
  }

  const types = form.listing_type ? propertyTypeOptions(form.listing_type) : [];
  const budgets = buy ? BUY_BUDGETS : RENT_BUDGETS;
  const budgetValue = Number(digits(form.budget));

  return (
    <div ref={topRef} className="scroll-mt-28">
      {step === 0 && (
        <header className="mb-8">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-brand-text">Demande spécifique</p>
          <h1 className="mt-3 text-4xl font-black leading-[1.02] tracking-tight text-ink sm:text-5xl">
            Dites-nous ce que vous cherchez.
          </h1>
          <p className="mt-4 text-base font-medium text-ink-body">
            Sans créer de compte. L’équipe Roogo cherche pour vous.
          </p>
        </header>
      )}

      <div className="mb-8" aria-live="polite">
        <div className="flex items-baseline justify-between text-sm font-bold">
          <span className="text-ink">{STEPS[step]}</span>
          <span className="text-ink-muted">
            Étape {step + 1} sur {STEPS.length}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out"
            style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEPS.length - 1) next();
          else void submit();
        }}
      >
        {/* Honeypot: hidden from people, bots fill it. */}
        <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
          <label>
            Site web
            <input
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </label>
        </div>

        <div key={step} className="animate-[studio-rise_320ms_ease-out]">
          {step === 0 && (
            <>
              <Question id="listing_type" label="Vous voulez" error={errors.listing_type}>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ["louer", "Louer", "Payer un loyer chaque mois"],
                      ["vendre", "Acheter", "Devenir propriétaire"],
                    ] as const
                  ).map(([value, title, sub]) => {
                    const selected = form.listing_type === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          chooseListing(value);
                          setErrors((e) => ({ ...e, listing_type: undefined }));
                        }}
                        className={`min-h-24 rounded-3xl px-4 py-4 text-left transition-[background-color,color,transform] duration-200 ease-out active:scale-[0.98] ${
                          selected ? "bg-primary text-white" : "bg-white text-ink"
                        }`}
                      >
                        <span className="block text-2xl font-black">{title}</span>
                        <span className={`mt-1 block text-sm font-semibold ${selected ? "text-white/85" : "text-ink-muted"}`}>
                          {sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Question>

              {form.listing_type && (
                <Question id="property_type" label="Quel type de bien ?" error={errors.property_type}>
                  <div className="flex flex-wrap gap-2">
                    {types.map((t) => (
                      <Chip
                        key={t.value}
                        selected={form.property_type === t.value}
                        onClick={() => {
                          chooseType(t.value);
                          setErrors((e) => ({ ...e, property_type: undefined }));
                        }}
                      >
                        {t.label}
                      </Chip>
                    ))}
                  </div>
                </Question>
              )}

              {asksRooms(form.property_type) && (
                <>
                  <Question id="bedrooms" label="Combien de chambres ?" error={errors.bedrooms}>
                    <div className="flex flex-wrap gap-2">
                      {BEDROOM_CHOICES.map((n) => (
                        <Chip key={n} selected={form.bedrooms === n} onClick={() => set("bedrooms", n)}>
                          {n === 5 ? "5 ou plus" : n}
                        </Chip>
                      ))}
                    </div>
                  </Question>
                  <Question id="salons" label="Combien de salons ?" error={errors.salons}>
                    <div className="flex flex-wrap gap-2">
                      {SALON_CHOICES.map((n) => (
                        <Chip key={n} selected={form.salons === n} onClick={() => set("salons", n)}>
                          {n === 3 ? "3 ou plus" : n}
                        </Chip>
                      ))}
                    </div>
                  </Question>
                </>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <Question id="city" label="Dans quelle ville ?">
                <div className="flex flex-wrap gap-2">
                  {CITIES.map((c) => (
                    <Chip
                      key={c}
                      selected={form.city_choice === c}
                      onClick={() => {
                        set("city_choice", c);
                        if (c !== "Ouagadougou") {
                          setForm((f) => ({
                            ...f,
                            city_choice: c,
                            neighborhoods: f.neighborhoods.filter((q) => !(OUAGA_QUARTIERS as readonly string[]).includes(q)),
                          }));
                        }
                      }}
                    >
                      {c}
                    </Chip>
                  ))}
                  <Chip selected={form.city_choice === "autre"} onClick={() => set("city_choice", "autre")}>
                    Autre ville
                  </Chip>
                </div>
              </Question>
              {form.city_choice === "autre" && (
                <TextLine
                  id="other_city"
                  label="Quelle ville ?"
                  value={form.other_city}
                  onChange={(e) => set("other_city", e.target.value)}
                  maxLength={100}
                  autoComplete="address-level2"
                  error={errors.other_city}
                />
              )}
              <Question
                id="neighborhoods"
                label="Quels quartiers vous vont ?"
                hint="Touchez-en plusieurs, ou écrivez un autre quartier. Rien de choisi : tous les quartiers."
              >
                <PlaceList
                  id="neighborhoods-input"
                  values={form.neighborhoods}
                  onChange={(update) => setForm((f) => ({ ...f, neighborhoods: update(f.neighborhoods) }))}
                  suggestions={form.city_choice === "Ouagadougou" ? OUAGA_QUARTIERS : []}
                  placeholder="Autre quartier"
                />
              </Question>
              <Question id="excluded_zones" label="Des zones à éviter ?" hint="Facultatif.">
                <PlaceList
                  id="excluded-input"
                  values={form.excluded_zones}
                  onChange={(update) => setForm((f) => ({ ...f, excluded_zones: update(f.excluded_zones) }))}
                  suggestions={[]}
                  placeholder="Quartier à éviter"
                />
              </Question>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label htmlFor="budget" className="block text-lg font-black text-ink">
                  {buy ? "Votre budget total" : "Votre loyer maximum par mois"}
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  {budgets.map((b) => (
                    <Chip key={b} selected={budgetValue === b} onClick={() => set("budget", String(b))}>
                      {shortFcfa(b)}
                    </Chip>
                  ))}
                </div>
                <div className="relative mt-3">
                  <input
                    id="budget"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={buy ? "Autre montant, ex. 18 000 000" : "Autre montant, ex. 60 000"}
                    value={groupDigits(form.budget)}
                    onChange={(e) => set("budget", digits(e.target.value).slice(0, 12))}
                    aria-invalid={!!errors.budget}
                    className={`${inputClass} pr-20`}
                  />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-muted">
                    FCFA
                  </span>
                </div>
                {budgetValue > 0 && !errors.budget && (
                  <p className="mt-2 text-sm font-bold text-ink">
                    {formatFcfa(budgetValue)}
                    {buy ? "" : " par mois"}
                  </p>
                )}
                {errors.budget && (
                  <p role="alert" className="mt-2 text-sm font-bold text-danger-strong">
                    {errors.budget}
                  </p>
                )}
              </div>
              {buy && (
                <Question
                  id="funds_ready"
                  label="Votre argent est-il prêt ?"
                  hint="Les achats avec Roogo se règlent au comptant."
                  error={errors.funds_ready}
                >
                  <div className="flex flex-wrap gap-2">
                    {FUNDS_READY_VALUES.map((v) => (
                      <Chip key={v} selected={form.funds_ready === v} onClick={() => set("funds_ready", v)}>
                        {FUNDS_READY_LABELS[v]}
                      </Chip>
                    ))}
                  </div>
                </Question>
              )}
              {!buy && (
                <Question
                  id="rent_advance"
                  label="Combien de mois d'avance pouvez-vous payer ?"
                  hint="Le loyer payé d'avance à la signature."
                  error={errors.rent_advance}
                >
                  <div className="flex flex-wrap gap-2">
                    {RENT_ADVANCE_VALUES.map((v) => (
                      <Chip key={v} selected={form.rent_advance === v} onClick={() => set("rent_advance", v)}>
                        {RENT_ADVANCE_LABELS[v]}
                      </Chip>
                    ))}
                  </div>
                </Question>
              )}
              <Question
                id="move_in"
                label={buy ? "Quand voulez-vous acheter ?" : "Quand voulez-vous emménager ?"}
                error={errors.move_in}
              >
                <div className="flex flex-wrap gap-2">
                  {MOVE_IN_VALUES.map((v) => (
                    <Chip key={v} selected={form.move_in === v} onClick={() => set("move_in", v)}>
                      {MOVE_IN_LABELS[v]}
                    </Chip>
                  ))}
                </div>
              </Question>
            </>
          )}

          {step === 3 && (
            <>
              <Question id="must_haves" label="Qu’est-ce qui est indispensable ?" hint="Touchez tout ce qui compte. Facultatif.">
                <div className="flex flex-wrap gap-2">
                  {mustHavesFor(form.property_type).map((m) => (
                    <Chip key={m.value} selected={form.must_haves.includes(m.value)} onClick={() => toggleIn("must_haves", m.value)}>
                      {m.label}
                    </Chip>
                  ))}
                </div>
              </Question>
              {asksCourtyard(form.listing_type || "louer", form.property_type) && (
                <Question id="courtyard" label="Cour unique ou cour commune ?">
                  <div className="flex flex-wrap gap-2">
                    {COURTYARD_VALUES.map((v) => (
                      <Chip
                        key={v}
                        selected={(form.courtyard || "any") === v}
                        onClick={() => set("courtyard", v)}
                      >
                        {COURTYARD_LABELS[v]}
                      </Chip>
                    ))}
                  </div>
                </Question>
              )}
              {buy && (
                <Question
                  id="documents_expected"
                  label="Quel document voulez-vous pour le bien ?"
                  error={errors.documents_expected}
                >
                  <div className="flex flex-wrap gap-2">
                    {DOCUMENT_VALUES.map((v) => (
                      <Chip key={v} selected={form.documents_expected.includes(v)} onClick={() => toggleIn("documents_expected", v)}>
                        {DOCUMENT_LABELS[v]}
                      </Chip>
                    ))}
                  </div>
                </Question>
              )}
              {asksArea(form.property_type) && (
                <TextLine
                  id="min_area"
                  label="Surface minimum"
                  hint="En m². Facultatif."
                  inputMode="numeric"
                  placeholder={form.property_type === "Terrain" ? "Ex. 300" : "Ex. 40"}
                  value={form.min_area}
                  onChange={(e) => set("min_area", digits(e.target.value).slice(0, 7))}
                />
              )}
              {form.property_type === "Commerce" && (
                <TextLine
                  id="business_activity"
                  label="Pour quelle activité ?"
                  hint="Facultatif. Ex. boutique, restaurant, pharmacie."
                  maxLength={200}
                  value={form.business_activity}
                  onChange={(e) => set("business_activity", e.target.value)}
                />
              )}
            </>
          )}

          {step === 4 && (
            <>
              <Question id="searcher_for" label="Vous cherchez" error={errors.searcher_for}>
                <div className="flex flex-wrap gap-2">
                  {SEARCHER_FOR_VALUES.map((v) => (
                    <Chip key={v} selected={form.searcher_for === v} onClick={() => set("searcher_for", v)}>
                      {SEARCHER_FOR_LABELS[v]}
                    </Chip>
                  ))}
                </div>
              </Question>
              <Question id="searcher_location" label="Vous vivez" error={errors.searcher_location}>
                <div className="flex flex-wrap gap-2">
                  {SEARCHER_LOCATION_VALUES.map((v) => (
                    <Chip key={v} selected={form.searcher_location === v} onClick={() => set("searcher_location", v)}>
                      {SEARCHER_LOCATION_LABELS[v]}
                    </Chip>
                  ))}
                </div>
              </Question>
              {form.searcher_location === "abroad" && (
                <TextLine
                  id="searcher_country"
                  label="Dans quel pays ?"
                  maxLength={80}
                  autoComplete="country-name"
                  value={form.searcher_country}
                  onChange={(e) => set("searcher_country", e.target.value)}
                  error={errors.searcher_country}
                />
              )}
              <div className="mt-8">
                <TextLine
                  id="customer_name"
                  label="Nom et prénom"
                  maxLength={80}
                  autoComplete="name"
                  value={form.customer_name}
                  onChange={(e) => set("customer_name", e.target.value)}
                  error={errors.customer_name}
                />
                <TextLine
                  id="whatsapp"
                  label="Votre numéro WhatsApp"
                  hint={
                    form.searcher_location === "abroad"
                      ? "Avec l’indicatif de votre pays, ex. +33 6 12 34 56 78."
                      : "Nous vous écrivons sur ce numéro."
                  }
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={40}
                  placeholder="70 12 34 56"
                  value={form.whatsapp}
                  onChange={(e) => set("whatsapp", e.target.value)}
                  error={errors.whatsapp}
                />
                <TextLine
                  id="call_phone"
                  label="Un autre numéro pour les appels"
                  hint="Facultatif."
                  type="tel"
                  inputMode="tel"
                  maxLength={40}
                  value={form.call_phone}
                  onChange={(e) => set("call_phone", e.target.value)}
                  error={errors.call_phone}
                />
              </div>
              <Question id="contact_time" label="Quand vous joindre ?" error={errors.contact_time}>
                <div className="flex flex-wrap gap-2">
                  {CONTACT_TIME_VALUES.map((v) => (
                    <Chip key={v} selected={form.contact_time === v} onClick={() => set("contact_time", v)}>
                      {CONTACT_TIME_LABELS[v]}
                    </Chip>
                  ))}
                </div>
              </Question>
              <div className="mt-8">
                <label htmlFor="message" className="block text-lg font-black text-ink">
                  Autre chose à nous dire ?
                </label>
                <p className="mt-1 text-sm text-ink-muted">Facultatif.</p>
                <textarea
                  id="message"
                  rows={3}
                  maxLength={1000}
                  value={form.message}
                  onChange={(e) => set("message", e.target.value)}
                  className={`${inputClass} mt-3`}
                />
              </div>
            </>
          )}
        </div>

        {sendError && (
          <p role="alert" className="mt-6 text-sm font-bold text-danger-strong">
            {sendError}
          </p>
        )}

        <div className="sticky bottom-0 z-10 -mx-4 mt-10 flex gap-3 bg-cream px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:static sm:mx-0 sm:px-0">
          {step > 0 && (
            <button
              type="button"
              onClick={back}
              disabled={sending}
              className="min-h-14 rounded-full px-5 text-base font-black text-ink"
            >
              Retour
            </button>
          )}
          <button
            type="submit"
            disabled={sending}
            className="min-h-14 flex-1 rounded-full bg-primary px-6 text-base font-black text-white transition-[background-color,transform] duration-200 ease-out hover:bg-brand-hover active:scale-[0.98] disabled:opacity-60"
          >
            {step < STEPS.length - 1 ? "Continuer" : sending ? "Envoi…" : "Envoyer ma demande"}
          </button>
        </div>
      </form>
    </div>
  );
}
