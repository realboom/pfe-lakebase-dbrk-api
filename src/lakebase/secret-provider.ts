import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { CachedValue, fetchWithRetry, type FetchFn } from './http.js';

export const FETCH = Symbol('FETCH');

/**
 * Reads the Lakebase service principal's client secret.
 *
 * Default (decision 3 in docs/DECISIONS.md): read it at runtime from an AKV-backed Databricks
 * secret scope through the Secrets API, authenticated as the APP'S OWN service principal
 * (DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET, injected by Databricks Apps). That SP only
 * needs READ on the scope, which the app's `secret` resource grants.
 *
 * Fallback: if LAKEBASE_SECRET_SCOPE is not set, use LAKEBASE_SP_SECRET, which databricks.yml can
 * fill from the same scope with `valueFrom` (resolved by the platform when the app starts).
 *
 * To use another secret store (for example a vault the app calls directly), replace this class;
 * nothing else reads the secret.
 */
@Injectable()
export class SecretProvider {
  private readonly logger = new Logger(SecretProvider.name);
  private readonly appToken: CachedValue<string>;
  private readonly secret: CachedValue<string>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
  ) {
    this.appToken = new CachedValue(() => this.loadAppToken(), 5 * 60_000);
    this.secret = new CachedValue(() => this.loadSecret(), 0);
  }

  get(): Promise<string> {
    return this.secret.get();
  }

  /** Forget the cached secret, e.g. after the identity provider rejects it (rotated in Key Vault). */
  invalidate(): void {
    this.secret.invalidate();
  }

  private async loadSecret(): Promise<{ value: string; expiresAt: number }> {
    const { scope, key, cacheMinutes } = this.config.secret;
    const expiresAt = Date.now() + cacheMinutes * 60_000;

    if (!scope || !key) {
      const value = process.env.LAKEBASE_SP_SECRET;
      if (!value) {
        throw new Error('No secret source: set LAKEBASE_SECRET_SCOPE/LAKEBASE_SECRET_KEY, or LAKEBASE_SP_SECRET');
      }
      return { value, expiresAt: Number.MAX_SAFE_INTEGER };
    }

    const url = `${this.config.databricksHost}/api/2.0/secrets/get?${new URLSearchParams({ scope, key })}`;
    const response = await fetchWithRetry(
      'secrets/get',
      url,
      { headers: { Authorization: `Bearer ${await this.appToken.get()}` } },
      { fetchFn: this.fetchFn },
    );
    const body = (await response.json()) as { value?: string };
    if (!body.value) throw new Error(`Secret ${scope}/${key} has no value`);
    this.logger.log(`Read the Lakebase SP secret from scope ${scope}`);
    return { value: Buffer.from(body.value, 'base64').toString('utf8'), expiresAt };
  }

  /** OAuth M2M token for the app's own service principal (credentials injected by Databricks Apps). */
  private async loadAppToken(): Promise<{ value: string; expiresAt: number }> {
    const clientId = process.env.DATABRICKS_CLIENT_ID;
    const clientSecret = process.env.DATABRICKS_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new Error(
        'DATABRICKS_CLIENT_ID/DATABRICKS_CLIENT_SECRET are not set. They are injected by Databricks Apps; ' +
          'for local runs, set LAKEBASE_SP_SECRET instead of a secret scope.',
      );
    }
    return oauthM2mToken(this.config.databricksHost, clientId, clientSecret, this.fetchFn);
  }
}

/** Databricks OAuth M2M (client credentials) against the workspace's /oidc/v1/token. */
export async function oauthM2mToken(
  host: string,
  clientId: string,
  clientSecret: string,
  fetchFn: FetchFn,
): Promise<{ value: string; expiresAt: number }> {
  const response = await fetchWithRetry(
    'oidc/v1/token',
    `${host}/oidc/v1/token`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'all-apis' }),
    },
    { fetchFn },
  );
  return parseAccessToken(await response.json());
}

export function parseAccessToken(body: unknown): { value: string; expiresAt: number } {
  const { access_token, expires_in } = body as { access_token?: string; expires_in?: number | string };
  if (!access_token) throw new Error('Token response did not contain an access_token');
  return { value: access_token, expiresAt: Date.now() + Number(expires_in ?? 3600) * 1000 };
}
