// « Mosaïque animée » (PRD approved by Salif, 2026-11-29): formats, default
// order, timing, and the HyperFrames page.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
    return next(specifier, context);
  },
});

const {
  MOSAIC_LAYOUTS,
  CLOSE_HOLD,
  GAP,
  MAX_HOLD,
  MIN_HOLD,
  OPEN_HOLD,
  buildMosaique,
  cleanLine,
  defaultMosaicText,
  focusFrom,
  frameStyleAt,
  mentionFractions,
  mosaicMarkup,
  mosaicStateAt,
  planMosaic,
  roomWord,
} = await import("./mosaic.ts");

const labels = {
  city: (c) => (c === "ouagadougou" ? "Ouagadougou" : c ?? ""),
  type: (t) => (t === "villa" ? "Villa" : "Maison"),
  amount: (a) => Number(a).toLocaleString("fr-FR").replace(/ /g, " "),
};
const ROW = {
  property_type: "villa",
  listing_type: "louer",
  frequence: "mensuel",
  quartier: "Nioko 1",
  city: "ouagadougou",
  price: 80000,
  bedrooms: 2,
  bathrooms: 2,
  area: 260,
  caution_mois: 3,
  loyer_avance_mois: 1,
};
const TEXT = defaultMosaicText(ROW, labels, "+226 67 00 61 16");
const photos = (n) => Array.from({ length: n }, (_, i) => ({ src: `https://x/p${i}.jpg`, name: ["Façade", "Salon", "Cuisine interne", "Douche et WC", "Salon, autre angle", "Vue d'ensemble"][i] ?? "" }));

test("the five approved formats, with their photo counts", () => {
  assert.deepEqual(
    MOSAIC_LAYOUTS.map((l) => [l.id, l.slots.length]),
    [
      ["bord-a-bord", 6],
      ["tirages", 5],
      ["nuit", 6],
      ["trois-bandes", 4],
      ["une-plus-deux", 3],
    ],
  );
});

test("Bord à bord follows Salif's default order: top, next to the price, small row right to left, bottom band", () => {
  const s = MOSAIC_LAYOUTS[0].slots.map((x) => x.rect);
  assert.equal(s[0].y, 0);
  assert.equal(s[1].x, 543);
  assert.deepEqual([s[2].x, s[3].x, s[4].x], [724, 362, 0]);
  assert.equal(s[5].y, 1506);
  for (const layout of MOSAIC_LAYOUTS) {
    const ys = layout.slots.map((x) => x.rect.y);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] - 1, `${layout.id}: goes down the screen`);
  }
});

test("default text comes from the listing", () => {
  assert.equal(TEXT.kicker, "À louer · Nioko 1");
  assert.equal(TEXT.title, "Villa 2 chambres");
  assert.equal(TEXT.facts, "2 salles de bain · 260 m²");
  assert.equal(TEXT.price, "80 000");
  assert.equal(TEXT.unit, "FCFA / mois");
  assert.equal(TEXT.terms, "Caution 3 mois · Avance 1 mois");
  const sale = defaultMosaicText({ ...ROW, listing_type: "vendre", bedrooms: 1, bathrooms: 1, area: null }, labels, "x");
  assert.equal(sale.kicker, "À vendre · Nioko 1");
  assert.equal(sale.title, "Villa 1 chambre");
  assert.equal(sale.facts, "1 salle de bain");
  assert.equal(sale.unit, "FCFA");
  assert.equal(sale.terms, "");
});

test("copy rules: no em dash, no emoji, one short line", () => {
  assert.equal(cleanLine("Villa — très belle 🏠", 60), "Villa, très belle");
  assert.equal(cleanLine("a".repeat(80), 28).length, 28);
});

test("a voice too short for every photo makes the video longer", () => {
  const plan = planMosaic({ count: 6, voiceSeconds: 8 });
  for (const f of plan.focuses) assert.ok(f.hold >= MIN_HOLD - 1e-9);
  assert.ok(plan.total >= OPEN_HOLD + 6 * (1.1 + MIN_HOLD) + 5 * GAP + CLOSE_HOLD - 0.01);
});

test("with a voice the video lasts the voice, and the holds and gaps are kept", () => {
  const plan = planMosaic({ count: 6, voiceSeconds: 19.2 });
  assert.equal(plan.total, 21);
  assert.ok(plan.focuses[0].start >= OPEN_HOLD);
  for (let i = 1; i < 6; i++) assert.ok(plan.focuses[i].start >= plan.focuses[i - 1].end + GAP - 0.01, "gap kept");
  assert.ok(plan.total - plan.closeFrom >= CLOSE_HOLD - 0.01, "closing hold kept");
  for (const f of plan.focuses) assert.ok(f.hold >= MIN_HOLD && f.hold <= MAX_HOLD);
});

test("a long voice keeps holds at most 3 s and gives the rest to the full poster", () => {
  const plan = planMosaic({ count: 3, voiceSeconds: 40 });
  for (const f of plan.focuses) assert.equal(f.hold, MAX_HOLD);
  assert.equal(plan.total, 41.8);
});

test("without a voice each photo gets 2.8 s", () => {
  const plan = planMosaic({ count: 4 });
  assert.equal(plan.focuses[1].start - plan.focuses[0].start, 3.2);
  assert.equal(plan.total, OPEN_HOLD + 4 * 2.8 + 3 * GAP + CLOSE_HOLD);
});

test("a photo grows when the script names its room, in order", () => {
  assert.equal(roomWord("Cuisine interne"), "cuisine");
  assert.equal(roomWord("Façade et garage"), "facade");
  assert.equal(roomWord("Vue d'ensemble"), null);
  const script = "Une villa à Nioko 1. Le salon est très grand. La cuisine est interne. Appelez Roogo.";
  const f = mentionFractions(["Salon", "Cuisine interne", "Vue"], script);
  assert.ok(f[0] < f[1]);
  assert.equal(f[2], null);
  const plain = planMosaic({ count: 2, voiceSeconds: 20 });
  const named = planMosaic({ count: 2, voiceSeconds: 20, script, names: ["Salon", "Cuisine interne"] });
  assert.notDeepEqual(plain.focuses, named.focuses);
  assert.ok(named.focuses[1].start >= named.focuses[0].end + GAP - 0.01);
});

test("the large frame starts exactly on its tile", () => {
  const slot = MOSAIC_LAYOUTS[0].slots[2]; // small right tile
  const f = focusFrom(slot);
  const width = 1080 * f.s - 2 * f.ih * f.s;
  const height = f.frame.h * f.s - 2 * f.iv * f.s;
  assert.ok(Math.abs(width - slot.rect.w) < 0.5 && Math.abs(height - slot.rect.h) < 0.5, "visible box = tile");
  assert.ok(Math.abs(540 + f.dx - (slot.rect.x + slot.rect.w / 2)) < 0.01);
  assert.match(frameStyleAt(slot, 1).transform, /translate\(0px, 0px\) rotate\(0deg\) scale\(1\)/);
});

test("preview state: full poster, then the photo grows, holds and goes back", () => {
  const plan = planMosaic({ count: 6, voiceSeconds: 19.2 });
  const f = plan.focuses[0];
  assert.equal(mosaicStateAt(plan, 0.5).focus, -1);
  assert.equal(mosaicStateAt(plan, f.start + 0.6 + 0.2).morph, 1);
  assert.ok(mosaicStateAt(plan, f.start + 0.3).morph > 0.3);
  assert.equal(mosaicStateAt(plan, f.end + 0.01).focus, -1);
});

test("the page: one focus layer per photo, badge on top, voice and music, text escaped", () => {
  const { html, durationSeconds, plan } = buildMosaique({
    layout: "bord-a-bord",
    photos: photos(6),
    text: { ...TEXT, title: "Villa <2>" },
    logoUrl: "https://x/logo.png",
    voiceUrl: "https://x/voice.mp3",
    voiceSeconds: 19.2,
    musicUrl: "https://x/music.mp3",
  });
  assert.equal(durationSeconds, plan.total);
  assert.equal((html.match(/class="clip m-layer" data-layout-allow-occlusion data-start/g) ?? []).length, 6 + 1);
  assert.match(html, /data-composition-id="mosaique-animee"[^>]*data-duration="21"/);
  assert.match(html, /<audio id="voice"/);
  assert.match(html, /<audio id="music"/);
  assert.match(html, /m-badge-top/);
  assert.match(html, /Villa &lt;2&gt;/);
  assert.doesNotMatch(html, /—/);
  assert.match(html, /window\.__timelines\["mosaique-animee"\]/);
});

test("every format draws all its photos and the price from the listing", () => {
  for (const layout of MOSAIC_LAYOUTS) {
    const markup = mosaicMarkup(layout.id, photos(layout.slots.length), TEXT, "https://x/logo.png");
    for (let i = 0; i < layout.slots.length; i++) assert.match(markup, new RegExp(`id="m-img-${i}"`), `${layout.id} photo ${i}`);
    assert.match(markup, /80 000/);
    assert.match(markup, /\+226 67 00 61 16/);
  }
});
