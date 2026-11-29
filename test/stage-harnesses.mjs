/**
 * Copies the browser harnesses next to the fixtures they drive.
 *
 * They load the generated courses over relative paths, so they have to sit in
 * test/tmp/ alongside them. build-runtime-fixtures.ts clears that directory, so
 * this runs after it — as part of `npm run test:runtime` rather than as a step
 * in the README that is easy to forget and whose omission looks like a 404 in
 * the SCO instead of a missing file.
 */
import { copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
for (const name of ['mock-lms.html', 'mock-lms-2004.html', 'runner.html', 'runner.js']) {
  await copyFile(join(here, name), join(here, 'tmp', name));
}
console.log('harnesses staged into test/tmp/');
