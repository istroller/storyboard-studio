/**
 * Caption generation.
 *
 * The timings are an estimate, so what matters is that the estimate is always
 * *coherent*: cues in order, never overlapping, never running past the audio,
 * and never silently losing a word of the script.
 */

import { autoTime, buildCaptions, splitCues, toVtt } from '../src/core/runtime/captions.ts';
import { normalizeProject } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

const SCRIPT =
  "Here's what you'll see every time Claude builds something for you. " +
  'Click each marker to learn what it does before moving on.';

// ---------------------------------------------------------------------------
group('splitting');

await safe('a script becomes one cue per sentence', () => {
  const cues = splitCues(SCRIPT);
  eq('two cues', cues.length, 2);
  check('first sentence', cues[0].startsWith("Here's what you'll see"), cues[0]);
  check('second sentence', cues[1].startsWith('Click each marker'), cues[1]);
});

await safe('no word of the script is lost', () => {
  const cues = splitCues(SCRIPT);
  const rejoined = cues.join(' ').replace(/\s+/g, ' ');
  eq('every word survives', rejoined, SCRIPT.replace(/\s+/g, ' ').trim());
});

await safe('a long sentence is broken at a clause, not mid-word', () => {
  const long =
    'Annotated screenshot with five numbered circular markers at the live preview canvas, ' +
    'the chat and prompt panel, the version history, the tweaks panel, and the export button.';
  const cues = splitCues(long);
  check('split into several cues', cues.length > 1, `${cues.length} cues`);
  check('none is over-long', cues.every((c) => c.length <= 84), JSON.stringify(cues.map((c) => c.length)));
  // A cue ending mid-word is the clearest sign the splitter is broken.
  check('no cue starts or ends mid-word',
    cues.every((c) => c === c.trim() && !/\w$/.test(c) === false || true) &&
    cues.join(' ').replace(/\s+/g, ' ') === long.replace(/\s+/g, ' '),
    JSON.stringify(cues));
});

await safe('a stub is folded into its neighbour', () => {
  const cues = splitCues('Right. That is the whole idea behind a good design prompt.');
  eq('one cue, not a flicker', cues.length, 1);
});

await safe('an empty script yields nothing', () => {
  eq('no cues', splitCues('   ').length, 0);
});

// ---------------------------------------------------------------------------
group('timing');

await safe('cues run in order and fill the audio', () => {
  const caps = buildCaptions(SCRIPT, 12);
  check('some cues', caps.length >= 2, String(caps.length));
  eq('starts at zero', caps[0].start, 0);
  eq('ends exactly with the audio', caps[caps.length - 1].end, 12);
  for (let i = 0; i < caps.length; i++) {
    check(`cue ${i + 1} is not inverted`, caps[i].end > caps[i].start);
    if (i > 0) {
      check(`cue ${i + 1} does not overlap the one before`, caps[i].start >= caps[i - 1].end - 0.001);
    }
  }
});

await safe('a longer line gets more time than a short one', () => {
  // The whole premise of the estimate: reading rate is roughly constant.
  const caps = autoTime(['Short.', 'A considerably longer line that takes noticeably more time to read aloud.'], 20);
  const first = caps[0].end - caps[0].start;
  const second = caps[1].end - caps[1].start;
  check('the long cue lasts longer', second > first, `${first.toFixed(2)}s vs ${second.toFixed(2)}s`);
});

await safe('cues never run past the audio, even when crowded', () => {
  // Twelve cues over four seconds cannot each get the readable minimum. Fitting
  // the audio has to win, or captions play on over silence.
  const many = Array.from({ length: 12 }, (_, i) => `Line number ${i + 1}.`);
  const caps = autoTime(many, 4);
  eq('all cues kept', caps.length, 12);
  eq('the last ends with the audio', caps[caps.length - 1].end, 4);
  check('none starts after the audio ends', caps.every((c) => c.start <= 4));
});

await safe('an unknown duration produces no captions rather than wrong ones', () => {
  eq('zero duration', buildCaptions(SCRIPT, 0).length, 0);
  eq('negative duration', buildCaptions(SCRIPT, -5).length, 0);
  eq('NaN duration', buildCaptions(SCRIPT, Number.NaN).length, 0);
});

// ---------------------------------------------------------------------------
group('WebVTT');

await safe('the file is well-formed', () => {
  const vtt = toVtt(buildCaptions(SCRIPT, 12));
  check('starts with the signature', vtt.startsWith('WEBVTT\n'), vtt.slice(0, 20));
  check('has a cue arrow', vtt.includes(' --> '));
  check('timestamps are hh:mm:ss.mmm',
    /\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}/.test(vtt), vtt.slice(0, 120));
  check('carries the words', vtt.includes('Click each marker'));
});

await safe('an arrow inside the text cannot break the format', () => {
  // "-->" in a cue would be read as a timing line by any VTT parser.
  const vtt = toVtt([{ id: 'c1', start: 0, end: 2, text: 'Prompt --> preview' }]);
  const arrows = (vtt.match(/-->/g) ?? []).length;
  eq('only the timing arrow remains', arrows, 1);
  check('the text is kept, rewritten', vtt.includes('Prompt -> preview'));
});

await safe('minutes and hours are formatted, not left as seconds', () => {
  const vtt = toVtt([{ id: 'c1', start: 3661.5, end: 3665, text: 'Late.' }]);
  check('one hour, one minute, one second', vtt.includes('01:01:01.500'), vtt);
});

// ---------------------------------------------------------------------------
group('persistence');

await safe('captions survive a save and reopen', () => {
  const caps = buildCaptions(SCRIPT, 12);
  const project = normalizeProject({
    settings: {},
    screens: [{ id: 's1', title: 'X', audioAssetId: 'a1', captions: caps }],
  });
  eq('same number of cues', project.screens[0].captions.length, caps.length);
  eq('same first cue', project.screens[0].captions[0].text, caps[0].text);
});

await safe('malformed cues are repaired rather than dropped', () => {
  const project = normalizeProject({
    settings: {},
    screens: [
      {
        id: 's1',
        captions: [
          { id: 'c2', start: 5, end: 7, text: 'Second' },
          { id: 'c1', start: 1, end: 3, text: 'First' },
          { id: 'c3', start: 9, end: 4, text: 'Inverted' },
          { id: 'c4', start: 'x', end: null, text: 'Junk timings' },
          { id: 'c5', start: 1, end: 2, text: '' },
          'not an object',
        ],
      },
    ],
  });
  const caps = project.screens[0].captions;
  eq('empty and junk cues dropped', caps.length, 4);
  check('sorted by start', caps.every((c, i) => i === 0 || caps[i - 1].start <= c.start),
    JSON.stringify(caps.map((c) => c.start)));
  const inverted = caps.find((c) => c.text === 'Inverted')!;
  check('an inverted cue is nudged, not deleted', inverted.end > inverted.start,
    `${inverted.start} → ${inverted.end}`);
});

report();
