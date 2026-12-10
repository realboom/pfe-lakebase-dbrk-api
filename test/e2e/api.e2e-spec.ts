/**
 * End-to-end: real Postgres + real TypeORM + real migrations + HTTP, with the Lakebase token
 * exchange stubbed out. Run with scripts/e2e-local.sh (starts a throwaway local Postgres 16+),
 * or point the LAKEBASE_* variables at any Postgres you can drop schema `app` in.
 */
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { LakebaseTokenProvider } from '../../src/lakebase/token-provider.js';
import { MigrationRunner } from '../../src/migrations/migration-runner.js';

let app: INestApplication;

beforeAll(async () => {
  process.env.SEED_SAMPLE_DATA = 'true';
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(LakebaseTokenProvider)
    .useValue({ getPassword: async () => process.env.E2E_PG_PASSWORD ?? 'unused' })
    .compile();
  app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.get(DataSource).query('DROP SCHEMA IF EXISTS app CASCADE');
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

describe('migrations', () => {
  it('creates schema app, applies migrations + seed once, and journals them', async () => {
    const runner = app.get(MigrationRunner);
    expect(await runner.run()).toEqual(['001_create_items.sql', '002_create_app_logs.sql', 'seed/001_seed_items.sql']);
    expect(await runner.run()).toEqual([]);
    const rows = await app.get(DataSource).query('SELECT script_name FROM app.schema_versions ORDER BY 1');
    expect(rows).toHaveLength(3);
  });

  it('serializes concurrent runs with the advisory lock', async () => {
    const runner = app.get(MigrationRunner);
    const results = await Promise.all([runner.run(), runner.run()]);
    expect(results).toEqual([[], []]);
  });
});

describe('API', () => {
  const http = () => request(app.getHttpServer());
  const caller = { 'X-Forwarded-Email': 'tester@example.com', 'X-Correlation-Id': 'e2e-1' };

  it('GET /version', async () => {
    await http().get('/version').expect(200, { version: '0.1.0' });
  });

  it('GET /test-lakebase', async () => {
    const res = await http().get('/test-lakebase').expect(200);
    expect(res.body.firstItemId).toBe('ITEM-1001');
  });

  it('GET /items/:id maps the row to an Item', async () => {
    const res = await http().get('/items/ITEM-1001').set(caller).expect(200);
    expect(res.body).toMatchObject({
      itemId: 'ITEM-1001',
      name: 'Alpha sample',
      category: 'standard',
      status: 'active',
    });
    expect(new Date(res.body.createdAt).getTime()).not.toBeNaN();
  });

  it('GET /items/:id/scores returns typed scores, newest first', async () => {
    const res = await http().get('/items/ITEM-1001/scores').expect(200);
    expect(res.body.map((s: { scoredOn: string; score: number }) => [s.scoredOn, s.score])).toEqual([
      ['2026-07-01', 1.41],
      ['2026-01-15', 1.25],
    ]);
  });

  it('404s an unknown item', async () => {
    await http().get('/items/NOPE').expect(404);
  });

  it('POST /items creates, then 409s a duplicate; POST scores adds one', async () => {
    await http().post('/items').send({ itemId: 'ITEM-2001', name: 'Delta' }).expect(201);
    await http().post('/items').send({ itemId: 'ITEM-2001', name: 'Delta' }).expect(409);
    const score = await http()
      .post('/items/ITEM-2001/scores')
      .send({ scoreType: 'risk', score: 0.5, scoredOn: '2026-12-01' })
      .expect(201);
    expect(score.body).toMatchObject({ itemId: 'ITEM-2001', score: 0.5, scoredOn: '2026-12-01' });
  });

  it('rejects invalid bodies', async () => {
    await http().post('/items').send({ itemId: 'bad id!', name: 'x' }).expect(400);
    await http().post('/items').send({ itemId: 'ITEM-3', name: 'x', extra: 1 }).expect(400);
  });

  it('logs the caller and correlation id', async () => {
    const res = await http().get('/logs').query({ correlationId: 'e2e-1' }).expect(200);
    expect(res.body[0]).toMatchObject({
      message: 'Item fetched',
      itemId: 'ITEM-1001',
      requestedBy: 'tester@example.com',
    });
  });
});
