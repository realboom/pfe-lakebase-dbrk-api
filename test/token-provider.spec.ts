import { FETCH, SecretProvider } from '../src/lakebase/secret-provider.js';
import { AZURE_DATABRICKS_SCOPE, LakebaseTokenProvider } from '../src/lakebase/token-provider.js';
import { fakeFetch, json, testConfig } from './helpers.js';

const secretValue = (s: string) => json({ key: 'k', value: Buffer.from(s).toString('base64') });

function build(config = testConfig(), routes: Parameters<typeof fakeFetch>[0] = {}) {
  const f = fakeFetch({
    '/oidc/v1/token': () => json({ access_token: 'app-token', expires_in: 3600 }),
    '/api/2.0/secrets/get': () => secretValue('sp-secret'),
    'login.microsoftonline.com': () => json({ access_token: 'entra-token', expires_in: 3600 }),
    '/api/2.0/postgres/credentials': () =>
      json({ token: 'pg-token', expire_time: new Date(Date.now() + 3600_000).toISOString() }),
    ...routes,
  });
  const secrets = new SecretProvider(config, f.fn);
  return { tokens: new LakebaseTokenProvider(config, secrets, f.fn), secrets, calls: f.calls };
}

beforeEach(() => {
  process.env.DATABRICKS_CLIENT_ID = 'app-sp';
  process.env.DATABRICKS_CLIENT_SECRET = 'app-sp-secret';
  delete process.env.LAKEBASE_SP_SECRET;
});

describe('SecretProvider', () => {
  it('reads the secret from the scope as the app SP and decodes it', async () => {
    const { secrets, calls } = build();
    expect(await secrets.get()).toBe('sp-secret');
    expect(calls[0].url).toContain('/oidc/v1/token');
    expect(calls[1].url).toBe(
      'https://adb-1.1.azuredatabricks.net/api/2.0/secrets/get?scope=lakebase-apps&key=lakebase-sp-secret',
    );
    expect((calls[1].init.headers as Record<string, string>).Authorization).toBe('Bearer app-token');
  });

  it('falls back to LAKEBASE_SP_SECRET when no scope is configured', async () => {
    process.env.LAKEBASE_SP_SECRET = 'from-env';
    const { secrets, calls } = build(testConfig({ secret: { scope: undefined, key: undefined } }));
    expect(await secrets.get()).toBe('from-env');
    expect(calls).toHaveLength(0);
  });
});

describe('LakebaseTokenProvider', () => {
  it('exchanges the Entra secret for a workspace token, then a database token', async () => {
    const { tokens, calls } = build();
    expect(await tokens.getPassword()).toBe('pg-token');

    const entra = calls.find((c) => c.url.includes('login.microsoftonline.com'))!;
    expect(entra.url).toBe('https://login.microsoftonline.com/tenant-id/oauth2/v2.0/token');
    const form = new URLSearchParams(String(entra.init.body));
    expect(form.get('client_id')).toBe('lakebase-sp-id');
    expect(form.get('client_secret')).toBe('sp-secret');
    expect(form.get('scope')).toBe(AZURE_DATABRICKS_SCOPE);

    const cred = calls.find((c) => c.url.includes('/postgres/credentials'))!;
    expect(JSON.parse(String(cred.init.body))).toEqual({
      endpoint: 'projects/dev-lkb-dbrk-api/branches/production/endpoints/primary',
    });
    expect((cred.init.headers as Record<string, string>).Authorization).toBe('Bearer entra-token');
  });

  it('uses Databricks OAuth M2M for the Lakebase SP when configured', async () => {
    const { tokens, calls } = build(testConfig({ authType: 'oauth-m2m' }));
    await tokens.getPassword();
    const m2m = calls.filter((c) => c.url.includes('/oidc/v1/token'));
    expect(m2m).toHaveLength(2); // app SP (secret read) + Lakebase SP
    const auth = (m2m[1].init.headers as Record<string, string>).Authorization;
    expect(Buffer.from(auth.replace('Basic ', ''), 'base64').toString()).toBe('lakebase-sp-id:sp-secret');
    expect(calls.some((c) => c.url.includes('login.microsoftonline.com'))).toBe(false);
  });

  it('caches the database token until shortly before it expires', async () => {
    const { tokens, calls } = build();
    await Promise.all([tokens.getPassword(), tokens.getPassword()]);
    await tokens.getPassword();
    expect(calls.filter((c) => c.url.includes('/postgres/credentials'))).toHaveLength(1);
  });

  it('re-reads a rejected (rotated) secret once and retries', async () => {
    let secretReads = 0;
    let entraCalls = 0;
    const { tokens } = build(testConfig(), {
      '/api/2.0/secrets/get': () => secretValue(++secretReads === 1 ? 'old-secret' : 'new-secret'),
      'login.microsoftonline.com': (call) => {
        entraCalls++;
        return new URLSearchParams(String(call.init.body)).get('client_secret') === 'new-secret'
          ? json({ access_token: 'entra-token', expires_in: 3600 })
          : json({ error: 'invalid_client' }, 401);
      },
    });
    expect(await tokens.getPassword()).toBe('pg-token');
    expect(secretReads).toBe(2);
    expect(entraCalls).toBe(2);
  });

  it('does not retry a 403 from postgres/credentials', async () => {
    const { tokens } = build(testConfig(), {
      '/api/2.0/postgres/credentials': () => json({ message: 'no access' }, 403),
    });
    await expect(tokens.getPassword()).rejects.toThrow(/postgres\/credentials failed with 403/);
  });

  it('is wired by Nest with the FETCH token', () => {
    expect(typeof FETCH).toBe('symbol');
  });
});
