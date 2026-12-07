// Test doubles for the WhatsApp agent functions: an in-memory store with the
// same semantics as the RPCs of migration 121, a request signer and payload
// builders. No network, no Supabase.

import type { WebhookConfig, WorkerConfig } from "../../_shared/whatsapp/config.ts";
import type {
  ClaimedJob,
  CompleteArgs,
  CompleteResult,
  IngestArgs,
  IngestResult,
  StatusArgs,
  Store,
} from "../../_shared/whatsapp/store.ts";
import { normalizePhone, toHex } from "../../_shared/whatsapp/util.ts";

export const APP_SECRET = "test-app-secret-0123456789abcdef";
export const VERIFY_TOKEN = "verify-token-0123456789";
export const WABA_ID = "100000000000001";
export const PHONE_NUMBER_ID = "200000000000002";
export const MEMBER_PHONE = "22670000001";
export const STRANGER_PHONE = "22670009999";

export const webhookConfig = (over: Partial<WebhookConfig> = {}): WebhookConfig => ({
  verifyToken: VERIFY_TOKEN,
  appSecret: APP_SECRET,
  wabaId: WABA_ID,
  phoneNumberId: PHONE_NUMBER_ID,
  mediaRetentionHours: null,
  ...over,
});

export const workerConfig = (over: Partial<WorkerConfig> = {}): WorkerConfig => ({
  accessToken: "EAAtesttoken0123456789abcdef",
  phoneNumberId: PHONE_NUMBER_ID,
  graphApiVersion: "v27.0",
  graphBaseUrl: "https://graph.facebook.com",
  workerSecret: "worker-secret-0123456789abcdef0123456789",
  batchSize: 3,
  leaseSeconds: 120,
  requestTimeoutMs: 2000,
  maxMediaBytes: 1024 * 1024,
  bucket: "whatsapp-media",
  ...over,
});

export class MemoryStore implements Store {
  members = new Map<string, { id: string; active: boolean }>();
  messages = new Map<string, { id: string; args: IngestArgs }>();
  jobs: { id: string; messageId: string }[] = [];
  rejected = new Map<string, { reason: string; last4: string | null; type: string }>();
  statuses = new Set<string>();
  completes: CompleteArgs[] = [];
  uploads: { bucket: string; path: string; size: number; contentType: string }[] = [];
  failIngest = false;
  failUpload = false;
  staleClaims = new Set<string>();
  claimQueue: ClaimedJob[] = [];

  addMember(phone: string, active = true) {
    this.members.set(phone, { id: crypto.randomUUID(), active });
  }

  ingestMessage(a: IngestArgs): Promise<IngestResult> {
    if (this.failIngest) return Promise.reject(new Error("db down"));
    const phone = normalizePhone(a.senderPhone);
    const member = phone ? this.members.get(phone) : undefined;
    if (!phone || !member || !member.active) {
      if (!this.rejected.has(a.waMessageId)) {
        this.rejected.set(a.waMessageId, {
          reason: !phone ? "invalid_sender" : !member ? "unauthorized_sender" : "inactive_sender",
          last4: phone ? phone.slice(-4) : null,
          type: a.waType,
        });
      }
      return Promise.resolve({ outcome: "rejected", messageId: null, jobId: null });
    }
    const existing = this.messages.get(a.waMessageId);
    if (existing) {
      const job = this.jobs.find((j) => j.messageId === existing.id);
      return Promise.resolve({ outcome: "duplicate", messageId: existing.id, jobId: job?.id ?? null });
    }
    const id = crypto.randomUUID();
    this.messages.set(a.waMessageId, { id, args: a });
    let jobId: string | null = null;
    if (a.waType === "audio") {
      jobId = crypto.randomUUID();
      this.jobs.push({ id: jobId, messageId: id });
    }
    return Promise.resolve({ outcome: "accepted", messageId: id, jobId });
  }

  recordStatus(a: StatusArgs): Promise<boolean> {
    const key = `${a.waMessageId}|${a.status}|${a.waTimestamp.toISOString()}`;
    const fresh = !this.statuses.has(key);
    this.statuses.add(key);
    return Promise.resolve(fresh);
  }

  claimJobs(limit: number): Promise<ClaimedJob[]> {
    return Promise.resolve(this.claimQueue.splice(0, limit));
  }

  completeJob(a: CompleteArgs): Promise<CompleteResult> {
    this.completes.push(a);
    if (this.staleClaims.has(a.claimId)) return Promise.resolve("stale");
    const map: Record<string, CompleteResult> = { stored: "stored", retry: "pending", failed: "failed", skipped: "skipped" };
    return Promise.resolve(map[a.outcome]);
  }

  upload(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    if (this.failUpload) return Promise.reject(new Error("storage 503"));
    this.uploads.push({ bucket, path, size: bytes.byteLength, contentType });
    return Promise.resolve();
  }
}

export async function sign(body: string, secret = APP_SECRET): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return "sha256=" + toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
}

export async function signedPost(payload: unknown, opts: { secret?: string; signature?: string | null } = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const headers = new Headers({ "content-type": "application/json" });
  const sig = opts.signature === undefined ? await sign(body, opts.secret) : opts.signature;
  if (sig !== null) headers.set("x-hub-signature-256", sig);
  return new Request("https://example.supabase.co/functions/v1/whatsapp-webhook", { method: "POST", headers, body });
}

export function envelope(value: Record<string, unknown>, ids: { waba?: string; phoneNumberId?: string } = {}) {
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: ids.waba ?? WABA_ID,
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          metadata: { display_phone_number: "15550000000", phone_number_id: ids.phoneNumberId ?? PHONE_NUMBER_ID },
          ...value,
        },
      }],
    }],
  };
}

export const textMessage = (id: string, from = MEMBER_PHONE, body = "Espace Comi, oui pour lundi") => ({
  contacts: [{ profile: { name: "Test" }, wa_id: from }],
  messages: [{ from, id, timestamp: "1796580000", type: "text", text: { body } }],
});

export const audioMessage = (id: string, from = MEMBER_PHONE) => ({
  contacts: [{ profile: { name: "Test" }, wa_id: from }],
  messages: [{
    from,
    id,
    timestamp: "1796580000",
    type: "audio",
    audio: {
      mime_type: "audio/ogg; codecs=opus",
      sha256: "ignored-by-webhook",
      id: "media-123",
      voice: true,
      url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=secret",
    },
  }],
});

export function captureLogs() {
  const lines: string[] = [];
  return { lines, sink: (l: string) => lines.push(l) };
}
