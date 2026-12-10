import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface MigrationFile {
  /** Journal name: the file name, or seed/<file name> for seed scripts. */
  name: string;
  sql: string;
}

const NAME = /^(\d{3})_[a-z0-9_]+\.sql$/;

/**
 * Lists NNN_snake_case.sql files in order and checks they are numbered 001, 002, ... with no gaps
 * or duplicates, so a misnamed or skipped migration fails at startup (and in the unit tests).
 */
export function readMigrationFolder(dir: string, journalPrefix = ''): MigrationFile[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.sql'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const bad = files.filter((f) => !NAME.test(f));
  if (bad.length) throw new Error(`Migration file names must be NNN_snake_case.sql: ${bad.join(', ')}`);

  files.sort();
  files.forEach((f, i) => {
    const expected = String(i + 1).padStart(3, '0');
    if (!f.startsWith(`${expected}_`)) {
      throw new Error(
        `Migrations in ${dir} must be numbered contiguously from 001; expected ${expected}_*, found ${f}`,
      );
    }
  });
  return files.map((f) => ({ name: `${journalPrefix}${f}`, sql: readFileSync(join(dir, f), 'utf8') }));
}
