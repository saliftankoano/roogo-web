// HTTP handler of whatsapp-media-worker. Authenticated by its own secret
// (header x-worker-secret), independent of Meta and of Supabase JWTs. Called
// by pg_cron every five minutes (once that step is approved) and usable by
// hand to drain the queue.

import { ConfigError, type WorkerConfig } from "./config.ts";
import { type Fetcher, runBatch } from "./media.ts";
import type { Store } from "./store.ts";
import { type Logger, timingSafeEqual } from "./util.ts";

export interface WorkerDeps {
  config: () => WorkerConfig;
  store: () => Store;
  fetch: Fetcher;
  log: Logger;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export async function handleWorker(req: Request, deps: WorkerDeps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  let config: WorkerConfig;
  try {
    config = deps.config();
  } catch (err) {
    deps.log("error", "config_invalid", { missing: err instanceof ConfigError ? err.missing.join(",") : "unknown" });
    return json(500, { error: "misconfigured" });
  }
  const given = req.headers.get("x-worker-secret") ?? "";
  if (!timingSafeEqual(given, config.workerSecret)) {
    deps.log("warn", "worker_auth_refused");
    return json(401, { error: "unauthorized" });
  }
  try {
    const summary = await runBatch({ config, store: deps.store(), fetch: deps.fetch, log: deps.log });
    return json(200, summary);
  } catch (err) {
    deps.log("error", "worker_batch_failed", { error: err instanceof Error ? err.name : "unknown" });
    return json(500, { error: "batch_failed" });
  }
}
