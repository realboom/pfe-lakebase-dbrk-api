import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { CachedValue, fetchWithRetry, HttpError, type FetchFn } from './http.js';
import { FETCH, oauthM2mToken, parseAccessToken, SecretProvider } from './secret-provider.js';

/** Entra ID application ID of Azure Databricks; `<id>/.default` is the token scope for the workspace. */
export const AZURE_DATABRICKS_SCOPE = '2ff814a6-3304-4ab8-85cb-cd0e6f879c1d/.default';

/**
 * Produces the Postgres password for the Lakebase service principal. Same two-step exchange as
 * LakebaseTokenProvider in the .NET API:
 *
 *   1. client id + secret -> workspace access token
 *        azure-client-secret: Entra ID client credentials (login.microsoftonline.com)
 *        oauth-m2m:           Databricks OAuth M2M (<workspace>/oidc/v1/token)
 *   2. workspace token -> Lakebase database token (POST /api/2.0/postgres/credentials)
 *
 * The database token is valid for 1 hour. It is cached and replaced 10 minutes before it expires,
 * and every new pooled connection asks for it, so connections always open with a valid token.
 */
@Injectable()
export class LakebaseTokenProvider {
  private readonly logger = new Logger(LakebaseTokenProvider.name);
  private readonly workspaceToken: CachedValue<string>;
  private readonly databaseToken: CachedValue<string>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly secrets: SecretProvider,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
  ) {
    this.workspaceToken = new CachedValue(() => this.loadWorkspaceToken(), 5 * 60_000);
    this.databaseToken = new CachedValue(() => this.loadDatabaseToken(), 10 * 60_000);
  }

  /** The Postgres password. Pass this function to the connection pool. */
  getPassword = (): Promise<string> => this.databaseToken.get();

  private async loadDatabaseToken(): Promise<{ value: string; expiresAt: number }> {
    const response = await fetchWithRetry(
      'postgres/credentials',
      `${this.config.databricksHost}/api/2.0/postgres/credentials`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await this.workspaceToken.get()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ endpoint: this.config.lakebase.endpoint }),
      },
      { fetchFn: this.fetchFn },
    );
    const body = (await response.json()) as { token?: string; expire_time?: string };
    if (!body.token) throw new Error('postgres/credentials response did not contain a token');
    const expiresAt = body.expire_time ? Date.parse(body.expire_time) : Date.now() + 60 * 60_000;
    this.logger.log(`Issued a Lakebase database token for ${this.config.lakebase.endpoint}`);
    return { value: body.token, expiresAt };
  }

  private async loadWorkspaceToken(): Promise<{ value: string; expiresAt: number }> {
    try {
      return await this.requestWorkspaceToken(await this.secrets.get());
    } catch (err) {
      // A rejected secret may have been rotated in Key Vault: read it again once and retry.
      if (err instanceof HttpError && (err.status === 400 || err.status === 401)) {
        this.logger.warn(`${err.operation} rejected the client secret; reading it again and retrying once`);
        this.secrets.invalidate();
        return this.requestWorkspaceToken(await this.secrets.get());
      }
      throw err;
    }
  }

  private async requestWorkspaceToken(clientSecret: string): Promise<{ value: string; expiresAt: number }> {
    const { authType, clientId, tenantId } = this.config.identity;
    if (authType === 'oauth-m2m') {
      return oauthM2mToken(this.config.databricksHost, clientId, clientSecret, this.fetchFn);
    }
    const response = await fetchWithRetry(
      'entra/token',
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
          scope: AZURE_DATABRICKS_SCOPE,
        }),
      },
      { fetchFn: this.fetchFn },
    );
    return parseAccessToken(await response.json());
  }
}
