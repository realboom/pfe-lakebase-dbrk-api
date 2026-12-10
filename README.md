# pfe-lakebase-dbrk-api

Reference **NestJS** API hosted on **Databricks Apps** with **Lakebase (Postgres)** as the backend.
It is the Databricks Apps counterpart of an existing .NET Lakebase API: same tables, same sample
endpoints, same migration design, and the same identity model (a dedicated service principal
connects to Lakebase).

**Why it's built this way:** see [docs/DECISIONS.md](docs/DECISIONS.md). It lists the options we
evaluated for hosting and language, the Lakebase identity, secret storage, the ORM, migrations and
caller authentication, plus what still needs testing in the target workspace.

## How it works

```
caller (Databricks OAuth token) ──► Databricks App (NestJS)
                                      │
   app's own SP ── Secrets API ──► AKV-backed scope ──► Lakebase SP client secret
                                      │
   Lakebase SP: secret ──► Entra token ──► POST /api/2.0/postgres/credentials ──► Postgres token (1 h)
                                      │
                          TypeORM pool ──► Lakebase (user = SP application id, password = token)
```

| Piece | File |
| --- | --- |
| Settings (all from environment variables; no secrets) | `src/config/app-config.ts` |
| Read the Lakebase SP's secret from the AKV-backed scope (as the app's own SP) | `src/lakebase/secret-provider.ts` |
| Secret → workspace token → Lakebase database token, cached and refreshed | `src/lakebase/token-provider.ts` |
| TypeORM connection pool (new connections always get a current token) | `src/lakebase/lakebase.module.ts` |
| SQL migration runner (advisory lock + `app.schema_versions` journal) | `src/migrations/migration-runner.ts` |
| Entities (ORM mappings of the tables) | `src/items/*.entity.ts`, `src/logs/app-log.entity.ts` |
| Endpoints | `src/items/items.controller.ts`, `src/logs/logs.controller.ts`, `src/health/health.controller.ts` |
| App + secret resource + per-environment settings | `databricks.yml` |

## Endpoints

Every request needs a Databricks OAuth token (Databricks Apps authentication). People sign in to
Databricks; systems use their own service principal's M2M token and need `CAN_USE` on the app.
The caller's identity is recorded in `app.app_logs.requested_by`.

| Route | Purpose |
| --- | --- |
| `GET /version` | App version (no database call) |
| `GET /test-lakebase` | Connects as the Lakebase SP and reads one row |
| `GET /items/{itemId}`, `GET /items/{itemId}/scores` | Sample reads |
| `POST /items`, `POST /items/{itemId}/scores` | Sample writes (409 on a duplicate item) |
| `GET /logs?correlationId=&limit=`, `POST /log` | App logs in `app.app_logs` |

OpenAPI / Swagger UI: `/docs` (`/` redirects there). Send `X-Correlation-Id` to group log entries.

## Data access (ORM)

Tables map to classes with TypeORM decorators. For example, `ItemScore` maps `app.item_scores`
and declares its relation to `Item` once:

```ts
@Entity({ schema: 'app', name: 'item_scores' })
export class ItemScore {
  @PrimaryGeneratedColumn('identity', { name: 'score_id', type: 'bigint', generatedIdentity: 'ALWAYS' })
  scoreId: string;
  @Column({ name: 'item_id', type: 'varchar', length: 30 }) itemId: string;
  @Column({ type: 'numeric', precision: 8, scale: 3, transformer: numeric }) score: number;
  @ManyToOne('Item', (item: Item) => item.scores) @JoinColumn({ name: 'item_id' }) item?: Item;
  // ...
}
```

Services inject repositories (`@InjectRepository(Item)`) and query with them
(`findOneBy`, `find`, `insert`). To add a table:

1. Add the next migration, e.g. `db/migrations/003_create_widgets.sql`.
2. Add an entity class `src/widgets/widget.entity.ts` and register it in `ENTITIES`
   (`src/lakebase/lakebase.module.ts`) and `TypeOrmModule.forFeature` (`src/app.module.ts`).
3. Add a service and controller.

Rules:

- **TypeORM never changes the schema** (`synchronize: false`). Tables come only from migrations.
- **Use `insert()` to create rows.** `save()` is an upsert: on an existing primary key it silently
  updates the row instead of failing.
- `BIGINT` columns come back as strings and `NUMERIC` as strings unless you add a transformer
  (see `item-score.entity.ts`). `DATE` comes back as `YYYY-MM-DD`.

## Database migrations

Same design as the .NET API (DbUp):

- `db/migrations/NNN_snake_case.sql`, numbered contiguously from `001` (checked at startup and in the tests).
  **Never edit an applied migration** – add the next number.
- Each script runs once, in its own transaction, and is recorded in `app.schema_versions`. A failing
  script rolls back and stops startup with the script name in the log.
- A Postgres advisory lock serializes migrations, so several app instances never apply the same script twice.
- `MIGRATIONS_RUN_ON_STARTUP` (default `true`). Set it to `false` and run `npm run migrate` as a separate step instead.
- **Sample data** is in `db/seed/` and runs only when `SEED_SAMPLE_DATA=true` (dev only).

If schema `app` doesn't exist, the app creates it (it needs `CREATE` on the database, granted by
[docs/lakebase-grants.sql](docs/lakebase-grants.sql)). To have it owned by an admin group instead, create it
first and grant the SP `USAGE, CREATE` on it; the app then skips creating it.

## Set up an environment

Do these once per environment. Use a CLI profile for the workspace (`-p <profile>`); no hosts are
committed in this repo.

1. **Service principal for Lakebase.** Either an Azure (Entra) SP with a client secret
   (`LAKEBASE_AUTH_TYPE=azure-client-secret`, set `azure_tenant_id`), or a Databricks-managed SP
   with an OAuth secret (`oauth-m2m`). Add it to the workspace.
2. **Secret scope.** Put the SP's secret in a scope the app can read. For production, an AKV-backed
   scope (secret lives in Azure Key Vault). For a quick test, a Databricks-backed scope works too:
   ```bash
   databricks secrets create-scope lakebase-apps -p <profile>
   databricks secrets put-secret lakebase-apps lakebase-dbrk-api-sp-secret -p <profile>
   ```
3. **Lakebase project.** Create `<env>-lkb-dbrk-api` ([docs/lakebase-project.yml](docs/lakebase-project.yml),
   or `databricks postgres create-project`), give the SP `CAN_USE`, then run
   [docs/lakebase-grants.sql](docs/lakebase-grants.sql) to create its Postgres role and grants.
4. **Settings.** Get the endpoint host:
   ```bash
   databricks postgres get-endpoint projects/<env>-lkb-dbrk-api/branches/production/endpoints/primary -p <profile>
   ```
   Copy [docs/variable-overrides.example.json](docs/variable-overrides.example.json) to
   `.databricks/bundle/<target>/variable-overrides.json` (git-ignored) and fill it in.
5. **Deploy:**
   ```bash
   npm ci && npm run package      # build + stage .build/app (runtime files only)
   # if npm install fails on the app with ETIMEDOUT npm-proxy.cloud.databricks.com:
   # NPM_REGISTRY=https://registry.npmjs.org/ npm run package
   databricks bundle deploy -t dev -p <profile>
   databricks bundle run pfe_lakebase_dbrk_api -t dev -p <profile>
   ```
6. **Smoke test:** `scripts/smoke.sh <profile> pfe-lakebase-dbrk-api-dev`.

## Deployment notes (learned on the first deploys)

| Symptom | Cause | Fix (already in this repo) |
| --- | --- | --- |
| Deploy uploads thousands of files; "App process did not start within 10 minutes" | An unanchored sync pattern (`dist/**`) also matches every `dist/` folder inside `node_modules` | The bundle deploys only `.build/app`, included with an anchored `/.build/app/**` |
| `Must specify environment variable source using either value or valueFrom` | Databricks Apps reject empty env values | `azure_tenant_id` defaults to `not-used` (treated as unset) |
| `npm install` runs ~8 min, then `Exit handler never called` or `ETIMEDOUT ... npm-proxy.cloud.databricks.com` | Databricks Apps install npm packages through a Databricks npm proxy; in some workspaces it isn't reachable | Package with `NPM_REGISTRY=https://registry.npmjs.org/ npm run package` (writes `.build/app/.npmrc`). Only where the default proxy fails |
| `npm error ENOTEMPTY ... rename node_modules/...` | A failed deploy left a partial `node_modules` on the app compute | `databricks apps stop <app>`, then deploy again |

`package-lock.json` must record `https://registry.npmjs.org/` URLs (npm replaces that host with each
environment's configured registry). If your npm is configured with another registry, `npm install`
rewrites the URLs; restore them before committing:
`sed -i '' 's#https://npm-proxy.cloud.databricks.com/#https://registry.npmjs.org/#g' package-lock.json`.

## Develop and test

```bash
npm ci
npm test                    # unit tests (config, token exchange, secret read, migration naming, controller)
./scripts/e2e-local.sh      # end-to-end: throwaway local Postgres 16+, real migrations + ORM + HTTP
npm run build && npm start  # run locally against a real Lakebase endpoint, settings from .env (see .env.example)
```

Locally there is no app service principal to read the secret scope, so `.env` sets `LAKEBASE_SP_SECRET`
directly. Never commit `.env`.

## Settings

| Variable | Purpose |
| --- | --- |
| `DATABRICKS_HOST` | Workspace URL (injected by Databricks Apps) |
| `LAKEBASE_HOST`, `LAKEBASE_PORT`, `LAKEBASE_DATABASE` | Lakebase endpoint host, port (5432), database (`databricks_postgres`) |
| `LAKEBASE_ENDPOINT` | `projects/<project>/branches/<branch>/endpoints/<endpoint>` |
| `LAKEBASE_SP_CLIENT_ID` | Lakebase SP application (client) ID; also its Postgres role name |
| `LAKEBASE_AUTH_TYPE` | `azure-client-secret` (Entra secret, default) or `oauth-m2m` (Databricks OAuth secret) |
| `AZURE_TENANT_ID` | Entra tenant (required for `azure-client-secret`) |
| `LAKEBASE_SECRET_SCOPE`, `LAKEBASE_SECRET_KEY` | Where the SP's secret is (read at runtime by the app's own SP) |
| `LAKEBASE_SP_SECRET` | Fallback / local only: the secret itself (via `valueFrom` in `databricks.yml`) |
| `LAKEBASE_SECRET_CACHE_MINUTES` | How long the secret is reused before it's read again (60) |
| `LAKEBASE_POOL_MAX` | Connection pool size per app instance (10) |
| `MIGRATIONS_RUN_ON_STARTUP`, `SEED_SAMPLE_DATA` | Migration behavior (see above) |
| `LAKEBASE_SSL=disable` | Local Postgres only |
