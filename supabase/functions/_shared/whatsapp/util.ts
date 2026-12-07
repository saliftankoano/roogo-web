// Small helpers shared by the webhook and the worker: phone numbers,
// constant-time comparison, hashing, and a logger that never prints content,
// tokens or full phone numbers.

/** Digits only, international form without "+", 8 to 15 digits; else null. Mirrors whatsapp_normalize_phone in SQL. */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const digits = String(raw).replace(/[^0-9]/g, "").replace(/^00/, "");
  return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : null;
}

/** "•••1234" style mask used in logs. */
export function maskPhone(raw: unknown): string {
  const p = normalizePhone(raw);
  return p ? `***${p.slice(-4)}` : "invalid";
}

const enc = new TextEncoder();

/** Constant-time comparison of two strings (length leak only). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

export type LogFields = Record<string, string | number | boolean | null | undefined>;
export type Logger = (level: "info" | "warn" | "error", event: string, fields?: LogFields) => void;

/**
 * One JSON line per event. Callers pass ids, counts, codes and masked phone
 * numbers only. Keys that look like content or secrets are dropped as a
 * second line of defence.
 */
const FORBIDDEN_KEYS = /(body|text|token|secret|signature|payload|url|phone(?!_masked))/i;

export function createLogger(fn: string, sink: (line: string) => void = console.log): Logger {
  return (level, event, fields = {}) => {
    const safe: LogFields = {};
    for (const [k, v] of Object.entries(fields)) {
      if (!FORBIDDEN_KEYS.test(k)) safe[k] = v;
    }
    sink(JSON.stringify({ ts: new Date().toISOString(), fn, level, event, ...safe }));
  };
}

/** Error text trimmed for the database: no URLs (Meta media URLs carry signatures), max 300 chars. */
export function safeErrorText(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return raw.replace(/https?:\/\/\S+/g, "[url]").slice(0, 300);
}
