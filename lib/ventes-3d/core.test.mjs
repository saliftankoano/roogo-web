import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collected,
  money,
  needsPriceApproval,
  nextReference,
  owed,
  parseNewSale,
  parseRate,
  parseSteps,
  periodWindow,
  priceOf,
  splitAmounts,
  statusAfterPayment,
  tierPrice,
  trancheState,
} from "./core.ts";

const sale = { status: "signe", capture_date: null, first_version_sent_on: null, final_sent_on: null, signed_on: "2026-12-05" };
const t = (position, amount, extra = {}) => ({ position, percent: 0, trigger: "lien_final", due_date: null, amount_fcfa: amount, paid_on: null, paid_amount_fcfa: null, ...extra });

describe("ventes 3D: price", () => {
  it("follows the tier: 15 000 per space up to 5, then 10 000", () => {
    assert.equal(tierPrice(5), 75_000);
    assert.equal(tierPrice(6), 85_000);
    assert.equal(tierPrice(8), 105_000);
    assert.equal(tierPrice(7, 5_000, 2_000), 102_000);
  });
  it("a package below the tier waits for the founder, above does not", () => {
    assert.equal(needsPriceApproval(80_000, 105_000), true);
    assert.equal(needsPriceApproval(250_000, 105_000), false);
    assert.equal(needsPriceApproval(250_000, null), false);
    assert.deepEqual(priceOf({ spaceCount: 7, pathOption: 0, travel: 0, priceMode: "forfait", packageTotal: 80_000 }), { tierTotal: 95_000, total: 80_000, approval: "en_attente" });
  });
});

describe("ventes 3D: plan", () => {
  it("splits into whole francs that add up to the total", () => {
    assert.deepEqual(splitAmounts(250_000, [30, 30, 40]), [75_000, 75_000, 100_000]);
    const odd = splitAmounts(100_001, [33.33, 33.33, 33.34]);
    assert.equal(odd.reduce((a, b) => a + b, 0), 100_001);
  });
  it("custom steps must total 100 %", () => {
    assert.ok("error" in parseSteps([{ percent: 50, trigger: "signature" }]));
    assert.ok("value" in parseSteps([{ percent: 20, trigger: "signature" }, { percent: 80, trigger: "date", dueDate: "2027-01-15" }]));
    assert.ok("error" in parseSteps([{ percent: 100, trigger: "date" }]));
  });
  it("a new sale needs a name, a price and a plan", () => {
    assert.ok("error" in parseNewSale({}));
    assert.ok("error" in parseNewSale({ establishment: "X", priceMode: "forfait", planKind: "50_50" }));
    const ok = parseNewSale({ establishment: "Espace Comi", priceMode: "forfait", packageTotal: "250 000", packageReason: "tout le site", planKind: "30_30_40" });
    assert.ok("value" in ok);
    assert.equal(ok.value.packageTotal, 250_000);
    assert.equal(ok.value.steps.length, 3);
  });
});

describe("ventes 3D: money", () => {
  it("instalments become due with their trigger", () => {
    assert.equal(trancheState(t(1, 1, { trigger: "signature" }), sale, "2026-12-06"), "due");
    assert.equal(trancheState(t(2, 1, { trigger: "premiere_version" }), sale, "2026-12-06"), "a_venir");
    assert.equal(trancheState(t(2, 1, { trigger: "premiere_version" }), { ...sale, first_version_sent_on: "2026-12-09" }, "2026-12-10"), "due");
    assert.equal(trancheState(t(3, 1, { paid_on: "2026-12-06", paid_amount_fcfa: 1 }), sale, "2026-12-06"), "payee");
  });
  it("owed counts unpaid instalments of signed sales; cancelled owes nothing", () => {
    const rows = [t(1, 75_000, { paid_on: "2026-12-06", paid_amount_fcfa: 75_000 }), t(2, 75_000), t(3, 100_000)];
    assert.equal(owed(sale, rows), 175_000);
    assert.equal(owed({ status: "annule" }, rows), 0);
    assert.equal(collected(rows), 75_000);
    assert.equal(collected(rows, { startKey: "2026-11-01", endKey: "2026-11-30" }), 0);
  });
  it("the last payment makes the sale paid in full", () => {
    assert.equal(statusAfterPayment("livre", [t(1, 1, { paid_on: "2026-12-06", paid_amount_fcfa: 1 })]), "paye");
    assert.equal(statusAfterPayment("livre", [t(1, 1)]), "livre");
    assert.equal(statusAfterPayment("annule", [t(1, 1, { paid_on: "2026-12-06", paid_amount_fcfa: 1 })]), "annule");
  });
  it("references and periods", () => {
    assert.equal(nextReference(["V3D-001", "V3D-002"]), "V3D-003");
    assert.equal(nextReference([]), "V3D-001");
    assert.deepEqual(periodWindow("mois", "2026-12-06"), { startKey: "2026-12-01", endKey: "2026-12-31", label: "décembre 2026" });
    assert.equal(periodWindow("trimestre", "2026-12-06").startKey, "2026-10-01");
  });
  it("shows the currency next to every amount, USD rounded to the dollar", () => {
    assert.equal(money(250_000), "250 000 FCFA");
    assert.equal(money(250_000, "USD", 550), "455 USD");
    assert.equal(parseRate("550"), 550);
    assert.equal(parseRate(0), null);
    assert.equal(parseRate("abc"), null);
  });
});
