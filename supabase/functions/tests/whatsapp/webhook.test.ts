import { assert, assertEquals, assertFalse, assertThrows } from "jsr:@std/assert@1";
import { ConfigError, readWebhookConfig } from "../../_shared/whatsapp/config.ts";
import { createLogger } from "../../_shared/whatsapp/util.ts";
import { handleWebhook, type WebhookDeps } from "../../_shared/whatsapp/webhook.ts";
import {
  audioMessage,
  captureLogs,
  envelope,
  MEMBER_PHONE,
  MemoryStore,
  signedPost,
  STRANGER_PHONE,
  textMessage,
  VERIFY_TOKEN,
  webhookConfig,
} from "./helpers.ts";

function setup(over: Partial<WebhookDeps> = {}) {
  const store = new MemoryStore();
  store.addMember(MEMBER_PHONE);
  const logs = captureLogs();
  const started: number[] = [];
  const deps: WebhookDeps = {
    config: () => webhookConfig(),
    store,
    log: createLogger("test", logs.sink),
    onNewMediaJobs: (n) => started.push(n),
    ...over,
  };
  return { store, logs, started, deps };
}

const verifyUrl = (params: Record<string, string>) =>
  new Request(`https://example.supabase.co/functions/v1/whatsapp-webhook?${new URLSearchParams(params)}`);

Deno.test("GET verification succeeds with the right token and echoes the challenge", async () => {
  const { deps } = setup();
  const res = await handleWebhook(
    verifyUrl({ "hub.mode": "subscribe", "hub.verify_token": VERIFY_TOKEN, "hub.challenge": "1158201444" }),
    deps,
  );
  assertEquals(res.status, 200);
  assertEquals(await res.text(), "1158201444");
});

Deno.test("GET verification refuses a wrong token", async () => {
  const { deps } = setup();
  const res = await handleWebhook(
    verifyUrl({ "hub.mode": "subscribe", "hub.verify_token": "wrong-token", "hub.challenge": "42" }),
    deps,
  );
  assertEquals(res.status, 403);
  assertFalse((await res.text()).includes("42"));
});

Deno.test("GET verification refuses a mode other than subscribe", async () => {
  const { deps } = setup();
  const res = await handleWebhook(
    verifyUrl({ "hub.mode": "unsubscribe", "hub.verify_token": VERIFY_TOKEN, "hub.challenge": "42" }),
    deps,
  );
  assertEquals(res.status, 403);
});

Deno.test("POST with a valid signature stores a text message from a team member", async () => {
  const { deps, store } = setup();
  const res = await handleWebhook(await signedPost(envelope(textMessage("wamid.T1"))), deps);
  assertEquals(res.status, 200);
  const saved = store.messages.get("wamid.T1");
  assert(saved);
  assertEquals(saved.args.textBody, "Espace Comi, oui pour lundi");
  assertEquals(saved.args.senderPhone, MEMBER_PHONE);
  assertEquals(saved.args.waTimestamp.toISOString(), new Date(1796580000 * 1000).toISOString());
  assertEquals(store.jobs.length, 0);
});

Deno.test("POST with an invalid signature is refused and nothing is stored", async () => {
  const { deps, store } = setup();
  const res = await handleWebhook(await signedPost(envelope(textMessage("wamid.T2")), { secret: "another-secret-xxxxxxxx" }), deps);
  assertEquals(res.status, 401);
  assertEquals(store.messages.size, 0);
});

Deno.test("POST without a signature header is refused", async () => {
  const { deps, store } = setup();
  const res = await handleWebhook(await signedPost(envelope(textMessage("wamid.T3")), { signature: null }), deps);
  assertEquals(res.status, 401);
  assertEquals(store.messages.size, 0);
});

Deno.test("POST signed over different bytes than the body is refused", async () => {
  const { deps, store } = setup();
  const body = JSON.stringify(envelope(textMessage("wamid.T4")));
  const req = await signedPost(body.replace("oui", "non"), { signature: (await signedPost(body)).headers.get("x-hub-signature-256") });
  const res = await handleWebhook(req, deps);
  assertEquals(res.status, 401);
  assertEquals(store.messages.size, 0);
});

Deno.test("POST audio creates exactly one media job, starts background processing and never keeps the media URL", async () => {
  const { deps, store, started } = setup();
  const res = await handleWebhook(await signedPost(envelope(audioMessage("wamid.A1"))), deps);
  assertEquals(res.status, 200);
  const saved = store.messages.get("wamid.A1");
  assert(saved);
  assertEquals(saved.args.mediaId, "media-123");
  assertEquals(saved.args.mediaMimeType, "audio/ogg; codecs=opus");
  assertEquals(saved.args.mediaVoice, true);
  assertFalse(JSON.stringify(saved.args.rawMessage).includes("lookaside"));
  assertEquals(store.jobs.length, 1);
  assertEquals(started, [1]);
});

Deno.test("duplicate deliveries store one message and one job", async () => {
  const { deps, store, started } = setup();
  const payload = envelope(audioMessage("wamid.D1"));
  assertEquals((await handleWebhook(await signedPost(payload), deps)).status, 200);
  assertEquals((await handleWebhook(await signedPost(payload), deps)).status, 200);
  assertEquals(store.messages.size, 1);
  assertEquals(store.jobs.length, 1);
  assertEquals(started, [1]);
});

Deno.test("unauthorized sender: 200 to Meta, no content kept, only minimal metadata", async () => {
  const { deps, store, logs, started } = setup();
  const res = await handleWebhook(await signedPost(envelope(audioMessage("wamid.U1", STRANGER_PHONE))), deps);
  assertEquals(res.status, 200);
  assertEquals(store.messages.size, 0);
  assertEquals(store.jobs.length, 0);
  assertEquals(started, []);
  assertEquals(store.rejected.get("wamid.U1"), { reason: "unauthorized_sender", last4: "9999", type: "audio" });
  assertFalse(logs.lines.join("\n").includes(STRANGER_PHONE));
});

Deno.test("an inactive team member is treated like an unauthorized sender", async () => {
  const { deps, store } = setup();
  store.addMember("22670000002", false);
  await handleWebhook(await signedPost(envelope(textMessage("wamid.U2", "22670000002"))), deps);
  assertEquals(store.messages.size, 0);
  assertEquals(store.rejected.get("wamid.U2")?.reason, "inactive_sender");
});

Deno.test("events for another phone number id are ignored and not stored", async () => {
  const { deps, store } = setup();
  const res = await handleWebhook(await signedPost(envelope(textMessage("wamid.P1"), { phoneNumberId: "999999999" })), deps);
  assertEquals(res.status, 200);
  assertEquals(store.messages.size, 0);
  assertEquals(store.rejected.size, 0);
});

Deno.test("events for another WABA are ignored and not stored", async () => {
  const { deps, store } = setup();
  const res = await handleWebhook(await signedPost(envelope(textMessage("wamid.W1"), { waba: "123" })), deps);
  assertEquals(res.status, 200);
  assertEquals(store.messages.size, 0);
});

Deno.test("delivery statuses are stored separately from messages", async () => {
  const { deps, store } = setup();
  const payload = envelope({
    statuses: [{
      id: "wamid.OUT1",
      status: "delivered",
      timestamp: "1796580100",
      recipient_id: MEMBER_PHONE,
    }, {
      id: "wamid.OUT2",
      status: "failed",
      timestamp: "1796580200",
      recipient_id: MEMBER_PHONE,
      errors: [{ code: 131026, title: "Message undeliverable" }],
    }],
  });
  assertEquals((await handleWebhook(await signedPost(payload), deps)).status, 200);
  assertEquals(store.statuses.size, 2);
  assertEquals(store.messages.size, 0);
});

Deno.test("a database failure answers 500 so Meta redelivers", async () => {
  const { deps, store, started } = setup();
  store.failIngest = true;
  const res = await handleWebhook(await signedPost(envelope(audioMessage("wamid.F1"))), deps);
  assertEquals(res.status, 500);
  assertEquals(started, []);
});

Deno.test("malformed JSON with a valid signature answers 400", async () => {
  const { deps } = setup();
  assertEquals((await handleWebhook(await signedPost("{not json"), deps)).status, 400);
});

Deno.test("a body over the size limit is refused before parsing", async () => {
  const { deps } = setup();
  const big = "x".repeat(3 * 1024 * 1024 + 100 * 1024);
  assertEquals((await handleWebhook(await signedPost(big), deps)).status, 413);
});

Deno.test("logs never contain message text, phone numbers or the signature", async () => {
  const { deps, logs } = setup();
  const req = await signedPost(envelope(textMessage("wamid.L1")));
  const sig = req.headers.get("x-hub-signature-256")!;
  await handleWebhook(req, deps);
  const all = logs.lines.join("\n");
  assertFalse(all.includes("Espace Comi"));
  assertFalse(all.includes(MEMBER_PHONE));
  assertFalse(all.includes(sig.slice(7)));
  assert(all.includes("***0001"));
});

Deno.test("misconfiguration answers 500", async () => {
  const { deps } = setup({
    config: () => {
      throw new ConfigError(["WHATSAPP_APP_SECRET"]);
    },
  });
  assertEquals((await handleWebhook(await signedPost(envelope(textMessage("wamid.C1"))), deps)).status, 500);
});

Deno.test("config refuses a phone number id listed among Roogo's existing numbers", () => {
  const env: Record<string, string> = {
    WHATSAPP_VERIFY_TOKEN: VERIFY_TOKEN,
    WHATSAPP_APP_SECRET: "test-app-secret-0123456789abcdef",
    WHATSAPP_WABA_ID: "100000000000001",
    WHATSAPP_PHONE_NUMBER_ID: "200000000000002",
    WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS: "300, 200000000000002",
  };
  assertThrows(() => readWebhookConfig((k) => env[k]), ConfigError);
  delete env.WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS;
  assertEquals(readWebhookConfig((k) => env[k]).phoneNumberId, "200000000000002");
});

Deno.test("config requires an explicit Graph API version for the worker", async () => {
  const { readWorkerConfig } = await import("../../_shared/whatsapp/config.ts");
  const env: Record<string, string> = {
    WHATSAPP_ACCESS_TOKEN: "EAAtesttoken0123456789abcdef",
    WHATSAPP_PHONE_NUMBER_ID: "200000000000002",
    WHATSAPP_WORKER_SECRET: "worker-secret-0123456789abcdef0123456789",
  };
  assertThrows(() => readWorkerConfig((k) => env[k]), ConfigError);
  env.WHATSAPP_GRAPH_API_VERSION = "v27.0";
  assertEquals(readWorkerConfig((k) => env[k]).graphApiVersion, "v27.0");
});
