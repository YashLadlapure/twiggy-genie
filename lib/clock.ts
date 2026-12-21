/** Current time. Tests replace it to move the order simulator forward without waiting. */
let override: (() => number) | null = null;

export function nowMs(): number {
  return override ? override() : Date.now();
}

export function setClockForTests(fn: (() => number) | null) {
  override = fn;
}
