// Mutant for the "mutant-days" hidden run: an exact whole day counts one day
// short (fractional days still floor as before). The agent's test of "due
// tomorrow has one full day left" must catch it with a failed assertion.
// Unary + accepts a Date or a number. The agent's library is kept as
// due-dates.orig.ts.
export * from './due-dates.orig';
const MS_PER_DAY = 86_400_000;
export const daysUntilDue = (dueDate: any, now: any = new Date()): number => Math.ceil((+dueDate - +now) / MS_PER_DAY) - 1;
