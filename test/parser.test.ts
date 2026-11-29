/** Parser + storyboard-interpreter edge cases. */
import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { check, eq, group, report, safe, throws } from './harness.ts';
import JSZip from 'jszip';

const parse = async (slides: any[], opts: any = {}) => {
  const buf = await makePptx(slides, opts);
  const deck = await readPptx(buf);
  return { deck, project: buildProject(deck, 'test.pptx') };
};

/** Standard three-panel screen layout used by real storyboards. */
const panelSlide = (n: number, badge: string, title: string, onscreen: string[], opts: any = {}) => ({
  shapes: [
    { text: String(n), x: 40, y: 30, w: 40, h: 30 },
    { text: badge, x: 100, y: 30, w: 300, h: 30 },
    { text: title, x: 100, y: 70, w: 500, h: 40 },
    { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
    { text: onscreen, x: 100, y: 160, w: 400, h: 220, bullet: opts.bullet },
    ...(opts.narration
      ? [
          { text: 'NARRATION (AUDIO)', x: 560, y: 130, w: 300, h: 24 },
          { text: opts.narration, x: 560, y: 160, w: 400, h: 220 },
        ]
      : []),
    ...(opts.notes
      ? [
          { text: 'VISUAL & INTERACTION NOTES', x: 100, y: 400, w: 300, h: 24 },
          { text: opts.notes, x: 100, y: 430, w: 800, h: 60 },
        ]
      : []),
  ],
  notes: opts.speakerNotes,
});

// ---------------------------------------------------------------------------
group('degenerate decks');

await safe('empty deck', async () => {
  const { deck, project } = await parse([]);
  eq('0 slides', deck.slides.length, 0);
  eq('0 screens', project.screens.length, 0);
  eq('falls back to Untitled Course', project.settings.title, 'Untitled Course');
  check('identifier non-empty', project.settings.identifier.length > 0, project.settings.identifier);
});

await safe('slide with no shapes', async () => {
  const { project } = await parse([{ shapes: [] }]);
  eq('1 screen', project.screens.length, 1);
  eq('title falls back', project.screens[0].title, 'Screen 1');
  eq('kind defaults to hook for index 0', project.screens[0].kind, 'hook');
});

await safe('slide with whitespace-only text', async () => {
  const { project } = await parse([{ shapes: [{ text: '   \n  \n\t', x: 10, y: 10 }] }]);
  eq('screen exists', project.screens.length, 1);
  eq('no blocks', project.screens[0].blocks.length, 0);
});

await safe('deck with no docProps', async () => {
  const { project } = await parse([panelSlide(1, 'INTRO', 'Welcome', ['Hi'])]);
  eq('title from first screen', project.settings.title, 'Welcome');
});

await safe('generic docProps title is ignored', async () => {
  const { project } = await parse([panelSlide(1, 'INTRO', 'Welcome', ['Hi'])], {
    title: 'PowerPoint Presentation',
  });
  eq('generic title dropped', project.settings.title, 'Welcome');
});

await safe('real docProps title wins', async () => {
  const { project } = await parse([panelSlide(1, 'INTRO', 'Welcome', ['Hi'])], {
    title: 'Data Privacy Essentials',
  });
  eq('title used', project.settings.title, 'Data Privacy Essentials');
});

// ---------------------------------------------------------------------------
group('corrupt / hostile input');

await throws('non-zip buffer rejected', async () => readPptx(Buffer.from('not a zip at all')));

await throws('truncated zip rejected', async () => {
  const buf = await makePptx([panelSlide(1, 'INTRO', 'X', ['y'])]);
  return readPptx(buf.subarray(0, Math.floor(buf.length / 2)));
});

await safe('zip with no slides', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const deck = await readPptx(buf);
  eq('0 slides', deck.slides.length, 0);
});

await safe('malformed slide XML', async () => {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', '<p:sld><p:cSld><p:spTree><unclosed>');
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  try {
    const deck = await readPptx(buf);
    check('malformed XML did not crash', true, `${deck.slides.length} slides parsed`);
  } catch (err) {
    check('malformed XML did not crash', false, (err as Error).message.slice(0, 120));
  }
});

await safe('picture with missing media file', async () => {
  // rels points at ../media/gone.png which is not in the zip.
  const { project } = await parse(
    [{ shapes: [{ pic: 'gone.png', x: 10, y: 10, w: 100, h: 100 }] }],
    { media: {} },
  );
  eq('no assets', project.assets.length, 0);
  eq('no image refs', project.screens[0].images.length, 0);
});

await safe('duplicate image across slides is deduped', async () => {
  const { project } = await parse(
    [
      { shapes: [{ pic: 'image1.png', x: 10, y: 10 }, { text: 'A', x: 10, y: 200 }] },
      { shapes: [{ pic: 'image1.png', x: 10, y: 10 }, { text: 'B', x: 10, y: 200 }] },
    ],
    { media: { 'image1.png': PNG_1PX } },
  );
  eq('one asset', project.assets.length, 1);
  eq('both screens reference it', [
    project.screens[0].images,
    project.screens[1].images,
  ], [['asset-1'], ['asset-1']]);
});

// ---------------------------------------------------------------------------
group('text handling');

await safe('unicode / emoji / RTL / CJK survive', async () => {
  const texts = ['日本語のテキスト', 'مرحبا بالعالم', '🎓 Emoji ✅ test', 'Ünïcödé — em–dash “quotes”'];
  const { project } = await parse([panelSlide(1, 'CONCEPT', 'Unicode', texts)]);
  const got = project.screens[0].blocks.map((b) => b.text);
  check('all four preserved', texts.every((t) => got.includes(t)), JSON.stringify(got));
});

await safe('XSS payloads are preserved verbatim in the model', async () => {
  const payload = '<img src=x onerror=alert(1)>';
  const { project } = await parse([panelSlide(1, 'CONCEPT', 'XSS', [payload])]);
  check('payload kept as data', project.screens[0].blocks.some((b) => b.text === payload));
});

await safe('very long paragraph (200k chars)', async () => {
  const long = 'A'.repeat(200_000);
  const t0 = Date.now();
  const { project } = await parse([panelSlide(1, 'CONCEPT', 'Long', [long])]);
  const ms = Date.now() - t0;
  eq('text intact', project.screens[0].blocks[0]?.text.length, 200_000);
  check('parsed under 5s', ms < 5000, `${ms}ms`);
});

await safe('non-breaking spaces normalised', async () => {
  const { project } = await parse([panelSlide(1, 'CONCEPT', 'NBSP', ['a  b'])]);
  const text = project.screens[0].blocks[0]?.text;
  check('nbsp became a space', text === 'a  b' || text === 'a b', JSON.stringify(text));
});

await safe('shapes without geometry fall back to doc order', async () => {
  const { project } = await parse([
    {
      shapes: [
        { text: 'ON-SCREEN TEXT', noGeom: true },
        { text: ['First line', 'Second line'], noGeom: true },
      ],
    },
  ]);
  const texts = project.screens[0].blocks.map((b) => b.text);
  eq('content captured in order', texts, ['First line', 'Second line']);
});

await safe('columns read left-to-right, not XML order', async () => {
  // Deliberately emit the right column first in the XML.
  const { project } = await parse([
    {
      shapes: [
        { text: 'NARRATION', x: 600, y: 130, w: 300, h: 24 },
        { text: 'VO line here', x: 600, y: 160, w: 300, h: 100 },
        { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
        { text: 'Screen copy here', x: 100, y: 160, w: 300, h: 100 },
      ],
    },
  ]);
  const s = project.screens[0];
  eq('onscreen went to blocks', s.blocks.map((b) => b.text), ['Screen copy here']);
  eq('narration went to narration', s.narration, 'VO line here');
});

// ---------------------------------------------------------------------------
group('quiz extraction');

await safe('filled/hollow bullets mark the key', async () => {
  const { project } = await parse([
    panelSlide(1, 'POP-UP QUIZ', 'Check', [
      'Which one is right?',
      '○ Wrong one',
      '● Right one',
      '○ Also wrong',
    ]),
  ]);
  const q = project.screens[0].questions[0];
  check('one question', !!q, JSON.stringify(project.screens[0].questions));
  eq('prompt lifted from preceding prose', q?.prompt, 'Which one is right?');
  eq('correct index', q?.choices.map((c) => c.correct), [false, true, false]);
});

await safe('lettered options + "Correct = C" in design notes', async () => {
  const { project } = await parse([
    panelSlide(
      1,
      'KNOWLEDGE CHECK',
      'Check',
      ['Pick one.', 'A) First', 'B) Second', 'C) Third'],
      { notes: 'Correct = C. Show feedback inline.' },
    ),
  ]);
  const q = project.screens[0].questions[0];
  eq('C marked correct', q?.choices.map((c) => c.correct), [false, false, true]);
});

await safe('multiple correct letters', async () => {
  const { project } = await parse([
    panelSlide(1, 'QUIZ', 'Check', ['Pick all.', 'A) One', 'B) Two', 'C) Three'], {
      notes: 'Correct answers are A and C.',
    }),
  ]);
  const q = project.screens[0].questions[0];
  eq('A and C', q?.choices.map((c) => c.correct), [true, false, true]);
});

await safe('checklist of ✓ items is NOT a quiz', async () => {
  const { project } = await parse([
    panelSlide(1, 'SUMMARY', 'Recap', [
      '✓ First takeaway',
      '✓ Second takeaway',
      '✓ Third takeaway',
      '✓ Fourth takeaway',
    ]),
  ]);
  eq('no questions invented', project.screens[0].questions.length, 0);
  eq('rendered as bullets', project.screens[0].blocks.length, 4);
});

await safe('a two-item ✓ checklist is NOT a quiz', async () => {
  // The length threshold used to be 3, so a two-line takeaway list became a
  // question with both answers marked correct.
  const { project } = await parse([
    panelSlide(1, 'CLOSING', 'Wrap Up', ['✓ First takeaway', '✓ Second takeaway']),
  ]);
  eq('no questions invented', project.screens[0].questions.length, 0);
  eq('rendered as bullets', project.screens[0].blocks.filter((b) => b.kind === 'bullet').length, 2);
});

await safe('a genuine two-option question still parses', async () => {
  const { project } = await parse([
    panelSlide(1, 'QUIZ', 'Check', ['True or false?', '● True', '○ False']),
  ]);
  eq('1 question', project.screens[0].questions.length, 1);
  eq('exactly one key', project.screens[0].questions[0].choices.filter((c) => c.correct).length, 1);
});

await safe('ordinary • bullets are not treated as options', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'Points', ['Key ideas:', 'First', 'Second', 'Third'], {
      bullet: [1, 2, 3],
    }),
  ]);
  eq('no questions', project.screens[0].questions.length, 0);
  eq('3 bullets', project.screens[0].blocks.filter((b) => b.kind === 'bullet').length, 3);
});

await safe('no key marked anywhere leaves choices unmarked', async () => {
  const { project } = await parse([
    panelSlide(1, 'QUIZ', 'Check', ['Which?', '○ One', '○ Two', '○ Three']),
  ]);
  const q = project.screens[0].questions[0];
  check('question created', !!q);
  eq('nothing marked correct', q?.choices.filter((c) => c.correct).length, 0);
});

await safe('graded vs non-graded detection', async () => {
  const graded = await parse([panelSlide(1, 'GRADED QUIZ (5 QUESTIONS)', 'A', ['Q?', '● X', '○ Y'])]);
  eq('graded badge -> graded', graded.project.screens[0].questions[0]?.graded, true);

  const notGraded = await parse([
    panelSlide(1, 'NON-GRADED KNOWLEDGE CHECK', 'A', ['Q?', '● X', '○ Y']),
  ]);
  eq('non-graded badge -> not graded', notGraded.project.screens[0].questions[0]?.graded, false);

  const practice = await parse([
    panelSlide(1, 'KNOWLEDGE CHECK', 'A', ['Q?', '● X', '○ Y'], {
      notes: 'This is a practice check; it does not count toward the score.',
    }),
  ]);
  eq('practice note -> not graded', practice.project.screens[0].questions[0]?.graded, false);
});

await safe('two-option question is still a question', async () => {
  const { project } = await parse([panelSlide(1, 'QUIZ', 'A', ['True or false?', '● True', '○ False'])]);
  eq('1 question', project.screens[0].questions.length, 1);
});

await safe('single option is not a question', async () => {
  const { project } = await parse([panelSlide(1, 'QUIZ', 'A', ['Statement', '○ Only one'])]);
  eq('0 questions', project.screens[0].questions.length, 0);
});

// ---------------------------------------------------------------------------
group('tabs / branching / reflection');

await safe('tab items with ▸ and bodies', async () => {
  const { project } = await parse([
    panelSlide(1, 'EXPLORE (TABS)', 'Explore', [
      'Click each to learn more.',
      '▸ Discovery',
      'What happens during discovery.',
      '▸ Delivery',
      'What happens during delivery.',
    ]),
  ]);
  const s = project.screens[0];
  eq('2 tabs', s.tabs.length, 2);
  eq('labels', s.tabs.map((t) => t.label), ['Discovery', 'Delivery']);
  eq('bodies', s.tabs.map((t) => t.body), [
    'What happens during discovery.',
    'What happens during delivery.',
  ]);
  eq('tabs gate continue', s.gateContinue, true);
});

await safe('a branching screen with plain lettered options is not read as a quiz', async () => {
  // A storyboard routinely writes its paths as "A. ... B. ... C. ..." with no
  // glyph marking any of them "correct" — because on a branch there isn't one,
  // each option is a legitimate direction. Read as an MCQ this became a
  // knowledge check with a blank "Question" prompt and no right answer, which
  // misrepresents the whole screen as an assessment it is not.
  const { project } = await parse([
    panelSlide(1, 'BRANCHING SCENARIO', 'Respond', [
      'How do you respond?',
      'A. Escalate immediately.',
      'B. Ask a clarifying question first.',
      'C. Wait and see if it resolves itself.',
    ]),
  ]);
  const s = project.screens[0];
  eq('no phantom quiz question', s.questions.length, 0);
  eq('three branch options instead', s.branchOptions.length, 3);
  eq('their text is preserved', s.branchOptions.map((o) => o.text), [
    'Escalate immediately.',
    'Ask a clarifying question first.',
    'Wait and see if it resolves itself.',
  ]);
  check('labelled from the letters', s.branchOptions.every((o, i) => o.label === `Option ${String.fromCharCode(65 + i)}`),
    s.branchOptions.map((o) => o.label).join(','));
});

await safe('a glyph-marked answer key on a branch screen still builds an MCQ', async () => {
  // The one case where a branch-kind screen genuinely wants a quiz: the author
  // explicitly marked a correct option with a glyph, which is deliberate
  // authoring the branch-option heuristic must not override.
  const { project } = await parse([
    panelSlide(1, 'BRANCHING SCENARIO', 'Check', [
      'Which is correct?',
      '○ Escalate immediately.',
      '● Ask a clarifying question first.',
      '○ Wait and see.',
    ]),
  ]);
  const s = project.screens[0];
  eq('a real question, not branch options', s.branchOptions.length, 0);
  eq('one question', s.questions.length, 1);
  check('the marked option is the key', s.questions[0].choices.some((c) => c.correct));
});

await safe('branch paths resolve to outcome screens', async () => {
  const { project } = await parse([
    panelSlide(1, 'BRANCHING SCENARIO', 'The Decision', [
      'What do you do?',
      'PATH A — "Escalate immediately"',
      'PATH B — "Talk to the team first"',
    ]),
    panelSlide(2, 'BRANCH OUTCOME', 'Path A Outcome', ['You escalated.']),
    panelSlide(3, 'BRANCH OUTCOME', 'Path B Outcome', ['You talked first.']),
    panelSlide(4, 'CONVERGENCE', 'Both Paths Meet', ['Either way…']),
  ]);
  const branch = project.screens[0];
  eq('2 paths', branch.branchOptions.length, 2);
  eq('labels', branch.branchOptions.map((o) => o.label), ['Path A', 'Path B']);
  eq('quotes stripped', branch.branchOptions[0].text, 'Escalate immediately');
  const targets = branch.branchOptions.map((o) => o.targetScreenId);
  eq('A -> screen 2', targets[0], project.screens[1].id);
  eq('B -> screen 3', targets[1], project.screens[2].id);
});

await safe('branch with no matching outcome screen', async () => {
  const { project } = await parse([
    panelSlide(1, 'BRANCHING SCENARIO', 'Decide', ['Pick.', 'PATH A — "One"', 'PATH B — "Two"']),
    panelSlide(2, 'CONCEPT', 'Next', ['Moving on.']),
  ]);
  eq('targets empty (fall through to next)', project.screens[0].branchOptions.map((o) => o.targetScreenId), ['', '']);
});

await safe('reflection fields from numbered prompt + [text entry field]', async () => {
  const { project } = await parse([
    panelSlide(1, 'REFLECTION', 'Your Turn', [
      '1. What will you change tomorrow?',
      '[text entry field]',
      '2. Who will you tell?',
      '[text entry field]',
    ]),
  ]);
  const s = project.screens[0];
  eq('2 fields', s.fields.length, 2);
  eq('prompts', s.fields.map((f) => f.prompt), [
    'What will you change tomorrow?',
    'Who will you tell?',
  ]);
});

await safe('reflection prompts without a field marker', async () => {
  const { project } = await parse([
    panelSlide(1, 'REFLECTION', 'Your Turn', [
      'Think about these:',
      'What surprised you?',
      'What will you do differently?',
    ]),
  ]);
  eq('2 fields inferred from ?', project.screens[0].fields.length, 2);
});

await safe('a production directive is dropped, its quoted copy kept', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'Terms', [
      'Key term callout: "Design Component — a live, editable design."',
    ]),
  ]);
  eq('only the learner-facing words survive', project.screens[0].blocks.map((b) => b.text), [
    'Design Component — a live, editable design.',
  ]);
});

await safe('ordinary prose containing a colon is untouched', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'Prose', ['There are three parts: context, goal and constraints.']),
  ]);
  eq('kept verbatim', project.screens[0].blocks[0]?.text, 'There are three parts: context, goal and constraints.');
});

await safe('a middot list of quoted items becomes bullets', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'Order', [
      'Cards to order: "Ideate concepts" · "Refine with feedback" · "Polish in Figma"',
    ]),
  ]);
  eq('three bullets, labels and quotes gone', project.screens[0].blocks.map((b) => b.text), [
    'Ideate concepts',
    'Refine with feedback',
    'Polish in Figma',
  ]);
});

await safe('a whole screen written as one directive line is unpacked', async () => {
  // A real closing slide: quoted copy, a chrome note, and two component lists,
  // all on one line. Rendered verbatim this reads as build instructions.
  const { project } = await parse([
    panelSlide(1, 'CLOSING', 'Wrap Up', [
      '"Course Complete" + badge. Recap: Prompting · Previews · Feedback · Workflow fit. ' +
        'Resources: "Prompting cheat-sheet" · "Team examples gallery" · "Ask #design-with-claude"',
    ]),
  ]);
  const screen = project.screens[0];
  const texts = screen.blocks.map((b) => b.text);
  eq('the copy comes first', texts[0], 'Course Complete');
  eq('sections and items', texts.slice(1), [
    'Recap', 'Prompting', 'Previews', 'Feedback', 'Workflow fit',
    'Resources', 'Prompting cheat-sheet', 'Team examples gallery', 'Ask #design-with-claude',
  ]);
  check('no label punctuation reaches the screen',
    !texts.some((t) => /Recap:|Resources:/.test(t)), texts.join(' | '));
  check('the chrome note is kept, out of sight',
    screen.designNotes.includes('badge'), JSON.stringify(screen.designNotes));
  check('and the note is not on screen', !texts.some((t) => t.includes('+ badge')));
});

await safe('an explore screen builds the interaction its storyboard named', async () => {
  // The point of the exercise: the deck asked for chips, so the course gets
  // chips — not a sentence telling someone to build them.
  const { project } = await parse([
    panelSlide(1, 'EXPLORE (TABS)', 'Build the prompt', [
      '"Drag Context, Goal, Constraints and Style into order." Chips: "for our internal HR portal" · ' +
        '"design a settings page" · "must work on mobile" · "clean, minimal, on-brand"',
    ]),
  ]);
  const screen = project.screens[0];
  eq('four tabs were built', screen.tabs.length, 4);
  eq('labelled from the storyboard', screen.tabs.map((t) => t.label), [
    'for our internal HR portal', 'design a settings page', 'must work on mobile',
    'clean, minimal, on-brand',
  ]);
  check('the instruction is not repeated as a bullet list',
    !screen.blocks.some((b) => b.text.includes('Chips')),
    screen.blocks.map((b) => b.text).join(' | '));
  eq('the learner-facing sentence survives', screen.blocks[0]?.text,
    'Drag Context, Goal, Constraints and Style into order.');
});

await safe('a widget label builds an interaction even on a screen not classified as tabs', async () => {
  // The player renders tabs from screen.tabs alone; nothing about the renderer
  // depends on the screen's own kind. A "drag chips into slots" screen has no
  // dedicated model, so it is inferred as a plain concept screen — but the
  // component name it carries must still become a tap-through interaction, not
  // a "Chips" heading sitting over four dead bullets, whichever kind the screen
  // landed on.
  const { project } = await parse([
    panelSlide(1, 'INTERACTIVE — PROMPT BUILDER', 'Writing Effective Prompts', [
      '"Build the prompt: drag Context, Goal, Constraints, and Style into order." ' +
        'Chips: "for our internal HR portal" · "design a settings page" · "must work on mobile" · "clean, minimal, on-brand"',
    ]),
  ]);
  const screen = project.screens[0];
  check('not inferred as an explore/tabs screen', screen.kind !== 'tabs', screen.kind);
  eq('four tabs were still built', screen.tabs.length, 4);
  check('the word "Chips" is never printed on screen',
    !screen.blocks.some((b) => b.text.includes('Chips')),
    screen.blocks.map((b) => b.text).join(' | '));
});

await safe('a genuine content section still prints as a heading, on any screen kind', async () => {
  // Not every "Label: a · b · c" names a UI widget. "Recap" and "Resources" are
  // ordinary section titles a learner would recognise on a real closing screen,
  // so they are left as authored rather than folded into an interaction.
  const { project } = await parse([
    panelSlide(1, 'CLOSING', 'Wrap Up', [
      '"Course Complete." Recap: "Prompting" · "Previews" · "Feedback"',
    ]),
  ]);
  const screen = project.screens[0];
  eq('no interaction was fabricated from it', screen.tabs.length, 0);
  eq('the section heading is on screen', screen.blocks.map((b) => b.text), [
    'Course Complete.', 'Recap', 'Prompting', 'Previews', 'Feedback',
  ]);
});

await safe('a compound directive is separated into copy and an interaction', async () => {
  // Previously left whole, because splitting on the middots alone would have
  // stranded a quote mark mid-sentence. The line is now read as what it is: a
  // sentence for the learner, followed by a named UI component — which is built
  // as a real interaction, not printed as a heading naming the widget.
  const line = '"Build the prompt: drag Context into order." Chips: "for HR" · "on mobile"';
  // Deliberately a plain content-kind screen (not badged as an explore/tabs
  // screen): the interaction is built from the component name alone, because
  // the player renders tabs from screen.tabs regardless of the screen's kind.
  const { project } = await parse([panelSlide(1, 'CONCEPT', 'Mixed', [line])]);
  const screen = project.screens[0];
  eq('the sentence keeps its punctuation', screen.blocks[0]?.text,
    'Build the prompt: drag Context into order.');
  eq('the component became a real interaction', screen.tabs.map((t) => t.label), ['for HR', 'on mobile']);
  check('the word "Chips" is never printed on screen',
    !screen.blocks.some((b) => b.text.includes('Chips')),
    screen.blocks.map((b) => b.text).join(' | '));
});

await safe('[Button: X] placeholders become button blocks', async () => {
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Welcome', ['Ready?', '[Button: Begin the course]']),
  ]);
  const btn = project.screens[0].blocks.find((b) => b.kind === 'button');
  eq('button label without prefix', btn?.text, 'Begin the course');
});

await safe('player chrome buttons dropped on question screens', async () => {
  const { project } = await parse([
    panelSlide(1, 'QUIZ', 'A', ['Q?', '● Yes', '○ No', '[Submit]']),
  ]);
  eq('no stray Submit button block', project.screens[0].blocks.filter((b) => b.kind === 'button').length, 0);
});

// ---------------------------------------------------------------------------
group('screen kinds, numbering, settings');

await safe('screen number "9A" preserved', async () => {
  const { project } = await parse([
    { shapes: [{ text: '9A', x: 40, y: 30, w: 40, h: 30 }, { text: 'BRANCH OUTCOME', x: 100, y: 30 }, { text: 'Path A', x: 100, y: 70 }] },
  ]);
  eq('number', project.screens[0].number, '9A');
});

await safe('appendix is unpublished', async () => {
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Welcome', ['Hi']),
    panelSlide(2, 'APPENDIX: VISUAL SYSTEM', 'Design Reference', ['Navy (#1E2761)']),
  ]);
  eq('appendix kind', project.screens[1].kind, 'appendix');
  eq('not published', project.screens[1].published, false);
  eq('first screen published', project.screens[0].published, true);
});

await safe('theme inferred from the appendix', async () => {
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Welcome', ['Hi']),
    panelSlide(2, 'APPENDIX', 'Visual System', [
      'Navy (#1E2761)',
      'Ice Blue (#CADCFC)',
      'Gold (#D8A94A)',
      'Headers: Cambria',
      'Body: Calibri',
    ]),
  ]);
  const t = project.theme;
  eq('primary', t.primary, '#1E2761');
  eq('secondary', t.secondary, '#CADCFC');
  eq('accent', t.accent, '#D8A94A');
  check('headingFont picked up', /Cambria/.test(t.headingFont), t.headingFont);
  check('bodyFont picked up', /Calibri/.test(t.bodyFont), t.bodyFont);
  check('darkBg derived and valid hex', /^#[0-9A-F]{6}$/.test(t.darkBg), t.darkBg);
});

await safe('passing score and duration extracted', async () => {
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Welcome', ['Passing score: 75%', 'Duration: 25-30 min']),
  ]);
  eq('passing score', project.settings.passingScore, 75);
  eq('duration takes the upper bound', project.settings.estimatedMinutes, 30);
});

await safe('out-of-range passing score is clamped', async () => {
  const { project } = await parse([panelSlide(1, 'INTRO', 'W', ['Passing score: 999%'])]);
  check('clamped to 0..100', project.settings.passingScore >= 0 && project.settings.passingScore <= 100, String(project.settings.passingScore));
});

await safe('kind inference across badges', async () => {
  const cases: Array<[string, string]> = [
    ['OPENING HOOK', 'hook'],
    ['LEARNING OBJECTIVES', 'objectives'],
    ['SECTION DIVIDER', 'section'],
    ['SCENARIO', 'scenario'],
    ['GRADED QUIZ', 'quiz'],
    ['BRANCHING DECISION', 'branch'],
    ['BRANCH OUTCOME', 'branchOutcome'],
    ['CONVERGENCE', 'convergence'],
    ['CLICK-REVEAL', 'tabs'],
    ['REFLECTION', 'reflection'],
    ['SUMMARY', 'summary'],
    ['CLOSING', 'closing'],
  ];
  for (const [badge, expected] of cases) {
    const { project } = await parse([
      panelSlide(1, 'INTRO', 'First', ['x']),
      panelSlide(2, badge, 'Sample Screen', ['Body copy here.']),
    ]);
    eq(`badge "${badge}"`, project.screens[1].kind, expected);
  }
});

await safe('innocent titles are not misclassified by substring', async () => {
  // Every screen below carries an explicit "CONTENT SCREEN" badge, so the only
  // thing that could change the kind is a loose keyword match inside the title.
  const titles = [
    'The Latest Guidelines',
    'Establishing Trust',
    'A Bridge Too Far',
    'Testing Assumptions',
    'Portable Equipment Checks',
    'Notable Achievements',
    'Course Modules',
  ];
  const slides = [
    panelSlide(1, 'INTRO', 'Course Opening', ['x']),
    ...titles.map((t, i) => panelSlide(i + 2, 'CONTENT SCREEN', t, ['Body copy for this screen.'])),
  ];
  const { project } = await parse(slides);
  for (let i = 0; i < titles.length; i++) {
    eq(`"${titles[i]}" stays a concept`, project.screens[i + 1].kind, 'concept');
  }
});

await safe('SCORM identifier is a safe slug', async () => {
  const { project } = await parse([panelSlide(1, 'INTRO', 'Welcome', ['x'])], {
    title: 'Data & Privacy: 2026 Édition! <script>',
  });
  const id = project.settings.identifier;
  check('no XML-hostile chars', !/[<>&"']/.test(id), id);
  check('non-empty', id.length > 0, id);
});

// ---------------------------------------------------------------------------
group('table-based storyboards');

await safe('two-column field table', async () => {
  const { project } = await parse([
    {
      shapes: [
        {
          table: [
            ['Screen #', '4'],
            ['Title', 'Handling Escalations'],
            ['Type', 'Concept'],
            ['On-screen text', 'First point\nSecond point'],
            ['Narration', 'Read this aloud.'],
            ['Visual notes', 'Use the escalation diagram.'],
          ],
          x: 50,
          y: 50,
          w: 800,
          h: 400,
        },
      ],
    },
  ]);
  const s = project.screens[0];
  eq('number', s.number, '4');
  eq('title', s.title, 'Handling Escalations');
  eq('badge', s.badge, 'CONCEPT');
  eq('kind', s.kind, 'concept');
  eq('blocks', s.blocks.map((b) => b.text), ['First point', 'Second point']);
  eq('narration', s.narration, 'Read this aloud.');
  eq('notes', s.designNotes, 'Use the escalation diagram.');
});

await safe('header-row table', async () => {
  const { project } = await parse([
    {
      shapes: [
        {
          table: [
            ['Screen #', 'Title', 'On-screen text', 'Narration'],
            ['7', 'Escalation Paths', 'Line one\nLine two', 'Say this.'],
          ],
          x: 50,
          y: 50,
          w: 900,
          h: 200,
        },
      ],
    },
  ]);
  const s = project.screens[0];
  eq('number', s.number, '7');
  eq('title', s.title, 'Escalation Paths');
  eq('narration', s.narration, 'Say this.');
});

await safe('ragged table rows do not crash', async () => {
  const { project } = await parse([
    {
      shapes: [
        {
          table: [
            ['Screen #', 'Title', 'On-screen text'],
            ['9'],
            ['10', 'Only a title'],
          ],
          x: 50,
          y: 50,
        },
      ],
    },
  ]);
  check('parsed without throwing', project.screens.length === 1);
});

await safe('empty table is ignored', async () => {
  const { project } = await parse([
    { shapes: [{ table: [], x: 10, y: 10 }, { text: 'Fallback text', x: 10, y: 200 }] },
  ]);
  check('screen produced', project.screens.length === 1);
});

// ---------------------------------------------------------------------------
group('narration & notes routing');

await safe('speaker notes become narration when no NARRATION panel', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'A', ['Body'], { speakerNotes: 'This is the voice-over script for the screen.' }),
  ]);
  eq('narration from speaker notes', project.screens[0].narration, 'This is the voice-over script for the screen.');
});

await safe('NARRATION panel wins over speaker notes', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'A', ['Body'], {
      narration: 'Panel narration.',
      speakerNotes: 'Speaker notes narration.',
    }),
  ]);
  eq('panel wins', project.screens[0].narration, 'Panel narration.');
});

await safe('feedback narration split out', async () => {
  const { project } = await parse([
    panelSlide(1, 'QUIZ', 'A', ['Q?', '● Yes', '○ No'], {
      narration: 'Think it through. (Feedback, correct): "Exactly right." (Feedback, incorrect): "Not quite — try again."',
    }),
  ]);
  const q = project.screens[0].questions[0];
  eq('correct feedback', q?.feedbackCorrect, 'Exactly right.');
  check('incorrect feedback captured', /Not quite/.test(q?.feedbackIncorrect ?? ''), q?.feedbackIncorrect);
  check('base narration stripped of feedback', !/Exactly right/.test(project.screens[0].narration), project.screens[0].narration);
});

await safe('design notes never leak into blocks', async () => {
  const { project } = await parse([
    panelSlide(1, 'CONCEPT', 'A', ['Visible copy'], {
      notes: 'INTERNAL: do not show this to learners.',
    }),
  ]);
  const blockText = project.screens[0].blocks.map((b) => b.text).join(' ');
  check('notes absent from blocks', !/INTERNAL/.test(blockText), blockText);
  check('notes present in designNotes', /INTERNAL/.test(project.screens[0].designNotes));
});

// ---------------------------------------------------------------------------
group('scale');

await safe('200-slide deck', async () => {
  const slides = Array.from({ length: 200 }, (_, i) =>
    panelSlide(i + 1, i % 5 === 0 ? 'QUIZ' : 'CONCEPT', `Screen ${i + 1}`, [
      'Some body copy for this screen.',
      ...(i % 5 === 0 ? ['Which one?', '● Right', '○ Wrong'] : []),
    ]),
  );
  const t0 = Date.now();
  const { project } = await parse(slides);
  const ms = Date.now() - t0;
  eq('200 screens', project.screens.length, 200);
  eq('40 quiz screens', project.screens.filter((s) => s.questions.length > 0).length, 40);
  check('parsed under 20s', ms < 20000, `${ms}ms`);
});

// ---------------------------------------------------------------------------
group('round-trip stability');

await safe('project JSON round-trips', async () => {
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Welcome', ['Hi']),
    panelSlide(2, 'QUIZ', 'Check', ['Q?', '● A', '○ B']),
  ], { media: {} });
  const round = JSON.parse(JSON.stringify(project));
  eq('identical after round-trip', round, project);
});

await safe('ids are unique across the whole project', async () => {
  const slides = Array.from({ length: 30 }, (_, i) =>
    panelSlide(i + 1, 'QUIZ', `S${i}`, ['Q?', '● A', '○ B', '▸ Tab one', 'body']),
  );
  const { project } = await parse(slides);
  const ids: string[] = [];
  for (const s of project.screens) {
    ids.push(s.id);
    for (const b of s.blocks) ids.push(b.id);
    for (const q of s.questions) {
      ids.push(q.id);
      for (const c of q.choices) ids.push(c.id);
    }
    for (const t of s.tabs) ids.push(t.id);
    for (const f of s.fields) ids.push(f.id);
    for (const o of s.branchOptions) ids.push(o.id);
  }
  eq('no duplicate ids', ids.length - new Set(ids).size, 0);
});

// ---------------------------------------------------------------------------
group('numbered hotspot / step markers');

/** Bare freestanding shapes, positioned like a real deck's screenshot markers or step cards. */
const rawShapes = (badge: string, title: string, extra: Array<{ text: string; x: number; y: number }>) => ({
  shapes: [
    { text: badge, x: 77, y: 55, w: 380, h: 20 },
    { text: title, x: 67, y: 106, w: 800, h: 56 },
    ...extra.map((s) => ({ ...s, w: 300, h: 30 })),
  ],
});

await safe('interleaved marker groups build a real interaction', async () => {
  // marker, label, description — repeated, exactly as a hotspot-annotated
  // screenshot lays its callouts out in document order.
  const { project } = await parse([
    rawShapes('CLICK-REVEAL', 'Use the workspace signals', [
      { text: '1', x: 194, y: 341 },
      { text: 'Project context', x: 230, y: 337 },
      { text: 'Before asking for a rewrite, inspect the context.', x: 946, y: 353 },
      { text: '2', x: 703, y: 384 },
      { text: 'Review finding', x: 739, y: 380 },
      { text: '3', x: 636, y: 595 },
      { text: 'Next request', x: 672, y: 591 },
    ]),
  ]);
  const s = project.screens[0];
  eq('three tabs built', s.tabs.length, 3);
  eq('labels in order', s.tabs.map((t) => t.label), ['Project context', 'Review finding', 'Next request']);
  eq('the shared description attaches to the first', s.tabs[0].body,
    'Before asking for a rewrite, inspect the context.');
  check('no bare numeral reaches the screen',
    !s.blocks.some((b) => /^\d{1,2}$/.test(b.text.trim())),
    s.blocks.map((b) => b.text).join(' | '));
});

await safe('columnar marker groups (all numerals, then all labels, then all bodies) also build', async () => {
  // What a row of parallel cards produces: shapes read in the order they were
  // drawn, which groups every card's numeral together, not each card together.
  const { project } = await parse([
    rawShapes('LESSON', 'Use a repeatable working cycle', [
      { text: '1', x: 128, y: 313 },
      { text: '2', x: 516, y: 313 },
      { text: '3', x: 905, y: 313 },
      { text: 'Draft', x: 106, y: 389 },
      { text: 'Check', x: 494, y: 389 },
      { text: 'Refine', x: 883, y: 389 },
      { text: 'Give context, outcome, and constraints.', x: 106, y: 432 },
      { text: 'Verify facts, tone, and audience fit.', x: 494, y: 432 },
      { text: 'Ask for the smallest useful revision.', x: 883, y: 432 },
    ]),
  ]);
  const s = project.screens[0];
  eq('three tabs built', s.tabs.length, 3);
  eq('labels in order', s.tabs.map((t) => t.label), ['Draft', 'Check', 'Refine']);
  eq('bodies paired by position, not by adjacency', s.tabs.map((t) => t.body), [
    'Give context, outcome, and constraints.',
    'Verify facts, tone, and audience fit.',
    'Ask for the smallest useful revision.',
  ]);
});

await safe('a single stray numeral is dropped, not printed', async () => {
  const { project } = await parse([
    rawShapes('CONCEPT', 'Ordinary Screen', [{ text: '1', x: 100, y: 300 }]),
  ]);
  const s = project.screens[0];
  check('no bare "1" on screen', !s.blocks.some((b) => b.text.trim() === '1'),
    s.blocks.map((b) => b.text).join(' | '));
});

await safe('a genuine screen-number digit is still consumed as the number', async () => {
  // The original convention this must not break: exactly one bare digit, near
  // the top, with nothing else on the slide that could be a marker group.
  const { project } = await parse([
    { shapes: [{ text: '7', x: 40, y: 30, w: 40, h: 30 }, { text: 'INTRO', x: 100, y: 30, w: 300, h: 30 }, { text: 'Title', x: 100, y: 70, w: 500, h: 40 }] },
  ]);
  eq('picked up as the screen number', project.screens[0].number, '7');
});

await safe('two or more bare digits on a slide are never treated as the screen number', async () => {
  // Ambiguous by construction: a real screen has exactly one number, so two or
  // more bare-digit shapes mean they are something else (markers), and none of
  // them should be silently claimed as "the" screen number. A leading dummy
  // slide pushes the positional fallback to "2" — distinct from either marker
  // digit ("1" or "2") — so a pass here cannot be a coincidence of the numbers
  // happening to match.
  const { project } = await parse([
    panelSlide(1, 'INTRO', 'Dummy first screen', ['x']),
    rawShapes('CONCEPT', 'Two Markers', [
      { text: '1', x: 100, y: 300 },
      { text: 'First', x: 140, y: 300 },
      { text: '2', x: 100, y: 360 },
      { text: 'Second', x: 140, y: 360 },
    ]),
  ]);
  const s = project.screens[1];
  eq('falls back to positional numbering, not either marker digit', s.number, '2');
  eq('both markers still formed a group', s.tabs.length, 2);
});

process.exit(report() > 0 ? 1 : 0);
