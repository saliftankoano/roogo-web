// « Mosaïque animée »: a Studio video template (PRD approved by Salif on
// 2026-11-29, vault « PRD - Mosaïque animée dans le Studio »).
//
// The listing's photos sit in one of five mosaic formats chosen by Salif and
// Ablassé. Each photo, in a fixed order, grows from its place to a large frame,
// holds while the voice talks about it, and goes back; the video opens and ends
// on the full poster with the price and the number.
//
// Pure, so it can be tested and shared by the render route (HyperFrames page)
// and the editor preview (same markup, same geometry, same timing).

import {
  TAIL,
  VIDEO_SIZE,
  VOICE_DELAY,
  VOICE_GAIN,
  MUSIC_ALONE,
  MUSIC_SOLO,
  clampVoiceDelay,
  clampVoiceLevel,
  musicEnvelope,
} from "@/lib/studio/video-templates";

const W = VIDEO_SIZE.width;
const round = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => String(round(n));

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------- formats ---------- */

export type MosaicLayoutId = "bord-a-bord" | "tirages" | "nuit" | "trois-bandes" | "une-plus-deux";

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Where one photo sits. `rect` is the visible photo box before any rotation;
 * a rotated print turns by `rotate` degrees around `origin` (the print's centre).
 */
export type Slot = { rect: Rect; rotate?: number; origin?: { x: number; y: number }; radius?: number };

type LayoutDef = {
  id: MosaicLayoutId;
  label: string;
  /** Slots in the DEFAULT EXPANSION ORDER (Salif's rule, 2026-11-29). */
  slots: Slot[];
  /** Colours of the small schematic drawn in the editor's format picker. */
  thumb: { background: string; photo: string; text: string; textRects: Rect[] };
};

// Bento sur fond nuit: a 4 x 5 grid at (48, 590), 984 x 1130, 12 px gaps.
const NC = (984 - 3 * 12) / 4; // column width
const NR = (1130 - 4 * 12) / 5; // row height
const nx = (col: number) => 48 + col * (NC + 12);
const ny = (row: number) => 590 + row * (NR + 12);
const nw = (cols: number) => cols * NC + (cols - 1) * 12;
const nh = (rows: number) => rows * NR + (rows - 1) * 12;

// Tirages posés: white prints, 14 px border and a 52 px caption strip.
type Print = { x: number; y: number; w: number; h: number; rotate: number };
const PRINTS: Print[] = [
  { x: 36, y: 600, w: 560, h: 410, rotate: -3 },
  { x: 570, y: 650, w: 460, h: 340, rotate: 4 },
  { x: 66, y: 1040, w: 440, h: 330, rotate: 2.5 },
  { x: 36, y: 1420, w: 520, h: 370, rotate: -3.5 },
  { x: 540, y: 1440, w: 490, h: 350, rotate: 3 },
];
// Larger so the price text reads on a phone (Salif, 2026-11-29: « bigger text »).
const PRICE_CARD: Print = { x: 530, y: 1030, w: 500, h: 340, rotate: -2 };
const printSlot = (p: Print): Slot => ({
  rect: { x: p.x + 14, y: p.y + 14, w: p.w - 28, h: p.h - 66 },
  rotate: p.rotate,
  origin: { x: p.x + p.w / 2, y: p.y + p.h / 2 },
});

export const MOSAIC_LAYOUTS: LayoutDef[] = [
  {
    id: "bord-a-bord",
    label: "Bord à bord",
    slots: [
      { rect: { x: 0, y: 0, w: 1080, h: 700 } },
      { rect: { x: 543, y: 706, w: 537, h: 440 } },
      { rect: { x: 724, y: 1152, w: 356, h: 348 } },
      { rect: { x: 362, y: 1152, w: 356, h: 348 } },
      { rect: { x: 0, y: 1152, w: 356, h: 348 } },
      { rect: { x: 0, y: 1506, w: 1080, h: 414 } },
    ],
    thumb: { background: "#F4E8D7", photo: "#9C8A76", text: "#C96A2E", textRects: [{ x: 0, y: 706, w: 537, h: 440 }] },
  },
  {
    id: "tirages",
    label: "Tirages",
    slots: PRINTS.map(printSlot),
    thumb: {
      background: "#C96A2E",
      photo: "#FFFFFF",
      text: "#F4E8D7",
      textRects: [{ x: PRICE_CARD.x, y: PRICE_CARD.y, w: PRICE_CARD.w, h: PRICE_CARD.h }],
    },
  },
  {
    id: "nuit",
    label: "Nuit",
    slots: [
      { rect: { x: nx(0), y: ny(0), w: nw(3), h: nh(2) }, radius: 20 },
      { rect: { x: nx(3), y: ny(0), w: nw(1), h: nh(2) }, radius: 20 },
      { rect: { x: nx(2), y: ny(2), w: nw(2), h: nh(1) }, radius: 20 },
      { rect: { x: nx(3), y: ny(3), w: nw(1), h: nh(1) }, radius: 20 },
      { rect: { x: nx(2), y: ny(3), w: nw(1), h: nh(1) }, radius: 20 },
      { rect: { x: nx(0), y: ny(4), w: nw(4), h: nh(1) }, radius: 20 },
    ],
    thumb: { background: "#2B241D", photo: "#9C8A76", text: "#F4E8D7", textRects: [{ x: nx(0), y: ny(2), w: nw(2), h: nh(2) }] },
  },
  {
    id: "trois-bandes",
    label: "Trois bandes",
    slots: [
      { rect: { x: 0, y: 0, w: 1080, h: 760 } },
      { rect: { x: 0, y: 768, w: 1080, h: 560 } },
      { rect: { x: 544, y: 1336, w: 536, h: 584 } },
      { rect: { x: 0, y: 1336, w: 536, h: 584 } },
    ],
    thumb: { background: "#F4E8D7", photo: "#9C8A76", text: "#C96A2E", textRects: [{ x: 0, y: 768, w: 640, h: 400 }] },
  },
  {
    id: "une-plus-deux",
    label: "Une + deux",
    slots: [
      { rect: { x: 0, y: 0, w: 1080, h: 1060 } },
      { rect: { x: 544, y: 1068, w: 536, h: 852 } },
      { rect: { x: 0, y: 1068, w: 536, h: 852 } },
    ],
    thumb: { background: "#2B241D", photo: "#9C8A76", text: "#C96A2E", textRects: [] },
  },
];

export const DEFAULT_MOSAIC_LAYOUT: MosaicLayoutId = "bord-a-bord";

export function isMosaicLayoutId(value: unknown): value is MosaicLayoutId {
  return MOSAIC_LAYOUTS.some((l) => l.id === value);
}

export function mosaicLayout(id: MosaicLayoutId): LayoutDef {
  return MOSAIC_LAYOUTS.find((l) => l.id === id) ?? MOSAIC_LAYOUTS[0];
}

/* ---------- the large frame a photo grows into ---------- */

/** A wide tile grows into a 1080 x 1100 frame, a tall one into 1080 x 1340, both inside the visible zone. */
export function frameFor(rect: Rect): { top: number; h: number } {
  return rect.w / rect.h >= 1.25 ? { top: 410, h: 1100 } : { top: 290, h: 1340 };
}

/**
 * The large frame's starting state, so that it lies exactly on its tile:
 * shift, turn, scale and the clip that hides the parts of the frame the tile
 * does not show. The tile shows the same image the same way (see tileImage),
 * so the hand-over at both ends is invisible (no crop jump, unlike the
 * 2026-11-29 test).
 */
export function focusFrom(slot: Slot) {
  const { rect } = slot;
  const frame = frameFor(rect);
  const s = Math.max(rect.w / W, rect.h / frame.h);
  let cx = rect.x + rect.w / 2;
  let cy = rect.y + rect.h / 2;
  const rotate = slot.rotate ?? 0;
  if (rotate && slot.origin) {
    const a = (rotate * Math.PI) / 180;
    const ox = cx - slot.origin.x;
    const oy = cy - slot.origin.y;
    cx = slot.origin.x + ox * Math.cos(a) - oy * Math.sin(a);
    cy = slot.origin.y + ox * Math.sin(a) + oy * Math.cos(a);
  }
  const iv = Math.max(0, (frame.h - rect.h / s) / 2);
  const ih = Math.max(0, (W - rect.w / s) / 2);
  return {
    frame,
    s: round(s * 10000) / 10000,
    dx: round(cx - W / 2),
    dy: round(cy - (frame.top + frame.h / 2)),
    rotate,
    iv: round(iv),
    ih: round(ih),
    radius: round((slot.radius ?? 0) / s),
  };
}

export const clipAt = (iv: number, ih: number, radius: number) =>
  `inset(${num(iv)}px ${num(ih)}px ${num(iv)}px ${num(ih)}px round ${num(radius)}px)`;

/* ---------- text and photos ---------- */

export type MosaicText = {
  /** « À louer · Nioko 1 » */
  kicker: string;
  /** « Villa 2 chambres » */
  title: string;
  /** « 2 salles de bain · 260 m² » */
  facts: string;
  /** From the listing only: « 80 000 » */
  price: string;
  /** « FCFA / mois » */
  unit: string;
  /** « Caution 3 mois · Avance 1 mois », or empty */
  terms: string;
  phone: string;
  /** « Appel ou WhatsApp · roogobf.com » */
  contact: string;
};

export type MosaicPhoto = { src: string; name: string };

/** Lines the team may edit; the price lines always come from the listing (Salif, 2026-10-10). */
export const EDITABLE_TEXT: (keyof MosaicText)[] = ["kicker", "title", "facts"];
export const TEXT_MAX = 60;
export const NAME_MAX = 28;

/** House copy rules: no em dash between words, no emoji, one line. */
export function cleanLine(value: string, max: number): string {
  return value
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

type TextRow = {
  property_type: string | null;
  listing_type: string | null;
  frequence: string | null;
  quartier: string | null;
  city: string | null;
  price: number | string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area: number | string | null;
  caution_mois: number | null;
  loyer_avance_mois: number | null;
};

type TextLabels = {
  city: (city?: string | null) => string;
  type: (type?: string) => string;
  amount: (amount?: string | number | null) => string;
};

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** The poster's default lines, from the listing's own fields. */
export function defaultMosaicText(row: TextRow, labels: TextLabels, phone: string): MosaicText {
  const sale = row.listing_type === "vendre";
  const nightly = !sale && row.frequence === "journalier";
  const place = (row.quartier ?? "").trim() || labels.city(row.city);
  const offer = sale ? "À vendre" : "À louer";
  const type = labels.type(row.property_type ?? undefined);
  const bedrooms = Number(row.bedrooms) || 0;
  const bathrooms = Number(row.bathrooms) || 0;
  const area = Number(row.area) || 0;
  const terms = sale
    ? []
    : [
        row.caution_mois ? `Caution ${row.caution_mois} mois` : "",
        row.loyer_avance_mois ? `Avance ${row.loyer_avance_mois} mois` : "",
      ].filter(Boolean);
  const hasPrice = row.price !== null && row.price !== undefined && row.price !== "";
  return {
    kicker: cleanLine([offer, place].filter(Boolean).join(" · "), TEXT_MAX),
    title: cleanLine(bedrooms ? `${type} ${plural(bedrooms, "chambre", "chambres")}` : type, TEXT_MAX),
    facts: cleanLine(
      [bathrooms ? plural(bathrooms, "salle de bain", "salles de bain") : "", area ? `${area} m²` : ""]
        .filter(Boolean)
        .join(" · "),
      TEXT_MAX,
    ),
    price: hasPrice ? labels.amount(row.price) : "",
    unit: sale ? "FCFA" : nightly ? "FCFA / nuit" : "FCFA / mois",
    terms: terms.join(" · "),
    phone,
    contact: "Appel ou WhatsApp · roogobf.com",
  };
}

/* ---------- markup (shared by the render and the editor preview) ---------- */

/**
 * The tile's image is the large frame's image, scaled down and centred on the
 * tile: what the tile shows is exactly what the frame shows when it starts to
 * grow.
 */
function tileImage(slot: Slot, photo: MosaicPhoto, id: string): string {
  const f = focusFrom(slot);
  const w = W * f.s;
  const h = f.frame.h * f.s;
  const left = slot.rect.w / 2 - w / 2;
  const top = slot.rect.h / 2 - h / 2;
  return `<img id="${id}" class="m-img" src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.name)}" style="left:${num(left)}px;top:${num(top)}px;width:${num(w)}px;height:${num(h)}px">`;
}

function plainTile(slot: Slot, photo: MosaicPhoto, i: number, extra = ""): string {
  const r = slot.rect;
  const radius = slot.radius ? `border-radius:${slot.radius}px;` : "";
  return `<div id="m-tile-${i}" class="m-tile" style="left:${num(r.x)}px;top:${num(r.y)}px;width:${num(r.w)}px;height:${num(r.h)}px;${radius}">${tileImage(slot, photo, `m-img-${i}`)}${extra}</div>`;
}

const fit = (text: string, base: number, width: number, perChar = 0.56) =>
  Math.max(Math.round(base * 0.55), Math.min(base, Math.floor(width / Math.max(1, text.length * perChar))));

function head(t: MosaicText, opts: { left: number; top: number; kickerColor: string; factsColor: string; titleSize: number; phone?: boolean }): string {
  const titleSize = t.title.length > 26 ? Math.round(opts.titleSize * 0.74) : t.title.length > 18 ? Math.round(opts.titleSize * 0.86) : opts.titleSize;
  return `<div class="m-head" style="left:${opts.left}px;top:${opts.top}px">${
    t.kicker ? `<div class="m-kicker" style="color:${opts.kickerColor}">${escapeHtml(t.kicker)}</div>` : ""
  }${t.title ? `<div class="m-title" style="font-size:${titleSize}px">${escapeHtml(t.title)}</div>` : ""}${
    t.facts ? `<div class="m-facts" style="color:${opts.factsColor}">${escapeHtml(t.facts)}</div>` : ""
  }${opts.phone && t.phone ? `<div class="m-phone-small">${escapeHtml(t.phone)}</div>` : ""}</div>`;
}

function badge(logoUrl: string, top = 200, right = 48): string {
  return `<div id="m-badge" class="m-badge" style="top:${top}px;right:${right}px"><img src="${escapeHtml(logoUrl)}" alt="Roogo"></div>`;
}

/** The full poster (frame 0), 1080 x 1920. `photos` follow the format's expansion order. */
export function mosaicMarkup(layoutId: MosaicLayoutId, photos: MosaicPhoto[], t: MosaicText, logoUrl: string): string {
  const layout = mosaicLayout(layoutId);
  const p = (i: number): MosaicPhoto => photos[i] ?? photos[photos.length - 1] ?? { src: "", name: "" };
  const s = layout.slots;
  const parts: string[] = [];

  if (layoutId === "bord-a-bord") {
    const priceSize = fit(t.price, 136, 477, 0.5);
    parts.push(
      `<div class="m-bg" style="background:#F4E8D7"></div>`,
      plainTile(s[0], p(0), 0, `<div class="m-shade-top"></div>`),
      `<div class="m-card" style="left:0;top:706px;width:537px;height:440px;background:#C96A2E;padding:0 30px;justify-content:center;gap:8px">${
        t.price ? `<div class="m-price" style="font-size:${priceSize}px">${escapeHtml(t.price)}</div>` : ""
      }<div class="m-unit" style="color:#2B241D;font-size:54px">${escapeHtml(t.unit)}</div>${
        // Terms one per line, large enough to read on a phone (Salif, 2026-11-29: « too small »).
        t.terms ? `<div class="m-terms" style="color:#FFE7D4;font-size:44px;font-weight:700;line-height:1.15;margin-top:14px">${t.terms.split(" · ").map(escapeHtml).join("<br>")}</div>` : ""
      }</div>`,
      plainTile(s[1], p(1), 1),
      plainTile(s[2], p(2), 2),
      plainTile(s[3], p(3), 3),
      plainTile(s[4], p(4), 4),
      plainTile(s[5], p(5), 5, `<div class="m-shade-bottom"></div>`),
      head(t, { left: 56, top: 300, kickerColor: "#FFB98A", factsColor: "#F4E8D7", titleSize: 104 }),
      `<div class="m-contact" style="left:56px;top:1656px"><div class="m-phone" style="font-size:54px">${escapeHtml(t.phone)}</div><div class="m-contact-line" style="color:#FFB98A">${escapeHtml(t.contact)}</div></div>`,
      badge(logoUrl),
    );
  } else if (layoutId === "tirages") {
    const prints = PRINTS.map((pr, i) => {
      const photo = p(i);
      const slot = s[i];
      const inner = tileImage({ ...slot, rotate: 0 }, photo, `m-img-${i}`);
      return `<div class="m-print" style="left:${pr.x}px;top:${pr.y}px;width:${pr.w}px;height:${pr.h}px;transform:rotate(${pr.rotate}deg)"><div id="m-tile-${i}" class="m-tile" style="left:14px;top:14px;width:${pr.w - 28}px;height:${pr.h - 66}px">${inner}</div><div class="m-caption">${escapeHtml(photo.name)}</div></div>`;
    });
    const c = PRICE_CARD;
    parts.push(
      `<div class="m-bg" style="background:#C96A2E"></div>`,
      head(t, { left: 52, top: 260, kickerColor: "#FFE1C7", factsColor: "#FFF1E4", titleSize: 96 }),
      prints[0],
      prints[1],
      prints[2],
      `<div class="m-card" style="left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px;transform:rotate(${c.rotate}deg);background:#F4E8D7;color:#2B241D;padding:0 28px;justify-content:center;gap:8px;box-shadow:0 18px 36px rgba(43,36,29,.35)">${
        t.price ? `<div class="m-price" style="font-size:${fit(t.price, 112, 444, 0.5)}px">${escapeHtml(t.price)}</div>` : ""
      }<div class="m-unit" style="font-size:46px;color:#C96A2E">${escapeHtml(t.unit)}</div>${
        t.terms ? `<div class="m-terms" style="font-size:36px;font-weight:700;line-height:1.15;margin-top:12px;color:#5C4A3A">${t.terms.split(" · ").map(escapeHtml).join("<br>")}</div>` : ""
      }</div>`,
      prints[3],
      prints[4],
      `<div class="m-contact" style="left:52px;top:1826px;flex-direction:row;align-items:baseline;gap:12px"><div class="m-phone" style="font-size:40px">${escapeHtml(t.phone)}</div><div class="m-contact-line" style="font-size:26px;color:#FFE1C7">roogobf.com</div></div>`,
      badge(logoUrl),
    );
  } else if (layoutId === "nuit") {
    parts.push(
      `<div class="m-bg" style="background:#2B241D"></div>`,
      head(t, { left: 48, top: 260, kickerColor: "#F5A36A", factsColor: "#D9C8B4", titleSize: 96 }),
      ...s.map((slot, i) => plainTile(slot, p(i), i)),
      `<div class="m-card" style="left:${num(nx(0))}px;top:${num(ny(2))}px;width:${num(nw(2))}px;height:${num(nh(2))}px;border-radius:20px;background:#F4E8D7;color:#2B241D;padding:0 28px;justify-content:center;gap:8px">${
        t.price ? `<div class="m-price" style="font-size:${fit(t.price, 112, 430, 0.5)}px">${escapeHtml(t.price)}</div>` : ""
      }<div class="m-unit" style="font-size:48px;color:#C96A2E">${escapeHtml(t.unit)}</div>${
        // Larger and one term per line, as on Bord à bord (Salif, 2026-11-29).
        t.terms ? `<div class="m-terms" style="font-size:38px;font-weight:700;line-height:1.15;margin-top:12px;color:#5C4A3A">${t.terms.split(" · ").map(escapeHtml).join("<br>")}</div>` : ""
      }</div>`,
      `<div class="m-contact" style="left:48px;top:1752px;flex-direction:row;align-items:baseline;gap:12px"><div class="m-phone" style="font-size:46px">${escapeHtml(t.phone)}</div><div class="m-contact-line" style="font-size:28px;color:#F5A36A">roogobf.com</div></div>`,
      badge(logoUrl),
    );
  } else if (layoutId === "trois-bandes") {
    parts.push(
      `<div class="m-bg" style="background:#F4E8D7"></div>`,
      plainTile(s[0], p(0), 0, `<div class="m-shade-top" style="background:linear-gradient(180deg,rgba(20,16,12,.88) 0%,rgba(20,16,12,.6) 55%,rgba(20,16,12,.05) 100%)"></div>`),
      plainTile(s[1], p(1), 1, `<div class="m-price-wash"></div>`),
      plainTile(s[2], p(2), 2),
      plainTile(s[3], p(3), 3),
      head(t, { left: 52, top: 290, kickerColor: "#FFB98A", factsColor: "#F4E8D7", titleSize: 104, phone: true }),
      `<div class="m-card" style="left:52px;top:808px;width:640px;gap:4px">${
        t.price ? `<div class="m-price" style="font-size:${fit(t.price, 128, 620, 0.5)}px">${escapeHtml(t.price)}</div>` : ""
      }<div class="m-unit" style="color:#2B241D;font-size:54px">${escapeHtml(t.unit)}</div>${
        // Larger, one term per line, as on Bord à bord (Salif, 2026-11-29).
        t.terms ? `<div class="m-terms" style="font-size:44px;font-weight:700;line-height:1.15;margin-top:14px;color:#FFE7D4">${t.terms.split(" · ").map(escapeHtml).join("<br>")}</div>` : ""
      }</div>`,
      badge(logoUrl),
    );
  } else {
    const names = [1, 2].map(
      (i) => `<div class="m-tile-name" style="left:${num(s[i].rect.x + 28)}px;top:${num(s[i].rect.y + 24)}px">${escapeHtml(p(i).name)}</div>`,
    );
    parts.push(
      `<div class="m-bg" style="background:#2B241D"></div>`,
      plainTile(
        s[0],
        p(0),
        0,
        `<div class="m-shade-top" style="background:linear-gradient(180deg,rgba(20,16,12,.85) 0%,rgba(20,16,12,.45) 45%,rgba(20,16,12,0) 70%,rgba(20,16,12,.55) 100%)"></div>`,
      ),
      plainTile(s[1], p(1), 1, `<div class="m-name-shade"></div>`),
      plainTile(s[2], p(2), 2, `<div class="m-name-shade"></div><div class="m-shade-bottom" style="top:auto;height:260px"></div>`),
      `<div class="m-head" style="left:52px;top:290px">${t.kicker ? `<div class="m-kicker" style="color:#FFB98A">${escapeHtml(t.kicker)}</div>` : ""}<div style="display:flex;align-items:baseline;gap:16px;flex-wrap:wrap">${
        t.price ? `<div class="m-price" style="font-size:${fit(t.price, 150, 640, 0.5)}px">${escapeHtml(t.price)}</div>` : ""
      }<div class="m-unit" style="font-size:54px;color:#FFB98A">${escapeHtml(t.unit)}</div></div>${
        [t.title, t.facts].filter(Boolean).length
          ? `<div class="m-facts" style="color:#F4E8D7">${escapeHtml([t.title, t.facts].filter(Boolean).join(" · "))}</div>`
          : ""
      }${t.terms ? `<div class="m-facts" style="font-size:40px;font-weight:700;color:#F4E8D7">${escapeHtml(t.terms)}</div>` : ""}</div>`,
      `<div class="m-tile-name" style="left:52px;top:984px">${escapeHtml(p(0).name)}</div>`,
      ...names,
      `<div class="m-contact" style="left:52px;top:1826px;flex-direction:row;align-items:baseline;gap:12px"><div class="m-phone" style="font-size:40px">${escapeHtml(t.phone)}</div><div class="m-contact-line" style="font-size:26px;color:#FFB98A">roogobf.com</div></div>`,
      badge(logoUrl),
    );
  }
  return parts.join("");
}

/** Styles for mosaicMarkup, scoped under `scope` (the render's #root or the preview's box). */
export function mosaicCss(scope: string): string {
  const s = scope;
  return `${s} .m-bg { position: absolute; inset: 0; }
${s} .m-tile { position: absolute; overflow: hidden; }
${s} .m-img { position: absolute; max-width: none; object-fit: cover; display: block; }
${s} .m-print { position: absolute; background: #fff; box-shadow: 0 18px 36px rgba(43,36,29,.35); }
${s} .m-caption { position: absolute; left: 20px; right: 20px; bottom: 10px; font-size: 26px; font-weight: 800; color: #2B241D; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${s} .m-card { position: absolute; display: flex; flex-direction: column; box-sizing: border-box; color: #fff; }
${s} .m-price { font-weight: 900; line-height: .9; letter-spacing: -.04em; white-space: nowrap; }
${s} .m-unit { font-size: 38px; font-weight: 800; }
${s} .m-terms { font-size: 28px; font-weight: 600; margin-top: 12px; }
${s} .m-head { position: absolute; width: 820px; display: flex; flex-direction: column; gap: 10px; color: #fff; }
${s} .m-kicker { font-size: 32px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
${s} .m-title { font-weight: 900; line-height: .95; letter-spacing: -.02em; }
${s} .m-facts { font-size: 36px; font-weight: 600; }
${s} .m-phone-small { font-size: 34px; font-weight: 800; margin-top: 4px; }
${s} .m-contact { position: absolute; display: flex; flex-direction: column; gap: 6px; color: #fff; }
${s} .m-phone { font-weight: 900; white-space: nowrap; }
${s} .m-contact-line { font-size: 30px; font-weight: 700; }
${s} .m-shade-top { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20,16,12,.86) 0%, rgba(20,16,12,.5) 55%, rgba(20,16,12,.05) 100%); }
${s} .m-shade-bottom { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20,16,12,.05) 0%, rgba(20,16,12,.8) 100%); }
${s} .m-name-shade { position: absolute; left: 0; right: 0; top: 0; height: 160px; background: linear-gradient(0deg, rgba(20,16,12,0) 0%, rgba(20,16,12,.7) 100%); }
${s} .m-price-wash { position: absolute; left: 0; top: 0; width: 760px; height: 400px; background: linear-gradient(110deg, rgba(201,106,46,.95) 0%, rgba(201,106,46,.85) 60%, rgba(201,106,46,0) 100%); }
${s} .m-tile-name { position: absolute; font-size: 32px; font-weight: 800; color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,.5); }
${s} .m-badge { position: absolute; width: 112px; height: 112px; border-radius: 50%; background: rgba(255,255,255,.95); display: flex; align-items: center; justify-content: center; z-index: 30; }
${s} .m-badge img { width: 80px; height: 80px; object-fit: contain; }
${s} .m-dim { position: absolute; inset: 0; background: rgb(20,16,12); opacity: 0; }
${s} .m-frame { position: absolute; left: 0; width: ${W}px; overflow: hidden; transform-origin: 50% 50%; }
${s} .m-frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
${s} .m-frame-label { position: absolute; left: 56px; top: 34px; font-size: 46px; font-weight: 800; color: #fff; text-shadow: 0 2px 14px rgba(0,0,0,.55); opacity: 0; }`;
}

/* ---------- timing ---------- */

export const GROW = 0.6;
export const BACK = 0.5;
export const GAP = 0.4;
export const OPEN_HOLD = 1.5;
export const CLOSE_HOLD = 2.5;
export const MIN_HOLD = 1.0;
export const MAX_HOLD = 3.0;
/** Without a voice, each photo gets this long in all (grow, hold and back). */
export const SILENT_PHOTO = 2.8;
/** The full poster settles in during the opening (scale 1.06 to 1). */
export const SETTLE = 0.9;
export const DIM = 0.86;

export type Focus = { index: number; start: number; hold: number; end: number };
export type MosaicPlan = { total: number; focuses: Focus[]; closeFrom: number };

const ROOM_WORDS = [
  "cuisine", "salon", "douche", "chambre", "facade", "cour", "terrasse", "jardin", "garage", "toilette", "wc",
  "balcon", "piscine", "salle", "terrain", "allee", "bureau", "magasin", "boutique", "restaurant", "parking",
  "entree", "couloir", "veranda", "buanderie", "studio", "parcelle", "hall", "comptoir", "bar",
];

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The room word a photo's name points to (« Cuisine interne » -> cuisine), or null. */
export function roomWord(name: string): string | null {
  const words = fold(name).split(/[^a-z0-9]+/).filter(Boolean);
  return words.find((w) => ROOM_WORDS.includes(w.replace(/s$/, "")))?.replace(/s$/, "") ?? null;
}

/**
 * Where each photo's room is first named in the script, as a share of the
 * script (0 to 1), searched in order so a later photo is never placed before
 * an earlier one. Null when the script does not name it.
 */
export function mentionFractions(names: string[], script?: string): (number | null)[] {
  if (!script) return names.map(() => null);
  const text = fold(script);
  let from = 0;
  return names.map((name) => {
    const word = roomWord(name);
    if (!word) return null;
    const match = new RegExp(`\\b${word}`, "g");
    match.lastIndex = from;
    const found = match.exec(text);
    if (!found) return null;
    from = found.index + word.length;
    return found.index / Math.max(1, text.length);
  });
}

/**
 * When each photo grows, holds and goes back. With a voice the video lasts as
 * long as the voice; photos share the time between the opening and closing
 * holds, each hold between MIN_HOLD and MAX_HOLD. A voice too short for every
 * photo makes the video longer (the music carries the end). A photo whose room
 * the script names grows when the voice reaches it, in order.
 */
export function planMosaic(input: {
  count: number;
  voiceSeconds?: number;
  voiceDelay?: number;
  script?: string;
  names?: string[];
}): MosaicPlan {
  const n = Math.max(0, Math.floor(input.count));
  const voiced = typeof input.voiceSeconds === "number" && input.voiceSeconds > 0;
  const delay = clampVoiceDelay(Number.isFinite(input.voiceDelay) ? (input.voiceDelay as number) : VOICE_DELAY);
  const motion = GROW + BACK;

  let hold: number;
  let total: number;
  if (!voiced) {
    hold = round(SILENT_PHOTO - motion);
    total = round(OPEN_HOLD + n * SILENT_PHOTO + Math.max(0, n - 1) * GAP + CLOSE_HOLD);
  } else {
    total = round(delay + (input.voiceSeconds as number) + TAIL);
    const room = total - OPEN_HOLD - CLOSE_HOLD;
    hold = n ? (room - Math.max(0, n - 1) * GAP) / n - motion : 0;
    if (n && hold < MIN_HOLD) {
      hold = MIN_HOLD;
      total = round(OPEN_HOLD + n * (motion + MIN_HOLD) + Math.max(0, n - 1) * GAP + CLOSE_HOLD);
    } else if (n && hold > MAX_HOLD) {
      // The extra time goes to the full poster between photos (spread below).
      hold = MAX_HOLD;
    }
    hold = round(hold);
  }
  if (!n) return { total: round(Math.max(total, OPEN_HOLD + CLOSE_HOLD)), focuses: [], closeFrom: OPEN_HOLD };

  const length = round(motion + hold);
  const last = total - CLOSE_HOLD - length;
  const spread = n > 1 ? (last - OPEN_HOLD) / (n - 1) : 0;
  const even = Array.from({ length: n }, (_, i) => (n > 1 ? OPEN_HOLD + i * spread : (OPEN_HOLD + last) / 2));
  const mentions = voiced ? mentionFractions(input.names ?? [], input.script) : [];

  const focuses: Focus[] = [];
  for (let i = 0; i < n; i++) {
    const mention = mentions[i];
    // Start a little before the word so the photo is large when it is said.
    const wanted = mention === null || mention === undefined ? even[i] : delay + (input.voiceSeconds as number) * mention - GROW;
    const lo = i === 0 ? OPEN_HOLD : focuses[i - 1].end + GAP;
    const hi = total - CLOSE_HOLD - (n - i) * length - (n - 1 - i) * GAP;
    const start = round(Math.min(Math.max(wanted, lo), Math.max(lo, hi)));
    focuses.push({ index: i, start, hold, end: round(start + length) });
  }
  const closeFrom = focuses[n - 1].end;
  return { total: round(Math.max(total, closeFrom + CLOSE_HOLD)), focuses, closeFrom };
}

/* ---------- state at a time (editor preview; same curves as the render) ---------- */

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const sineInOut = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export type MosaicState = {
  /** The photo being shown large, or -1 for the full poster. */
  focus: number;
  /** 0 = lying on its tile, 1 = full frame. */
  morph: number;
  dim: number;
  label: number;
  push: number;
  settle: number;
};

export function mosaicStateAt(plan: MosaicPlan, t: number): MosaicState {
  const settle = 1 + 0.06 * (1 - Math.pow(1 - clamp01(t / SETTLE), 3));
  const f = plan.focuses.find((x) => t >= x.start && t < x.end);
  if (!f) return { focus: -1, morph: 0, dim: 0, label: 0, push: 1, settle: round(settle * 1000) / 1000 };
  const backAt = f.start + GROW + f.hold;
  const morph = t < f.start + GROW ? easeInOut((t - f.start) / GROW) : t < backAt ? 1 : 1 - easeInOut((t - backAt) / BACK);
  const labelIn = clamp01((t - (f.start + GROW - 0.05)) / 0.18);
  const labelOut = 1 - clamp01((t - (backAt - 0.1)) / 0.15);
  const push = t < backAt ? 1 + 0.05 * sineInOut(clamp01((t - f.start) / (GROW + f.hold))) : 1.05 - 0.05 * easeInOut(clamp01((t - backAt) / BACK));
  return { focus: f.index, morph, dim: DIM * morph, label: Math.min(labelIn, labelOut), push, settle: 1 };
}

/** The frame's transform and clip for a morph value (0 on the tile, 1 full frame). */
export function frameStyleAt(slot: Slot, morph: number): { transform: string; clipPath: string; top: number; height: number } {
  const f = focusFrom(slot);
  const k = 1 - morph;
  const x = f.dx * k;
  const y = f.dy * k;
  const r = f.rotate * k;
  const s = f.s + (1 - f.s) * morph;
  return {
    transform: `translate(${num(x)}px, ${num(y)}px) rotate(${num(r)}deg) scale(${Math.round(s * 10000) / 10000})`,
    clipPath: clipAt(f.iv * k, f.ih * k, f.radius * k),
    top: f.frame.top,
    height: f.frame.h,
  };
}

/* ---------- the HyperFrames page ---------- */

export type MosaicInput = {
  layout: MosaicLayoutId;
  /** In expansion order; as many as the format has slots. */
  photos: MosaicPhoto[];
  text: MosaicText;
  logoUrl: string;
  voiceUrl: string;
  voiceSeconds: number;
  voiceDelay?: number;
  voiceLevel?: number;
  script?: string;
  musicUrl?: string | null;
  musicLevel?: number;
};

export function buildMosaique(input: MosaicInput): { html: string; durationSeconds: number; plan: MosaicPlan } {
  const layout = mosaicLayout(input.layout);
  const count = Math.min(layout.slots.length, input.photos.length);
  const voiced = Boolean(input.voiceUrl) && input.voiceSeconds > 0;
  const delay = clampVoiceDelay(Number.isFinite(input.voiceDelay) ? (input.voiceDelay as number) : VOICE_DELAY);
  const plan = planMosaic({
    count,
    voiceSeconds: voiced ? input.voiceSeconds : undefined,
    voiceDelay: delay,
    script: input.script,
    names: input.photos.map((p) => p.name),
  });
  const total = plan.total;

  const focusHtml = plan.focuses
    .map((f) => {
      const slot = layout.slots[f.index];
      const photo = input.photos[f.index];
      const fr = frameFor(slot.rect);
      return `      <div id="m-focus-${f.index}" class="clip m-layer" data-layout-allow-occlusion data-start="${num(f.start)}" data-duration="${num(f.end - f.start)}" data-track-index="1" style="z-index:20">
        <div id="m-dim-${f.index}" class="m-dim"></div>
        <div id="m-frame-${f.index}" class="m-frame" style="top:${fr.top}px;height:${fr.h}px">
          <img id="m-fimg-${f.index}" src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.name)}">${
            photo.name ? `\n          <div id="m-label-${f.index}" class="m-frame-label">${escapeHtml(photo.name)}</div>` : ""
          }
        </div>
      </div>`;
    })
    .join("\n");

  const tweens: string[] = [];
  for (let i = 0; i < count; i++) {
    tweens.push(`tl.fromTo("#m-img-${i}", { scale: 1.06 }, { scale: 1, duration: ${SETTLE}, ease: "expo.out" }, ${num(i * 0.07)});`);
  }
  for (const f of plan.focuses) {
    const from = focusFrom(layout.slots[f.index]);
    const small = clipAt(from.iv, from.ih, from.radius);
    const big = clipAt(0, 0, 0);
    const back = f.start + GROW + f.hold;
    const id = f.index;
    tweens.push(
      `tl.fromTo("#m-frame-${id}", { x: ${from.dx}, y: ${from.dy}, rotation: ${from.rotate}, scale: ${from.s}, clipPath: "${small}" }, { x: 0, y: 0, rotation: 0, scale: 1, clipPath: "${big}", duration: ${GROW}, ease: "power2.inOut", immediateRender: false }, ${num(f.start)});`,
      `tl.fromTo("#m-frame-${id}", { x: 0, y: 0, rotation: 0, scale: 1, clipPath: "${big}" }, { x: ${from.dx}, y: ${from.dy}, rotation: ${from.rotate}, scale: ${from.s}, clipPath: "${small}", duration: ${BACK}, ease: "power2.inOut", immediateRender: false }, ${num(back)});`,
      `tl.fromTo("#m-dim-${id}", { opacity: 0 }, { opacity: ${DIM}, duration: ${GROW}, ease: "power2.inOut", immediateRender: false }, ${num(f.start)});`,
      `tl.fromTo("#m-dim-${id}", { opacity: ${DIM} }, { opacity: 0, duration: ${BACK}, ease: "power2.inOut", immediateRender: false }, ${num(back)});`,
      `tl.fromTo("#m-fimg-${id}", { scale: 1 }, { scale: 1.05, duration: ${num(GROW + f.hold)}, ease: "sine.inOut", immediateRender: false }, ${num(f.start)});`,
      `tl.fromTo("#m-fimg-${id}", { scale: 1.05 }, { scale: 1, duration: ${BACK}, ease: "power2.inOut", immediateRender: false }, ${num(back)});`,
    );
    if (input.photos[f.index]?.name) {
      tweens.push(
        `tl.fromTo("#m-label-${id}", { opacity: 0 }, { opacity: 1, duration: 0.18, ease: "power4.out", immediateRender: false }, ${num(f.start + GROW - 0.05)});`,
        `tl.fromTo("#m-label-${id}", { opacity: 1 }, { opacity: 0, duration: 0.15, ease: "power2.in", immediateRender: false }, ${num(back - 0.1)});`,
      );
    }
  }

  const voiceSpan = voiced ? { start: delay, end: delay + input.voiceSeconds } : null;
  const musicLane = JSON.stringify({
    version: 1,
    lanes: [{ target: "volume", points: musicEnvelope(total, voiceSpan, input.musicLevel ?? (voiced ? MUSIC_ALONE : MUSIC_SOLO)) }],
  });
  const voiceGain = round(VOICE_GAIN * clampVoiceLevel(input.voiceLevel ?? 1));

  const html = `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=${W}, height=${VIDEO_SIZE.height}">
    <title>Roogo Mosaïque animée</title>
    <link href="https://fonts.googleapis.com/css2?family=Urbanist:wght@600;700;800;900&display=block" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 100%; height: 100%; overflow: hidden; background: #111; }
      #root { position: relative; width: ${W}px; height: ${VIDEO_SIZE.height}px; overflow: hidden; font-family: "Urbanist", sans-serif; }
      .m-layer { position: absolute; inset: 0; }
${mosaicCss("#root")}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="mosaique-animee" data-start="0" data-width="${W}" data-height="${VIDEO_SIZE.height}" data-duration="${num(total)}">
      <div id="m-poster" class="clip m-layer" data-start="0" data-duration="${num(total)}" data-track-index="0" style="z-index:1">
        ${mosaicMarkup(input.layout, input.photos.slice(0, count), input.text, input.logoUrl)}
      </div>
${focusHtml}
      <div id="m-watermark" class="clip m-layer" data-layout-allow-occlusion data-start="0" data-duration="${num(total)}" data-track-index="2" style="z-index:40;pointer-events:none">
        ${badge(input.logoUrl).replace('id="m-badge"', 'id="m-badge-top"')}
      </div>${
        voiced
          ? `\n      <audio id="voice" src="${escapeHtml(input.voiceUrl)}" data-start="${num(delay)}" data-duration="${num(total - delay)}" data-volume="${voiceGain}"></audio>`
          : ""
      }${
        input.musicUrl
          ? `\n      <audio id="music" src="${escapeHtml(input.musicUrl)}" data-start="0" data-duration="${num(total)}" data-track-index="10" data-volume="1" data-automation='${musicLane}'></audio>`
          : ""
      }
      <script>
        const tl = gsap.timeline({ paused: true });
        ${tweens.join("\n        ")}
        tl.set({}, {}, ${num(total)});
        window.__timelines = window.__timelines || {};
        window.__timelines["mosaique-animee"] = tl;
        tl.seek(0);
      </script>
    </div>
  </body>
</html>
`;
  return { html, durationSeconds: total, plan };
}
