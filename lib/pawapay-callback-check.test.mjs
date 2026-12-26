import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/pawapay-config") {
      const source = "export const resolvePawaPayConfig = () => ({ url: 'https://pawapay.test', token: 'key' });";
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return next(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    return next(specifier, context);
  },
});
const { confirmPawaPayCallback } = await import("./pawapay-callback-check.ts");
const id = "3f1c9a52-6f0d-4f0a-9a53-0d6f1a2b3c4d";

test("the state comes from PawaPay, asked with our own key", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ status: "FOUND", data: { payoutId: id, status: "COMPLETED", amount: "500" } }),
  );
  const check = await confirmPawaPayCallback("payout", id);
  assert.equal(check.outcome, "confirmed");
  assert.equal(check.status, "COMPLETED");
  assert.equal(check.data.amount, "500");
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, `https://pawapay.test/v2/payouts/${id}`);
  assert.equal(init.headers.Authorization, "Bearer key");
});

test("a payment PawaPay does not know for our account is not believed", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ status: "NOT_FOUND" }));
  assert.equal((await confirmPawaPayCallback("deposit", id)).outcome, "unknown");
});

test("an id that could change the address is refused without a call", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  for (const bad of ["../payouts/x", "", null, { a: 1 }]) {
    assert.equal((await confirmPawaPayCallback("deposit", bad)).outcome, "unknown");
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("no clear answer asks PawaPay to call again", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 502 }));
  assert.equal((await confirmPawaPayCallback("deposit", id)).outcome, "unavailable");
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("network"); });
  assert.equal((await confirmPawaPayCallback("deposit", id)).outcome, "unavailable");
  t.mock.method(globalThis, "fetch", async () => Response.json({}));
  assert.equal((await confirmPawaPayCallback("deposit", id)).outcome, "unavailable");
});
