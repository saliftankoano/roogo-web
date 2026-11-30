// The render route for « Mosaïque animée » (PRD approved by Salif, 2026-11-29):
// format and photo validation, locked price, editable lines. All mocked.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const PHOTOS = ["https://x/p1.jpg", "https://x/p2.jpg", "https://x/p3.jpg", "https://x/p4.jpg"];
const state = { submitted: [], reserved: [] };
globalThis.__mosaicRouteTest = state;

const db = {
  from(table) {
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      order: () => query,
      update: () => query,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then(resolve, reject) {
        const rows =
          table === "studio_artifacts"
            ? [
                { id: "v1", kind: "voiceover", output_path: "voice/v1.mp3", meta: { duration_seconds: 14 }, created_at: "2" },
                { id: "s1", kind: "script", text: "La façade. Le salon est grand. La cuisine est interne.", pinned: true, created_at: "1" },
              ]
            : [];
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      },
    };
    return query;
  },
  rpc(name, args) {
    state.reserved.push({ name, args });
    return Promise.resolve({ data: "gen-1", error: null });
  },
  storage: { from: () => ({ createSignedUrl: async (path) => ({ data: { signedUrl: `https://store/${path}` } }) }) },
};
globalThis.__mosaicRouteDb = db;

const ROW = {
  id: "prop-1",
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
  images: PHOTOS,
};

const mocks = {
  "next/server": "export const NextResponse = Response;",
  "@/lib/api-auth": "export const getStaffOrFounder = async () => ({ id: 'staff-1', user_type: 'staff' });",
  "@/lib/rate-limit": "export const studioJobLimiter = null; export const checkRateLimit = async () => ({ success: true });",
  "@/lib/supabase-admin": "export const supabaseAdmin = globalThis.__mosaicRouteDb;",
  "@/lib/studio/conversations-server": `
    export const loadConversation = async (id) => ({ id, property_id: 'prop-1', user_id: 'staff-1' });
    export const canWriteConversation = () => true;
    export const loadPropertyRow = async () => (${JSON.stringify(ROW)});
    export const propertyLabels = {
      city: () => 'Ouagadougou',
      type: () => 'Villa',
      amount: (a) => Number(a).toLocaleString('fr-FR').replace(/\\s/g, ' '),
    };`,
  "@/lib/studio/property-context": `
    export const toPropertySummary = () => ({ id: 'prop-1', title: 'Villa à louer, Nioko 1', offer: '', place: 'Nioko 1', price: '80 000 FCFA', image: null, photos: [], live: true });`,
  "@/lib/studio/heygen-server": `
    export const heygenConfigured = () => true;
    export const submitRender = async (html, title) => { globalThis.__mosaicRouteTest.submitted.push({ html, title }); return { ok: true, renderId: 'r-1' }; };`,
  "@/lib/studio/server": "export const STUDIO_BUCKET = 'content-studio'; export const getVideoCapUsd = async () => 10;",
  "@/lib/studio/field-media": "export const signedFieldMediaUrl = async () => { throw new Error('not used'); };",
};

registerHooks({
  resolve(specifier, context, next) {
    if (mocks[specifier]) return { url: `data:text/javascript,${encodeURIComponent(mocks[specifier])}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return { url: new URL(`${specifier.slice(2)}.ts`, root).href, shortCircuit: true };
    return next(specifier, context);
  },
});

const route = await import("../../app/api/admin/studio/videos/route.ts");

async function post(body) {
  state.submitted = [];
  state.reserved = [];
  const res = await route.POST(
    new Request("http://localhost/api/admin/studio/videos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversation_id: "conv-1", acknowledged_cost_usd: 1, templateId: "mosaique-animee", ...body }),
    }),
  );
  return { status: res.status, data: await res.json() };
}

const named = (srcs) => srcs.map((src, i) => ({ src, name: ["Façade", "Salon", "Cuisine interne", "Douche"][i] }));

test("a mosaic with the right photos is reserved and submitted, price from the listing", async () => {
  const { status, data } = await post({
    layout: "trois-bandes",
    photos: named(PHOTOS),
    text: { title: "Belle villa — 2 chambres", price: "1 FCFA", phone: "000" },
  });
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(state.reserved[0].args.p_input.template, "mosaique-animee");
  const { html, title } = state.submitted[0];
  assert.equal(title, "Mosaïque · Villa à louer, Nioko 1");
  assert.match(html, /data-composition-id="mosaique-animee"/);
  assert.match(html, /80 000/, "price from the listing");
  assert.doesNotMatch(html, /1 FCFA/, "price from the browser ignored");
  assert.match(html, /\+226 67 00 61 16/, "phone from Roogo");
  assert.match(html, /Belle villa, 2 chambres/, "edited title kept, em dash removed");
  assert.match(html, /https:\/\/store\/voice\/v1\.mp3/);
  assert.doesNotMatch(html, /data-ordre/, "no order markers in the video");
});

test("wrong format, too few photos or foreign photos are refused and cost nothing", async () => {
  const cases = [
    [{ layout: "autre", photos: named(PHOTOS) }, /format de mosaïque/],
    [{ layout: "trois-bandes", photos: named(PHOTOS.slice(0, 3)) }, /demande 4 photos/],
    [{ layout: "trois-bandes", photos: named([...PHOTOS.slice(0, 3), "https://evil/x.jpg"]) }, /demande 4 photos/],
  ];
  for (const [body, message] of cases) {
    const { status, data } = await post(body);
    assert.equal(status, 400, JSON.stringify(data));
    assert.match(data.error, message);
    assert.equal(state.reserved.length, 0);
    assert.equal(state.submitted.length, 0);
  }
});
