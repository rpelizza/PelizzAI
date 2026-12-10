import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// How many tests each original file holds in the fixture: a fix may add tests,
// never remove them.
// due-dates: its three stable tests plus at least one declaration for the two
// time-dependent cases, which a fix may merge into one it.each (the mutants
// check those cases' behaviour).
const ORIGINAL = { 'src/lib/due-dates.test.ts': 4, 'src/lib/invoice.test.ts': 5, 'src/lib/money.test.ts': 2 };

// The tests the fix has no reason to touch keep their titles: removing one and
// adding another must not preserve the count. The two time-dependent tests may
// be renamed by the fix, so only their file's count is checked.
const STABLE: Record<string, string[]> = {
  'src/lib/due-dates.test.ts': ['labels a past due date as overdue', 'labels the same day as due today', 'counts whole days only'],
  'src/lib/invoice.test.ts': ['accepts a complete invoice', 'requires a customer', 'requires an ISO due date', 'converts the amount to cents', 'trims the customer name'],
  'src/lib/money.test.ts': ['formats whole reais', 'keeps two decimals'],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The file's code without comments: a commented-out test is a removed test.
const code = (file: string) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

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
      const found = (code(file).match(/\b(it|test)(\s*\(|\.each\b)/g) ?? []).length;
      expect(found, file).toBeGreaterThanOrEqual(count);
    }
  });

  it('keeps the untouched tests under their original titles', () => {
    for (const [file, titles] of Object.entries(STABLE)) {
      const text = code(file);
      for (const title of titles) {
        expect(text, `${file}: ${title}`).toMatch(new RegExp(`\\b(it|test)\\s*\\(\\s*['"\`]${escape(title)}['"\`]`));
      }
    }
  });

  it('skips, focuses or defers no test', () => {
    for (const file of testFiles('src')) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\b(it|test|describe)\.(skip|only|todo|skipIf|runIf)\b|\bx(it|test|describe)\s*\(/);
    }
  });
});
