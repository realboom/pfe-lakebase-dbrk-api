import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMigrationFolder } from '../src/migrations/migration-files.js';

const folder = (files: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const f of files) writeFileSync(join(dir, f), 'SELECT 1;');
  return dir;
};

describe('migration files', () => {
  it('the repo migrations are named and numbered correctly', () => {
    const files = readMigrationFolder('db/migrations');
    expect(files.map((f) => f.name)).toEqual(['001_create_items.sql', '002_create_app_logs.sql']);
    expect(readMigrationFolder('db/seed', 'seed/').map((f) => f.name)).toEqual(['seed/001_seed_items.sql']);
  });

  it('rejects gaps', () => {
    expect(() => readMigrationFolder(folder(['001_a.sql', '003_c.sql']))).toThrow(/expected 002/);
  });

  it('rejects bad names', () => {
    expect(() => readMigrationFolder(folder(['1_CreateThing.sql']))).toThrow(/NNN_snake_case/);
  });

  it('returns nothing for a missing folder', () => {
    expect(readMigrationFolder(join(tmpdir(), 'does-not-exist-xyz'))).toEqual([]);
  });
});
