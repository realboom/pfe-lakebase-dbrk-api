/**
 * All runtime settings, read once from environment variables.
 *
 * On Databricks Apps the values come from the `config.env` block of the app in databricks.yml.
 * Nothing here is a secret: the service principal's client secret is read at runtime by
 * SecretProvider (src/lakebase/secret-provider.ts).
 */
export type LakebaseAuthType = 'azure-client-secret' | 'oauth-m2m';

export interface AppConfig {
  port: number;
  /** Workspace URL, always with https:// and no trailing slash. */
  databricksHost: string;
  lakebase: {
    host: string;
    port: number;
    database: string;
    /** projects/<project>/branches/<branch>/endpoints/<endpoint> */
    endpoint: string;
    poolMax: number;
    /** TLS to Lakebase. Always on in Databricks; LAKEBASE_SSL=disable is for a local Postgres only. */
    ssl: boolean;
  };
  /** The dedicated service principal that connects to Lakebase (not the app's own SP). */
  identity: {
    authType: LakebaseAuthType;
    clientId: string;
    tenantId?: string;
  };
  secret: {
    scope?: string;
    key?: string;
    /** How long a secret read from the scope is reused before it is read again. */
    cacheMinutes: number;
  };
  migrations: {
    runOnStartup: boolean;
    seedSampleData: boolean;
    dir: string;
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

/** The Postgres schema the app owns. Entities and migrations both use it. */
export const APP_SCHEMA = 'app';

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required setting ${name}`);
  return value;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function int(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer`);
  return n;
}

export function normalizeHost(host: string): string {
  const withScheme = /^https?:\/\//i.test(host) ? host : `https://${host}`;
  return withScheme.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const authType = (env.LAKEBASE_AUTH_TYPE?.trim() || 'azure-client-secret') as LakebaseAuthType;
  if (authType !== 'azure-client-secret' && authType !== 'oauth-m2m') {
    throw new Error('LAKEBASE_AUTH_TYPE must be azure-client-secret or oauth-m2m');
  }
  // Databricks Apps reject empty env values, so databricks.yml passes `not-used` when there is no tenant.
  const rawTenant = env.AZURE_TENANT_ID?.trim();
  const tenantId = rawTenant && rawTenant !== 'not-used' ? rawTenant : undefined;
  if (authType === 'azure-client-secret' && !tenantId) {
    throw new Error('AZURE_TENANT_ID is required when LAKEBASE_AUTH_TYPE=azure-client-secret');
  }
  const scope = env.LAKEBASE_SECRET_SCOPE?.trim() || undefined;
  const key = env.LAKEBASE_SECRET_KEY?.trim() || undefined;
  if (Boolean(scope) !== Boolean(key)) {
    throw new Error('Set both LAKEBASE_SECRET_SCOPE and LAKEBASE_SECRET_KEY, or neither');
  }

  return {
    port: int(env.DATABRICKS_APP_PORT ?? env.PORT, 8000, 'DATABRICKS_APP_PORT'),
    databricksHost: normalizeHost(required(env, 'DATABRICKS_HOST')),
    lakebase: {
      host: required(env, 'LAKEBASE_HOST'),
      port: int(env.LAKEBASE_PORT, 5432, 'LAKEBASE_PORT'),
      database: env.LAKEBASE_DATABASE?.trim() || 'databricks_postgres',
      endpoint: required(env, 'LAKEBASE_ENDPOINT'),
      poolMax: int(env.LAKEBASE_POOL_MAX, 10, 'LAKEBASE_POOL_MAX'),
      ssl: env.LAKEBASE_SSL?.trim().toLowerCase() !== 'disable',
    },
    identity: {
      authType,
      clientId: required(env, 'LAKEBASE_SP_CLIENT_ID'),
      tenantId,
    },
    secret: {
      scope,
      key,
      cacheMinutes: int(env.LAKEBASE_SECRET_CACHE_MINUTES, 60, 'LAKEBASE_SECRET_CACHE_MINUTES'),
    },
    migrations: {
      runOnStartup: bool(env.MIGRATIONS_RUN_ON_STARTUP, true),
      seedSampleData: bool(env.SEED_SAMPLE_DATA, false),
      dir: env.MIGRATIONS_DIR?.trim() || 'db',
    },
  };
}
