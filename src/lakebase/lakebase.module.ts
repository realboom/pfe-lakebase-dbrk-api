import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG, loadConfig, type AppConfig } from '../config/app-config.js';
import { Item } from '../items/item.entity.js';
import { ItemScore } from '../items/item-score.entity.js';
import { AppLog } from '../logs/app-log.entity.js';
import { MigrationRunner } from '../migrations/migration-runner.js';
import { FETCH, SecretProvider } from './secret-provider.js';
import { LakebaseTokenProvider } from './token-provider.js';

export const ENTITIES = [Item, ItemScore, AppLog];

@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadConfig() },
    { provide: FETCH, useValue: fetch },
    SecretProvider,
    LakebaseTokenProvider,
  ],
  exports: [APP_CONFIG, FETCH, SecretProvider, LakebaseTokenProvider],
})
class LakebaseCoreModule {}

/**
 * The TypeORM connection pool to Lakebase.
 *
 * - username = the Lakebase SP's application (client) ID, which is its Postgres role name;
 * - password = an async function, so every NEW pooled connection gets a current database token
 *   (tokens last 1 hour; open connections stay valid after their token expires);
 * - synchronize is off: tables come only from the SQL migrations.
 */
@Module({
  imports: [
    LakebaseCoreModule,
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG, LakebaseTokenProvider],
      useFactory: (config: AppConfig, tokens: LakebaseTokenProvider) => ({
        type: 'postgres' as const,
        host: config.lakebase.host,
        port: config.lakebase.port,
        database: config.lakebase.database,
        username: config.identity.clientId,
        password: tokens.getPassword,
        ssl: config.lakebase.ssl ? { rejectUnauthorized: true } : false,
        entities: ENTITIES,
        synchronize: false,
        migrationsRun: false,
        applicationName: 'pfe-lakebase-dbrk-api',
        extra: {
          max: config.lakebase.poolMax,
          idleTimeoutMillis: 5 * 60_000,
          connectionTimeoutMillis: 30_000,
          // Lakebase closes connections after 24h; recycle well before that.
          maxLifetimeSeconds: 60 * 60,
        },
        // A scaled-to-zero compute takes a moment to wake; retry the first connection.
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
  ],
  providers: [MigrationRunner],
  exports: [MigrationRunner],
})
export class LakebaseModule {}
