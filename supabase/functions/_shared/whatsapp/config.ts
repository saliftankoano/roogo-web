// Configuration of the WhatsApp agent Edge Functions, read from Supabase
// secrets (Deno.env). Nothing here has a silent default for a value that
// identifies an account, a version or a credential: a missing value is an
// error the caller turns into a 500 and a log line, never a guess.

export type EnvReader = (name: string) => string | undefined;

export class ConfigError extends Error {
  constructor(public readonly missing: string[]) {
    super(`Missing or invalid configuration: ${missing.join(", ")}`);
    this.name = "ConfigError";
  }
}

const DIGITS = /^[0-9]{1,32}$/;
const GRAPH_VERSION = /^v[0-9]{2,3}\.0$/;

function list(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function intIn(
  raw: string | undefined,
  name: string,
  min: number,
  max: number,
  fallback: number | null,
  bad: string[],
): number | null {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    bad.push(name);
    return fallback;
  }
  return n;
}

export interface WebhookConfig {
  verifyToken: string;
  appSecret: string;
  wabaId: string;
  phoneNumberId: string;
  mediaRetentionHours: number | null;
}

/**
 * Values the webhook needs. WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS lists Roogo's
 * existing (advertising, customer) numbers: if the configured number is one
 * of them, the function refuses to run, so this agent can never ingest
 * customer conversations.
 */
export function readWebhookConfig(env: EnvReader): WebhookConfig {
  const bad: string[] = [];
  const verifyToken = env("WHATSAPP_VERIFY_TOKEN") ?? "";
  const appSecret = env("WHATSAPP_APP_SECRET") ?? "";
  const wabaId = env("WHATSAPP_WABA_ID") ?? "";
  const phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID") ?? "";
  if (verifyToken.length < 16) bad.push("WHATSAPP_VERIFY_TOKEN");
  if (appSecret.length < 16) bad.push("WHATSAPP_APP_SECRET");
  if (!DIGITS.test(wabaId)) bad.push("WHATSAPP_WABA_ID");
  if (!DIGITS.test(phoneNumberId)) bad.push("WHATSAPP_PHONE_NUMBER_ID");
  if (list(env("WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS")).includes(phoneNumberId)) {
    bad.push("WHATSAPP_PHONE_NUMBER_ID (listed in WHATSAPP_EXCLUDED_PHONE_NUMBER_IDS)");
  }
  const mediaRetentionHours = intIn(
    env("WHATSAPP_MEDIA_RETENTION_HOURS"),
    "WHATSAPP_MEDIA_RETENTION_HOURS",
    1,
    24 * 60,
    null,
    bad,
  );
  if (bad.length) throw new ConfigError(bad);
  return { verifyToken, appSecret, wabaId, phoneNumberId, mediaRetentionHours };
}

export interface WorkerConfig {
  accessToken: string;
  phoneNumberId: string;
  graphApiVersion: string;
  graphBaseUrl: string;
  workerSecret: string;
  batchSize: number;
  leaseSeconds: number;
  requestTimeoutMs: number;
  maxMediaBytes: number;
  bucket: string;
}

export const DEFAULT_ALLOWED_AUDIO = [
  "audio/ogg",
  "audio/opus",
  "audio/aac",
  "audio/amr",
  "audio/mpeg",
  "audio/mp4",
];

export function readWorkerConfig(env: EnvReader): WorkerConfig {
  const bad: string[] = [];
  const accessToken = env("WHATSAPP_ACCESS_TOKEN") ?? "";
  const phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID") ?? "";
  const graphApiVersion = env("WHATSAPP_GRAPH_API_VERSION") ?? "";
  const workerSecret = env("WHATSAPP_WORKER_SECRET") ?? "";
  if (accessToken.length < 20) bad.push("WHATSAPP_ACCESS_TOKEN");
  if (!DIGITS.test(phoneNumberId)) bad.push("WHATSAPP_PHONE_NUMBER_ID");
  if (!GRAPH_VERSION.test(graphApiVersion)) bad.push("WHATSAPP_GRAPH_API_VERSION");
  if (workerSecret.length < 32) bad.push("WHATSAPP_WORKER_SECRET");
  const batchSize = intIn(env("WHATSAPP_WORKER_BATCH_SIZE"), "WHATSAPP_WORKER_BATCH_SIZE", 1, 5, 3, bad)!;
  const leaseSeconds = intIn(env("WHATSAPP_WORKER_LEASE_SECONDS"), "WHATSAPP_WORKER_LEASE_SECONDS", 60, 600, 120, bad)!;
  const requestTimeoutMs = intIn(env("WHATSAPP_HTTP_TIMEOUT_MS"), "WHATSAPP_HTTP_TIMEOUT_MS", 2000, 30000, 15000, bad)!;
  // 16 MB is Meta's documented audio limit; the bucket enforces the same cap.
  const maxMediaBytes = intIn(env("WHATSAPP_MAX_MEDIA_BYTES"), "WHATSAPP_MAX_MEDIA_BYTES", 1024, 16 * 1024 * 1024, 16 * 1024 * 1024, bad)!;
  if (bad.length) throw new ConfigError(bad);
  return {
    accessToken,
    phoneNumberId,
    graphApiVersion,
    graphBaseUrl: "https://graph.facebook.com",
    workerSecret,
    batchSize,
    leaseSeconds,
    requestTimeoutMs,
    maxMediaBytes,
    bucket: "whatsapp-media",
  };
}
