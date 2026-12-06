// The whatsapp-webhook handler, free of Deno.serve and Supabase so it can be
// tested directly.
//
// GET   Meta's verification handshake (hub.mode, hub.verify_token, hub.challenge).
// POST  X-Hub-Signature-256 checked on the raw bytes, then every message and
//       status is persisted through the RPCs. 200 only once everything is
//       written; 500 makes Meta redeliver, which is safe because ingestion is
//       idempotent on the WhatsApp message id.

import { ConfigError, type WebhookConfig } from "./config.ts";
import { parseWebhook, PayloadError, type WebhookEvent } from "./payload.ts";
import type { Store } from "./store.ts";
import { type Logger, maskPhone, timingSafeEqual, toHex } from "./util.ts";

/** Meta documents payloads of up to 3 MB; anything bigger is refused. */
export const MAX_BODY_BYTES = 3 * 1024 * 1024 + 64 * 1024;

export interface WebhookDeps {
  config: () => WebhookConfig;
  store: Store;
  log: Logger;
  /** Called once per request when new audio jobs exist (EdgeRuntime.waitUntil in production). */
  onNewMediaJobs?: (count: number) => void;
}

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function verifySignature(appSecret: string, raw: Uint8Array, header: string | null): Promise<boolean> {
  if (!header || !header.startsWith("sha256=")) return false;
  const given = header.slice("sha256=".length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = toHex(await crypto.subtle.sign("HMAC", key, raw as BufferSource));
  return timingSafeEqual(expected, given);
}

async function readBody(req: Request): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function handleWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  const { log } = deps;
  let config: WebhookConfig;
  try {
    config = deps.config();
  } catch (err) {
    log("error", "config_invalid", { missing: err instanceof ConfigError ? err.missing.join(",") : "unknown" });
    return text(500, "Server misconfigured");
  }

  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    if (mode === "subscribe" && challenge.length > 0 && challenge.length <= 256 && timingSafeEqual(token, config.verifyToken)) {
      log("info", "verification_ok");
      return text(200, challenge);
    }
    log("warn", "verification_refused", { mode: mode ?? "none" });
    return text(403, "Forbidden");
  }

  if (req.method !== "POST") return text(405, "Method not allowed");

  const raw = await readBody(req);
  if (raw === null) {
    log("warn", "body_too_large");
    return text(413, "Payload too large");
  }
  if (!(await verifySignature(config.appSecret, raw, req.headers.get("x-hub-signature-256")))) {
    log("warn", "signature_invalid", { bytes: raw.byteLength });
    return text(401, "Invalid signature");
  }

  let events: WebhookEvent[];
  try {
    events = parseWebhook(JSON.parse(new TextDecoder().decode(raw)), {
      wabaId: config.wabaId,
      phoneNumberId: config.phoneNumberId,
    });
  } catch (err) {
    log("warn", "payload_invalid", { reason: err instanceof PayloadError ? err.message : "json" });
    return text(400, "Invalid payload");
  }

  let newJobs = 0;
  const counts = { accepted: 0, duplicate: 0, rejected: 0, statuses: 0, ignored: 0 };
  try {
    for (const ev of events) {
      if (ev.kind === "ignored") {
        counts.ignored++;
        log("warn", "event_ignored", { reason: ev.reason, wa_message_id: ev.waMessageId ?? null });
        continue;
      }
      if (ev.kind === "status") {
        await deps.store.recordStatus({
          waMessageId: ev.waMessageId,
          status: ev.status,
          waTimestamp: ev.waTimestamp,
          recipientPhone: ev.recipientId,
          errorCode: ev.errorCode,
          errorTitle: ev.errorTitle,
        });
        counts.statuses++;
        continue;
      }
      const result = await deps.store.ingestMessage({
        waMessageId: ev.waMessageId,
        wabaId: ev.wabaId,
        phoneNumberId: ev.phoneNumberId,
        senderPhone: ev.from,
        waType: ev.waType,
        waTimestamp: ev.waTimestamp,
        textBody: ev.textBody,
        mediaId: ev.media?.id ?? null,
        mediaMimeType: ev.media?.mimeType ?? null,
        mediaSha256: ev.media?.sha256 ?? null,
        mediaVoice: ev.media?.voice ?? null,
        rawMessage: ev.raw,
        mediaRetentionHours: config.mediaRetentionHours,
      });
      counts[result.outcome]++;
      if (result.outcome === "accepted" && result.jobId) newJobs++;
      log(result.outcome === "rejected" ? "warn" : "info", `message_${result.outcome}`, {
        wa_message_id: ev.waMessageId,
        wa_type: ev.waType,
        sender_masked: maskPhone(ev.from),
        job: result.jobId ? "created" : null,
      });
    }
  } catch (err) {
    // Nothing is acknowledged: Meta redelivers and the RPCs skip what was saved.
    log("error", "persist_failed", { error: err instanceof Error ? err.name : "unknown", ...counts });
    return text(500, "Temporary failure");
  }

  log("info", "webhook_processed", counts);
  if (newJobs > 0 && deps.onNewMediaJobs) {
    try {
      deps.onNewMediaJobs(newJobs);
    } catch (err) {
      log("warn", "background_start_failed", { error: err instanceof Error ? err.name : "unknown" });
    }
  }
  return text(200, "OK");
}
