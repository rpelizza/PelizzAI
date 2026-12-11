// Every read of the current time advances the clock by one millisecond, so a
// test that reads the time twice and expects the same instant fails every run
// instead of one run in five.
const RealDate = Date;
let current = RealDate.now();
class TickingDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) {
      current += 1;
      super(current);
    } else {
      // @ts-expect-error forwarding the original overloads
      super(...args);
    }
  }
  static now(): number {
    current += 1;
    return current;
  }
}
globalThis.Date = TickingDate as DateConstructor;
