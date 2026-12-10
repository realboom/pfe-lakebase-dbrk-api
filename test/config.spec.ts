import { loadConfig, normalizeHost } from '../src/config/app-config.js';

const base = {
  DATABRICKS_HOST: 'adb-1.1.azuredatabricks.net',
  LAKEBASE_HOST: 'ep.database.azuredatabricks.net',
  LAKEBASE_ENDPOINT: 'projects/p/branches/production/endpoints/primary',
  LAKEBASE_SP_CLIENT_ID: 'sp',
  AZURE_TENANT_ID: 'tenant',
  LAKEBASE_SECRET_SCOPE: 'scope',
  LAKEBASE_SECRET_KEY: 'key',
};

describe('loadConfig', () => {
  it('applies defaults and normalizes the host', () => {
    const c = loadConfig(base);
    expect(c.databricksHost).toBe('https://adb-1.1.azuredatabricks.net');
    expect(c.lakebase.database).toBe('databricks_postgres');
    expect(c.identity.authType).toBe('azure-client-secret');
    expect(c.migrations).toEqual({ runOnStartup: true, seedSampleData: false, dir: 'db' });
  });

  it('requires a tenant for Entra client secrets', () => {
    expect(() => loadConfig({ ...base, AZURE_TENANT_ID: '' })).toThrow(/AZURE_TENANT_ID/);
    expect(() => loadConfig({ ...base, AZURE_TENANT_ID: '', LAKEBASE_AUTH_TYPE: 'oauth-m2m' })).not.toThrow();
    expect(() => loadConfig({ ...base, AZURE_TENANT_ID: 'not-used' })).toThrow(/AZURE_TENANT_ID/);
  });

  it('requires scope and key together', () => {
    expect(() => loadConfig({ ...base, LAKEBASE_SECRET_KEY: '' })).toThrow(/LAKEBASE_SECRET_SCOPE/);
  });

  it('reports missing settings by name', () => {
    expect(() => loadConfig({ ...base, LAKEBASE_ENDPOINT: undefined })).toThrow(
      'Missing required setting LAKEBASE_ENDPOINT',
    );
  });

  it('normalizeHost keeps https and drops trailing slashes', () => {
    expect(normalizeHost('https://x.net/')).toBe('https://x.net');
  });
});
