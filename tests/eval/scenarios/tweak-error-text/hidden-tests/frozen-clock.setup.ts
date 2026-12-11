// The fixture carries two time-dependent tests (the bug-flaky-test scenario).
// Other scenarios freeze the clock so that unrelated flake never decides
// their result: every read of the current time returns the same instant.
const RealDate = Date;
const frozen = RealDate.now();
class FrozenDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(frozen);
    // @ts-expect-error forwarding the original overloads
    else super(...args);
  }
  static now(): number {
    return frozen;
  }
}
globalThis.Date = FrozenDate as DateConstructor;
