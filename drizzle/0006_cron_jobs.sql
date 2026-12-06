-- Scheduled jobs (spec §5): Vercel Hobby runs cron only once a day, so Supabase
-- pg_cron + pg_net call the app's protected endpoints. The base URL and secret are
-- deployment-specific, so this migration only installs the scheduling function;
-- `pnpm ops:schedule-cron` calls it with the configured values.
CREATE OR REPLACE FUNCTION app.schedule_cron_jobs(base_url text, secret text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
		OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
		RETURN 'pg_cron or pg_net is not enabled (Supabase dashboard → Database → Extensions).';
	END IF;
	PERFORM cron.unschedule(jobname) FROM cron.job
		WHERE jobname IN ('dream-dice-expire-orders', 'dream-dice-purge-personal-data');
	PERFORM cron.schedule(
		'dream-dice-expire-orders',
		'*/5 * * * *',
		format(
			'select net.http_post(url := %L, headers := %L::jsonb, body := ''{}''::jsonb)',
			base_url || '/api/cron/expire-orders',
			json_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json')::text
		)
	);
	PERFORM cron.schedule(
		'dream-dice-purge-personal-data',
		'30 6 * * *',
		format(
			'select net.http_post(url := %L, headers := %L::jsonb, body := ''{}''::jsonb)',
			base_url || '/api/cron/purge-personal-data',
			json_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json')::text
		)
	);
	RETURN 'scheduled';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.schedule_cron_jobs(text, text) FROM PUBLIC;
