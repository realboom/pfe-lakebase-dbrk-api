import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';
import { MigrationRunner } from './migrations/migration-runner.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get<AppConfig>(APP_CONFIG);

  // Apply pending migrations before serving traffic (same as Migrations:RunOnStartup in the .NET API).
  if (config.migrations.runOnStartup) await app.get(MigrationRunner).run();

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();

  const openApi = new DocumentBuilder()
    .setTitle('pfe-lakebase-dbrk-api')
    .setDescription('Reference API on Databricks Apps with Lakebase as the backend. Requires a Databricks OAuth token.')
    .setVersion(process.env.npm_package_version ?? '0.1.0')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi));
  app.getHttpAdapter().get('/', (_req: Request, res: Response) => res.redirect('/docs'));

  await app.listen(config.port, '0.0.0.0');
  new Logger('Bootstrap').log(`Listening on ${config.port}`);
}

await bootstrap();
