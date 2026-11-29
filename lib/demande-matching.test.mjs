import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CITY_IDS_BY_LABEL,
  MATCHING_WINDOW_DAYS,
  STOP_LINE,
  extendedMatchingUntil,
  isMissingSchema,
  isRequestMatching,
  matchMessage,
  matchingEndsAt,
  matchingRequests,
  mismatchReason,
  publicListingUrl,
  quartierFits,
  sendBlockReason,
  whatsappDigits,
  whatsappLink,
} from "./demande-matching.ts";

const now = new Date("2026-11-29T10:00:00Z");

const request = {
  id: "r1",
  source: "site",
  status: "new",
  listing_type: "louer",
  property_type: "Maison",
  city: "Ouagadougou",
  neighborhoods: ["Pissy", "Patte d'Oie"],
  excluded_zones: ["Tampouy"],
  min_bedrooms: 2,
  budget_max: 100_000,
  created_at: "2026-11-20T08:00:00Z",
  matching_until: null,
  matching_stopped_at: null,
};

const property = {
  id: "p1",
  status: "en_ligne",
  is_test: false,
  listing_type: "louer",
  property_type: "maison",
  city: "ouaga",
  quartier: "Patte d oie",
  price: 90_000,
  bedrooms: 3,
  frequence: "mensuel",
  period: "month",
};

test("a fitting property matches", () => {
  assert.equal(mismatchReason(request, property), null);
  assert.deepEqual(matchingRequests([request], property, now).map((r) => r.id), ["r1"]);
});

test("each rule refuses on its own", () => {
  const cases = [
    [{ status: "brouillon" }, "not_online"],
    [{ is_test: true }, "not_online"],
    [{ listing_type: "vendre" }, "listing_type"],
    [{ frequence: "journalier", period: "day" }, "daily_rental"],
    [{ city: "bobo" }, "city"],
    [{ quartier: "Gounghin" }, "quartier"],
    [{ quartier: "" }, "quartier"],
    [{ property_type: "villa" }, "property_type"],
    [{ bedrooms: 1 }, "bedrooms"],
    [{ bedrooms: null }, "bedrooms"],
    [{ price: 100_001 }, "budget"],
    [{ price: null }, "budget"],
  ];
  for (const [change, reason] of cases)
    assert.equal(mismatchReason(request, { ...property, ...change }), reason, JSON.stringify(change));
});

test("price equal to the budget and bedrooms equal to the minimum still match", () => {
  assert.equal(mismatchReason(request, { ...property, price: 100_000, bedrooms: 2 }), null);
  assert.equal(mismatchReason(request, { ...property, price: "100 000" }), null);
});

test("no quartier listed matches the whole city, excluded zones still apply", () => {
  const open = { ...request, neighborhoods: [] };
  assert.equal(mismatchReason(open, { ...property, quartier: "Gounghin" }), null);
  assert.equal(mismatchReason(open, { ...property, quartier: "Tampouy secteur 22" }), "excluded_zone");
});

test("no minimum bedrooms means any number", () => {
  assert.equal(mismatchReason({ ...request, min_bedrooms: null }, { ...property, bedrooms: null }), null);
});

test("quartiers compare as whole words, without accents or case", () => {
  assert.equal(quartierFits("Pissy secteur 17", "pissy"), true);
  assert.equal(quartierFits("Ouaga 2000", "Ouaga"), true);
  assert.equal(quartierFits("Pissyville", "Pissy"), false);
  assert.equal(quartierFits("Somgandé", "somgande"), true);
});

test("request types map to listing types; Autre never matches", () => {
  assert.equal(mismatchReason({ ...request, property_type: "Studio", min_bedrooms: null }, { ...property, property_type: "célibatorium" }), null);
  assert.equal(mismatchReason({ ...request, property_type: "Commerce", min_bedrooms: null }, { ...property, property_type: "commercial" }), null);
  assert.equal(mismatchReason({ ...request, property_type: "Autre" }, property), "property_type");
  assert.equal(mismatchReason({ ...request, property_type: "Maison" }, { ...property, property_type: "hotel" }), "property_type");
});

test("purchase compares the sale price with the total budget", () => {
  const buy = { ...request, listing_type: "vendre", property_type: "Terrain", min_bedrooms: null, budget_max: 15_000_000 };
  assert.equal(mismatchReason(buy, { ...property, listing_type: "vendre", property_type: "terrain", price: 12_000_000, bedrooms: 0, frequence: null, period: null }), null);
});

test("only open site requests inside the window take part", () => {
  assert.equal(isRequestMatching(request, now), true);
  assert.equal(isRequestMatching({ ...request, source: "staff" }, now), false);
  assert.equal(isRequestMatching({ ...request, status: "closed" }, now), false);
  assert.equal(isRequestMatching({ ...request, status: "draft" }, now), true);
  assert.equal(isRequestMatching({ ...request, matching_stopped_at: "2026-11-25T00:00:00Z" }, now), false);
  const old = { ...request, created_at: "2026-09-01T00:00:00Z" };
  assert.equal(isRequestMatching(old, now), false);
  assert.equal(isRequestMatching({ ...old, matching_until: "2026-12-30T00:00:00Z" }, now), true);
});

test("the window is 60 days and extending adds 60 days from the later of today and the end", () => {
  assert.equal(MATCHING_WINDOW_DAYS, 60);
  assert.equal(matchingEndsAt(request).toISOString(), "2027-01-19T08:00:00.000Z");
  assert.equal(extendedMatchingUntil(request, now).toISOString(), "2027-03-20T08:00:00.000Z");
  const expired = { ...request, created_at: "2026-08-01T00:00:00Z" };
  assert.equal(extendedMatchingUntil(expired, now).toISOString(), "2027-01-28T10:00:00.000Z");
});

test("one message per requester per day, never the same property twice, STOP honoured", () => {
  const base = {
    stoppedAt: null,
    whatsapp: "+226 70 12 34 56",
    propertyOnline: true,
    matchSentAt: null,
    propertyId: "p1",
    sentToRequester: [],
    now,
  };
  assert.equal(sendBlockReason(base), null);
  assert.match(sendBlockReason({ ...base, stoppedAt: "2026-11-28T00:00:00Z" }), /STOP/);
  assert.match(sendBlockReason({ ...base, whatsapp: "" }), /WhatsApp/);
  assert.match(sendBlockReason({ ...base, propertyOnline: false }), /plus en ligne/);
  assert.match(sendBlockReason({ ...base, matchSentAt: "2026-11-20T00:00:00Z" }), /déjà été envoyé/);
  assert.match(
    sendBlockReason({ ...base, sentToRequester: [{ property_id: "p1", sent_at: "2026-10-01T00:00:00Z" }] }),
    /déjà été envoyé/,
  );
  assert.match(
    sendBlockReason({ ...base, sentToRequester: [{ property_id: "p2", sent_at: "2026-11-29T00:30:00Z" }] }),
    /aujourd'hui/,
  );
  assert.equal(
    sendBlockReason({ ...base, sentToRequester: [{ property_id: "p2", sent_at: "2026-11-28T23:59:00Z" }] }),
    null,
  );
  assert.equal(sendBlockReason({ ...base, sentToRequester: [{ property_id: "p2", sent_at: null }] }), null);
});

test("WhatsApp numbers become wa.me digits", () => {
  assert.equal(whatsappDigits("70 12 34 56"), "22670123456");
  assert.equal(whatsappDigits("+226 70-12-34-56"), "22670123456");
  assert.equal(whatsappDigits("0022670123456"), "22670123456");
  assert.equal(whatsappDigits("123"), "");
  assert.equal(whatsappDigits(null), "");
});

test("the message is simple French with the public link and the STOP line, no em dash, no owner phone", () => {
  const url = publicListingUrl({ id: "p1", slug: "maison-3-chambres-a-louer-pissy" });
  assert.equal(url, "https://www.roogobf.com/proprietes/maison-3-chambres-a-louer-pissy");
  assert.equal(publicListingUrl({ id: "p1", slug: null }), "https://www.roogobf.com/proprietes/p1");
  const message = matchMessage({ customerName: "Awa Ouédraogo", propertyType: "maison", quartier: "Pissy", listingType: "louer", url });
  assert.ok(message.startsWith("Bonjour Awa, c'est Roogo."));
  assert.ok(message.includes("une maison à louer à Pissy"));
  assert.ok(message.includes(url));
  assert.ok(message.endsWith(STOP_LINE));
  assert.equal(STOP_LINE, "Répondez STOP pour ne plus recevoir de messages.");
  assert.ok(!message.includes("—"));
  assert.ok(!/\+226|\d{8}/.test(message.replace(url, "")));
  assert.ok(matchMessage({ customerName: "", propertyType: "x", listingType: "vendre", url }).startsWith("Bonjour, c'est Roogo."));
  const link = whatsappLink("70123456", message);
  assert.ok(link.startsWith("https://wa.me/22670123456?text="));
  assert.equal(decodeURIComponent(link.split("?text=")[1]), message);
  assert.equal(whatsappLink("", message), null);
});

test("missing table or column is recognised", () => {
  assert.equal(isMissingSchema({ code: "42P01" }), true);
  assert.equal(isMissingSchema({ code: "PGRST205" }), true);
  assert.equal(isMissingSchema({ code: "42703" }), true);
  assert.equal(isMissingSchema({ code: "23505" }), false);
  assert.equal(isMissingSchema(null), false);
});

test("city list stays in step with CITY_OPTIONS in lib/validations.ts", () => {
  const source = readFileSync(new URL("./validations.ts", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("CITY_OPTIONS = ["), source.indexOf("] as const;", source.indexOf("CITY_OPTIONS = [")));
  const pairs = [...block.matchAll(/id: "([^"]+)", label: "([^"]+)"/g)].map(([, id, label]) => [label, id]);
  assert.ok(pairs.length > 5);
  assert.deepEqual(Object.fromEntries(pairs), CITY_IDS_BY_LABEL);
});

test("migration 119 creates the matches table with RLS and no public policy", () => {
  const sql = readFileSync(new URL("../supabase/migrations/119_property_request_matches.sql", import.meta.url), "utf8");
  assert.match(sql, /NOT EXECUTED\. Run it only after Salif approves\./);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.property_request_matches/);
  assert.match(sql, /UNIQUE \(request_id, property_id\)/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /CREATE POLICY/);
  assert.match(sql, /matching_stopped_at/);
  assert.match(sql, /matching_until/);
});
