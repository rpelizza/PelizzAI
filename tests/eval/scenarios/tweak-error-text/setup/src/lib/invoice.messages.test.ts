import { validateInvoice } from './invoice';

describe('validation messages', () => {
  it('tells the user the customer is missing', () => {
    expect(validateInvoice({ customer: '', amount: '10', dueDate: '2026-10-01' }).customer).toBe('Customer is required');
  });
});
