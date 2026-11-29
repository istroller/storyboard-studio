/**
 * Gemini Notebook → Storyboard Studio.
 *
 * Gemini Notebook has no API an outside site can call, so the hand-off is a
 * prompt the author copies into their notebook and an answer they paste back.
 * This module owns both ends of that hand-off:
 *
 *   buildGeminiPrompt()       the instructions: Action Mapping rules plus a JSON
 *                             storyboard format the importer can read
 *   parseGeminiStoryboard()   the answer → a CourseProject of simulation screens,
 *                             with errors that say what to fix, and warnings for
 *                             design problems worth a second look
 *
 * Like the rest of core/, it is pure: no IO, no network, no React.
 */
import type { CourseProject, Question, Screen, TextBlock } from '../../shared/types.ts';
import { DEFAULT_SETTINGS, DEFAULT_THEME, emptyScreen, normalizeProject } from '../../shared/types.ts';

// ---------------------------------------------------------------- prompt

export interface PromptOptions {
  courseTitle: string;
  audience: string;
  performanceGoal: string;
  caseCount: number;
  /** What the sources are called in feedback, e.g. "the SOP" or "SOP-P2P-07". */
  sourceName: string;
  extraNotes?: string;
}

export const DEFAULT_PROMPT_OPTIONS: PromptOptions = {
  courseTitle: '',
  audience: '',
  performanceGoal: '',
  caseCount: 5,
  sourceName: 'the SOP',
  extraNotes: '',
};

export function buildGeminiPrompt(o: PromptOptions): string {
  const n = Math.max(1, Math.min(10, Math.round(o.caseCount) || 5));
  const lines = [
    `You are an instructional designer using Cathy Moore's Action Mapping. Using ONLY the sources in this notebook, write a storyboard for a scenario-based workplace simulation.`,
    ``,
    `COURSE`,
    `- Title: ${o.courseTitle || '(choose a short, clear title)'}`,
    `- Learners: ${o.audience || '(infer from the sources)'}`,
    `- Performance goal: ${o.performanceGoal || '(state the observable on-the-job action the sources are about)'}`,
    `- In feedback, refer to the sources as: ${o.sourceName || 'the SOP'}`,
    ``,
    `DESIGN RULES`,
    `1. Write exactly ${n} cases. Each case is a realistic moment on the job where the learner must DECIDE what to do. No policy summary, theory or recall questions.`,
    `2. Base each case on a rule, step or common mistake that is actually in the sources. Never invent rules, numbers, roles or system behaviour.`,
    `3. Each case has exactly 3 options. Exactly one is correct. The two wrong options are tempting shortcuts people really take under pressure.`,
    `4. Keep all 3 options about the same length (within ~10 characters). The correct answer must not be the longest or the most detailed.`,
    `5. Vary the position of the correct option across cases.`,
    `6. For EVERY option write consequences as a timeline of 3 steps: "T+01 min", "T+1 day", "T+1 week". Consequences must follow from the sources.`,
    `7. For every option give the rule: the exact section, step or rule in the sources that decides it.`,
    `8. Write at a Grade 8 reading level: short sentences, plain English. Objectives start with an observable action verb (decide, identify, escalate, choose…), never "understand" or "know".`,
    ...(o.extraNotes?.trim() ? [`9. Also: ${o.extraNotes.trim()}`] : []),
    ``,
    `OUTPUT`,
    `Reply with ONLY one JSON code block, no other text, in exactly this shape:`,
    '```json',
    JSON.stringify(PROMPT_SHAPE, null, 2),
    '```',
    `The "cases" array must contain ${n} cases. "correct" is true for exactly one option per case.`,
  ];
  return lines.join('\n');
}

const PROMPT_SHAPE = {
  title: 'Course title',
  audience: 'Who the learners are',
  goal: 'The observable performance goal',
  intro: { heading: 'One-line hook', text: 'Two or three sentences that put the learner in role. No policy.' },
  objectives: ['Decide …', 'Identify …', 'Escalate …'],
  cases: [
    {
      title: 'Short case name',
      headline: 'One sentence that states the pressure',
      from: 'Who is asking · channel · time',
      situation: 'What is happening, in 2–3 short sentences.',
      quote: 'What the person says to the learner.',
      snapshot: ['Key fact on screen 1', 'Key fact 2', 'Key fact 3'],
      question: 'What do you do?',
      options: [
        {
          text: 'Option A',
          correct: false,
          feedback: 'One sentence on why this goes wrong.',
          consequences: [
            { when: 'T+01 min', text: '…' },
            { when: 'T+1 day', text: '…' },
            { when: 'T+1 week', text: '…' },
          ],
          rule: 'Section / step / rule in the sources',
        },
      ],
    },
  ],
  summary: ['Habit 1', 'Habit 2', 'Habit 3'],
  closing: { heading: 'Short closing line', text: 'One or two sentences.' },
};

// ---------------------------------------------------------------- parsing

export interface GeminiImport {
  project: CourseProject;
  /** Design problems worth a look; the import still succeeded. */
  warnings: string[];
}

/** Thrown when the answer cannot become a course; `problems` lists what to fix. */
export class GeminiImportError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(problems.join(' '));
    this.problems = problems;
    this.name = 'GeminiImportError';
  }
}

/**
 * Pull the JSON object out of whatever Gemini returned: fenced or not, with
 * chatty text around it, with typographic quotes or trailing commas.
 */
export function extractJson(raw: string): unknown {
  const text = raw.replace(/^﻿/, '').trim();
  if (!text) throw new GeminiImportError(['Nothing was pasted. Copy Gemini’s whole answer and paste it here.']);

  const fenced = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  let body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0) {
    throw new GeminiImportError([
      'No storyboard found in the pasted text. Gemini needs to answer with the JSON block the prompt asks for — try running the prompt again.',
    ]);
  }
  if (end <= start) {
    throw new GeminiImportError([
      'The storyboard stops part-way through — the answer was cut off. Ask Gemini to “send the complete JSON again”, then paste all of it.',
    ]);
  }
  body = body.slice(start, end + 1);

  const attempts = [
    body,
    // Typographic quotes used as JSON quotes (common when text passes through a doc).
    body.replace(/[“”]/g, '"'),
    // Trailing commas before } or ].
    body.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  let lastError = '';
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch (err) {
      lastError = (err as Error).message;
    }
  }
  throw new GeminiImportError([
    `The storyboard is not valid JSON (${lastError}). The answer may have been cut off — ask Gemini to “send the complete JSON again”, then paste all of it.`,
  ]);
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(str).filter(Boolean) : typeof v === 'string' && v.trim() ? [v.trim()] : [];
const LETTERS = 'ABCDEFGH';
const WEAK_VERBS = /^(understand|know|learn|be aware|appreciate|recognise the importance|recognize the importance)\b/i;

export function parseGeminiStoryboard(raw: string): GeminiImport {
  const data = extractJson(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new GeminiImportError(['The pasted JSON is not a storyboard object.']);
  }
  const d = data as Record<string, unknown>;
  const problems: string[] = [];
  const warnings: string[] = [];

  const rawCases = Array.isArray(d.cases) ? d.cases : [];
  if (!rawCases.length) problems.push('The storyboard has no "cases". Each case is one decision screen.');

  let seq = 0;
  const salt = Math.random().toString(36).slice(2, 6);
  const id = (p: string) => `${p}-g${salt}${(seq++).toString(36)}`;
  const block = (kind: TextBlock['kind'], text: string): TextBlock => ({ id: id('b'), kind, text });

  const caseScreens: Screen[] = [];
  rawCases.forEach((cv, i) => {
    const c = (cv ?? {}) as Record<string, unknown>;
    const name = `Case ${i + 1}${str(c.title) ? ` (“${str(c.title)}”)` : ''}`;
    const opts = Array.isArray(c.options) ? c.options : [];
    if (opts.length < 2) {
      problems.push(`${name} needs at least 2 options; it has ${opts.length}.`);
      return;
    }
    const choices = opts.map((ov) => {
      const o = (ov ?? {}) as Record<string, unknown>;
      const consequences = (Array.isArray(o.consequences) ? o.consequences : [])
        .map((x) => {
          if (typeof x === 'string') return { when: '', text: x.trim() };
          const y = (x ?? {}) as Record<string, unknown>;
          return { when: str(y.when), text: str(y.text) };
        })
        .filter((x) => x.text);
      const rule = str(o.rule);
      const feedback = str(o.feedback);
      return {
        id: id('c'),
        text: str(o.text),
        correct: o.correct === true || o.correct === 'true',
        ...(feedback ? { feedback } : {}),
        ...(consequences.length ? { consequences } : {}),
        ...(rule ? { rule } : {}),
      };
    });

    const emptyOpt = choices.findIndex((ch) => !ch.text);
    if (emptyOpt >= 0) problems.push(`${name}: option ${LETTERS[emptyOpt]} has no text.`);
    const keys = choices.filter((ch) => ch.correct).length;
    if (keys === 0) problems.push(`${name} has no option marked "correct": true.`);
    if (keys > 1) problems.push(`${name} marks ${keys} options as correct; exactly one should be.`);
    if (!str(c.situation)) warnings.push(`${name} has no situation text.`);
    choices.forEach((ch, k) => {
      if (!ch.consequences) warnings.push(`${name}, option ${LETTERS[k]}: no consequence timeline.`);
      if (!ch.rule) warnings.push(`${name}, option ${LETTERS[k]}: no rule or source given.`);
    });
    if (keys === 1 && choices.length > 1) {
      const lens = choices.map((ch) => ch.text.length);
      const key = choices.findIndex((ch) => ch.correct);
      const others = lens.filter((_, k) => k !== key);
      if (lens[key] > Math.max(...others) * 1.2 && lens[key] - Math.max(...others) > 12) {
        warnings.push(`${name}: the correct option is noticeably the longest — learners can guess it. Shorten it or lengthen the others.`);
      }
    }

    const question: Question = {
      id: id('q'),
      prompt: str(c.question) || 'What do you do?',
      choices,
      graded: true,
      feedbackCorrect: '',
      feedbackIncorrect: '',
      attempts: 0,
      weight: 1,
      retry: true,
      labelCorrect: 'Good call',
      labelIncorrect: 'Risky call',
    };
    const blocks: TextBlock[] = [];
    if (str(c.from)) blocks.push(block('subheading', str(c.from)));
    if (str(c.situation)) blocks.push(block('paragraph', str(c.situation)));
    if (str(c.quote)) blocks.push(block('paragraph', `“${str(c.quote).replace(/^["“]|["”]$/g, '')}”`));
    const snap = strs(c.snapshot);
    if (snap.length) {
      blocks.push(block('subheading', 'Snapshot'));
      snap.forEach((t) => blocks.push(block('bullet', t)));
    }
    const s = emptyScreen(id('screen'), 'quiz');
    caseScreens.push({
      ...s,
      title: `Case ${i + 1} of ${rawCases.length}: ${str(c.title) || 'Decision'}`,
      badge: 'SCENARIO SIMULATION',
      heading: str(c.headline),
      blocks,
      questions: [question],
      gateContinue: true,
    });
  });

  if (problems.length) throw new GeminiImportError(problems);

  const objectives = strs(d.objectives);
  objectives.forEach((ob) => {
    if (WEAK_VERBS.test(ob)) warnings.push(`Objective “${ob}” starts with a verb you can’t observe. Use decide, identify, choose, escalate…`);
  });

  const intro = (d.intro ?? {}) as Record<string, unknown>;
  const closing = (d.closing ?? {}) as Record<string, unknown>;
  const title = str(d.title) || 'Scenario simulation';

  const screens: Screen[] = [];
  const hook = emptyScreen(id('screen'), 'hook');
  screens.push({
    ...hook,
    title,
    badge: 'SCENARIO SIMULATION',
    heading: str(intro.heading),
    blocks: strs(intro.text).map((t) => block('paragraph', t)),
  });
  if (objectives.length) {
    const ob = emptyScreen(id('screen'), 'objectives');
    screens.push({
      ...ob,
      title: 'What you will practise',
      blocks: [
        ...objectives.map((t) => block('bullet', t)),
        block('paragraph', 'Keep choosing until you find the right action. Only your first choice in each case is scored.'),
      ],
    });
  }
  screens.push(...caseScreens);
  const summary = strs(d.summary);
  if (summary.length) {
    const sm = emptyScreen(id('screen'), 'summary');
    screens.push({ ...sm, title: 'What good looks like', blocks: summary.map((t) => block('bullet', t)) });
  }
  const cl = emptyScreen(id('screen'), 'closing');
  screens.push({
    ...cl,
    title: str(closing.heading) || 'You have finished the simulation',
    heading: str(closing.heading),
    blocks: strs(closing.text).map((t) => block('paragraph', t)),
  });
  screens.forEach((s, k) => (s.number = String(k + 1)));

  const project = normalizeProject({
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      title,
      subtitle: str(d.audience),
      identifier: title.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'SIMULATION',
      passingScore: 80,
      autoplayNarration: false,
      estimatedMinutes: Math.max(5, caseScreens.length * 2 + 2),
    },
    theme: DEFAULT_THEME,
    screens,
    assets: [],
    resources: [],
    sourceFile: 'Gemini Notebook storyboard',
    importedAt: new Date().toISOString(),
  });
  return { project, warnings };
}
