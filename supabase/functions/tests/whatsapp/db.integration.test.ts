// Database integration tests for migration 121, against a DISPOSABLE Postgres
// (the Supabase image). Never point WHATSAPP_TEST_DATABASE_URL at Roogo.
// Run: scripts/test-whatsapp-agent-db.sh (starts and removes the container).
// Skipped when WHATSAPP_TEST_DATABASE_URL is not set.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import postgres from "npm:postgres@3.4.5";

const URL_ = Deno.env.get("WHATSAPP_TEST_DATABASE_URL");
const MIGRATION = new URL("../../../migrations/121_whatsapp_agent_executed.sql", import.meta.url);
const ignore = !URL_;
if (URL_ && !/@(127\.0\.0\.1|localhost):/.test(URL_)) {
  throw new Error("Integration tests only run against a local disposable database");
}

type Sql = ReturnType<typeof postgres>;
const connect = () => postgres(URL_!, { max: 4, onnotice: () => {} });

const MEMBER = "22670000001";
const WABA = "100000000000001";
const PNID = "200000000000002";

async function shimStorage(sql: Sql) {
  // The bare Supabase Postgres image has a minimal storage schema (the
  // Storage API adds columns at runtime). Add what the migration writes.
  await sql.unsafe(`
    ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS public boolean DEFAULT false;
    ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS file_size_limit bigint;
    ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS allowed_mime_types text[];
    CREATE TABLE IF NOT EXISTS storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text REFERENCES storage.buckets(id),
      name text
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated;
    GRANT SELECT ON storage.objects TO anon, authenticated;
  `);
}

async function migrate(sql: Sql) {
  // The file has its own BEGIN/COMMIT: run it on one reserved connection.
  const conn = await sql.reserve();
  try {
    await conn.unsafe(await Deno.readTextFile(MIGRATION));
  } finally {
    conn.release();
  }
}

async function reset(sql: Sql) {
  await sql.unsafe(`
    TRUNCATE public.whatsapp_media_jobs, public.whatsapp_messages, public.whatsapp_rejected_events,
             public.whatsapp_status_events, public.whatsapp_team_members CASCADE;
    INSERT INTO public.whatsapp_team_members (phone, display_name) VALUES ('${MEMBER}', 'Test member');
  `);
}

async function ingest(sql: Sql, id: string, opts: { type?: string; from?: string; mediaId?: string } = {}) {
  const type = opts.type ?? "audio";
  const rows = await sql`
    SELECT * FROM public.whatsapp_ingest_message(
      ${id}, ${WABA}, ${PNID}, ${opts.from ?? MEMBER}, ${type}, now(),
      ${type === "text" ? "Bonjour" : null},
      ${type === "audio" ? (opts.mediaId ?? "media-" + id) : null},
      ${type === "audio" ? "audio/ogg; codecs=opus" : null}, ${null}, ${type === "audio" ? true : null},
      ${sql.json({ id })}, ${null}
    )`;
  return rows[0];
}

const count = async (sql: Sql, table: string) =>
  Number((await sql.unsafe(`SELECT count(*)::int AS n FROM public.${table}`))[0].n);

Deno.test({
  name: "migration 121 integration",
  ignore,
  sanitizeResources: false,
  sanitizeOps: false,
  async fn(t) {
    const sql = connect();
    try {
      // Shim with the image's superuser; the migration itself runs as postgres,
      // like the Supabase SQL editor.
      const admin = postgres(URL_!.replace("://postgres:", "://supabase_admin:"), { max: 1, onnotice: () => {} });
      try {
        await shimStorage(admin);
      } finally {
        await admin.end();
      }

      await t.step("migration runs twice without error", async () => {
        await migrate(sql);
        await migrate(sql);
        const [b] = await sql`SELECT public, file_size_limit FROM storage.buckets WHERE id = 'whatsapp-media'`;
        assertEquals(b.public, false);
        assertEquals(Number(b.file_size_limit), 16777216);
      });

      await t.step("phone normalization", async () => {
        const [r] = await sql`SELECT
          public.whatsapp_normalize_phone('+226 70 00 00 01') AS a,
          public.whatsapp_normalize_phone('0022670000001') AS b,
          public.whatsapp_normalize_phone('70000001') AS c,
          public.whatsapp_normalize_phone('123') AS d,
          public.whatsapp_normalize_phone(NULL) AS e`;
        assertEquals([r.a, r.b, r.c, r.d, r.e], [MEMBER, MEMBER, "70000001", null, null]);
      });

      await t.step("audio ingestion creates one message and one job; a duplicate creates nothing", async () => {
        await reset(sql);
        const first = await ingest(sql, "wamid.1");
        assertEquals(first.outcome, "accepted");
        assert(first.job_id);
        const again = await ingest(sql, "wamid.1");
        assertEquals(again.outcome, "duplicate");
        assertEquals(again.message_id, first.message_id);
        assertEquals(await count(sql, "whatsapp_messages"), 1);
        assertEquals(await count(sql, "whatsapp_media_jobs"), 1);
      });

      await t.step("concurrent duplicate deliveries store exactly one message and one job", async () => {
        await reset(sql);
        const results = await Promise.all(Array.from({ length: 6 }, () => ingest(sql, "wamid.race")));
        assertEquals(results.filter((r) => r.outcome === "accepted").length, 1);
        assertEquals(await count(sql, "whatsapp_messages"), 1);
        assertEquals(await count(sql, "whatsapp_media_jobs"), 1);
      });

      await t.step("a failed job insert rolls the message back (atomic ingestion)", async () => {
        await reset(sql);
        await sql.unsafe(`
          CREATE OR REPLACE FUNCTION public.test_fail_job() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN RAISE EXCEPTION 'simulated job insert failure'; END; $$;
          CREATE TRIGGER test_fail_job BEFORE INSERT ON public.whatsapp_media_jobs
          FOR EACH ROW EXECUTE FUNCTION public.test_fail_job();`);
        try {
          await assertRejects(() => ingest(sql, "wamid.rollback"));
          assertEquals(await count(sql, "whatsapp_messages"), 0);
          assertEquals(await count(sql, "whatsapp_media_jobs"), 0);
        } finally {
          await sql.unsafe(`DROP TRIGGER test_fail_job ON public.whatsapp_media_jobs; DROP FUNCTION public.test_fail_job();`);
        }
        // Meta's redelivery then succeeds.
        assertEquals((await ingest(sql, "wamid.rollback")).outcome, "accepted");
      });

      await t.step("unauthorized and inactive senders leave only minimal metadata", async () => {
        await reset(sql);
        assertEquals((await ingest(sql, "wamid.u1", { from: "22670009999" })).outcome, "rejected");
        assertEquals((await ingest(sql, "wamid.u1", { from: "22670009999" })).outcome, "rejected");
        await sql`INSERT INTO public.whatsapp_team_members (phone, display_name, active) VALUES ('22670000002', 'Ancien', false)`;
        assertEquals((await ingest(sql, "wamid.u2", { from: "22670000002", type: "text" })).outcome, "rejected");
        assertEquals((await ingest(sql, "wamid.u3", { from: "abc" })).outcome, "rejected");
        assertEquals(await count(sql, "whatsapp_messages"), 0);
        assertEquals(await count(sql, "whatsapp_media_jobs"), 0);
        const rows = await sql`SELECT wa_message_id, reason, sender_last4, wa_type FROM public.whatsapp_rejected_events ORDER BY wa_message_id`;
        assertEquals(rows.map((r) => [r.wa_message_id, r.reason, r.sender_last4, r.wa_type]), [
          ["wamid.u1", "unauthorized_sender", "9999", "audio"],
          ["wamid.u2", "inactive_sender", "0002", "text"],
          ["wamid.u3", "invalid_sender", null, "audio"],
        ]);
        const cols = await sql`SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'whatsapp_rejected_events'`;
        const names = cols.map((c) => c.column_name);
        assert(!names.some((n) => /body|payload|raw|phone$|media/.test(n)), names.join(","));
      });

      await t.step("concurrent workers never claim the same job (SKIP LOCKED)", async () => {
        await reset(sql);
        for (let i = 0; i < 3; i++) await ingest(sql, `wamid.c${i}`);
        const other = connect();
        try {
          let a: string[] = [];
          let b: string[] = [];
          await sql.begin(async (tx) => {
            a = (await tx`SELECT job_id FROM public.whatsapp_claim_media_jobs(2, 60)`).map((r) => r.job_id);
            // While A still holds its row locks, B claims.
            b = (await other`SELECT job_id FROM public.whatsapp_claim_media_jobs(2, 60)`).map((r) => r.job_id);
          });
          assertEquals(a.length, 2);
          assertEquals(b.length, 1);
          assertEquals(new Set([...a, ...b]).size, 3);
          const again = await sql`SELECT job_id FROM public.whatsapp_claim_media_jobs(5, 60)`;
          assertEquals(again.length, 0);
        } finally {
          await other.end();
        }
      });

      await t.step("an abandoned job is reclaimed and the old claim cannot overwrite it", async () => {
        await reset(sql);
        await ingest(sql, "wamid.ab");
        const [c1] = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`;
        await sql`UPDATE public.whatsapp_media_jobs SET lease_expires_at = now() - interval '1 second' WHERE id = ${c1.job_id}`;
        const [c2] = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`;
        assertEquals(c2.job_id, c1.job_id);
        assert(c2.claim_id !== c1.claim_id);
        assertEquals(c2.attempts, 2);
        const [stale] = await sql`SELECT public.whatsapp_complete_media_job(${c1.job_id}, ${c1.claim_id}, 'failed', NULL, NULL, NULL, NULL, 'x', 'old worker', NULL) AS r`;
        assertEquals(stale.r, "stale");
        const [ok] = await sql`SELECT public.whatsapp_complete_media_job(${c2.job_id}, ${c2.claim_id}, 'stored',
          ${"audio/" + c2.message_id + ".ogg"}, 'audio/ogg', 10, ${"a".repeat(64)}, NULL, NULL, NULL) AS r`;
        assertEquals(ok.r, "stored");
        const [late] = await sql`SELECT public.whatsapp_complete_media_job(${c1.job_id}, ${c1.claim_id}, 'retry', NULL, NULL, NULL, NULL, 'x', 'late', 5) AS r`;
        assertEquals(late.r, "stale");
        const [row] = await sql`SELECT state, storage_path FROM public.whatsapp_media_jobs WHERE id = ${c1.job_id}`;
        assertEquals(row.state, "stored");
      });

      await t.step("an abandoned job with no attempts left is failed, not claimed", async () => {
        await reset(sql);
        await ingest(sql, "wamid.max");
        await sql`UPDATE public.whatsapp_media_jobs SET state = 'processing', claim_id = gen_random_uuid(),
          lease_expires_at = now() - interval '1 minute', attempts = max_attempts`;
        const claimed = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(5, 60)`;
        assertEquals(claimed.length, 0);
        const [row] = await sql`SELECT state, last_error_code FROM public.whatsapp_media_jobs`;
        assertEquals([row.state, row.last_error_code], ["failed", "lease_expired"]);
      });

      await t.step("retries back off, end in failed, and can be retried by hand", async () => {
        await reset(sql);
        await ingest(sql, "wamid.retry");
        await sql`UPDATE public.whatsapp_media_jobs SET max_attempts = 2`;
        const [c1] = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`;
        const [r1] = await sql`SELECT public.whatsapp_complete_media_job(${c1.job_id}, ${c1.claim_id}, 'retry', NULL, NULL, NULL, NULL, 'graph_server_error', 'HTTP 503', 120) AS r`;
        assertEquals(r1.r, "pending");
        assertEquals((await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`).length, 0); // not due yet
        await sql`UPDATE public.whatsapp_media_jobs SET next_attempt_at = now()`;
        const [c2] = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`;
        const [r2] = await sql`SELECT public.whatsapp_complete_media_job(${c2.job_id}, ${c2.claim_id}, 'retry', NULL, NULL, NULL, NULL, 'graph_server_error', 'HTTP 503', 120) AS r`;
        assertEquals(r2.r, "failed");
        const [m] = await sql`SELECT public.whatsapp_retry_media_job(${c2.job_id}) AS ok`;
        assertEquals(m.ok, true);
        const [row] = await sql`SELECT state, attempts FROM public.whatsapp_media_jobs`;
        assertEquals([row.state, row.attempts], ["pending", 0]);
        const [again] = await sql`SELECT public.whatsapp_retry_media_job(${c2.job_id}) AS ok`;
        assertEquals(again.ok, false); // pending jobs are left alone
      });

      await t.step("authorization is re-read at claim time", async () => {
        await reset(sql);
        await ingest(sql, "wamid.auth");
        await sql`UPDATE public.whatsapp_team_members SET active = false`;
        const [c] = await sql`SELECT member_active FROM public.whatsapp_claim_media_jobs(1, 60)`;
        assertEquals(c.member_active, false);
      });

      await t.step("delivery statuses are idempotent and kept apart", async () => {
        await reset(sql);
        const call = () => sql`SELECT public.whatsapp_record_status('wamid.out', 'delivered', to_timestamp(1796580100), ${MEMBER}, NULL, NULL) AS r`;
        assertEquals((await call())[0].r, true);
        assertEquals((await call())[0].r, false);
        const [s] = await sql`SELECT recipient_last4 FROM public.whatsapp_status_events`;
        assertEquals(s.recipient_last4, "0001");
        assertEquals(await count(sql, "whatsapp_messages"), 0);
      });

      await t.step("purge deletes old rows and returns the audio paths to delete", async () => {
        await reset(sql);
        await ingest(sql, "wamid.old");
        const [c] = await sql`SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)`;
        await sql`SELECT public.whatsapp_complete_media_job(${c.job_id}, ${c.claim_id}, 'stored', 'audio/old.ogg', 'audio/ogg', 1, ${"b".repeat(64)}, NULL, NULL, NULL)`;
        await ingest(sql, "wamid.u", { from: "22670009999" });
        await sql`UPDATE public.whatsapp_messages SET received_at = now() - interval '100 days'`;
        await sql`UPDATE public.whatsapp_rejected_events SET received_at = now() - interval '100 days'`;
        await ingest(sql, "wamid.new", { type: "text" });
        const paths = await sql`SELECT storage_path FROM public.whatsapp_purge(now() - interval '90 days', now() - interval '30 days', NULL)`;
        assertEquals(paths.map((p) => p.storage_path), ["audio/old.ogg"]);
        assertEquals(await count(sql, "whatsapp_messages"), 1);
        assertEquals(await count(sql, "whatsapp_media_jobs"), 0);
        assertEquals(await count(sql, "whatsapp_rejected_events"), 0);
      });

      await t.step("anon and authenticated cannot read tables, call RPCs or list bucket objects", async () => {
        await reset(sql);
        await ingest(sql, "wamid.priv");
        await sql`INSERT INTO storage.objects (bucket_id, name) VALUES ('whatsapp-media', 'audio/x.ogg')`;
        const tables = ["whatsapp_team_members", "whatsapp_messages", "whatsapp_media_jobs", "whatsapp_rejected_events", "whatsapp_status_events"];
        const rpcs = [
          "SELECT public.whatsapp_normalize_phone('22670000001')",
          `SELECT * FROM public.whatsapp_ingest_message('x', '1', '1', '${MEMBER}', 'text', now(), 'hi', NULL, NULL, NULL, NULL, '{}'::jsonb, NULL)`,
          "SELECT public.whatsapp_record_status('x', 'sent', now(), NULL, NULL, NULL)",
          "SELECT * FROM public.whatsapp_claim_media_jobs(1, 60)",
          "SELECT public.whatsapp_complete_media_job(gen_random_uuid(), gen_random_uuid(), 'failed')",
          "SELECT public.whatsapp_retry_media_job(gen_random_uuid())",
          "SELECT * FROM public.whatsapp_purge(NULL, NULL, NULL)",
        ];
        for (const role of ["anon", "authenticated"]) {
          for (const table of tables) {
            await assertRejects(
              () => sql.begin(async (tx) => { await tx.unsafe(`SET LOCAL ROLE ${role}`); await tx.unsafe(`SELECT * FROM public.${table}`); }),
              Error,
              "permission denied",
            );
            await assertRejects(
              () => sql.begin(async (tx) => { await tx.unsafe(`SET LOCAL ROLE ${role}`); await tx.unsafe(`DELETE FROM public.${table}`); }),
              Error,
              "permission denied",
            );
          }
          for (const q of rpcs) {
            await assertRejects(
              () => sql.begin(async (tx) => { await tx.unsafe(`SET LOCAL ROLE ${role}`); await tx.unsafe(q); }),
              Error,
              "permission denied",
            );
          }
          const objs = await sql.begin(async (tx) => {
            await tx.unsafe(`SET LOCAL ROLE ${role}`);
            return await tx.unsafe(`SELECT name FROM storage.objects WHERE bucket_id = 'whatsapp-media'`);
          });
          assertEquals(objs.length, 0, `${role} must not see bucket objects`);
        }
        // service_role keeps full access.
        const n = await sql.begin(async (tx) => {
          await tx.unsafe("SET LOCAL ROLE service_role");
          return await tx.unsafe("SELECT count(*)::int AS n FROM public.whatsapp_messages");
        });
        assertEquals(n[0].n, 1);
      });
    } finally {
      await sql.end();
    }
  },
});
