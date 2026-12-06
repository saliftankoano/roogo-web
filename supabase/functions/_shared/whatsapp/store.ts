// The database and storage operations the functions need, behind one
// interface so the handlers can be tested without Supabase. The real
// implementation calls the service-role-only RPCs of migration 121.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.86.0";

export interface IngestArgs {
  waMessageId: string;
  wabaId: string;
  phoneNumberId: string;
  senderPhone: string;
  waType: string;
  waTimestamp: Date;
  textBody: string | null;
  mediaId: string | null;
  mediaMimeType: string | null;
  mediaSha256: string | null;
  mediaVoice: boolean | null;
  rawMessage: Record<string, unknown>;
  mediaRetentionHours: number | null;
}

export interface IngestResult {
  outcome: "accepted" | "duplicate" | "rejected";
  messageId: string | null;
  jobId: string | null;
}

export interface StatusArgs {
  waMessageId: string;
  status: string;
  waTimestamp: Date;
  recipientPhone: string | null;
  errorCode: string | null;
  errorTitle: string | null;
}

export interface ClaimedJob {
  jobId: string;
  claimId: string;
  messageId: string;
  mediaId: string;
  attempts: number;
  maxAttempts: number;
  mediaExpiresAt: Date | null;
  declaredMimeType: string | null;
  declaredSha256: string | null;
  memberActive: boolean;
}

export type CompleteOutcome = "stored" | "retry" | "failed" | "skipped";

export interface CompleteArgs {
  jobId: string;
  claimId: string;
  outcome: CompleteOutcome;
  storagePath?: string;
  mimeType?: string;
  sizeBytes?: number;
  sha256?: string;
  errorCode?: string;
  error?: string;
  retryDelaySeconds?: number;
}

/** Final state written, or "stale" when this claim no longer owns the job. */
export type CompleteResult = "stored" | "pending" | "failed" | "skipped" | "stale";

export interface Store {
  ingestMessage(a: IngestArgs): Promise<IngestResult>;
  recordStatus(a: StatusArgs): Promise<boolean>;
  claimJobs(limit: number, leaseSeconds: number): Promise<ClaimedJob[]>;
  completeJob(a: CompleteArgs): Promise<CompleteResult>;
  upload(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<void>;
}

export class StoreError extends Error {
  constructor(public readonly op: string, public readonly code: string | null, message: string) {
    super(`${op} failed${code ? ` (${code})` : ""}: ${message}`);
    this.name = "StoreError";
  }
}

type Row = Record<string, unknown>;

export function supabaseStore(client: SupabaseClient): Store {
  async function rpc<T>(op: string, args: Row): Promise<T> {
    const { data, error } = await client.rpc(op, args);
    if (error) throw new StoreError(op, error.code ?? null, error.message);
    return data as T;
  }

  return {
    async ingestMessage(a) {
      const rows = await rpc<Row[]>("whatsapp_ingest_message", {
        p_wa_message_id: a.waMessageId,
        p_waba_id: a.wabaId,
        p_phone_number_id: a.phoneNumberId,
        p_sender_phone: a.senderPhone,
        p_wa_type: a.waType,
        p_wa_timestamp: a.waTimestamp.toISOString(),
        p_text_body: a.textBody,
        p_media_id: a.mediaId,
        p_media_mime_type: a.mediaMimeType,
        p_media_sha256: a.mediaSha256,
        p_media_voice: a.mediaVoice,
        p_raw_message: a.rawMessage,
        p_media_retention_hours: a.mediaRetentionHours,
      });
      const r = rows?.[0];
      if (!r) throw new StoreError("whatsapp_ingest_message", null, "no row returned");
      return {
        outcome: r.outcome as IngestResult["outcome"],
        messageId: (r.message_id as string | null) ?? null,
        jobId: (r.job_id as string | null) ?? null,
      };
    },

    async recordStatus(a) {
      return await rpc<boolean>("whatsapp_record_status", {
        p_wa_message_id: a.waMessageId,
        p_status: a.status,
        p_wa_timestamp: a.waTimestamp.toISOString(),
        p_recipient_phone: a.recipientPhone,
        p_error_code: a.errorCode,
        p_error_title: a.errorTitle,
      });
    },

    async claimJobs(limit, leaseSeconds) {
      const rows = await rpc<Row[]>("whatsapp_claim_media_jobs", {
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
      });
      return (rows ?? []).map((r) => ({
        jobId: r.job_id as string,
        claimId: r.claim_id as string,
        messageId: r.message_id as string,
        mediaId: r.media_id as string,
        attempts: Number(r.attempts),
        maxAttempts: Number(r.max_attempts),
        mediaExpiresAt: r.media_expires_at ? new Date(r.media_expires_at as string) : null,
        declaredMimeType: (r.declared_mime_type as string | null) ?? null,
        declaredSha256: (r.declared_sha256 as string | null) ?? null,
        memberActive: r.member_active === true,
      }));
    },

    async completeJob(a) {
      return await rpc<CompleteResult>("whatsapp_complete_media_job", {
        p_job_id: a.jobId,
        p_claim_id: a.claimId,
        p_outcome: a.outcome,
        p_storage_path: a.storagePath ?? null,
        p_mime_type: a.mimeType ?? null,
        p_size_bytes: a.sizeBytes ?? null,
        p_sha256: a.sha256 ?? null,
        p_error_code: a.errorCode ?? null,
        p_error: a.error ?? null,
        p_retry_delay_seconds: a.retryDelaySeconds ?? null,
      });
    },

    async upload(bucket, path, bytes, contentType) {
      const { error } = await client.storage.from(bucket).upload(path, bytes, {
        contentType,
        upsert: true, // deterministic path: a repeat upload writes the same object
        cacheControl: "no-store",
      });
      if (error) throw new StoreError("storage.upload", null, error.message);
    },
  };
}
