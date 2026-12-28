DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rigour_app') THEN
    BEGIN
      CREATE ROLE rigour_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      -- Another database in this cluster can provision the role concurrently.
      NULL;
    END;
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'rigour_app' AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'rigour_app must not have SUPERUSER or BYPASSRLS';
  END IF;
  IF current_user <> 'rigour_app' AND NOT pg_has_role(current_user, 'rigour_app', 'SET') THEN
    GRANT rigour_app TO CURRENT_USER WITH SET TRUE;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO rigour_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rigour_app;
--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.workspaces, public.workspace_members, public.users FROM rigour_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rigour_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rigour_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO rigour_app;
--> statement-breakpoint
DO $$
DECLARE
  tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'accounts', 'deployments', 'use_cases', 'contacts', 'asks', 'pattern_runs',
    'activities', 'slack_deliveries', 'calendar_events', 'context_sources',
    'integration_connections', 'context_chunks', 'call_closeouts', 'closeout_items',
    'ai_settings', 'slack_channels', 'slack_captures', 'api_tokens'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON public.%I
        USING (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)
        WITH CHECK (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)',
      tenant_table
    );
  END LOOP;
END $$;
