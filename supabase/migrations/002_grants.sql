-- =====================================================================
-- Grants for the API role.
-- Newer Supabase projects do not auto-grant privileges on tables created
-- in the SQL editor, so the server (service_role) gets "permission denied".
-- The Node API is the only thing that talks to these tables, so the public
-- roles (anon / authenticated) are explicitly locked out.
-- =====================================================================

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Apply to anything created later too
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Public API keys must never touch hotel data directly
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated;
