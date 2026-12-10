import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { MigrationRunner } from './migrations/migration-runner.js';

/** `npm run migrate`: apply pending migrations and exit (same as --migrate-only in the .NET API). */
const app = await NestFactory.createApplicationContext(AppModule);
try {
  await app.get(MigrationRunner).run();
} finally {
  await app.close();
}
