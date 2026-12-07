// whatsapp-webhook: Meta's callback URL for the WhatsApp agent test number.
// Deployed with JWT verification off (Meta cannot send a Supabase JWT); every
// POST is authenticated by Meta's X-Hub-Signature-256 instead.

import { readWebhookConfig, readWorkerConfig } from "../_shared/whatsapp/config.ts";
import { runBatch } from "../_shared/whatsapp/media.ts";
import { env, productionStore, waitUntil } from "../_shared/whatsapp/runtime.ts";
import { createLogger } from "../_shared/whatsapp/util.ts";
import { handleWebhook } from "../_shared/whatsapp/webhook.ts";

const log = createLogger("whatsapp-webhook");

Deno.serve((req) =>
  handleWebhook(req, {
    config: () => readWebhookConfig(env),
    store: productionStore(),
    log,
    // Start downloading the new audio right away. If this fails or the
    // instance stops, the scheduled worker picks the jobs up (lease + retry).
    onNewMediaJobs: (count) => {
      let workerConfig;
      try {
        workerConfig = readWorkerConfig(env);
      } catch {
        log("warn", "background_skipped", { reason: "worker_config_invalid" });
        return;
      }
      waitUntil(
        runBatch({ config: workerConfig, store: productionStore(), fetch, log }, count).catch((err) =>
          log("error", "background_batch_failed", { error: err instanceof Error ? err.name : "unknown" })
        ),
      );
    },
  })
);
