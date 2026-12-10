// Mutant for the "mutant-overdue" hidden run: an invoice due exactly now counts
// as overdue. The agent's test of "due right now is not overdue yet" must
// catch it with a failed assertion. Unary + accepts a Date or a number; the
// default reads Date.now(), so a test that mocks only Date.now is honored. The
// agent's library is kept as due-dates.orig.ts.
export * from './due-dates.orig';
export const isOverdue = (dueDate: any, now: any = Date.now()): boolean => +dueDate <= +now;
