import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { checksumMatches, type Fetcher, processJob, runBatch, storagePathFor } from "../../_shared/whatsapp/media.ts";
import type { ClaimedJob } from "../../_shared/whatsapp/store.ts";
import { createLogger, sha256Hex, toBase64 } from "../../_shared/whatsapp/util.ts";
import { handleWorker } from "../../_shared/whatsapp/worker.ts";
import { captureLogs, MemoryStore, workerConfig } from "./helpers.ts";

const AUDIO = new TextEncoder().encode("OggS fake opus bytes for the test");
const MEDIA_URL = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=abc&sig=secret";

function job(over: Partial<ClaimedJob> = {}): ClaimedJob {
  return {
    jobId: crypto.randomUUID(),
    claimId: crypto.randomUUID(),
    messageId: "11111111-1111-4111-8111-111111111111",
    mediaId: "media-123",
    attempts: 1,
    maxAttempts: 6,
    mediaExpiresAt: null,
    declaredMimeType: "audio/ogg; codecs=opus",
    declaredSha256: null,
    memberActive: true,
    ...over,
  };
}

interface FakeOpts {
  info?: Record<string, unknown> | null;
  infoStatus?: number;
  infoError?: Error;
  downloadStatus?: number;
  downloadBody?: Uint8Array;
}

async function fakeMeta(opts: FakeOpts = {}) {
  const calls: { url: string; auth: string | null }[] = [];
  const hex = await sha256Hex(AUDIO);
  const fetcher: Fetcher = (url, init) => {
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ url, auth });
    if (url.startsWith("https://graph.facebook.com/")) {
      if (opts.infoError) return Promise.reject(opts.infoError);
      const status = opts.infoStatus ?? 200;
      const body = status === 200
        ? (opts.info ?? { url: MEDIA_URL, mime_type: "audio/ogg; codecs=opus", sha256: hex, file_size: AUDIO.byteLength, id: "media-123" })
        : { error: { code: status === 404 ? 100 : 1, message: "x" } };
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    }
    const status = opts.downloadStatus ?? 200;
    return Promise.resolve(new Response(status === 200 ? (opts.downloadBody ?? AUDIO) as BodyInit : "no", { status }));
  };
  return { fetcher, calls };
}

function deps(store: MemoryStore, fetcher: Fetcher, over = {}) {
  const logs = captureLogs();
  return { d: { config: workerConfig(over), store, fetch: fetcher, log: createLogger("test", logs.sink) }, logs };
}

Deno.test("audio is downloaded with a fresh URL and stored at a deterministic path", async () => {
  const store = new MemoryStore();
  const { fetcher, calls } = await fakeMeta();
  const j = job();
  const r = await processJob(j, deps(store, fetcher).d);
  assertEquals(r.result, "stored");
  assertEquals(calls.length, 2);
  assert(calls[0].url.startsWith("https://graph.facebook.com/v27.0/media-123?phone_number_id="));
  assertEquals(calls[1].url, MEDIA_URL);
  assert(calls.every((c) => c.auth === "Bearer EAAtesttoken0123456789abcdef"));
  assertEquals(store.uploads, [{ bucket: "whatsapp-media", path: storagePathFor(j.messageId, "audio/ogg"), size: AUDIO.byteLength, contentType: "audio/ogg" }]);
  assertEquals(store.uploads[0].path, "audio/11111111-1111-4111-8111-111111111111.ogg");
  const done = store.completes[0];
  assertEquals(done.outcome, "stored");
  assertEquals(done.sha256, await sha256Hex(AUDIO));
});

Deno.test("each retry asks Meta for a new media URL", async () => {
  const store = new MemoryStore();
  const first = await fakeMeta({ downloadStatus: 404 });
  const r1 = await processJob(job(), deps(store, first.fetcher).d);
  assertEquals(r1.result, "pending");
  assertEquals(store.completes[0].errorCode, "download_url_expired");
  const second = await fakeMeta();
  const r2 = await processJob(job({ attempts: 2 }), deps(store, second.fetcher).d);
  assertEquals(r2.result, "stored");
  assert(second.calls[0].url.includes("graph.facebook.com"));
});

Deno.test("media not found at Meta is a permanent failure", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ infoStatus: 404 });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "failed");
  assertEquals(r.code, "graph_not_found");
  assertEquals(store.uploads.length, 0);
});

Deno.test("Meta server errors are retried with backoff", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ infoStatus: 503 });
  const r = await processJob(job({ attempts: 3 }), deps(store, fetcher).d);
  assertEquals(r.result, "pending");
  assertEquals(store.completes[0].errorCode, "graph_server_error");
  assertEquals(store.completes[0].retryDelaySeconds, 120);
});

Deno.test("an expired or wrong token is retried slowly", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ infoStatus: 401 });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "pending");
  assertEquals(store.completes[0].errorCode, "graph_auth");
  assertEquals(store.completes[0].retryDelaySeconds, 900);
});

Deno.test("a request timeout is retryable", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ infoError: new DOMException("timed out", "TimeoutError") });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "pending");
  assertEquals(r.code, "graph_timeout");
});

Deno.test("a file above the size limit is refused without downloading it", async () => {
  const store = new MemoryStore();
  const { fetcher, calls } = await fakeMeta({ info: { url: MEDIA_URL, mime_type: "audio/ogg", file_size: 50 * 1024 * 1024 } });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "failed");
  assertEquals(r.code, "too_large");
  assertEquals(calls.length, 1);
});

Deno.test("a body bigger than declared is cut off and refused", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({
    info: { url: MEDIA_URL, mime_type: "audio/ogg", file_size: 10 },
    downloadBody: new Uint8Array(2 * 1024 * 1024),
  });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.code, "too_large");
  assertEquals(store.uploads.length, 0);
});

Deno.test("an unsupported type is a permanent failure", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ info: { url: MEDIA_URL, mime_type: "video/mp4", file_size: 10 } });
  const r = await processJob(job({ declaredMimeType: "video/mp4" }), deps(store, fetcher).d);
  assertEquals(r.result, "failed");
  assertEquals(r.code, "unsupported_mime");
});

Deno.test("a checksum mismatch is retried and nothing is uploaded", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta({ info: { url: MEDIA_URL, mime_type: "audio/ogg", sha256: "0".repeat(64), file_size: 10 } });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "pending");
  assertEquals(r.code, "checksum_mismatch");
  assertEquals(store.uploads.length, 0);
});

Deno.test("the webhook's base64 checksum is accepted when Meta's response has none", async () => {
  const store = new MemoryStore();
  const b64 = toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", AUDIO as BufferSource)));
  const { fetcher } = await fakeMeta({ info: { url: MEDIA_URL, mime_type: "audio/ogg", file_size: AUDIO.byteLength } });
  const r = await processJob(job({ declaredSha256: b64 }), deps(store, fetcher).d);
  assertEquals(r.result, "stored");
  assert(checksumMatches(b64, await sha256Hex(AUDIO), b64));
});

Deno.test("a storage failure after download is retried (partial failure)", async () => {
  const store = new MemoryStore();
  store.failUpload = true;
  const { fetcher } = await fakeMeta();
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "pending");
  assertEquals(r.code, "storage_error");
});

Deno.test("a sender removed since the message arrived gets no download", async () => {
  const store = new MemoryStore();
  const { fetcher, calls } = await fakeMeta();
  const r = await processJob(job({ memberActive: false }), deps(store, fetcher).d);
  assertEquals(r.result, "skipped");
  assertEquals(calls.length, 0);
});

Deno.test("past the configured retention window the job fails without calling Meta", async () => {
  const store = new MemoryStore();
  const { fetcher, calls } = await fakeMeta();
  const r = await processJob(job({ mediaExpiresAt: new Date(Date.now() - 1000) }), deps(store, fetcher).d);
  assertEquals(r.result, "failed");
  assertEquals(r.code, "media_expired");
  assertEquals(calls.length, 0);
});

Deno.test("a media URL on a non-Meta host is refused and the token is not sent there", async () => {
  const store = new MemoryStore();
  const { fetcher, calls } = await fakeMeta({ info: { url: "https://evil.example.com/a.ogg", mime_type: "audio/ogg", file_size: 10 } });
  const r = await processJob(job(), deps(store, fetcher).d);
  assertEquals(r.result, "failed");
  assertEquals(r.code, "graph_untrusted_url");
  assertFalse(calls.some((c) => c.url.includes("evil.example.com")));
});

Deno.test("a worker whose lease was taken over cannot overwrite the result", async () => {
  const store = new MemoryStore();
  const j = job();
  store.staleClaims.add(j.claimId);
  const { fetcher } = await fakeMeta();
  const r = await processJob(j, deps(store, fetcher).d);
  assertEquals(r.result, "stale");
});

Deno.test("error text stored for a job never contains the signed media URL", async () => {
  const store = new MemoryStore();
  const fetcher: Fetcher = (url) =>
    url.startsWith("https://graph.facebook.com/")
      ? Promise.resolve(new Response(JSON.stringify({ url: MEDIA_URL, mime_type: "audio/ogg", file_size: 10 })))
      : Promise.reject(new TypeError(`connection reset fetching ${MEDIA_URL}`));
  await processJob(job(), deps(store, fetcher).d);
  assertFalse((store.completes[0].error ?? "").includes("sig=secret"));
});

Deno.test("runBatch claims at most the batch size and summarises", async () => {
  const store = new MemoryStore();
  store.claimQueue = [job(), job(), job(), job()];
  const { fetcher } = await fakeMeta();
  const summary = await runBatch(deps(store, fetcher, { batchSize: 2 }).d, 10);
  assertEquals(summary.claimed, 2);
  assertEquals(summary.stored, 2);
  assertEquals(store.claimQueue.length, 2);
});

Deno.test("the worker endpoint requires its own secret", async () => {
  const store = new MemoryStore();
  const { fetcher } = await fakeMeta();
  const wd = { config: () => workerConfig(), store: () => store, fetch: fetcher, log: createLogger("t", () => {}) };
  const url = "https://example.supabase.co/functions/v1/whatsapp-media-worker";
  assertEquals((await handleWorker(new Request(url, { method: "POST" }), wd)).status, 401);
  assertEquals((await handleWorker(new Request(url, { method: "POST", headers: { "x-worker-secret": "nope" } }), wd)).status, 401);
  const ok = await handleWorker(
    new Request(url, { method: "POST", headers: { "x-worker-secret": workerConfig().workerSecret } }),
    wd,
  );
  assertEquals(ok.status, 200);
  assertEquals((await ok.json()).claimed, 0);
  assertEquals((await handleWorker(new Request(url), wd)).status, 405);
});
