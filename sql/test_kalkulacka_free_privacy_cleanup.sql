-- Run on DopytAI-TEST first. No changes to demand/credit tables.
-- Requires pg_cron enabled in this database. Transaction rolls back on error.
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
   RAISE EXCEPTION 'Enable pg_cron first; no cleanup installed';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION public.kalkulacka_cleanup_free_privacy()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
 -- Keep the daily anti-abuse window and all referenced quota records.
 DELETE FROM public.kalkulacka_free_challenges c
 WHERE c.created_at < now() - interval '24 hours'
   AND c.expires_at < now()
   AND NOT EXISTS (SELECT 1 FROM public.kalkulacka_free_used u WHERE u.challenge_id=c.id);
 -- A used challenge must remain due to the FK. Its content and IP are not needed.
 UPDATE public.kalkulacka_free_challenges c
 SET quote_payload='{}'::jsonb, ip_hash=NULL
 WHERE c.created_at < now() - interval '24 hours'
   AND c.expires_at < now()
   AND EXISTS (SELECT 1 FROM public.kalkulacka_free_used u WHERE u.challenge_id=c.id)
   AND (c.quote_payload <> '{}'::jsonb OR c.ip_hash IS NOT NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.kalkulacka_cleanup_free_privacy() FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('dopytai-kalkulacka-free-privacy-hourly','15 * * * *','SELECT public.kalkulacka_cleanup_free_privacy();');
COMMIT;
-- Read-only verification:
SELECT jobname,schedule,active FROM cron.job WHERE jobname='dopytai-kalkulacka-free-privacy-hourly';
