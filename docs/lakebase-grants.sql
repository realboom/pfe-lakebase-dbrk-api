-- Postgres access for the Lakebase service principal. Run once per environment as the Lakebase
-- project owner (or a databricks_superuser), on the database the app uses (databricks_postgres):
--
--   databricks psql --project <env>-lkb-dbrk-api -p <profile> -- -d databricks_postgres -f docs/lakebase-grants.sql \
--     -v sp="'<sp-application-id>'"
--
-- Replace :sp with the SP's application (client) ID if you run this another way.

-- 1. The SP's OAuth Postgres role (its name is the application ID).
CREATE EXTENSION IF NOT EXISTS databricks_auth;
SELECT databricks_create_role(:sp, 'SERVICE_PRINCIPAL');

-- 2. Let it create schema `app`. The app creates the schema at first startup and owns it,
--    so later migrations can ALTER its tables.
--    Alternative (owner-group model): create schema app yourself, owned by an admin group, and
--    GRANT USAGE, CREATE ON SCHEMA app instead of CREATE ON DATABASE.
SELECT format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', current_database(), :sp) \gexec
