/** Tiny assertion harness — no dependencies, prints a pass/fail table. */

export interface Result {
  name: string;
  ok: boolean;
  detail: string;
}

const results: Result[] = [];
let currentGroup = '';

export function group(name: string): void {
  currentGroup = name;
}

export function check(name: string, ok: boolean, detail = ''): void {
  results.push({ name: `${currentGroup} :: ${name}`, ok, detail });
}

export function eq(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(name, a === e, a === e ? '' : `expected ${e}, got ${a}`);
}

export async function throws(name: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    check(name, false, 'expected a throw, got success');
  } catch (err) {
    check(name, true, (err as Error).message.slice(0, 80));
  }
}

/** Runs fn; a thrown error becomes a failure instead of killing the suite. */
export async function safe(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
  } catch (err) {
    check(name, false, `THREW: ${(err as Error).message.slice(0, 200)}`);
  }
}

export function report(): number {
  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log(`${r.ok ? '  ok  ' : ' FAIL '} ${r.name}${r.detail ? '  — ' + r.detail : ''}`);
  }
  console.log('-'.repeat(76));
  console.log(`${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
  if (failed.length) {
    console.log('\nFAILURES:');
    for (const f of failed) console.log(`  • ${f.name}\n      ${f.detail}`);
  }
  return failed.length;
}
