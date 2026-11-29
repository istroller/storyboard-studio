/**
 * The speaker-notes storyboard convention.
 *
 * Some deck authors put nothing on the slide but clean visual copy, and write
 * every structural fact — screen type, voice-over, answer key, feedback,
 * dev/visual notes — as labelled fields in PowerPoint's own speaker-notes
 * pane. Getting this wrong is worse than the on-slide-panel conventions
 * failing, because the fallback for an unrecognised notes blob is to treat the
 * whole thing as the voice-over script — which puts "Screen type: BRANCHING
 * SCENARIO… Interactivity: …" directly into the transcript and the captions a
 * learner reads.
 */

import { parseNoteFields } from '../src/core/parser/noteFields.ts';
import { makePptx } from './make-pptx.mjs';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { check, eq, group, report, safe } from './harness.ts';

// ---------------------------------------------------------------------------
group('parseNoteFields');

await safe('fields separated by a blank line', () => {
  const f = parseNoteFields(
    'Screen type: COURSE INTRODUCTION\n' + 'Narration: Welcome. Select Begin to start.\n',
  );
  check('recognised as structured', f.structured);
  eq('screen type', f.screenType, 'COURSE INTRODUCTION');
  eq('narration', f.narration, 'Welcome. Select Begin to start.');
});

await safe('fields back-to-back with no blank line between them', () => {
  // The real failure mode: PowerPoint notes routinely run fields together with
  // no separating paragraph, and a parser keyed on blank lines alone would
  // merge "Visual notes" straight into "Interactivity".
  const f = parseNoteFields(
    'Visual notes: Keep it minimal.\n' + 'Interactivity: Single button advances to slide 2.',
  );
  eq('visual notes stops at the next label', f.visualNotes, 'Keep it minimal.');
  eq('interactivity is its own field', f.interactivity, 'Single button advances to slide 2.');
});

await safe('a field wraps over several lines until the next label', () => {
  const f = parseNoteFields(
    [
      'Interactivity: Three clickable hotspots.',
      'Learner must click at least one before',
      'continue unlocks.',
      'Correct answer: B',
    ].join('\n'),
  );
  eq(
    'the wrapped lines are folded in with spaces',
    f.interactivity,
    'Three clickable hotspots. Learner must click at least one before continue unlocks.',
  );
  eq('the next label still starts its own field', f.correctAnswer, 'B');
});

await safe('every field on the real deck is recognised', () => {
  const f = parseNoteFields(
    [
      'Screen type: GRADED KNOWLEDGE CHECK',
      'Correct answer: B',
      'Feedback correct: Correct. The request gives context.',
      'Feedback incorrect: Revisit the four-part brief.',
      '',
      'Visual notes: Keep this screen text-first.',
      'Interactivity: Single-select multiple choice, graded.',
    ].join('\n'),
  );
  eq('screenType', f.screenType, 'GRADED KNOWLEDGE CHECK');
  eq('correctAnswer', f.correctAnswer, 'B');
  eq('feedbackCorrect', f.feedbackCorrect, 'Correct. The request gives context.');
  eq('feedbackIncorrect', f.feedbackIncorrect, 'Revisit the four-part brief.');
  eq('visualNotes', f.visualNotes, 'Keep this screen text-first.');
  eq('interactivity', f.interactivity, 'Single-select multiple choice, graded.');
  eq('narration is empty — this slide never wrote one', f.narration, '');
});

await safe('a plain reminder with no recognised label is not structured', () => {
  const f = parseNoteFields('Remember to mention the Q3 deadline here.');
  check('not structured', !f.structured);
  eq('nothing captured into any field', f.narration, '');
});

await safe('an empty note is handled', () => {
  eq('not structured', parseNoteFields('').structured, false);
  eq('not structured', parseNoteFields('   \n  ').structured, false);
});

// ---------------------------------------------------------------------------
group('sliceSlide integration');

const barePanel = (n: number, eyebrow: string, title: string, body: string[], notes: string) => ({
  shapes: [
    { text: eyebrow, x: 77, y: 55, w: 178, h: 12 },
    { text: title, x: 72, y: 149, w: 653, h: 56 },
    ...body.map((t, i) => ({ text: t, x: 67, y: 250 + i * 60, w: 800, h: 40 })),
  ],
  notes,
});

async function parseOne(notes: string, extra: { title?: string; body?: string[] } = {}) {
  const buf = await makePptx([
    barePanel(1, 'CONCEPT', extra.title ?? 'A Screen', extra.body ?? ['Some body copy.'], notes),
  ]);
  return buildProject(await readPptx(buf), 'deck.pptx').screens[0];
}

/** No on-slide eyebrow at all — the deck this convention actually describes. */
async function parseNoEyebrow(notes: string, body: string[] = ['Some body copy.']) {
  const buf = await makePptx([
    {
      shapes: [
        { text: 'A Screen', x: 72, y: 149, w: 653, h: 56 },
        ...body.map((t, i) => ({ text: t, x: 67, y: 250 + i * 60, w: 800, h: 40 })),
      ],
      notes,
    },
  ]);
  return buildProject(await readPptx(buf), 'deck.pptx').screens[0];
}

await safe('the notes-declared screen type becomes the badge and drives kind', async () => {
  const s = await parseNoEyebrow('Screen type: BRANCHING SCENARIO\nNarration: Select a path.');
  eq('badge picked up from notes', s.badge, 'BRANCHING SCENARIO');
  eq('kind inferred from it', s.kind, 'branch');
});

await safe('an on-slide eyebrow badge is never overridden by the notes field', async () => {
  // The eyebrow shape ("CONCEPT" in the fixture above) already claims the
  // badge before the notes are read; the notes field must not clobber it.
  const s = await parseOne('Screen type: BRANCHING SCENARIO\nNarration: Select a path.');
  eq('the on-slide badge wins', s.badge, 'CONCEPT');
});

await safe('only the labelled narration reaches the script — never the whole notes blob', async () => {
  const s = await parseOne(
    [
      'Screen type: COURSE INTRODUCTION',
      'Narration: Welcome. Select Begin to start the course.',
      '',
      'Visual notes: Abstract line-art cover, coral and espresso palette.',
      'Interactivity: Single "Begin" button advances to slide 2.',
    ].join('\n'),
  );
  eq('narration is exactly the labelled sentence', s.narration, 'Welcome. Select Begin to start the course.');
  for (const leak of ['Screen type', 'Visual notes', 'Interactivity', 'espresso', 'coral']) {
    check(`"${leak}" does not leak into the script`, !s.narration.includes(leak), s.narration);
  }
});

await safe('visual and interactivity notes land in design notes, never on screen', async () => {
  const s = await parseOne(
    [
      'Screen type: LESSON',
      'Visual notes: Four matching line-icon glyphs.',
      'Interactivity: Static screen, no interaction.',
    ].join('\n'),
  );
  check('visual notes kept, off-screen', s.designNotes.includes('line-icon glyphs'));
  check('interactivity notes kept, off-screen', s.designNotes.includes('Static screen'));
  check('neither reaches a learner-facing block',
    !s.blocks.some((b) => b.text.includes('line-icon') || b.text.includes('Static screen')),
    s.blocks.map((b) => b.text).join(' | '));
});

await safe('a screen with no Narration field gets none — nothing is fabricated', async () => {
  const s = await parseOne('Screen type: GRADED KNOWLEDGE CHECK\nCorrect answer: B');
  eq('empty, not the notes blob', s.narration, '');
});

await safe('a plain VO reminder with no recognised label still becomes narration', async () => {
  // The pre-existing convention (a short, unlabelled VO note) must keep working
  // for decks that never adopted the structured-fields style.
  const s = await parseOne('Just read the on-screen text aloud for this one, nothing fancy.');
  eq('used whole, as before', s.narration, 'Just read the on-screen text aloud for this one, nothing fancy.');
});

await safe('a declared answer key marks the right choice from the notes field alone', async () => {
  const s = await parseOne(
    ['Screen type: GRADED KNOWLEDGE CHECK', 'Correct answer: B'].join('\n'),
    { body: ['Which is safest?', 'A. Guess.', 'B. Check first.', 'C. Ship it.'] },
  );
  eq('one question', s.questions.length, 1);
  eq('B is marked correct', s.questions[0].choices.find((c) => c.text === 'Check first.')?.correct, true);
});

await safe('dedicated feedback fields override the generic fallback text', async () => {
  const s = await parseOne(
    [
      'Screen type: GRADED KNOWLEDGE CHECK',
      'Correct answer: B',
      'Feedback correct: Correct. The request gives context, an outcome, and a constraint.',
      'Feedback incorrect: Revisit the four-part working brief.',
    ].join('\n'),
    { body: ['Which is safest?', 'A. Guess.', 'B. Check first.', 'C. Ship it.'] },
  );
  eq('feedbackCorrect from the notes field', s.questions[0].feedbackCorrect,
    'Correct. The request gives context, an outcome, and a constraint.');
  eq('feedbackIncorrect from the notes field', s.questions[0].feedbackIncorrect,
    'Revisit the four-part working brief.');
});

report();
