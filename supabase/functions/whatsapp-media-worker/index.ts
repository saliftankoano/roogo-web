// whatsapp-media-worker: downloads pending WhatsApp audio into the private
// bucket. Authenticated by WHATSAPP_WORKER_SECRET (header x-worker-secret),
// not by a Supabase JWT. Triggered by the webhook (waitUntil), by pg_cron
// every five minutes once approved, or by hand.

import { readWorkerConfig } from "../_shared/whatsapp/config.ts";
import { env, productionStore } from "../_shared/whatsapp/runtime.ts";
import { createLogger } from "../_shared/whatsapp/util.ts";
import { handleWorker } from "../_shared/whatsapp/worker.ts";

const log = createLogger("whatsapp-media-worker");

Deno.serve((req) =>
  handleWorker(req, {
    config: () => readWorkerConfig(env),
    store: productionStore,
    fetch,
    log,
  })
);
