-- WhatsApp agent: enable the scheduled media worker (every five minutes).
--
-- SEPARATE STEP, NOT PART OF MIGRATION 121. Run only after Salif approves
-- activation, after 121 has run and both Edge Functions are deployed.
--
-- Before running, store two Vault secrets (Dashboard > Project Settings >
-- Vault, or SQL below with the real values, never committed):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/whatsapp-media-worker', 'whatsapp_worker_url');
--   select vault.create_secret('<same value as WHATSAPP_WORKER_SECRET>', 'whatsapp_worker_secret');
--
-- Safe to run twice: cron.schedule replaces a job with the same name.
-- Disable with cron_disable.sql.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'whatsapp_worker_url')
     OR NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'whatsapp_worker_secret') THEN
    RAISE EXCEPTION 'Create the Vault secrets whatsapp_worker_url and whatsapp_worker_secret first';
  END IF;
END $$;

SELECT cron.schedule(
  'whatsapp-media-worker',
  '*/5 * * * *',
  $job$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'whatsapp_worker_url'),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-worker-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'whatsapp_worker_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);
