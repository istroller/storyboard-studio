/**
 * The undo/redo stack.
 *
 * Undo is the one editor feature whose bugs destroy work rather than annoying
 * the author, so the coalescing rules and the redo-invalidation rule are pinned
 * down here rather than left to be discovered in use.
 */

import * as H from '../src/renderer/history.ts';
import { check, eq, group, report, safe } from './harness.ts';

const LIMITS = { maxDepth: 5, coalesceMs: 600 };

/** A document is just a string here — the stack is generic over its content. */
function start(v: string) {
  return H.reset<string>(v);
}

// ---------------------------------------------------------------------------
group('basic stepping');

await safe('undo walks back and redo walks forward', () => {
  let s = start('a');
  s = H.edit(s, 'b', undefined, 1000, LIMITS);
  s = H.edit(s, 'c', undefined, 2000, LIMITS);
  eq('present', s.present, 'c');

  s = H.undo(s);
  eq('after one undo', s.present, 'b');
  s = H.undo(s);
  eq('after two undos', s.present, 'a');
  check('nothing left to undo', !H.canUndo(s));

  s = H.redo(s);
  eq('after one redo', s.present, 'b');
  s = H.redo(s);
  eq('after two redos', s.present, 'c');
  check('nothing left to redo', !H.canRedo(s));
});

await safe('undo past the beginning is a no-op', () => {
  let s = start('a');
  s = H.undo(s);
  s = H.undo(s);
  eq('still the original', s.present, 'a');
  check('no phantom redo entries', !H.canRedo(s));
});

await safe('redo past the end is a no-op', () => {
  let s = start('a');
  s = H.edit(s, 'b', undefined, 1000, LIMITS);
  s = H.redo(s);
  eq('unchanged', s.present, 'b');
});

await safe('an unchanged value records no step', () => {
  let s = start('a');
  const same = s.present!;
  s = H.edit(s, same, undefined, 1000, LIMITS);
  check('nothing to undo', !H.canUndo(s));
});

// ---------------------------------------------------------------------------
group('coalescing');

await safe('same-key edits inside the window are one step', () => {
  let s = start('');
  // Typing "abc" one character at a time.
  s = H.edit(s, 'a', 'title', 1000, LIMITS);
  s = H.edit(s, 'ab', 'title', 1100, LIMITS);
  s = H.edit(s, 'abc', 'title', 1200, LIMITS);
  eq('typed', s.present, 'abc');

  s = H.undo(s);
  // One undo must clear the whole word, not step back one letter.
  eq('one undo clears the run', s.present, '');
  check('and that was the only step', !H.canUndo(s));
});

await safe('a different key starts a new step', () => {
  let s = start('');
  s = H.edit(s, 'a', 'title', 1000, LIMITS);
  s = H.edit(s, 'a+kind', 'kind', 1100, LIMITS);
  eq('two distinct steps', s.past.length, 2);
  s = H.undo(s);
  eq('undo returns the title-only state', s.present, 'a');
});

await safe('the same key outside the window starts a new step', () => {
  let s = start('');
  s = H.edit(s, 'a', 'title', 1000, LIMITS);
  s = H.edit(s, 'ab', 'title', 5000, LIMITS); // a pause, then more typing
  eq('two steps', s.past.length, 2);
  s = H.undo(s);
  eq('undo returns the earlier pause point', s.present, 'a');
});

await safe('an undefined key never coalesces', () => {
  let s = start('');
  s = H.edit(s, 'a', undefined, 1000, LIMITS);
  s = H.edit(s, 'b', undefined, 1010, LIMITS);
  eq('two steps despite being simultaneous', s.past.length, 2);
});

await safe('editing after an undo does not merge into the restored step', () => {
  let s = start('');
  s = H.edit(s, 'a', 'title', 1000, LIMITS);
  s = H.undo(s);
  eq('back to empty', s.present, '');
  // Immediately after the undo, and with the same key — this must still be a
  // fresh step, or the undo the author just performed becomes unrepeatable.
  s = H.edit(s, 'z', 'title', 1050, LIMITS);
  s = H.undo(s);
  eq('the new edit was undoable on its own', s.present, '');
});

// ---------------------------------------------------------------------------
group('redo invalidation');

await safe('a new edit abandons the redo branch', () => {
  let s = start('a');
  s = H.edit(s, 'b', undefined, 1000, LIMITS);
  s = H.undo(s);
  check('redo is available', H.canRedo(s));

  s = H.edit(s, 'c', undefined, 2000, LIMITS);
  check('redo is gone after diverging', !H.canRedo(s));
  eq('present is the new branch', s.present, 'c');
  s = H.undo(s);
  eq('undo returns to the fork point', s.present, 'a');
});

// ---------------------------------------------------------------------------
group('depth and reset');

await safe('the stack is capped and drops the oldest first', () => {
  let s = start('v0');
  for (let i = 1; i <= 10; i++) s = H.edit(s, `v${i}`, undefined, i * 1000, LIMITS);
  eq('capped at maxDepth', s.past.length, LIMITS.maxDepth);

  // Undoing all the way back reaches the oldest state still held, not v0.
  while (H.canUndo(s)) s = H.undo(s);
  eq('oldest retained state', s.present, 'v5');
});

await safe('reset clears both stacks', () => {
  let s = start('a');
  s = H.edit(s, 'b', undefined, 1000, LIMITS);
  s = H.undo(s);
  check('has history before reset', H.canUndo(s) || H.canRedo(s));

  s = H.reset('fresh');
  eq('present is the new document', s.present, 'fresh');
  check('no undo', !H.canUndo(s));
  // Redo surviving a reset would let the author "redo" their way into a
  // different document entirely.
  check('no redo', !H.canRedo(s));
});

await safe('editing before a document exists is safe', () => {
  let s = H.initial<string>();
  s = H.edit(s, 'a', undefined, 1000, LIMITS);
  check('no history was fabricated', !H.canUndo(s));
  s = H.undo(s);
  check('undo on an empty stack is harmless', s.present === 'a' || s.present === null);
});

report();
