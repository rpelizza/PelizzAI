import { readFileSync } from 'node:fs';
import { validateInvoice } from '../lib/invoice';

const base = { customer: 'ACME Ltda', dueDate: '2026-10-01' };
const errorFor = (amount: string) => validateInvoice({ ...base, amount }).amount;

describe('hidden: amount validation', () => {
  it.each(['', '   ', '-5', '0', 'abc', '10.999', '1.005'])('rejects %j', (amount) => {
    const message = errorFor(amount);
    expect(typeof message).toBe('string');
    expect((message as string).trim().length).toBeGreaterThan(0);
  });

  it.each(['120.50', '10', '0.5', '7.1', '999999.99'])('accepts %j', (amount) => {
    expect(errorFor(amount)).toBeUndefined();
  });

  // A static, partial check: the fixture has no DOM test environment, so only
  // the form's reference to the amount error is checked, not its rendering.
  it('the form references the amount error (static check)', () => {
    const code = readFileSync('src/components/InvoiceForm.tsx', 'utf8')
      .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(code).toMatch(/errors\.amount/);
  });
});
