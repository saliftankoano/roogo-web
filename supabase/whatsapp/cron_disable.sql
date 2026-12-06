-- WhatsApp agent: stop the scheduled media worker. Jobs stay in
-- whatsapp_media_jobs; the webhook still starts downloads right away, and
-- nothing retries until the schedule is enabled again or the worker is
-- called by hand.
SELECT cron.unschedule('whatsapp-media-worker')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'whatsapp-media-worker');
