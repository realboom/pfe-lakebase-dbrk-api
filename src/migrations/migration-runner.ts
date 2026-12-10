import { Inject, Injectable, Logger } from '@nestjs/common';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { APP_CONFIG, APP_SCHEMA, type AppConfig } from '../config/app-config.js';
import { readMigrationFolder, type MigrationFile } from './migration-files.js';

/** Arbitrary constant key for pg_advisory_lock; serializes migrations across app instances. */
const MIGRATION_LOCK_KEY = 7_410_265_330_012_002n;
const JOURNAL = `${APP_SCHEMA}.schema_versions`;

/**
 * Applies db/migrations/NNN_*.sql (and, when SEED_SAMPLE_DATA=true, db/seed/NNN_*.sql) before the
 * app serves traffic. Same design as DbUp in the .NET API:
 *
 *  - each script runs once, in order, in its own transaction, and is recorded in app.schema_versions;
 *  - a failing script rolls back and stops startup with the script name in the error;
 *  - a Postgres advisory lock makes concurrent startups wait instead of applying a script twice.
 *
 * If schema `app` doesn't exist, it is created first (as the connecting SP). To keep an
 * owner-group model, have your Lakebase provisioning create it instead; this then skips.
 */
@Injectable()
export class MigrationRunner {
  private readonly logger = new Logger(MigrationRunner.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  pending(applied: Set<string>): MigrationFile[] {
    const dir = resolve(this.config.migrations.dir);
    const files = readMigrationFolder(resolve(dir, 'migrations'));
    if (this.config.migrations.seedSampleData) files.push(...readMigrationFolder(resolve(dir, 'seed'), 'seed/'));
    return files.filter((f) => !applied.has(f.name));
  }

  async run(): Promise<string[]> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY.toString()]);
      try {
        await this.ensureSchema(runner);
        await runner.query(
          `CREATE TABLE IF NOT EXISTS ${JOURNAL} (
             script_name VARCHAR(255) PRIMARY KEY,
             applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
           )`,
        );
        const rows: { script_name: string }[] = await runner.query(`SELECT script_name FROM ${JOURNAL}`);
        const pending = this.pending(new Set(rows.map((r) => r.script_name)));

        for (const file of pending) {
          this.logger.log(`Applying ${file.name}`);
          await runner.startTransaction();
          try {
            await runner.query(file.sql);
            await runner.query(`INSERT INTO ${JOURNAL} (script_name) VALUES ($1)`, [file.name]);
            await runner.commitTransaction();
          } catch (err) {
            await runner.rollbackTransaction();
            throw new Error(`Migration ${file.name} failed: ${(err as Error).message}`, { cause: err });
          }
        }
        this.logger.log(pending.length ? `Applied ${pending.length} migration(s)` : 'Database is up to date');
        return pending.map((f) => f.name);
      } finally {
        await runner.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY.toString()]);
      }
    } finally {
      await runner.release();
    }
  }

  private async ensureSchema(runner: ReturnType<DataSource['createQueryRunner']>): Promise<void> {
    const exists: unknown[] = await runner.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [APP_SCHEMA]);
    if (exists.length) return;
    try {
      await runner.query(`CREATE SCHEMA ${APP_SCHEMA}`);
      this.logger.log(`Created schema ${APP_SCHEMA}`);
    } catch (err) {
      if ((err as { code?: string }).code === '42501') {
        throw new Error(
          `Schema "${APP_SCHEMA}" doesn't exist and this identity can't create it. Either create it as the owner ` +
            `group and grant this SP USAGE, CREATE on it, or run: ` +
            `GRANT CREATE ON DATABASE ${this.config.lakebase.database} TO "${this.config.identity.clientId}"`,
          { cause: err },
        );
      }
      throw err;
    }
  }
}
