/**
 * The scored inference engine.
 *
 * Two things are being proved here, and they pull in opposite directions:
 *
 *   1. a well-formed storyboard produces NO review items — a report that cries
 *      wolf on a clean deck is worse than no report, because authors stop
 *      reading it;
 *   2. a storyboard with real problems produces exactly the right ones.
 *
 * So the clean-deck case is tested as carefully as the broken ones.
 */

import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { demoDeck, DEMO_TITLE } from './demo-deck.ts';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { REVIEW_THRESHOLD } from '../src/core/parser/infer.ts';
import { buildReport } from '../src/core/parser/analysis.ts';
import { emptyScreen, normalizeProject } from '../src/shared/types.ts';
import type { CourseProject, Screen } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

const panelSlide = (
  n: number,
  badge: string,
  title: string,
  onscreen: unknown[],
  opts: { notes?: string; pic?: string } = {},
) => ({
  shapes: [
    { text: String(n), x: 40, y: 30, w: 40, h: 30 },
    ...(badge ? [{ text: badge, x: 100, y: 30, w: 380, h: 30 }] : []),
    { text: title, x: 100, y: 70, w: 560, h: 40 },
    { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
    { text: onscreen, x: 100, y: 165, w: 420, h: 240 },
    ...(opts.notes
      ? [
          { text: 'VISUAL & INTERACTION NOTES', x: 100, y: 430, w: 340, h: 24 },
          { text: opts.notes, x: 100, y: 462, w: 860, h: 60 },
        ]
      : []),
    ...(opts.pic ? [{ pic: opts.pic, x: 580, y: 430, w: 200, h: 120 }] : []),
  ],
});

async function parse(slides: unknown[], opts: Record<string, unknown> = {}): Promise<CourseProject> {
  return buildProject(await readPptx(await makePptx(slides, opts)), 'test.pptx');
}

const codes = (s: Screen): string[] => (s.inference?.ambiguities ?? []).map((a) => a.code);
const has = (s: Screen, code: string): boolean => codes(s).includes(code);

// ---------------------------------------------------------------------------
group('clean deck raises nothing');

await safe('the demo storyboard needs no review', async () => {
  const project = buildProject(
    await readPptx(
      await makePptx(demoDeck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } }),
    ),
    'demo.pptx',
  );

  const flagged = project.screens.filter(
    (s) => s.inference!.confidence < REVIEW_THRESHOLD || s.inference!.ambiguities.length > 0,
  );
  check(
    'no screen needs review',
    flagged.length === 0,
    flagged.map((s) => `${s.number}: ${codes(s).join(',') || 'low confidence'}`).join(' | '),
  );

  const weakest = Math.min(...project.screens.map((s) => s.inference!.confidence));
  check('every screen is confidently classified', weakest >= 0.8, `weakest = ${weakest.toFixed(2)}`);

  // Provenance is the point of the exercise: a verdict with no stated reason
  // cannot be reviewed, only trusted.
  const unexplained = project.screens.filter((s) => s.inference!.evidence.length === 0);
  eq('every verdict cites its evidence', unexplained.length, 0);
});

await safe('an explicit badge outranks everything inferred', async () => {
  // Badge says content; the body is shaped exactly like a quiz. The author's
  // explicit label must still win — but the disagreement has to be reported.
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'CONTENT SCREEN', 'Some Teaching', [
      'Select the correct answer below.',
      'A) One',
      'B) Two',
      'C) Three',
    ]),
  ]);
  const s = project.screens[1];
  eq('badge wins the classification', s.kind, 'concept');
  check('but the conflict is reported', has(s, 'conflicting-signals'), codes(s).join(','));
});

// ---------------------------------------------------------------------------
group('assessment integrity');

await safe('a quiz with no answer key is an error', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'KNOWLEDGE CHECK', 'Check', [
      'Which option is right?',
      'A) One',
      'B) Two',
      'C) Three',
    ]),
  ]);
  const s = project.screens[1];
  eq('classified as a quiz', s.kind, 'quiz');
  check('missing key is flagged', has(s, 'missing-correct-answer'), codes(s).join(','));
  const severity = s.inference!.ambiguities.find((a) => a.code === 'missing-correct-answer')!.severity;
  // Everything else can ship and be fixed later; this one scores every learner
  // zero, so it is the single check allowed to be an error.
  eq('and flagged as an error, not a warning', severity, 'error');
});

await safe('a marked key clears the flag', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'KNOWLEDGE CHECK', 'Check', [
      'Which option is right?',
      '○ One',
      '● Two',
      '○ Three',
    ]),
  ]);
  const s = project.screens[1];
  check('no missing-key flag', !has(s, 'missing-correct-answer'), codes(s).join(','));
  check('the key was captured', s.questions[0].choices.some((c) => c.correct));
});

await safe('an answer key in the notes clears the flag', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'KNOWLEDGE CHECK', 'Check', ['Pick one.', 'A) One', 'B) Two', 'C) Three'], {
      notes: 'Correct = B.',
    }),
  ]);
  const s = project.screens[1];
  check('no missing-key flag', !has(s, 'missing-correct-answer'), codes(s).join(','));
  eq('B is the key', s.questions[0].choices[1].correct, true);
});

await safe('a question stated without its options is flagged', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'GRADED QUIZ', 'Assessment', [
      'Q1: What comes first? Q2: What comes next? Q3: What comes last?',
    ]),
  ]);
  const s = project.screens[1];
  check('prompts were recovered', s.questions.length >= 2, `${s.questions.length} questions`);
  check('the missing options are reported', has(s, 'no-options'), codes(s).join(','));
});

// ---------------------------------------------------------------------------
group('interactions that would render empty');

await safe('an explore screen with one item is flagged', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'EXPLORE (TABS)', 'Explore', ['▸ Only One', 'Its body copy.']),
  ]);
  const s = project.screens[1];
  eq('still classified as tabs', s.kind, 'tabs');
  check('thin interaction reported', has(s, 'thin-interaction'), codes(s).join(','));
});

await safe('a branch with an unresolvable target is flagged', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'BRANCHING SCENARIO', 'Decide', [
      'What now?',
      'PATH A — "Escalate"',
      'PATH B — "Wait"',
    ]),
    // Deliberately no outcome screens for A or B.
  ]);
  const s = project.screens[1];
  eq('two paths found', s.branchOptions.length, 2);
  check('unresolved targets reported', has(s, 'unresolved-branch'), codes(s).join(','));
});

await safe('resolvable branch targets raise nothing', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'BRANCHING SCENARIO', 'Decide', [
      'What now?',
      'PATH A — "Escalate"',
      'PATH B — "Wait"',
    ]),
    panelSlide(3, 'BRANCH OUTCOME', 'Path A Outcome', ['It went badly.']),
    panelSlide(4, 'BRANCH OUTCOME', 'Path B Outcome', ['It went well.']),
  ]);
  const s = project.screens[1];
  check('no unresolved flag', !has(s, 'unresolved-branch'), codes(s).join(','));
});

// ---------------------------------------------------------------------------
group('assets and unsupported content');

await safe('a reserved graphic with no image is reported', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'CONTENT SCREEN', 'Diagram', [
      'Here is how it works.',
      '[ screenshot: the handoff flow ]',
    ]),
  ]);
  const s = project.screens[1];
  check('image placeholder became an image block', s.blocks.some((b) => b.kind === 'image'));
  check('missing asset reported', has(s, 'missing-image'), codes(s).join(','));
  const a = s.inference!.ambiguities.find((x) => x.code === 'missing-image')!;
  // Informational, not a warning: the storyboard is not wrong, it simply could
  // not carry the file, and the author already knows they owe a graphic.
  eq('as info, not a warning', a.severity, 'info');
});

await safe('a video reference is reported', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'CONTENT SCREEN', 'Watch', ['Watch the overview.'], {
      notes: 'Embed the 90-second video here.',
    }),
  ]);
  check('media reference reported', has(project.screens[1], 'media-reference'), codes(project.screens[1]).join(','));
});

await safe('an empty slide is reported', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    { shapes: [{ text: '2', x: 40, y: 30, w: 40, h: 30 }] },
  ]);
  check('empty screen reported', has(project.screens[1], 'empty-screen'), codes(project.screens[1]).join(','));
});

// ---------------------------------------------------------------------------
group('confidence and alternatives');

await safe('plain prose is confidently a content screen', async () => {
  // The most common slide in any deck. It must NOT be flagged, or the review
  // list fills with the screens that were never in doubt.
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, '', 'The Three Moving Parts', [
      'Every handoff carries context, ownership and a deadline.',
      'Drop any one of them and the receiving team stalls.',
    ]),
  ]);
  const s = project.screens[1];
  eq('classified as concept', s.kind, 'concept');
  check(
    'above the review threshold',
    s.inference!.confidence >= REVIEW_THRESHOLD,
    s.inference!.confidence.toFixed(2),
  );
  eq('nothing to review', s.inference!.ambiguities.length, 0);
});

await safe('competing instructions produce low confidence and alternatives', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, '', 'Untitled', [
      'Click each icon to learn more.',
      'What would you do next?',
    ]),
  ]);
  const s = project.screens[1];
  check(
    'below the review threshold',
    s.inference!.confidence < REVIEW_THRESHOLD,
    s.inference!.confidence.toFixed(2),
  );
  check('low confidence reported', has(s, 'low-confidence'), codes(s).join(','));
  check(
    'the runner-up is offered as an alternative',
    s.inference!.alternatives.length > 0,
    s.inference!.alternatives.join(','),
  );
  check(
    'the alternative is not the chosen kind',
    !s.inference!.alternatives.includes(s.kind),
    s.inference!.alternatives.join(','),
  );
});

await safe('alternatives exclude also-rans', async () => {
  const project = buildProject(
    await readPptx(
      await makePptx(demoDeck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } }),
    ),
    'demo.pptx',
  );
  // A decisively badged screen has no genuine contenders; offering some anyway
  // would invite the author to change a correct answer.
  const quiz = project.screens.find((s) => s.number === '11')!;
  eq('a decisive verdict offers no alternatives', quiz.inference!.alternatives.length, 0);
});

// ---------------------------------------------------------------------------
group('persistence');

await safe('inference survives save and reopen', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'KNOWLEDGE CHECK', 'Check', ['Pick one.', 'A) One', 'B) Two']),
  ]);
  const reopened = normalizeProject(JSON.parse(JSON.stringify(project)));
  const before = project.screens[1].inference!;
  const after = reopened.screens[1].inference!;
  eq('confidence preserved', after.confidence, before.confidence);
  eq('evidence preserved', after.evidence, before.evidence);
  eq('ambiguity codes preserved', after.ambiguities.map((a) => a.code), before.ambiguities.map((a) => a.code));
  eq('reviewed flag preserved', after.reviewed, false);
});

await safe('the reviewed flag survives reopen', async () => {
  const project = await parse([panelSlide(1, 'INTRO', 'Start', ['Welcome.'])]);
  project.screens[0].inference!.reviewed = true;
  const reopened = normalizeProject(JSON.parse(JSON.stringify(project)));
  eq('still reviewed', reopened.screens[0].inference!.reviewed, true);
});

await safe('a hand-made screen carries no inference', async () => {
  // Nothing was inferred about it, so there is nothing to justify or review.
  const screen = emptyScreen('screen-x');
  eq('absent on creation', screen.inference, undefined);
  const reopened = normalizeProject({ settings: {}, screens: [screen] });
  eq('and still absent after a round trip', reopened.screens[0].inference, undefined);
});

await safe('a corrupt inference record does not break loading', async () => {
  const reopened = normalizeProject({
    settings: {},
    screens: [
      {
        id: 's1',
        title: 'X',
        inference: {
          confidence: 'not a number',
          evidence: 'not an array',
          alternatives: ['quiz', 'nonsense-kind', 42],
          ambiguities: [{ severity: 'catastrophic', code: 'x', message: 'm' }, null, 'junk'],
          reviewed: 'yes',
        },
      },
    ],
  });
  const inf = reopened.screens[0].inference!;
  eq('confidence coerced', inf.confidence, 0);
  eq('evidence coerced', inf.evidence, []);
  eq('unknown kinds dropped', inf.alternatives, ['quiz']);
  eq('bad severity defaults to warn', inf.ambiguities[0].severity, 'warn');
  eq('junk ambiguities dropped', inf.ambiguities.length, 1);
  eq('reviewed coerced', inf.reviewed, false);
});

// ---------------------------------------------------------------------------
group('import report');

await safe('the demo deck reports a clean bill of health', async () => {
  const project = buildProject(
    await readPptx(
      await makePptx(demoDeck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } }),
    ),
    'demo.pptx',
  );
  const rep = buildReport(project, demoDeck.length);
  eq('slide count carried through', rep.slideCount, 15);
  eq('one screen per slide', rep.screenCount, 15);
  // 15 slides, of which the designer appendix is held back from the course.
  eq('the appendix is held back', rep.publishedCount, 14);
  eq('nothing to review', rep.needsReview.length, 0);
  eq('no errors', rep.errorCount, 0);

  const tallied = rep.byKind.reduce((n, t) => n + t.count, 0);
  eq('every screen is counted exactly once', tallied, rep.screenCount);
  check(
    'tallies are ordered by frequency',
    rep.byKind.every((t, i) => i === 0 || rep.byKind[i - 1].count >= t.count),
    rep.byKind.map((t) => `${t.count} ${t.label}`).join(', '),
  );
});

await safe('problems are ordered worst-first', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    // info only
    panelSlide(2, 'CONTENT SCREEN', 'Diagram', ['Look.', '[ screenshot: the flow ]']),
    // warn
    panelSlide(3, 'EXPLORE (TABS)', 'Explore', ['▸ Only One', 'Body.']),
    // error
    panelSlide(4, 'KNOWLEDGE CHECK', 'Check', ['Pick one.', 'A) One', 'B) Two']),
  ]);
  const rep = buildReport(project);
  eq('three screens need review', rep.needsReview.length, 3);
  eq('the error comes first', rep.needsReview[0].worst, 'error');
  eq('and it is the quiz', rep.needsReview[0].title, 'Check');
  eq('info comes last', rep.needsReview[2].worst, 'info');
  eq('one error counted', rep.errorCount, 1);
});

await safe('a reviewed screen leaves the list', async () => {
  const project = await parse([
    panelSlide(1, 'INTRO', 'Start', ['Welcome.']),
    panelSlide(2, 'KNOWLEDGE CHECK', 'Check', ['Pick one.', 'A) One', 'B) Two']),
  ]);
  eq('flagged before review', buildReport(project).needsReview.length, 1);

  project.screens[1].inference!.reviewed = true;
  const after = buildReport(project);
  eq('gone after review', after.needsReview.length, 0);
  // The underlying problem has not been fixed, only acknowledged, so it must
  // still be counted — the author chose to ship it, and the tally is the record.
  eq('but the error is still counted', after.errorCount, 1);
});

await safe('hand-made screens never reach the review list', async () => {
  const project = await parse([panelSlide(1, 'INTRO', 'Start', ['Welcome.'])]);
  project.screens.push(emptyScreen('screen-manual'));
  const rep = buildReport(project);
  eq('two screens', rep.screenCount, 2);
  eq('nothing to review', rep.needsReview.length, 0);
});

report();
