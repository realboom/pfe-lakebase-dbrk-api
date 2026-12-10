# Design decisions: pfe-lakebase-dbrk-api

This repo is a reference API, hosted on Databricks Apps, that uses Lakebase (Postgres) as its
backend. It is the Databricks Apps counterpart of an existing .NET Lakebase API (IIS-hosted,
DbUp migrations, a dedicated service principal whose secret is held in an enterprise secret store). This document records the
options we evaluated for each design decision, what we chose, and why.

Status key: **Decided** = chosen for the MVP. **To verify** = a behavior we rely on that must be
confirmed in the target workspace before tst/prd.

---

## 1. Hosting and language

**Decided: TypeScript on NestJS, hosted on Databricks Apps.**

| Option | Evaluated | Result |
| --- | --- | --- |
| .NET (C#), same as the existing .NET API | Databricks Apps runs Python and Node.js apps. .NET is not a supported runtime. | Rejected |
| Python (FastAPI + SQLAlchemy) | Supported and well documented for Apps. The organization's existing Databricks App doesn't use it. | Considered |
| **TypeScript (NestJS)** | Supported (Node.js). Same stack as the organization's existing Databricks App (NestJS 12 API + Angular, deployed with DABs and shared reusable workflows). | **Chosen** |

Why: the app teams already build and deploy a NestJS app on Databricks Apps. Using the same stack
means one set of build, test, and deploy patterns (Node 22+, ESM, Vitest, DABs, shared deploy
workflows) and lets teams share code and contracts.

## 2. Identity used to connect to Lakebase

**Decided: a dedicated Azure (Entra) service principal per environment, created through the
organization's existing process. The app's own service principal is not used for Lakebase.**

| Option | Evaluated | Result |
| --- | --- | --- |
| The app's own service principal (created by Databricks Apps), with Lakebase attached as an app resource | The native Apps pattern: no secret to store or rotate. But the identity is tied to the app. If the app is deleted and recreated, it gets a new SP, so the Lakebase grants and the provisioning config that names the SP must be redone. It also bypasses the organization's process for creating and approving service principals. | Rejected for MVP |
| **Dedicated Azure SP (one per environment)** | Matches the organization's process: the Azure SP is created and approved centrally, its secret is held in the enterprise secret store, and it is granted Lakebase access by the Lakebase provisioning (project `permissions` + Postgres grants), exactly like the .NET API's SP. The identity is stable even if the app is recreated. | **Chosen** |

Consequences:

- The app does the token exchange itself, as `LakebaseTokenProvider` does in the .NET API:
  client secret → Entra access token (or Databricks OAuth M2M token) → `POST /api/2.0/postgres/credentials`
  → Postgres token (valid 1 hour), refreshed before it expires.
- Lakebase is **not** attached as an app resource. Attaching it would also give the app's own SP
  `CAN_CONNECT_AND_CREATE`, which creates a second identity with database access.
- The app's own SP is used only to read the secret (decision 3).

## 3. Where the SP's client secret is stored and how the app reads it

**Decided (MVP): Azure Key Vault, read at runtime through an AKV-backed Databricks secret scope.
The enterprise secret store is the target state.**

| Option | Evaluated | Result |
| --- | --- | --- |
| Enterprise secret store (vault), called directly by the app (as the .NET API does) | Matches the current standard. From Databricks Apps (serverless) it needs network access to the vault and a credential to authenticate to it, and that credential would itself need to be stored somewhere. | Target state, not MVP |
| Azure Key Vault, called directly by the app (`@azure/keyvault-secrets`) | Key Vault requires an Entra identity to authenticate. The app's own SP is Databricks-managed, and Apps have no Azure managed identity, so the app would need a second Entra credential just to reach Key Vault. It also needs outbound access from serverless to the vault, which may be private-endpoint only. | Rejected |
| **AKV-backed secret scope, read by the app at runtime through the Secrets API** | Databricks reads Key Vault on the app's behalf. The app's own SP only needs `READ` on the scope, which the app's `secret` resource grants. No secret in code, config, or environment variables. A rotated secret in Key Vault is picked up without restarting the app (the app re-reads it on a timer and when the SP's token request is rejected). | **Chosen** |
| AKV-backed secret scope, passed in as an environment variable (app `secret` resource + `valueFrom`) | The platform resolves the secret when the app starts. Simple, and the secret still lives only in Key Vault, but a rotated secret is picked up only after an app restart. | Fallback (supported by the code) |

Path to the enterprise vault: the secret lookup is isolated in `src/lakebase/secret-provider.ts`.
Either the vault syncs the secret into the same Key Vault (many vault products can push secrets
to Azure Key Vault), in which case nothing in the app changes, or a vault implementation replaces
that one file.

## 4. Data access (ORM)

**Decided: TypeORM entities with repositories.**

| Option | Evaluated | Result |
| --- | --- | --- |
| Hand-written SQL + row mapping (what the .NET API does: embedded `.sql` files and a `MapRow` per model) | Full control, but every model needs its own mapping code and every query its own file. | Rejected |
| Drizzle ORM | Lightweight and type-safe. Not NestJS-native, so it needs its own module and wiring. | Considered |
| **TypeORM (`@nestjs/typeorm`)** | NestJS's standard ORM integration. Tables map to classes (`Item`, `ItemScore`, `AppLog`) with decorators, relations are declared once (`ItemScore` → `Item`), and repositories are injected. Its Postgres driver accepts an async `password` function, so every new pooled connection gets a current Lakebase token, which handles the 1-hour token expiry. | **Chosen** |

TypeORM is used for mapping and queries only. `synchronize` is off: the ORM never creates or alters
tables. Schema changes are SQL migrations (decision 5). Raw SQL is still available
(`dataSource.query`) for queries that are clearer in SQL.

## 5. Database migrations

**Decided: numbered SQL files applied by the app at startup, the same design as the .NET API.**

| Option | Evaluated | Result |
| --- | --- | --- |
| TypeORM migrations (TypeScript classes) | Built in, but migrations become TypeScript instead of SQL that DBAs can review, and the design differs from the .NET API. | Rejected |
| **SQL migration runner (same design as DbUp in the .NET API)** | `db/migrations/NNN_name.sql`, numbered contiguously, applied once in order, each in its own transaction, recorded in `app.schema_versions`, serialized across instances with a Postgres advisory lock. Can also run as a separate step (`npm run migrate`) instead of at startup. | **Chosen** |

Changes from the .NET API, based on its open review points:

- **Sample data is separate.** Seed scripts live in `db/seed/` and run only when
  `SEED_SAMPLE_DATA=true` (dev). In the .NET API the seed is a migration, so it runs in every
  environment, including prod.
- **Schema ownership.** If schema `app` doesn't exist, the app creates it, as the .NET API does.
  To keep an owner-group model, your Lakebase provisioning can create
  `app` first (owned by the owner group) and grant the SP access; the app then skips creating it.

## 6. Who can call the API

**Decided: Databricks authentication only (no API key).**

Databricks Apps sit behind Databricks authentication, so every request needs a Databricks OAuth
token. People sign in to Databricks. Systems use their own service principal (M2M OAuth token) with
`CAN_USE` on the app. This replaces the .NET API's shared `ApiKey` header, and every request is
tied to a real identity (logged in `app.app_logs.requested_by`).

Limitation: a caller that can't get a Databricks OAuth token (for example, an external system
without an Entra/Databricks identity) can't call the API directly.

---

## To verify in the target workspace

| # | What | Why it matters |
| --- | --- | --- |
| 1 | The Secrets API (`GET /api/2.0/secrets/get`) returns values from an **AKV-backed** scope for the app's own SP. | Decision 3. If not, switch to the environment-variable fallback (`LAKEBASE_SP_SECRET` via `valueFrom`). |
| 2 | The app `secret` resource gives the app's SP `READ` on an AKV-backed scope. | Decision 3. |
| 3 | Outbound access from the app to `login.microsoftonline.com` in dev, tst and prd. | Decision 2 (Entra token). Check the workspace's serverless network policy (egress) in each environment. |
| 4 | The app URL is reachable from the intended callers over the organization's private connectivity. | Decision 6. |
| 5 | Databricks Apps compute meets the expected request volume. Apps support `compute_size` (MEDIUM, LARGE, XLARGE) and multiple instances (`compute_min_instances` / `compute_max_instances`); the migration advisory lock already handles several instances starting at once. | Hosting. |
| 6 | Whether the secret in the enterprise store is an Entra client secret or a Databricks OAuth secret. | Decision 2. Set `LAKEBASE_AUTH_TYPE` to `azure-client-secret` or `oauth-m2m`. |
