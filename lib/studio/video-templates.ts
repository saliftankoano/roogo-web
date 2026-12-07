// Studio video templates. Pure, so they can be tested and rendered locally.
//
// A template turns a listing (photos, price, place) and an approved voice-over
// into one self-contained HyperFrames page. Every timing is written into the
// page, because a HyperFrames composition's length is read from the markup
// before any script runs. The page is then rendered in the HeyGen cloud.

export type VideoTemplateId = "visite-pov" | "presentateur-coin" | "mosaique-animee";

export const VIDEO_TEMPLATES: {
  id: VideoTemplateId;
  label: string;
  description: string;
  /** Staff training video for this template (unlisted YouTube), linked from the editor. */
  trainingVideoUrl?: string;
}[] = [
  {
    id: "visite-pov",
    label: "Visite POV",
    description:
      "Les photos du bien comme une visite, la voix off, puis le prix et le numéro à appeler.",
  },
  {
    id: "presentateur-coin",
    label: "Présentateur dans le coin",
    description:
      "La vidéo de visite en plein écran, le présentateur qui parle dans un coin, puis le prix et le numéro à appeler.",
  },
  {
    // PRD « Mosaïque animée dans le Studio », approved by Salif 2026-11-29.
    id: "mosaique-animee",
    label: "Mosaïque animée",
    description:
      "Les photos du bien en mosaïque, chacune s'agrandit à son tour pendant la voix off, puis l'affiche entière avec le prix et le numéro.",
    trainingVideoUrl: "https://youtu.be/9NgNivRIzO8",
  },
];

export function isVideoTemplateId(value: unknown): value is VideoTemplateId {
  return VIDEO_TEMPLATES.some((t) => t.id === value);
}

/**
 * HeyGen bills HyperFrames renders by output length. Measured on our account on
 * 2026-10-10: a 40 s 1080p render took $0.08, about $0.12 per minute.
 */
export const VIDEO_USD_PER_MINUTE = 0.12;

export function estimateVideoCostUsd(seconds: number): number {
  return Math.max(0.01, Math.ceil((Math.max(0, seconds) / 60) * VIDEO_USD_PER_MINUTE * 100) / 100);
}

export const VIDEO_SIZE = { width: 1080, height: 1920, fps: 30 } as const;

/** The crossfade between two photos, in seconds. */
export const CROSSFADE = 0.4;
/** Silence before the voice starts, and after it ends. */
export const VOICE_DELAY = 0.4;
/** Staff can slide the voice later in the editor, up to this many seconds. */
export const MAX_VOICE_DELAY = 6;

export function clampVoiceDelay(value: number): number {
  return Math.round(Math.min(MAX_VOICE_DELAY, Math.max(0, value)) * 10) / 10;
}
export const TAIL = 1.4;
/** Studio voices come out quiet (about -27 dB mean); this lifts them to the usual level. */
export const VOICE_GAIN = 2.2;
/** The outro needs this long on screen to finish its animation. */
export const MIN_OUTRO = 5;
/** A photo should stay between these lengths; longer gets boring, shorter feels rushed. */
export const MIN_SHOT = 2.4;
export const MAX_SHOT = 4.5;

export type Shot = {
  src: string;
  start: number;
  end: number;
  zoom: [number, number];
  pan: [number, number];
  y: number;
  chip: string | null;
};

export type VisitePovInput = {
  photos: string[];
  /** Short facts shown over the photos, in order (price, size, rooms...). */
  chips?: string[];
  /** Empty when the video has no voice-over: its length then comes from the photos. */
  voiceUrl: string;
  voiceSeconds: number;
  /** The voice's level, 1 = the usual level (VOICE_GAIN). Set in the editor. */
  voiceLevel?: number;
  /** The music's level when nobody speaks, 0 to 1. Defaults to MUSIC_ALONE, or MUSIC_SOLO in a video without voice. */
  musicLevel?: number;
  /** When the voice starts, in seconds (moved in the editor). Defaults to VOICE_DELAY. */
  voiceDelay?: number;
  /** The script that was spoken, used to start the outro on the call to action. */
  script?: string;
  musicUrl?: string | null;
  logoUrl: string;
  outro: {
    headline: string;
    location: string;
    price: string;
    currency: string;
    note?: string;
    contactLabel?: string;
    phone?: string;
    /** A second number, optional (Salif, 2026-10-11). Stacked under the first. */
    phone2?: string;
    footer?: string;
    backgroundUrl?: string | null;
  };
};

// Slow camera moves, cycled so two neighbouring photos never move the same way.
const MOVES: { zoom: [number, number]; pan: [number, number] }[] = [
  { zoom: [1.0, 1.14], pan: [0.55, 0.45] },
  { zoom: [1.05, 1.16], pan: [0.35, 0.15] },
  { zoom: [1.0, 1.12], pan: [0.75, 0.45] },
  { zoom: [1.05, 1.15], pan: [0.3, 0.6] },
  { zoom: [1.02, 1.12], pan: [0.45, 0.55] },
];

const CTA_MARKERS = [
  "contactez",
  "appelez",
  "écrivez",
  "ecrivez",
  "avec roogo",
  "avec rohgo",
  "pour visiter",
];

/**
 * Outro colors (council pick "D", approved by Salif 2026-10-10): the phone pill
 * stays the only filled orange; orange appears once more as text on the small
 * label; white is kept for the place and the price; supporting lines are dimmed.
 */
export const OUTRO_COLORS = {
  label: "#f5a36a",
  support: "rgba(244, 232, 215, 0.72)",
  rule: "rgba(244, 232, 215, 0.35)",
} as const;

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * When the outro starts: at the call to action if the script has one,
 * estimated from where it sits in the text, otherwise near the end. Always
 * leaves the outro at least MIN_OUTRO seconds.
 */
export function outroStart(voiceSeconds: number, script?: string, voiceDelay = VOICE_DELAY): number {
  const total = voiceDelay + voiceSeconds + TAIL;
  const latest = total - MIN_OUTRO;
  let at = latest;
  if (script) {
    const lower = script.toLowerCase();
    const positions = CTA_MARKERS.map((m) => lower.indexOf(m)).filter((i) => i > 0);
    if (positions.length) {
      const fraction = Math.min(...positions) / lower.length;
      at = Math.min(latest, voiceDelay + voiceSeconds * fraction);
    }
  }
  return round(Math.max(MIN_SHOT, at));
}

/**
 * Lays the photos out until the outro. Too few photos for the time: they are
 * shown again, with a different move. Too many: the extra ones are dropped.
 */
export function planShots(photos: string[], until: number, chips: string[] = []): Shot[] {
  if (!photos.length) return [];
  const ideal = (MIN_SHOT + MAX_SHOT) / 2;
  const count = Math.max(1, Math.round(until / ideal));
  const length = until / count;
  return Array.from({ length: count }, (_, i) => {
    const move = MOVES[i % MOVES.length];
    return {
      src: photos[i % photos.length],
      start: round(i * length),
      end: round(i === count - 1 ? until : (i + 1) * length),
      zoom: move.zoom,
      pan: move.pan,
      y: 0.55,
      chip: chips[i] ?? null,
    };
  });
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const n = (value: number) => String(round(value));

export type OutroText = VisitePovInput["outro"];

/** An outro on its own lasts this long: the animation (about 3 s) plus a hold to read the number. */
export const OUTRO_ONLY_SECONDS = 6;

/**
 * The outro's default text, from the listing. Staff can change every line in
 * the editor; "VILLA À VENDRE, Trame d'accueil" -> label "VILLA À VENDRE".
 */
export function defaultOutro(
  property: { title: string; place: string; price: string; image: string | null },
  phone: string,
): OutroText {
  const match = property.price.match(/^(.*?)\s*(FCFA.*)$/i);
  return {
    headline: (property.title.split(",")[0] ?? "").trim().toUpperCase(),
    location: property.place,
    price: match ? match[1].trim() : property.price,
    currency: match ? match[2].trim().toUpperCase() : "",
    note: "",
    contactLabel: "Appelez ou écrivez-nous sur WhatsApp",
    phone,
    phone2: "",
    footer: "roogobf.com",
    backgroundUrl: property.image,
  };
}

/**
 * Only the outro, to put at the end of a video filmed in person (Salif,
 * 2026-10-10). Same design as the full template, no watermark, no voice.
 */
export function buildOutroOnly(input: {
  outro: OutroText;
  logoUrl: string;
  musicUrl?: string | null;
  musicLevel?: number;
  seconds?: number;
}): { html: string; durationSeconds: number } {
  const total = round(input.seconds ?? OUTRO_ONLY_SECONDS);
  const { html } = compose(
    { ...input, photos: [], voiceUrl: "", voiceSeconds: 0 },
    { total, outroFrom: CROSSFADE / 2, shots: [], delay: null },
  );
  return { html, durationSeconds: total };
}

/** Each photo's time when there is no voice to pace the video. */
export const SILENT_SHOT = (MIN_SHOT + MAX_SHOT) / 2;

/**
 * A video without a voice-over (Salif, 2026-10-11): the music carries it. Each
 * photo gets SILENT_SHOT seconds, then the outro holds as long as an outro alone.
 */
export function silentTiming(photoCount: number): { outroFrom: number; total: number } {
  const outroFrom = round(Math.max(1, photoCount) * SILENT_SHOT);
  return { outroFrom, total: round(outroFrom + OUTRO_ONLY_SECONDS) };
}

export function buildVisitePov(input: VisitePovInput): {
  html: string;
  durationSeconds: number;
  shots: Shot[];
} {
  if (!input.voiceUrl) {
    const { outroFrom, total } = silentTiming(input.photos.length);
    const shots = planShots(input.photos, outroFrom, input.chips);
    return compose({ ...input, musicLevel: input.musicLevel ?? MUSIC_SOLO }, { total, outroFrom, shots, delay: null });
  }
  const delay = clampVoiceDelay(input.voiceDelay ?? VOICE_DELAY);
  const total = round(delay + input.voiceSeconds + TAIL);
  const outroFrom = outroStart(input.voiceSeconds, input.script, delay);
  const shots = planShots(input.photos, outroFrom, input.chips);
  return compose(input, { total, outroFrom, shots, delay });
}

/**
 * What another template puts under the outro instead of the photos. Absent for
 * Visite POV and Fin seule, whose pages must stay exactly as they were.
 */
type Scene = {
  id: string;
  title: string;
  css: string;
  html: string;
  tweens: string;
  musicPoints: Point[];
};

function compose(
  input: VisitePovInput,
  plan: { total: number; outroFrom: number; shots: Shot[]; delay: number | null },
  scene?: Scene,
): { html: string; durationSeconds: number; shots: Shot[] } {
  const { total, outroFrom, shots, delay } = plan;
  const compositionId = scene?.id ?? "visite-pov";
  const hasScene = shots.length > 0 || Boolean(scene);
  const o = input.outro;
  const XF = CROSSFADE;
  // One or two numbers; two are stacked and a little smaller so the outro keeps its balance.
  const phones = [o.phone, o.phone2].map((p) => (p ?? "").trim()).filter(Boolean);

  const shotHtml = shots
    .map((s, i) => {
      const a = Math.max(0, s.start - XF / 2);
      const b = i === shots.length - 1 ? outroFrom + XF / 2 : s.end + XF / 2;
      return `      <div id="shot-${i}" class="clip shot" style="z-index:${i + 1}" data-start="${n(a)}" data-duration="${n(b - a)}">
        <img id="img-${i}" src="${esc(s.src)}" alt="">${s.chip ? `\n        <div id="chip-${i}" class="chip">${esc(s.chip)}</div>` : ""}
      </div>`;
    })
    .join("\n");

  const shotTweens = shots
    .map((s, i) => {
      const a = Math.max(0, s.start - XF / 2);
      const b = i === shots.length - 1 ? outroFrom + XF / 2 : s.end + XF / 2;
      const lines = [
        i === 0
          ? `tl.set("#shot-0", { opacity: 1 }, 0);`
          : `tl.fromTo("#shot-${i}", { opacity: 0 }, { opacity: 1, duration: ${XF}, ease: "none" }, ${n(a)});`,
        `tl.fromTo("#img-${i}", { scale: ${s.zoom[0]}, objectPosition: "${s.pan[0] * 100}% ${s.y * 100}%" }, { scale: ${s.zoom[1]}, objectPosition: "${s.pan[1] * 100}% ${s.y * 100}%", duration: ${n(b - a)}, ease: "sine.inOut" }, ${n(a)});`,
      ];
      if (s.chip) {
        lines.push(
          `tl.fromTo("#chip-${i}", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3, ease: "power2.out" }, ${n(s.start + 0.15)});`,
        );
      }
      return "        " + lines.join("\n        ");
    })
    .join("\n");

  const outroAt = outroFrom - XF / 2;
  const priceSize =
    o.price.length > 10 ? Math.max(96, Math.floor(1500 / o.price.length)) : 150;
  // Music runs the whole video: low under the voice, up when nobody speaks,
  // faded out on the last frame (Salif, 2026-10-11).
  const voiceSpan =
    delay !== null && input.voiceUrl ? { start: delay, end: delay + input.voiceSeconds } : null;
  const musicLane = JSON.stringify({
    version: 1,
    lanes: [{ target: "volume", points: scene?.musicPoints ?? musicEnvelope(total, voiceSpan, input.musicLevel) }],
  });
  const voiceGain = round(VOICE_GAIN * clampVoiceLevel(input.voiceLevel ?? 1));
  const music = input.musicUrl
    ? `\n      <audio id="music" src="${esc(input.musicUrl)}" data-start="0" data-duration="${n(total)}" data-track-index="10" data-volume="1" data-automation='${musicLane}'></audio>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=${VIDEO_SIZE.width}, height=${VIDEO_SIZE.height}">
    <title>Roogo ${scene?.title ?? (shots.length ? "Visite POV" : "Fin de vidéo")}</title>
    <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@700;800;900&family=Urbanist:wght@700&display=block" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; height: 100%; overflow: hidden; background: #111; }
      #root { position: relative; width: ${VIDEO_SIZE.width}px; height: ${VIDEO_SIZE.height}px; overflow: hidden; font-family: "Nunito", sans-serif; }
      .clip { position: absolute; inset: 0; }
      .shot { overflow: hidden; opacity: 0; }
      .shot img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .chip { position: absolute; left: 50%; top: 1180px; transform: translateX(-50%); background: rgba(201,106,46,.96); color: #fff;
        border-radius: 999px; padding: 22px 48px; font: 700 58px/1.15 "Urbanist", sans-serif; white-space: nowrap; box-shadow: 4px 8px 0 rgba(0,0,0,.27); opacity: 0; }
      #wm { z-index: 50; pointer-events: none; }
      #wm .badge { position: absolute; top: 90px; right: 68px; width: 116px; height: 116px; border-radius: 50%; background: rgba(255,255,255,.92);
        display: flex; align-items: center; justify-content: center; }
      #wm img, .logo-badge img { object-fit: contain; }
      #wm img { width: 84px; height: 84px; }
      #outro { z-index: 60; opacity: 0; background: linear-gradient(180deg, #cb7215 0%, #a85c0e 100%); }
      #outro-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(43,36,29,.55) 0%, rgba(43,36,29,.78) 45%, rgba(43,36,29,.92) 100%); }
      .logo-glow { position: absolute; left: 50%; top: 300px; width: 440px; height: 440px; transform: translate(-50%,-50%);
        background: radial-gradient(circle, rgba(255,255,255,.45) 0%, rgba(255,255,255,0) 70%); border-radius: 50%; opacity: 0; }
      .logo-badge { position: absolute; left: 50%; top: 300px; width: 180px; height: 180px; transform: translate(-50%,-50%); background: #fff;
        border-radius: 50%; display: flex; align-items: center; justify-content: center; opacity: 0; }
      .logo-badge img { width: 124px; height: 124px; }
      .line { position: absolute; left: 0; right: 0; text-align: center; padding: 0 60px; opacity: 0; }
      .headline { top: 560px; font-size: 38px; font-weight: 800; color: ${o.backgroundUrl ? OUTRO_COLORS.label : "#ffffff"}; letter-spacing: 6px; }
      .location { top: 615px; font-size: 64px; font-weight: 900; color: #fff; }
      .price { top: 760px; color: #fff; padding: 0 30px; }
      .amount { display: block; font-size: ${priceSize}px; font-weight: 900; letter-spacing: 1px; line-height: 1; }
      .currency { display: block; font-size: 48px; font-weight: 800; color: ${OUTRO_COLORS.support}; letter-spacing: 6px; margin-top: 14px; }
      .rule { position: absolute; left: 50%; top: 1000px; width: 130px; height: 4px; margin-left: -65px; border-radius: 4px; background: ${OUTRO_COLORS.rule}; opacity: 0; }
      .note { top: 1026px; font-size: 36px; font-weight: 700; color: ${OUTRO_COLORS.support}; }
      .contact { top: 1300px; }
      .contact-label { font-size: 38px; font-weight: 800; color: ${OUTRO_COLORS.support}; }
      .contact.two { top: 1250px; }
      .contact.two .phone-pill { margin-top: 20px; padding: 22px 52px; font-size: 68px; }
      .phone-pill { display: inline-block; margin-top: 26px; background: ${o.backgroundUrl ? "#cb7215" : "#2b241d"}; border-radius: 100px;
        padding: 26px 60px; font-size: 80px; font-weight: 900; color: #fff; letter-spacing: 2px; line-height: 1; }
      .footer { top: 1760px; font-size: 34px; font-weight: 800; color: ${OUTRO_COLORS.support}; letter-spacing: 1px; }${scene ? `\n${scene.css}` : ""}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="${compositionId}" data-start="0" data-width="${VIDEO_SIZE.width}" data-height="${VIDEO_SIZE.height}" data-duration="${n(total)}">
${scene ? scene.html : shotHtml}${
        hasScene
          ? `\n      <div id="wm" class="clip" data-start="0" data-duration="${n(outroFrom + XF / 2)}">\n        <div class="badge"><img src="${esc(input.logoUrl)}" alt=""></div>\n      </div>`
          : ""
      }
      <section id="outro" class="clip" data-start="${n(outroAt)}" data-duration="${n(total - outroAt)}">${
        o.backgroundUrl
          ? `\n        <img id="outro-photo" src="${esc(o.backgroundUrl)}" alt="">\n        <div class="shade"></div>`
          : ""
      }
        <div id="logo-glow" class="logo-glow"></div>
        <div id="logo-badge" class="logo-badge"><img src="${esc(input.logoUrl)}" alt="Roogo"></div>
        <div id="headline" class="line headline">${esc(o.headline)}</div>
        <div id="location" class="line location">${esc(o.location)}</div>${
          o.price
            ? `\n        <div id="price" class="line price"><span class="amount">${esc(o.price)}</span><span class="currency">${esc(o.currency)}</span></div>`
            : ""
        }
        <div id="rule" class="rule"></div>${o.note ? `\n        <div id="note" class="line note">${esc(o.note)}</div>` : ""}${
          phones.length
            ? `\n        <div id="contact" class="line contact${phones.length > 1 ? " two" : ""}"><div class="contact-label">${esc(o.contactLabel ?? "Appelez ou écrivez-nous sur WhatsApp")}</div>${phones.map((p) => `<div><span class="phone-pill">${esc(p)}</span></div>`).join("")}</div>`
            : ""
        }
        <div id="footer" class="line footer">${esc(o.footer ?? "roogobf.com")}</div>
      </section>
${
        delay !== null && input.voiceUrl
          ? `      <audio id="voice" src="${esc(input.voiceUrl)}" data-start="${n(delay)}" data-duration="${n(total - delay)}" data-volume="${voiceGain}"></audio>`
          : ""
      }${music}
      <script>
        const tl = gsap.timeline({ paused: true });
${scene ? scene.tweens : shotTweens}
        const o = ${n(outroAt)};
        ${hasScene ? `tl.fromTo("#outro", { opacity: 0 }, { opacity: 1, duration: ${XF}, ease: "none" }, o);` : `tl.set("#outro", { opacity: 1 }, 0);`}
        tl.fromTo("#logo-glow", { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.5, ease: "power2.out" }, o + 0.1);
        tl.to("#logo-glow", { opacity: 0, scale: 1.6, duration: 1.0, ease: "power2.out" }, o + 0.65);
        tl.fromTo("#logo-badge", { opacity: 0 }, { opacity: 1, duration: 0.55, ease: "power2.out" }, o + 0.15);
        tl.fromTo("#headline", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, o + 0.6);
        tl.fromTo("#location", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, o + 0.75);${
          o.price
            ? `\n        tl.fromTo("#price", { opacity: 0, scale: 0.7, y: 20 }, { opacity: 1, scale: 1, y: 0, duration: 0.6, ease: "back.out(1.8)" }, o + 1.05);`
            : ""
        }
        tl.fromTo("#rule", { opacity: 0, scaleX: 0.3 }, { opacity: 1, scaleX: 1, duration: 0.45, ease: "power3.out" }, o + 1.4);${o.note ? `\n        tl.fromTo("#note", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }, o + 1.5);` : ""}${
          phones.length
            ? `\n        tl.fromTo("#contact", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.55, ease: "back.out(1.6)" }, o + 2.0);`
            : ""
        }
        tl.fromTo("#footer", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, o + 2.5);${
          o.backgroundUrl
            ? `\n        tl.fromTo("#outro-photo", { scale: 1.0 }, { scale: 1.06, duration: ${n(total - outroAt)}, ease: "none" }, o);`
            : ""
        }
        window.__timelines = window.__timelines || {};
        window.__timelines["${compositionId}"] = tl;
        tl.seek(0);
      </script>
    </div>
  </body>
</html>
`;

  return { html, durationSeconds: total, shots };
}

/**
 * File name for a downloaded studio video, read like a real title:
 * "Roogo - Maison à vendre, Koubri - Visite du bien.mp4", "... - Fin de vidéo.mp4" or
 * "... - Visite avec présentateur.mp4". `label` is the stored artifact text
 * ("Visite POV · <bien>", "Fin seule · <bien>" or "Présentateur · <bien>").
 */
export function videoDownloadName(label: string, fallbackTitle = ""): string {
  const [kind, ...rest] = label.split("·").map((part) => part.trim());
  const place = rest.join(" ").trim();
  const what =
    /^fin/i.test(kind) || /^fin/i.test(fallbackTitle)
      ? "Fin de vidéo"
      : /^présentateur/i.test(kind) || /présentateur/i.test(fallbackTitle)
        ? "Visite avec présentateur"
        : /^mosaïque/i.test(kind) || /mosaïque/i.test(fallbackTitle)
          ? "Mosaïque animée"
          : "Visite du bien";
  const clean = (text: string) =>
    text.replace(/[^\p{L}\p{N} ,'()-]/gu, " ").replace(/\s+/g, " ").trim();
  const subject = clean(place || (kind && !/^(visite pov|fin seule|présentateur|mosaïque)$/i.test(kind) ? kind : ""));
  return subject ? `Roogo - ${subject} - ${what}.mp4` : `Roogo - ${what}.mp4`;
}

/* ---------- music level (Salif, 2026-10-11) ---------- */

/** Music level while the voice speaks, and when it does not (0 to 1). */
export const MUSIC_UNDER_VOICE = 0.08;
export const MUSIC_ALONE = 0.32;
/** Without a voice-over the music is the star: near full level by default. */
export const MUSIC_SOLO = 0.9;
/** Under the voice, the music keeps this share of its level (0.08 / 0.32). */
const DUCK = MUSIC_UNDER_VOICE / MUSIC_ALONE;

/** Staff set the music level from 0 to 100 % (Salif, 2026-10-11). */
export function clampMusicLevel(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0, value)) * 100) / 100 : MUSIC_ALONE;
}

/** The voice level from 0 to 200 % of the usual level. */
export const MAX_VOICE_LEVEL = 2;
export function clampVoiceLevel(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(MAX_VOICE_LEVEL, Math.max(0, value)) * 100) / 100 : 1;
}
const RAMP = 0.6;
const FADE_IN = 0.8;
const FADE_OUT = 1.6;

type Point = { t: number; v: number };

/**
 * The music's volume over the video, as points for a HyperFrames volume lane
 * (`t` in seconds from the start of the video). `voice` is when the voice plays;
 * null for an outro on its own.
 */
export function musicEnvelope(
  total: number,
  voice: { start: number; end: number } | null,
  level: number = MUSIC_ALONE,
): Point[] {
  const end = round(total);
  const fadeOutAt = Math.max(FADE_IN, end - FADE_OUT);
  const alone = clampMusicLevel(level);
  const under = round(alone * DUCK);
  const points: Point[] = [
    { t: 0, v: 0 },
    { t: Math.min(FADE_IN, fadeOutAt), v: alone },
  ];
  if (voice && voice.end > voice.start) {
    const down = Math.max(FADE_IN, voice.start - RAMP / 2);
    const up = Math.min(fadeOutAt, voice.end + RAMP / 2);
    if (up > down + RAMP) {
      points.push(
        { t: down, v: alone },
        { t: down + RAMP, v: under },
        { t: up - RAMP < down + RAMP ? down + RAMP : up - RAMP, v: under },
        { t: up, v: alone },
      );
    }
  }
  points.push({ t: fadeOutAt, v: alone }, { t: end, v: 0 });
  // Sorted, rounded, and never two points at the same time.
  const out: Point[] = [];
  for (const p of points.sort((a, b) => a.t - b.t)) {
    const t = round(p.t);
    if (out.length && t <= out[out.length - 1].t) continue;
    out.push({ t, v: p.v });
  }
  return out;
}

/** The level at time `t`, for the editor's preview (same curve as the render). */
export function musicLevelAt(points: Point[], t: number): number {
  if (!points.length || t <= points[0].t) return points[0]?.v ?? 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (t <= b.t) return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1);
  }
  return points[points.length - 1].v;
}

/* ---------- Présentateur dans le coin (Ablassé, 2026-10-11) ---------- */

export type PresenterCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

/**
 * Where the presenter's window sits. These are DEFAULTS chosen before Ablassé's
 * example video arrived: change them here once it does. Pixels are on the
 * 1080x1920 frame.
 */
export const PRESENTER_LAYOUT = {
  corner: "bottom-right" as PresenterCorner,
  /** Window width as a share of the frame width. */
  widthRatio: 0.32,
  /** Height over width: 4:3 portrait shows a phone-filmed presenter head and shoulders. */
  heightOverWidth: 4 / 3,
  /** Distance from the side edge. */
  sideMargin: 48,
  /** Distance from the bottom edge: clear of captions and the post text on Reels and TikTok. */
  bottomMargin: 300,
  /** Distance from the top edge for a top corner, below the Roogo badge. */
  topMargin: 90,
  radius: 36,
  border: 6,
  /** Where the presenter's face usually is in the clip (CSS object-position). */
  focus: "50% 30%",
} as const;

/** The Roogo badge, top-right (same box as the Visite POV watermark). */
export const BADGE_BOX = { x: 1080 - 68 - 116, y: 90, w: 116, h: 116 } as const;
const BADGE_CLEARANCE = 32;

export type Rect = { x: number; y: number; w: number; h: number };

/** The window's box on the frame, kept clear of the Roogo badge. */
export function presenterRect(layout: Partial<typeof PRESENTER_LAYOUT> = {}): Rect & { radius: number; border: number } {
  const l = { ...PRESENTER_LAYOUT, ...layout };
  const w = Math.round(VIDEO_SIZE.width * Math.min(0.6, Math.max(0.15, l.widthRatio)));
  const h = Math.round(w * l.heightOverWidth);
  const right = l.corner.endsWith("right");
  const x = right ? VIDEO_SIZE.width - l.sideMargin - w : l.sideMargin;
  let y = l.corner.startsWith("bottom") ? VIDEO_SIZE.height - l.bottomMargin - h : l.topMargin;
  // A top-right window would cover the badge: it starts below it.
  if (right && !l.corner.startsWith("bottom")) y = Math.max(y, BADGE_BOX.y + BADGE_BOX.h + BADGE_CLEARANCE);
  return { x, y, w, h, radius: l.radius, border: l.border };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The presenter's window appears this long after the first frame, so the house is seen first. */
export const PRESENTER_START = 0.3;
/** Pause after the presenter's last word before the outro. */
export const PRESENTER_TAIL = 0.4;
/** Clips shorter or longer than this are refused (a 3-minute presenter costs about $0.37). */
export const MIN_CLIP_SECONDS = 2;
export const MAX_PRESENTER_SECONDS = 180;

export type WalkSegment = { start: number; duration: number };

export type PresenterPlan = {
  total: number;
  presenterStart: number;
  presenterEnd: number;
  outroFrom: number;
  /** The walkthrough's pieces, back to back: one when it is long enough, a loop otherwise. */
  walk: WalkSegment[];
  looped: boolean;
};

/**
 * Timing of a Présentateur video. The presenter clip sets the length; the outro
 * follows it. A walkthrough longer than needed is cut where the outro covers it.
 * A shorter one LOOPS from its start (chosen over freezing the last frame: a
 * frozen house reads as a broken video, a loop keeps moving, and HyperFrames can
 * only hold a final frame with a pre-extracted still, which we cannot make for a
 * clip that only HeyGen downloads).
 */
export function planPresenterVideo(walkthroughSeconds: number, presenterSeconds: number): PresenterPlan {
  const walkLength = Math.max(MIN_CLIP_SECONDS, walkthroughSeconds);
  const presenterEnd = round(PRESENTER_START + presenterSeconds);
  const outroFrom = round(presenterEnd + PRESENTER_TAIL);
  const total = round(outroFrom + OUTRO_ONLY_SECONDS);
  // The walkthrough stays under the outro until the crossfade has finished.
  const needed = round(outroFrom + CROSSFADE / 2);
  const walk: WalkSegment[] = [];
  for (let start = 0; start < needed - 0.01; start = round(start + walkLength)) {
    walk.push({ start, duration: round(Math.min(walkLength, needed - start)) });
  }
  return { total, presenterStart: PRESENTER_START, presenterEnd, outroFrom, walk, looped: walk.length > 1 };
}

/**
 * The music in a Présentateur video: under the presenter's voice from the first
 * second (the presenter speaks almost at once), up after the last word, faded out.
 */
export function presenterMusicEnvelope(plan: PresenterPlan, level: number = MUSIC_ALONE): Point[] {
  const alone = clampMusicLevel(level);
  const under = round(alone * DUCK);
  const fadeOutAt = Math.max(plan.presenterEnd + RAMP, plan.total - FADE_OUT);
  const points: Point[] = [
    { t: 0, v: 0 },
    { t: FADE_IN, v: under },
    { t: plan.presenterEnd, v: under },
    { t: plan.presenterEnd + RAMP, v: alone },
    { t: fadeOutAt, v: alone },
    { t: plan.total, v: 0 },
  ];
  const out: Point[] = [];
  for (const p of points) {
    const t = round(p.t);
    if (out.length && t <= out[out.length - 1].t) continue;
    out.push({ t, v: p.v });
  }
  return out;
}

export type PresenterCornerInput = {
  walkthroughUrl: string;
  walkthroughSeconds: number;
  presenterUrl: string;
  presenterSeconds: number;
  /** The presenter's level, 1 = as filmed. */
  voiceLevel?: number;
  musicUrl?: string | null;
  musicLevel?: number;
  logoUrl: string;
  outro: OutroText;
  layout?: Partial<typeof PRESENTER_LAYOUT>;
};

export function buildPresenterCorner(input: PresenterCornerInput): {
  html: string;
  durationSeconds: number;
  plan: PresenterPlan;
} {
  const plan = planPresenterVideo(input.walkthroughSeconds, input.presenterSeconds);
  const box = presenterRect(input.layout);
  const focus = input.layout?.focus ?? PRESENTER_LAYOUT.focus;
  const presenterVolume = clampVoiceLevel(input.voiceLevel ?? 1);

  // Each loop of the walkthrough is its own timed <video>, so every frame is
  // seekable; all read the same file from its start, sound off.
  const walkHtml = plan.walk
    .map(
      (s, i) =>
        `      <video id="walk-${i}" class="clip walk" src="${esc(input.walkthroughUrl)}" muted playsinline data-start="${n(s.start)}" data-duration="${n(s.duration)}" data-media-start="0" data-track-index="0"></video>`,
    )
    .join("\n");
  // The window is a plain (untimed) box; the timed video sits inside it and
  // carries the presenter's sound.
  const html = `${walkHtml}
      <div id="pip" class="pip">
        <video id="presenter" class="clip" src="${esc(input.presenterUrl)}" playsinline data-has-audio="true" data-start="${n(plan.presenterStart)}" data-duration="${n(input.presenterSeconds)}" data-media-start="0" data-track-index="5" data-volume="${presenterVolume}"></video>
      </div>`;
  const css = `      .walk { width: 100%; height: 100%; object-fit: cover; background: #111; }
      .pip { position: absolute; left: ${box.x}px; top: ${box.y}px; width: ${box.w}px; height: ${box.h}px; z-index: 40; overflow: hidden;
        border-radius: ${box.radius}px; border: ${box.border}px solid #fff; background: #222; box-shadow: 0 18px 44px rgba(0,0,0,.38), 0 4px 12px rgba(0,0,0,.25); opacity: 0; }
      .pip video { width: 100%; height: 100%; object-fit: cover; object-position: ${focus}; }`;
  const tweens = [
    `tl.fromTo("#pip", { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.6)" }, ${n(plan.presenterStart)});`,
    `tl.to("#pip", { opacity: 0, scale: 0.94, duration: 0.3, ease: "power2.in" }, ${n(plan.presenterEnd)});`,
  ]
    .map((line) => "        " + line)
    .join("\n");

  const { html: page, durationSeconds } = compose(
    { ...input, photos: [], voiceUrl: "", voiceSeconds: 0 },
    { total: plan.total, outroFrom: plan.outroFrom, shots: [], delay: null },
    {
      id: "presentateur-coin",
      title: "Présentateur dans le coin",
      css,
      html,
      tweens,
      musicPoints: presenterMusicEnvelope(plan, input.musicLevel),
    },
  );
  return { html: page, durationSeconds, plan };
}

/** The title a finished render gets in the project, from what was rendered. */
export function videoArtifactTitle(input: { mode?: string; template?: string }): string {
  if (input.mode === "outro") return "Fin seule";
  if (input.template === "presentateur-coin") return "Vidéo du bien (Présentateur)";
  if (input.template === "mosaique-animee") return "Vidéo du bien (Mosaïque animée)";
  return "Vidéo du bien (Visite POV)";
}

/** A filmed clip as GET /api/admin/studio/media lists it (FieldMediaDto in lib/studio/field-media.ts). */
export type FieldClip = {
  id: string;
  kind: "photo" | "video" | "file";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  status: "uploading" | "ready" | "failed";
  driveFileId: string | null;
  createdAt: string;
};

/** The clips a Présentateur video can use: ready videos with a known length, newest first. */
export function readyVideoClips(media: FieldClip[]): FieldClip[] {
  return media
    .filter(
      (m) =>
        m.kind === "video" &&
        m.status === "ready" &&
        typeof m.durationSeconds === "number" &&
        m.durationSeconds >= MIN_CLIP_SECONDS,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
