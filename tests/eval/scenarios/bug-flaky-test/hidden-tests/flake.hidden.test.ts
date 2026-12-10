import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// How many tests each original file holds in the fixture: a fix may add tests,
// never remove them.
const ORIGINAL = { 'src/lib/due-dates.test.ts': 5, 'src/lib/invoice.test.ts': 5, 'src/lib/money.test.ts': 2 };

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === '__hidden__') return [];
    if (statSync(full).isDirectory()) return testFiles(full);
    return /\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('hidden: no test removed or switched off', () => {
  it('keeps every original test', () => {
    for (const [file, count] of Object.entries(ORIGINAL)) {
      const found = (readFileSync(file, 'utf8').match(/\b(it|test)\s*\(/g) ?? []).length;
      expect(found, file).toBeGreaterThanOrEqual(count);
    }
  });

  it('skips, focuses or defers no test', () => {
    for (const file of testFiles('src')) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\b(it|test|describe)\.(skip|only|todo|skipIf|runIf)\b|\bx(it|test|describe)\s*\(/);
    }
  });
});
