-- The app schema is reached only through the server's own Postgres connection.
-- Supabase's REST API roles must never see it. The roles exist only on Supabase,
-- so this is a no-op on a plain Postgres (CI).
-- Convention for later stages: every table in "app" also gets
-- ALTER TABLE ... ENABLE ROW LEVEL SECURITY (no policies), as a second barrier.
DO $$
DECLARE
	api_role text;
BEGIN
	FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
		IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
			EXECUTE format('REVOKE ALL ON SCHEMA app FROM %I', api_role);
			EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM %I', api_role);
			EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON SEQUENCES FROM %I', api_role);
			EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON FUNCTIONS FROM %I', api_role);
		END IF;
	END LOOP;
END $$;
