import type { AppConfig } from '../src/config/app-config.js';

export function testConfig(
  overrides: Partial<AppConfig['identity']> & { secret?: Partial<AppConfig['secret']> } = {},
): AppConfig {
  const { secret, ...identity } = overrides;
  return {
    port: 8000,
    databricksHost: 'https://adb-1.1.azuredatabricks.net',
    lakebase: {
      host: 'ep-test.database.azuredatabricks.net',
      port: 5432,
      database: 'databricks_postgres',
      endpoint: 'projects/dev-lkb-dbrk-api/branches/production/endpoints/primary',
      poolMax: 5,
      ssl: true,
    },
    identity: { authType: 'azure-client-secret', clientId: 'lakebase-sp-id', tenantId: 'tenant-id', ...identity },
    secret: { scope: 'lakebase-apps', key: 'lakebase-sp-secret', cacheMinutes: 60, ...secret },
    migrations: { runOnStartup: true, seedSampleData: false, dir: 'db' },
  };
}

export type Call = { url: string; init: RequestInit };

/** A fake fetch that answers by URL and records every call. */
export function fakeFetch(routes: Record<string, (call: Call) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const call = { url, init };
    calls.push(call);
    const route = Object.keys(routes).find((prefix) => url.includes(prefix));
    if (!route) throw new Error(`Unexpected fetch ${url}`);
    return routes[route](call);
  }) as typeof fetch;
  return { fn, calls };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
