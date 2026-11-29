import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SCORE_PARTS,
  bandFor,
  compareByScore,
  requestScore,
  scoreRequest,
} from "./demande-score.ts";
import { PUBLIC_REQUEST_COLUMNS } from "./property-requests.ts";

const rental = {
  source: "site",
  listing_type: "louer",
  property_type: "Chambre-salon",
  budget_max: 60_000,
  move_in: "this_month",
  rent_advance: null,
  neighborhoods: ["Pissy"],
  excluded_zones: [],
  must_haves: ["eau"],
  customer_message: null,
  customer_whatsapp: "+22670123456",
  customer_contact: "+22670123456",
  contact_time: "evening",
};

test("parts add up to 100", () => {
  assert.equal(Object.values(SCORE_PARTS).reduce((n, p) => n + p.max, 0), 100);
});

test("worked example 1: rental at Pissy this month scores 70", () => {
  const r = scoreRequest(rental);
  assert.deepEqual(r.parts, { urgence: 30, argent: 12, budget: 8, precision: 12, joignable: 8 });
  assert.equal(r.score, 70);
  assert.equal(r.band, "today");
  assert.equal(r.reason, "Emménage ce mois-ci, avance non précisée");
});

test("worked example 2: villa at Ouaga 2000, money ready, above the floor scores 97", () => {
  const r = scoreRequest(
    {
      listing_type: "vendre",
      property_type: "Villa",
      budget_max: 150_000_000,
      move_in: "now",
      funds_ready: "now",
      neighborhoods: ["Ouaga 2000", "Patte d'Oie"],
      excluded_zones: [],
      must_haves: [],
      customer_message: "Pour ma famille, je rentre en janvier.",
      customer_whatsapp: "+33612345678",
      customer_contact: "+22670123456",
      contact_time: "morning",
    },
    { "vendre:Villa": 80_000_000 },
  );
  assert.deepEqual(r.parts, { urgence: 35, argent: 25, budget: 15, precision: 12, joignable: 10 });
  assert.equal(r.score, 97);
  assert.equal(r.reason, "Veut acheter tout de suite, argent prêt");
});

test("worked example 3: rental for later, no quartier, WhatsApp only scores 29", () => {
  const r = scoreRequest({
    ...rental,
    move_in: "later",
    neighborhoods: [],
    must_haves: [],
    contact_time: "any",
  });
  assert.deepEqual(r.parts, { urgence: 0, argent: 12, budget: 8, precision: 3, joignable: 6 });
  assert.equal(r.score, 29);
  assert.equal(r.band, "auto");
  assert.match(r.reason, /quartier ouvert/);
});

test("urgence follows the move-in answer", () => {
  const points = ["now", "this_month", "one_to_three_months", "later"].map(
    (move_in) => scoreRequest({ ...rental, move_in }).parts.urgence,
  );
  assert.deepEqual(points, [35, 30, 15, 0]);
});

test("argent: months of advance for rentals, money ready for purchases", () => {
  const advance = [null, "one", "two", "three_plus"].map(
    (rent_advance) => scoreRequest({ ...rental, rent_advance }).parts.argent,
  );
  assert.deepEqual(advance, [12, 10, 18, 25]);
  const buy = ["now", "within_three_months", "later"].map(
    (funds_ready) =>
      scoreRequest({ ...rental, listing_type: "vendre", property_type: "Villa", funds_ready }).parts.argent,
  );
  assert.deepEqual(buy, [25, 12, 0]);
});

test("budget is neutral without a floor, then 15 / 8 / 0 around it", () => {
  assert.equal(scoreRequest(rental).parts.budget, 8);
  const floors = { "louer:Chambre-salon": 50_000 };
  assert.equal(scoreRequest({ ...rental, budget_max: 50_000 }, floors).parts.budget, 15);
  assert.equal(scoreRequest({ ...rental, budget_max: 40_000 }, floors).parts.budget, 8);
  assert.equal(scoreRequest({ ...rental, budget_max: 39_999 }, floors).parts.budget, 0);
});

test("précision and joignable pieces", () => {
  const full = scoreRequest({ ...rental, excluded_zones: ["Tampouy"], customer_contact: "+22676000000" });
  assert.equal(full.parts.precision, 15);
  assert.equal(full.parts.joignable, 10);
  const bare = scoreRequest({ ...rental, neighborhoods: [], must_haves: [], customer_whatsapp: "70", customer_contact: "70", contact_time: "any" });
  assert.equal(bare.parts.precision, 3);
  assert.equal(bare.parts.joignable, 0);
});

test("bands at 70 and 40", () => {
  assert.deepEqual([bandFor(100), bandFor(70), bandFor(69), bandFor(40), bandFor(39), bandFor(0)], [
    "today",
    "today",
    "week",
    "week",
    "auto",
    "auto",
  ]);
});

test("staff-made requests are not scored; stored scores are read back", () => {
  assert.equal(requestScore({ ...rental, source: "staff" }), null);
  const stored = requestScore({
    ...rental,
    seriousness_score: 55,
    seriousness_parts: { urgence: 15, argent: 18, budget: 8, precision: 8, joignable: 6 },
    seriousness_reason: "Emménage dans 1 à 3 mois, 2 mois d'avance",
    seriousness_rules_version: "2026-11-29.1",
  });
  assert.equal(stored.score, 55);
  assert.equal(stored.band, "week");
  assert.equal(stored.parts.argent, 18);
});

test("sorts by score, newest first on a tie, unscored last", () => {
  const rows = [
    { ...rental, id: "low", move_in: "later", created_at: "2026-11-29T09:00:00Z" },
    { ...rental, id: "staff", source: "staff", created_at: "2026-11-29T12:00:00Z" },
    { ...rental, id: "old", created_at: "2026-11-29T08:00:00Z" },
    { ...rental, id: "new", created_at: "2026-11-29T10:00:00Z" },
  ];
  assert.deepEqual(rows.sort(compareByScore).map((r) => r.id), ["new", "old", "low", "staff"]);
});

test("the score never leaves the staff area", () => {
  assert.doesNotMatch(PUBLIC_REQUEST_COLUMNS, /seriousness/);
});
