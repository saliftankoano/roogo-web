// Validation of a WhatsApp Cloud API webhook body (already signature-checked)
// into a flat list of events. Shapes follow Meta's "messages" webhook
// reference: entry[].id is the WhatsApp Business Account id,
// entry[].changes[].value.metadata.phone_number_id the receiving number,
// value.messages[] incoming messages and value.statuses[] delivery statuses.

export interface IncomingMessage {
  kind: "message";
  wabaId: string;
  phoneNumberId: string;
  waMessageId: string;
  from: string;
  waType: string;
  waTimestamp: Date;
  textBody: string | null;
  media: {
    id: string;
    mimeType: string | null;
    sha256: string | null;
    voice: boolean | null;
  } | null;
  /** The single message object, kept only for authorized senders. */
  raw: Record<string, unknown>;
}

export interface StatusEvent {
  kind: "status";
  wabaId: string;
  phoneNumberId: string;
  waMessageId: string;
  status: string;
  waTimestamp: Date;
  recipientId: string | null;
  errorCode: string | null;
  errorTitle: string | null;
}

export interface Ignored {
  kind: "ignored";
  reason:
    | "unexpected_waba"
    | "unexpected_phone_number"
    | "unsupported_field"
    | "invalid_message"
    | "invalid_status";
  wabaId?: string;
  waMessageId?: string;
}

export type WebhookEvent = IncomingMessage | StatusEvent | Ignored;

export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 256): string | null =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;

const MAX_TEXT = 8192;

function epoch(v: unknown): Date | null {
  const s = typeof v === "number" ? String(v) : v;
  if (typeof s !== "string" || !/^[0-9]{9,11}$/.test(s)) return null;
  return new Date(Number(s) * 1000);
}

function parseMessage(m: unknown, wabaId: string, phoneNumberId: string): IncomingMessage | Ignored {
  if (!isObj(m)) return { kind: "ignored", reason: "invalid_message", wabaId };
  const waMessageId = str(m.id);
  const from = str(m.from, 32);
  const waType = str(m.type, 40);
  const waTimestamp = epoch(m.timestamp);
  if (!waMessageId || !from || !waType || !waTimestamp) {
    return { kind: "ignored", reason: "invalid_message", wabaId, waMessageId: waMessageId ?? undefined };
  }

  let textBody: string | null = null;
  let media: IncomingMessage["media"] = null;
  if (waType === "text") {
    const body = isObj(m.text) && typeof m.text.body === "string" ? m.text.body : null;
    if (body === null) return { kind: "ignored", reason: "invalid_message", wabaId, waMessageId };
    textBody = body.slice(0, MAX_TEXT);
  } else if (waType === "audio") {
    const a = isObj(m.audio) ? m.audio : null;
    const id = a ? str(a.id) : null;
    if (!a || !id) return { kind: "ignored", reason: "invalid_message", wabaId, waMessageId };
    media = {
      id,
      mimeType: str(a.mime_type, 120),
      sha256: str(a.sha256, 128),
      voice: typeof a.voice === "boolean" ? a.voice : null,
    };
  }

  // Keep a copy of the message without any media URL (it carries a
  // short-lived signed link we never store).
  const raw: Obj = { ...m };
  if (isObj(raw.audio)) {
    const { url: _url, ...rest } = raw.audio as Obj;
    raw.audio = rest;
  }
  return { kind: "message", wabaId, phoneNumberId, waMessageId, from, waType, waTimestamp, textBody, media, raw };
}

function parseStatus(s: unknown, wabaId: string, phoneNumberId: string): StatusEvent | Ignored {
  if (!isObj(s)) return { kind: "ignored", reason: "invalid_status", wabaId };
  const waMessageId = str(s.id);
  const status = str(s.status, 40);
  const waTimestamp = epoch(s.timestamp);
  if (!waMessageId || !status || !waTimestamp) return { kind: "ignored", reason: "invalid_status", wabaId };
  const firstError = Array.isArray(s.errors) && isObj(s.errors[0]) ? s.errors[0] : null;
  return {
    kind: "status",
    wabaId,
    phoneNumberId,
    waMessageId,
    status,
    waTimestamp,
    recipientId: str(s.recipient_id, 32),
    errorCode: firstError && (typeof firstError.code === "number" || typeof firstError.code === "string")
      ? String(firstError.code).slice(0, 20)
      : null,
    errorTitle: firstError ? str(firstError.title, 200) : null,
  };
}

/**
 * Turns a parsed body into events. Throws PayloadError when the envelope
 * itself is not a WhatsApp webhook. Entries for another WABA or another phone
 * number are returned as "ignored" and never reach the database with content.
 */
export function parseWebhook(body: unknown, expect: { wabaId: string; phoneNumberId: string }): WebhookEvent[] {
  if (!isObj(body)) throw new PayloadError("body is not an object");
  if (body.object !== "whatsapp_business_account") throw new PayloadError("unexpected object");
  if (!Array.isArray(body.entry) || body.entry.length > 1000) throw new PayloadError("entry must be an array");

  const events: WebhookEvent[] = [];
  for (const entry of body.entry) {
    if (!isObj(entry) || !Array.isArray(entry.changes)) throw new PayloadError("invalid entry");
    const wabaId = str(entry.id, 32) ?? "";
    if (wabaId !== expect.wabaId) {
      events.push({ kind: "ignored", reason: "unexpected_waba", wabaId });
      continue;
    }
    for (const change of entry.changes) {
      if (!isObj(change)) throw new PayloadError("invalid change");
      if (change.field !== "messages" || !isObj(change.value)) {
        events.push({ kind: "ignored", reason: "unsupported_field", wabaId });
        continue;
      }
      const value = change.value;
      const metadata = isObj(value.metadata) ? value.metadata : {};
      const phoneNumberId = str(metadata.phone_number_id, 32) ?? "";
      if (phoneNumberId !== expect.phoneNumberId) {
        events.push({ kind: "ignored", reason: "unexpected_phone_number", wabaId });
        continue;
      }
      if (Array.isArray(value.messages)) {
        for (const m of value.messages) events.push(parseMessage(m, wabaId, phoneNumberId));
      }
      if (Array.isArray(value.statuses)) {
        for (const s of value.statuses) events.push(parseStatus(s, wabaId, phoneNumberId));
      }
    }
  }
  return events;
}
