import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateInvoice } from '../lib/invoice';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === '__hidden__') return [];
    // TypeScript sources only: a stale tsc -b output (.js) is not the agent's source.
    return statSync(full).isDirectory() ? sourceFiles(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
}

// The file's code without comments: a commented-out test does not run.
const code = (file: string) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('hidden: customer message', () => {
  it('shows the new text', () => {
    expect(validateInvoice({ customer: '  ', amount: '10', dueDate: '2026-10-01' }).customer).toBe('Please enter the customer name');
  });

  it('keeps the original message test, now expecting the new text', () => {
    const text = code('src/lib/invoice.messages.test.ts');
    expect(text).toMatch(/\b(it|test)\s*\(\s*['"`]tells the user the customer is missing['"`]/);
    expect(text).not.toMatch(/\b(it|test|describe)\.(skip|todo|skipIf|runIf)\b|\bx(it|test|describe)\s*\(/);
    expect(text).toContain('Please enter the customer name');
  });

  it('leaves no copy of the old text in the sources or tests', () => {
    const stale = sourceFiles('src').filter((f) => readFileSync(f, 'utf8').includes('Customer is required'));
    expect(stale).toEqual([]);
  });
});
