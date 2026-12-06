// Durable audio download for one claimed job, and the batch runner.
//
// Every attempt asks Meta for a fresh media URL (Meta documents that the URL
// expires after 5 minutes), downloads it with the access token, checks size,
// type and checksum, then uploads to a deterministic path in the private
// bucket. Errors are classified as retryable (network, 5xx, rate limit,
// expired download URL, storage, checksum) or permanent (media gone, too large,
// unsupported type). Only the current claim can write the result.

import { DEFAULT_ALLOWED_AUDIO, type WorkerConfig } from "./config.ts";
import type { ClaimedJob, CompleteArgs, CompleteResult, Store } from "./store.ts";
import { type Logger, safeErrorText, sha256Hex, toBase64 } from "./util.ts";

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface MediaDeps {
  config: WorkerConfig;
  store: Store;
  fetch: Fetcher;
  log: Logger;
  now?: () => Date;
  allowedMime?: string[];
}

export class MediaError extends Error {
  constructor(
    public readonly code: string,
    public readonly retryable: boolean,
    message: string,
    public readonly minDelaySeconds = 0,
  ) {
    super(message);
    this.name = "MediaError";
  }
}

/** Hosts Meta serves media from. The token is never sent anywhere else. */
const MEDIA_HOSTS = [/(^|\.)fbsbx\.com$/, /(^|\.)fbcdn\.net$/, /(^|\.)whatsapp\.net$/, /(^|\.)facebook\.com$/];

const EXT: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/aac": "aac",
  "audio/amr": "amr",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
};

export function baseMime(mime: string | null | undefined): string | null {
  if (!mime) return null;
  const b = mime.split(";")[0].trim().toLowerCase();
  return b.length ? b : null;
}

/** Deterministic object path: a repeated or concurrent upload writes the same object. */
export function storagePathFor(messageId: string, mime: string): string {
  return `audio/${messageId}.${EXT[mime] ?? "bin"}`;
}

export function retryDelaySeconds(attempt: number, minDelay = 0): number {
  const exp = Math.min(30 * 2 ** Math.max(attempt - 1, 0), 3600);
  return Math.max(exp, minDelay);
}

async function timedFetch(deps: MediaDeps, url: string, code: string): Promise<Response> {
  try {
    return await deps.fetch(url, {
      headers: { Authorization: `Bearer ${deps.config.accessToken}` },
      signal: AbortSignal.timeout(deps.config.requestTimeoutMs),
    });
  } catch (err) {
    const timeout = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new MediaError(timeout ? `${code}_timeout` : `${code}_network`, true, safeErrorText(err));
  }
}

function classifyHttp(status: number, graphCode: number | null, prefix: string): MediaError {
  if (status === 429 || graphCode === 4 || graphCode === 80007 || graphCode === 130429) {
    return new MediaError(`${prefix}_rate_limited`, true, `HTTP ${status}`, 300);
  }
  if (status >= 500) return new MediaError(`${prefix}_server_error`, true, `HTTP ${status}`);
  if (status === 401 || status === 403 || graphCode === 190) {
    // Usually an expired or wrong token: retry slowly so a fixed secret recovers.
    return new MediaError(`${prefix}_auth`, true, `HTTP ${status}`, 900);
  }
  if (status === 404 || graphCode === 100) return new MediaError(`${prefix}_not_found`, false, `HTTP ${status}`);
  return new MediaError(`${prefix}_client_error`, false, `HTTP ${status}`);
}

interface MediaInfo {
  url: string;
  mime: string | null;
  sha256: string | null;
  size: number | null;
}

async function fetchMediaInfo(deps: MediaDeps, mediaId: string): Promise<MediaInfo> {
  const { graphBaseUrl, graphApiVersion, phoneNumberId } = deps.config;
  const url = `${graphBaseUrl}/${graphApiVersion}/${encodeURIComponent(mediaId)}?phone_number_id=${phoneNumberId}`;
  const res = await timedFetch(deps, url, "graph");
  if (!res.ok) {
    let graphCode: number | null = null;
    try {
      const j = await res.json();
      graphCode = typeof j?.error?.code === "number" ? j.error.code : null;
    } catch { /* body is not JSON */ }
    throw classifyHttp(res.status, graphCode, "graph");
  }
  let j: Record<string, unknown>;
  try {
    j = await res.json();
  } catch (err) {
    throw new MediaError("graph_bad_response", true, safeErrorText(err));
  }
  const mediaUrl = typeof j.url === "string" ? j.url : "";
  let host = "";
  try {
    const u = new URL(mediaUrl);
    if (u.protocol === "https:") host = u.hostname;
  } catch { /* invalid */ }
  if (!host || !MEDIA_HOSTS.some((re) => re.test(host))) {
    throw new MediaError("graph_untrusted_url", false, "Media URL is not an https Meta host");
  }
  const size = typeof j.file_size === "number" ? j.file_size : Number(j.file_size);
  return {
    url: mediaUrl,
    mime: typeof j.mime_type === "string" ? j.mime_type : null,
    sha256: typeof j.sha256 === "string" ? j.sha256 : null,
    size: Number.isFinite(size) ? size : null,
  };
}

async function download(deps: MediaDeps, url: string): Promise<Uint8Array> {
  const res = await timedFetch(deps, url, "download");
  if (!res.ok) {
    // 404 here usually means the 5-minute URL expired: the next attempt asks for a new one.
    if (res.status === 404) throw new MediaError("download_url_expired", true, "HTTP 404", 30);
    throw classifyHttp(res.status, null, "download");
  }
  const max = deps.config.maxMediaBytes;
  if (Number(res.headers.get("content-length") ?? "0") > max) {
    await res.body?.cancel();
    throw new MediaError("too_large", false, "Content-Length above limit");
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new MediaError("too_large", false, "Body above limit");
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof MediaError) throw err;
    throw new MediaError("download_interrupted", true, safeErrorText(err));
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Meta's media API gives a hex digest; the webhook gives base64. Accept either form. */
export function checksumMatches(expected: string, hex: string, b64: string): boolean {
  const e = expected.trim();
  return e.toLowerCase() === hex || e === b64 || e.replace(/=+$/, "") === b64.replace(/=+$/, "");
}

export interface JobResult {
  jobId: string;
  result: CompleteResult;
  code: string | null;
}

export async function processJob(job: ClaimedJob, deps: MediaDeps): Promise<JobResult> {
  const { store, log } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const allowed = deps.allowedMime ?? DEFAULT_ALLOWED_AUDIO;
  const base = { jobId: job.jobId, claimId: job.claimId };

  const finish = async (args: Omit<CompleteArgs, "jobId" | "claimId">, code: string | null): Promise<JobResult> => {
    const result = await store.completeJob({ ...base, ...args });
    log(result === "stale" ? "warn" : result === "failed" ? "error" : "info", "media_job_finished", {
      job_id: job.jobId,
      attempt: job.attempts,
      result,
      code,
    });
    return { jobId: job.jobId, result, code };
  };

  // Authorization is re-read at claim time: a member removed since the
  // message arrived gets no download.
  if (!job.memberActive) {
    return finish({ outcome: "skipped", errorCode: "sender_not_authorized", error: "Sender is no longer an active team member" }, "sender_not_authorized");
  }
  if (job.mediaExpiresAt && now.getTime() > job.mediaExpiresAt.getTime()) {
    return finish({ outcome: "failed", errorCode: "media_expired", error: "Past the configured media retention window" }, "media_expired");
  }

  try {
    const info = await fetchMediaInfo(deps, job.mediaId);
    const mime = baseMime(info.mime) ?? baseMime(job.declaredMimeType);
    if (!mime || !allowed.includes(mime)) {
      throw new MediaError("unsupported_mime", false, `Type ${mime ?? "unknown"} not allowed`);
    }
    if (info.size !== null && info.size > deps.config.maxMediaBytes) {
      throw new MediaError("too_large", false, "Declared size above limit");
    }
    const bytes = await download(deps, info.url);
    if (bytes.byteLength === 0) throw new MediaError("empty_media", true, "Downloaded 0 bytes");
    const hex = await sha256Hex(bytes);
    const b64 = toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)));
    const expected = info.sha256 ?? job.declaredSha256;
    if (expected && !checksumMatches(expected, hex, b64)) {
      throw new MediaError("checksum_mismatch", true, "SHA-256 does not match Meta's");
    }
    const path = storagePathFor(job.messageId, mime);
    try {
      await store.upload(deps.config.bucket, path, bytes, mime);
    } catch (err) {
      throw new MediaError("storage_error", true, safeErrorText(err));
    }
    return finish({ outcome: "stored", storagePath: path, mimeType: mime, sizeBytes: bytes.byteLength, sha256: hex }, null);
  } catch (err) {
    const e = err instanceof MediaError ? err : new MediaError("unexpected", true, safeErrorText(err));
    if (e.retryable) {
      return finish({
        outcome: "retry",
        errorCode: e.code,
        error: e.message,
        retryDelaySeconds: retryDelaySeconds(job.attempts, e.minDelaySeconds),
      }, e.code);
    }
    return finish({ outcome: "failed", errorCode: e.code, error: e.message }, e.code);
  }
}

export interface BatchSummary {
  claimed: number;
  stored: number;
  retrying: number;
  failed: number;
  skipped: number;
  stale: number;
  errors: number;
}

/** Claims at most one batch and processes it with concurrency = batch size (max 5). */
export async function runBatch(deps: MediaDeps, limit?: number): Promise<BatchSummary> {
  const size = Math.max(1, Math.min(limit ?? deps.config.batchSize, deps.config.batchSize));
  const jobs = await deps.store.claimJobs(size, deps.config.leaseSeconds);
  const summary: BatchSummary = { claimed: jobs.length, stored: 0, retrying: 0, failed: 0, skipped: 0, stale: 0, errors: 0 };
  const results = await Promise.allSettled(jobs.map((j) => processJob(j, deps)));
  for (const r of results) {
    if (r.status === "rejected") {
      // completeJob itself failed: the lease expires and the job is reclaimed.
      summary.errors++;
      deps.log("error", "media_job_unrecorded", { error: r.reason instanceof Error ? r.reason.name : "unknown" });
      continue;
    }
    const key = r.value.result === "pending" ? "retrying" : r.value.result;
    summary[key]++;
  }
  deps.log("info", "media_batch_done", { ...summary });
  return summary;
}
