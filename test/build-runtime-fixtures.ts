/**
 * Generates the standalone course HTML for every runtime scenario into
 * test/tmp/, plus the manifest runner.js reads.
 */
import { mkdir, writeFile, rm, cp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStandaloneHtml } from '../src/core/export/package.ts';
import { emptyProject, emptyScreen } from '../src/shared/types.ts';
import type { CourseProject, Question, Screen } from '../src/shared/types.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'tmp');

function proj(screens: Screen[], mutate: (p: CourseProject) => void = () => {}): CourseProject {
  const p = emptyProject();
  p.settings.title = 'Runtime Test';
  p.screens = screens;
  mutate(p);
  return p;
}

/**
 * The smallest thing the player will accept as voice-over.
 *
 * The transcript now renders only where audio exists, so any scenario about
 * transcripts has to attach some. It never has to *play* — the assertions are
 * about what is rendered — so a header-only WAV keeps the fixtures tiny.
 */
const SILENT_WAV =
  'UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=';

function withVoiceOver(screen: Screen, project: CourseProject): Screen {
  const id = `${screen.id}-vo`;
  project.assets.push({ id, name: 'vo.wav', mime: 'audio/wav', data: SILENT_WAV });
  return Object.assign(screen, { audioAssetId: id });
}

function plain(id: string, title: string, kind: Screen['kind'] = 'concept'): Screen {
  return {
    ...emptyScreen(id, kind),
    title,
    number: id,
    blocks: [{ id: `${id}-b`, kind: 'paragraph', text: `Body of ${title}` }],
  };
}

function q(id: string, opts: Partial<Question> = {}): Question {
  return {
    id,
    prompt: `Prompt ${id}`,
    choices: [
      { id: `${id}-a`, text: 'Alpha', correct: true },
      { id: `${id}-b`, text: 'Bravo', correct: false },
    ],
    graded: true,
    feedbackCorrect: 'Right.',
    feedbackIncorrect: 'Wrong.',
    attempts: 1,
    weight: 1,
    ...opts,
  };
}

function quizScreen(id: string, questions: Question[], title = 'Quiz'): Screen {
  return { ...emptyScreen(id, 'quiz'), title, number: id, questions, gateContinue: true };
}

const scenarios: Record<string, CourseProject> = {
  // 1 — plain linear flow
  linear: proj([plain('s1', 'One'), plain('s2', 'Two'), plain('s3', 'Three')]),

  // 2 — single screen: first is also last
  single: proj([plain('s1', 'Only Screen')]),

  // 3 — gated quiz, one attempt
  gateQuiz: proj([plain('s1', 'Intro'), quizScreen('s2', [q('q1')]), plain('s3', 'End')], (p) => {
    p.settings.passingScore = 50;
  }),

  // 4 — unlimited attempts (attempts: 0) with a gate
  gateUnlimited: proj([
    plain('s1', 'Intro'),
    quizScreen('s2', [q('q1', { attempts: 0 })]),
    plain('s3', 'End'),
  ]),

  // 4b — unlimited attempts on a question with no correct answer at all
  gateUnlimitedNoKey: proj([
    quizScreen('s1', [
      q('q1', {
        attempts: 0,
        choices: [
          { id: 'q1-a', text: 'Alpha', correct: false },
          { id: 'q1-b', text: 'Bravo', correct: false },
        ],
      }),
    ]),
    plain('s2', 'End'),
  ]),

  // 5 — question with no correct answer marked
  noCorrect: proj([
    quizScreen('s1', [
      q('q1', {
        choices: [
          { id: 'q1-a', text: 'Alpha', correct: false },
          { id: 'q1-b', text: 'Bravo', correct: false },
        ],
      }),
    ]),
    plain('s2', 'End'),
  ]),

  // 6 — scoring across two graded questions
  scoring: proj(
    [quizScreen('s1', [q('q1'), q('q2')]), plain('s2', 'End')],
    (p) => {
      p.settings.passingScore = 80;
    },
  ),

  // 7 — tabs gate
  tabs: proj([
    {
      ...emptyScreen('s1', 'tabs'),
      title: 'Explore',
      number: 's1',
      gateContinue: true,
      tabs: [
        { id: 't1', label: 'First', body: 'Body one' },
        { id: 't2', label: 'Second', body: 'Body two' },
      ],
    },
    plain('s2', 'End'),
  ]),

  // 8 — branching with outcome screens and convergence
  branch: proj([
    plain('s1', 'Setup'),
    {
      ...emptyScreen('s2', 'branch'),
      title: 'Decide',
      number: 's2',
      gateContinue: true,
      branchOptions: [
        { id: 'o1', label: 'Path A', text: 'Escalate', targetScreenId: 's3' },
        { id: 'o2', label: 'Path B', text: 'Wait', targetScreenId: 's4' },
      ],
    },
    { ...plain('s3', 'Outcome A', 'branchOutcome') },
    { ...plain('s4', 'Outcome B', 'branchOutcome') },
    plain('s5', 'Converge', 'convergence'),
  ]),

  // 9 — branch option with no target: should fall through to the next screen
  branchNoTarget: proj([
    {
      ...emptyScreen('s1', 'branch'),
      title: 'Decide',
      number: 's1',
      gateContinue: true,
      branchOptions: [{ id: 'o1', label: 'Path A', text: 'Go', targetScreenId: '' }],
    },
    plain('s2', 'After'),
  ]),

  // 10 — reflection fields
  reflection: proj([
    {
      ...emptyScreen('s1', 'reflection'),
      title: 'Reflect',
      number: 's1',
      fields: [{ id: 'f1', prompt: 'What will you change?', placeholder: 'Type…' }],
    },
    plain('s2', 'End'),
  ]),

  // 11 — menu with free navigation off
  menuLocked: proj([plain('s1', 'One'), plain('s2', 'Two'), plain('s3', 'Three')], (p) => {
    p.settings.allowFreeNavigation = false;
  }),

  // 12 — menu with free navigation on
  menuFree: proj([plain('s1', 'One'), plain('s2', 'Two'), plain('s3', 'Three')], (p) => {
    p.settings.allowFreeNavigation = true;
  }),

  // 13 — no published screens at all
  empty: proj([{ ...plain('s1', 'Hidden'), published: false }]),

  // 14 — every screen is a branch outcome, so the linear flow is empty
  allOutcomes: proj([
    plain('s1', 'Outcome A', 'branchOutcome'),
    plain('s2', 'Outcome B', 'branchOutcome'),
  ]),

  // 15 — hostile content that must never become live markup
  xss: proj([
    {
      ...emptyScreen('s1', 'concept'),
      title: '<img src=x onerror="window.__XSS_TITLE__=1">',
      number: 's1',
      badge: '<img src=x onerror="window.__XSS_BADGE__=1">',
      heading: '<img src=x onerror="window.__XSS_HEADING__=1">',
      narration: '<img src=x onerror="window.__XSS_NARR__=1">',
      blocks: [
        { id: 'b1', kind: 'paragraph', text: '<img src=x onerror="window.__XSS_BLOCK__=1">' },
        { id: 'b2', kind: 'bullet', text: '<script>window.__XSS_BULLET__=1</script>' },
        { id: 'b3', kind: 'button', text: '<img src=x onerror="window.__XSS_BTN__=1">' },
      ],
      questions: [
        q('q1', {
          prompt: '<img src=x onerror="window.__XSS_PROMPT__=1">',
          choices: [
            { id: 'c1', text: '<img src=x onerror="window.__XSS_CHOICE__=1">', correct: true },
            { id: 'c2', text: 'Safe', correct: false },
          ],
        }),
      ],
      tabs: [{ id: 't1', label: '<img src=x onerror="window.__XSS_TAB__=1">', body: '<img src=x onerror="window.__XSS_TABBODY__=1">' }],
      fields: [{ id: 'f1', prompt: '<img src=x onerror="window.__XSS_FIELD__=1">', placeholder: '"><img src=x onerror="window.__XSS_PH__=1">' }],
      branchOptions: [{ id: 'o1', label: '<img src=x onerror="window.__XSS_PATH__=1">', text: 'x', targetScreenId: '' }],
    },
    plain('s2', 'End'),
  ], (p) => {
    p.settings.title = '<img src=x onerror="window.__XSS_COURSE__=1">';
  }),

  // 16 — an image asset
  image: proj(
    [{ ...plain('s1', 'With Image'), images: ['asset-1'] }, plain('s2', 'End')],
    (p) => {
      p.assets = [
        {
          id: 'asset-1',
          name: 'dot.png',
          mime: 'image/png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        },
      ];
    },
  ),

  // 17 — long course for progress-bar segment counting
  progress: proj(Array.from({ length: 8 }, (_, i) => plain(`s${i}`, `Screen ${i}`))),

  // 18 — transcript rendered open alongside its voice-over
  transcript: proj(
    [{ ...plain('s1', 'Narrated'), narration: 'THE-NARRATION-TEXT' }],
    (p) => {
      p.settings.showTranscript = true;
      p.screens[0] = withVoiceOver(p.screens[0], p);
    },
  ),

  // 19 — transcript behind a disclosure, but still present: hiding it outright
  // would leave the audio without a text alternative.
  noTranscript: proj(
    [{ ...plain('s1', 'Narrated'), narration: 'THE-NARRATION-TEXT' }],
    (p) => {
      p.settings.showTranscript = false;
      p.screens[0] = withVoiceOver(p.screens[0], p);
    },
  ),

  // 19b — a narrated screen with no voice-over recorded yet, which is what
  // every screen looks like straight after import. The script is production
  // metadata at this point and must not reach the learner.
  narrationNoAudio: proj(
    [{ ...plain('s1', 'Narrated'), narration: 'THE-NARRATION-TEXT' }],
    (p) => {
      p.settings.showTranscript = true;
    },
  ),

  // 19c — author-wired buttons: next, jump to a specific screen, and a
  // placeholder that must stay inert.
  buttons: proj([
    {
      ...plain('s1', 'First'),
      blocks: [
        { id: 'b-next', kind: 'button', text: 'Take me forward', action: { kind: 'next', target: '', newTab: true } },
        { id: 'b-goto', kind: 'button', text: 'Jump to the end', action: { kind: 'goto', target: 's3', newTab: true } },
        { id: 'b-dead', kind: 'button', text: 'Not wired up', action: { kind: 'none', target: '', newTab: true } },
      ],
    },
    plain('s2', 'Second'),
    plain('s3', 'Third'),
  ]),

  // 19d — a wired button on a gated screen must not become an escape hatch.
  buttonGated: proj([
    {
      ...quizScreen('s1', [q('q1')]),
      blocks: [
        { id: 'b-skip', kind: 'button', text: 'Skip ahead', action: { kind: 'next', target: '', newTab: true } },
      ],
    },
    plain('s2', 'Second'),
  ]),

  // 19e — captions over a voice-over: the CC bar, its toggle, and cue timing.
  captions: proj([
    { ...plain('s1', 'Narrated'),
      narration: 'First cue of the script. Second cue follows it. And a third to finish.' },
    plain('s2', 'Second'),
  ], (p) => {
    p.screens[0] = withVoiceOver(p.screens[0], p);
    p.screens[0].captions = [
      { id: 'c1', start: 0, end: 2, text: 'First cue of the script.' },
      { id: 'c2', start: 2, end: 4, text: 'Second cue follows it.' },
      { id: 'c3', start: 4, end: 6, text: 'And a third to finish.' },
    ];
  }),

  // 20 — ungated quiz: Continue must not be blocked
  ungatedQuiz: proj([
    { ...quizScreen('s1', [q('q1')]), gateContinue: false },
    plain('s2', 'End'),
  ]),

  // 21 — course-level resources: the topbar button, its panel, the links it lists.
  resources: proj([plain('s1', 'One'), plain('s2', 'Two')], (p) => {
    p.assets.push({ id: 'res-asset', name: 'handout.pdf', mime: 'application/pdf', data: 'AA==' });
    p.resources = [
      { id: 'res-1', title: 'Field Handout', assetId: 'res-asset', fileName: 'handout.pdf' },
    ];
  }),
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const names = Object.keys(scenarios);
for (const name of names) {
  await writeFile(join(out, `${name}.html`), buildStandaloneHtml(scenarios[name]));
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(names, null, 2));
await cp(join(here, 'runner.html'), join(out, 'runner.html'));
await cp(join(here, 'runner.js'), join(out, 'runner.js'));
console.log(`wrote ${names.length} scenarios to test/tmp/`);
