import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPEN_QUARTIER,
  OTHER,
  addDays,
  budgetRange,
  budgetsByType,
  filterSources,
  gaps,
  groupBy,
  inDay,
  inWeek,
  quartierKey,
  requestQuartiers,
  topWithOthers,
  trend,
  weekLabel,
  weekStart,
  withPrevious,
} from "./demand-insights.ts";
import {
  GRANTABLE_CAPABILITIES,
  canGrantCapability,
  capabilitiesForAccess,
  parseStaffGrants,
  staffCan,
} from "./staff-access.ts";

const KNOWN = ["Pissy", "Karpala", "Patte d'Oie", "Ouaga 2000"];

let n = 0;
const row = (over = {}) => ({
  id: `r${++n}`,
  created_at: "2026-11-29T10:00:00Z",
  source: "site",
  status: "new",
  listing_type: "louer",
  property_type: "Chambre-salon",
  city: "Ouagadougou",
  neighborhoods: ["Pissy"],
  budget_max: 60_000,
  move_in: "this_month",
  searcher_location: "burkina",
  searcher_country: null,
  band: "today",
  ...over,
});

test("weeks run Monday to Sunday in Ouagadougou time (UTC)", () => {
  assert.equal(weekStart("2026-11-29"), "2026-11-23"); // Sunday
  assert.equal(weekStart("2026-11-23"), "2026-11-23"); // Monday
  assert.equal(weekStart("2026-11-30"), "2026-11-30");
  assert.equal(addDays("2026-11-30", -7), "2026-11-23");
  assert.equal(weekLabel("2026-11-23"), "23 au 29 nov.");
  assert.equal(weekLabel("2026-11-30"), "30 nov. au 6 déc.");
});

test("day and week windows", () => {
  const rows = [
    row({ created_at: "2026-11-29T23:59:00Z" }),
    row({ created_at: "2026-11-30T00:00:00Z" }),
    row({ created_at: "2026-11-23T00:00:00Z" }),
    row({ created_at: "2026-11-22T23:00:00Z" }),
  ];
  assert.equal(inDay(rows, "2026-11-29").length, 1);
  assert.equal(inWeek(rows, "2026-11-23").length, 2);
});

test("quartiers follow the form list, free text goes to « Autres », other cities by name", () => {
  assert.equal(quartierKey("patte d’oie", "Ouagadougou", KNOWN), "Patte d'Oie");
  assert.equal(quartierKey("Kilwin", "Ouagadougou", KNOWN), OTHER);
  assert.equal(quartierKey("", "Ouagadougou", KNOWN), OPEN_QUARTIER);
  assert.equal(quartierKey("Sarfalao", "Bobo-Dioulasso", KNOWN), "Bobo-Dioulasso");
  assert.deepEqual(requestQuartiers(row({ neighborhoods: ["Pissy", "pissy", "Karpala"] }), KNOWN), ["Pissy", "Karpala"]);
  assert.deepEqual(requestQuartiers(row({ neighborhoods: [] }), KNOWN), [OPEN_QUARTIER]);
});

test("groups keep the ids behind each count, with last week beside them", () => {
  const now = [row(), row(), row({ neighborhoods: ["Karpala"] })];
  const before = [row({ neighborhoods: ["Karpala"] }), row({ neighborhoods: ["Ouaga 2000"] })];
  const q = (r) => requestQuartiers(r, KNOWN);
  const groups = withPrevious(groupBy(now, q), groupBy(before, q));
  assert.deepEqual(
    groups.map((g) => [g.key, g.count, g.prev]),
    [["Pissy", 2, 0], ["Karpala", 1, 1], ["Ouaga 2000", 0, 1]],
  );
  assert.equal(groups[0].ids.length, 2);
});

test("top 10 folds the rest into « Autres »", () => {
  const groups = Array.from({ length: 12 }, (_, i) => ({ key: `q${i}`, label: `q${i}`, count: 12 - i, ids: [`x${i}`], prev: 1 }));
  const top = topWithOthers(groups, 10);
  assert.equal(top.length, 11);
  assert.deepEqual(top.at(-1), { key: OTHER, label: OTHER, count: 3, ids: ["x10", "x11"], prev: 2 });
});

test("budget median and middle half per type", () => {
  assert.deepEqual(budgetRange([40_000, 50_000, 60_000, 70_000, 100_000]), {
    n: 5,
    low: 50_000,
    median: 60_000,
    high: 70_000,
    min: 40_000,
    max: 100_000,
  });
  assert.equal(budgetRange([]), null);
  const b = budgetsByType([row(), row({ budget_max: 80_000 }), row({ listing_type: "vendre", property_type: "Villa", budget_max: 90_000_000 })]);
  assert.equal(b[0].key, "louer:Chambre-salon");
  assert.equal(b[0].median, 70_000);
});

test("gaps compare requests with listings online of the same kind, largest first", () => {
  const rows = [row(), row(), row(), row({ neighborhoods: ["Karpala"] }), row({ neighborhoods: [] })];
  const supply = [
    { listing_type: "louer", property_type: "Maison", city: "Ouagadougou", quartier: "Pissy" },
    { listing_type: "vendre", property_type: "Villa", city: "Ouagadougou", quartier: "Karpala" },
    { listing_type: "louer", property_type: "Studio", city: "Ouagadougou", quartier: "Karpala" },
    { listing_type: "louer", property_type: "Studio", city: "Ouagadougou", quartier: "Karpala" },
  ];
  assert.deepEqual(
    gaps(rows, supply, KNOWN).map((g) => [g.quartier, g.requests, g.supply]),
    [["Pissy", 3, 1], ["Karpala", 1, 2]],
  );
});

test("trend counts 12 weeks, oldest first, and can follow one quartier", () => {
  const rows = [row(), row({ created_at: "2026-11-16T09:00:00Z", neighborhoods: ["Karpala"] })];
  const all = trend(rows, "2026-11-29");
  assert.equal(all.length, 12);
  assert.equal(all.at(-1).week, "2026-11-23");
  assert.equal(all.at(-1).count, 1);
  assert.equal(all.at(-2).count, 1);
  const karpala = trend(rows, "2026-11-29", 12, (r) => requestQuartiers(r, KNOWN).includes("Karpala"));
  assert.deepEqual(karpala.slice(-2).map((p) => p.count), [1, 0]);
});

test("staff-made requests can be left out", () => {
  const rows = [row(), row({ source: "staff" })];
  assert.equal(filterSources(rows, true).length, 2);
  assert.equal(filterSources(rows, false).length, 1);
});

test("demand.view: Fondateur and Directeur by level, others only by personal grant", () => {
  assert.deepEqual([...GRANTABLE_CAPABILITIES], ["demand.view"]);
  assert.equal(staffCan("founder", "demand.view"), true);
  assert.equal(staffCan("director", "demand.view"), true);
  assert.equal(staffCan("assistant", "demand.view"), false);
  assert.equal(staffCan("assistant", "demand.view", ["demand.view"]), true);
  assert.equal(staffCan("legacy", "demand.view", ["demand.view"]), true);
  assert.equal(staffCan(null, "demand.view", ["demand.view"]), false);
  // A grant never opens a capability that is not grantable.
  assert.equal(staffCan("intern", "finances.view", ["finances.view"]), false);
  assert.deepEqual(parseStaffGrants(["demand.view", "finances.view", 3]), ["demand.view"]);
  assert.deepEqual(parseStaffGrants("demand.view"), []);
  assert.ok(capabilitiesForAccess("advisor", ["demand.view"]).includes("demand.view"));
  assert.ok(!capabilitiesForAccess("advisor").includes("demand.view"));
});

test("only the Fondateur or a Directeur gives the access, never to themselves", () => {
  const base = { actorUserId: "a", targetUserId: "b", capability: "demand.view" };
  assert.equal(canGrantCapability({ ...base, actorLevel: "founder", targetLevel: "assistant" }), true);
  assert.equal(canGrantCapability({ ...base, actorLevel: "director", targetLevel: "advisor" }), true);
  assert.equal(canGrantCapability({ ...base, actorLevel: "assistant", targetLevel: "advisor" }), false);
  assert.equal(canGrantCapability({ ...base, actorLevel: "founder", targetLevel: "director" }), false);
  assert.equal(canGrantCapability({ ...base, actorLevel: "director", targetLevel: "advisor", targetUserId: "a" }), false);
  assert.equal(canGrantCapability({ ...base, actorLevel: "founder", targetLevel: null }), false);
  assert.equal(canGrantCapability({ ...base, actorLevel: "founder", targetLevel: "intern", capability: "finances.view" }), false);
});
