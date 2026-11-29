/**
 * Gemini Notebook import + simulation questions.
 *
 * Gemini answers in free text around a JSON block, sometimes with typographic
 * quotes, trailing commas or a cut-off tail. The importer has to accept the
 * first three and explain the last, and every simulation field it reads has to
 * survive a save/reopen and reach the exported course.
 */
import { buildFiles } from '../src/core/export/package.ts';
import {
  buildGeminiPrompt,
  DEFAULT_PROMPT_OPTIONS,
  extractJson,
  GeminiImportError,
  parseGeminiStoryboard,
} from '../src/core/parser/gemini.ts';
import { normalizeProject } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

const opt = (text: string, correct: boolean, rule = 'SOP §2') => ({
  text,
  correct,
  feedback: correct ? 'Follows the SOP.' : 'Breaks the SOP.',
  consequences: [
    { when: 'T+01 min', text: `${text} — first effect` },
    { when: 'T+1 day', text: 'second effect' },
    { when: 'T+1 week', text: 'third effect' },
  ],
  rule,
});

const sample = {
  title: 'Buyer Desk',
  audience: 'New buyers',
  goal: 'Create and route a PO without breaking release rules',
  intro: { heading: 'Five requests. Your call.', text: 'You are a buyer.' },
  objectives: ['Decide whether to chase or create a PO', 'Understand the release strategy'],
  cases: [
    {
      title: 'The stuck PO',
      headline: 'Line 2 is stopped.',
      from: 'Plant Engineer · IM · 09:14',
      situation: 'A PO is waiting in release.',
      quote: '"Raise a second one now."',
      snapshot: ['PO 4500019284 — In release', 'INR 1,85,000'],
      question: 'What do you do?',
      options: [opt('Create a second PO and email it', false), opt('Split it into eight small POs', false), opt('Chase the Purchasing Manager now', true, 'SOP §6')],
    },
    {
      title: 'Blocked supplier',
      situation: 'SAP shows blocked for purchasing.',
      options: [
        opt('Stop and escalate to Category Manager', true),
        opt('Ask master data to unblock it', false),
        { text: 'Use a one-time vendor account', correct: false },
      ],
    },
  ],
  summary: ['Chase, do not duplicate.'],
  closing: { heading: 'Slow is smooth.', text: 'Keep the SOP close.' },
};

group('prompt');
safe('prompt carries the course and the JSON shape', () => {
  const p = buildGeminiPrompt({ ...DEFAULT_PROMPT_OPTIONS, courseTitle: 'Buyer Desk', caseCount: 4, sourceName: 'SOP-P2P-07' });
  check('names the course', p.includes('Buyer Desk'));
  check('asks for the case count', p.includes('exactly 4 cases') && p.includes('must contain 4 cases'));
  check('names the source', p.includes('SOP-P2P-07'));
  check('asks for JSON only', /ONLY one JSON code block/.test(p));
  check('balanced options rule', /same length/.test(p));
  check('embedded shape parses', !!extractJson(p));
});

group('extracting JSON from Gemini answers');
safe('fenced with chatter around it', () => {
  const raw = 'Here is your storyboard!\n```json\n' + JSON.stringify(sample) + '\n```\nLet me know if…';
  eq('title', (extractJson(raw) as { title: string }).title, 'Buyer Desk');
});
safe('bare JSON', () => eq('cases', (extractJson(JSON.stringify(sample)) as { cases: unknown[] }).cases.length, 2));
safe('typographic quotes and trailing commas', () => {
  const raw = '{“title”: “X”, “cases”: [{“options”: [1,2,],},],}';
  eq('repaired', (extractJson(raw) as { title: string }).title, 'X');
});
safe('cut-off answer explains itself', () => {
  try {
    extractJson('```json\n{"title": "X", "cases": [{"title": "a"\n```');
    check('throws', false);
  } catch (err) {
    check('GeminiImportError', err instanceof GeminiImportError);
    check('tells the author what to do', /send the complete JSON again/.test((err as Error).message));
  }
});
safe('nothing pasted', () => {
  try { extractJson('   '); check('throws', false); } catch (err) { check('says nothing was pasted', /Nothing was pasted/.test((err as Error).message)); }
});

group('building the course');
safe('screens, kinds and order', () => {
  const { project, warnings } = parseGeminiStoryboard('```json\n' + JSON.stringify(sample) + '\n```');
  eq('kinds', project.screens.map((s) => s.kind), ['hook', 'objectives', 'quiz', 'quiz', 'summary', 'closing']);
  eq('numbers', project.screens.map((s) => s.number), ['1', '2', '3', '4', '5', '6']);
  eq('title', project.settings.title, 'Buyer Desk');
  const c1 = project.screens[2];
  eq('case title', c1.title, 'Case 1 of 2: The stuck PO');
  eq('headline', c1.heading, 'Line 2 is stopped.');
  eq('blocks', c1.blocks.map((b) => b.kind), ['subheading', 'paragraph', 'paragraph', 'subheading', 'bullet', 'bullet']);
  eq('quote normalised', c1.blocks[2].text, '“Raise a second one now.”');
  const q = c1.questions[0];
  check('simulation mode', q.retry === true && q.graded && q.attempts === 0);
  eq('key', q.choices.map((c) => c.correct), [false, false, true]);
  eq('timeline', q.choices[2].consequences?.map((c) => c.when), ['T+01 min', 'T+1 day', 'T+1 week']);
  eq('rule', q.choices[2].rule, 'SOP §6');
  check('gated', c1.gateContinue);
  check('warns about weak objective', warnings.some((w) => /Understand the release strategy/.test(w)));
  check('warns about missing timeline', warnings.some((w) => /Case 2.*option C: no consequence timeline/.test(w)));
  check('no false length warning', !warnings.some((w) => /Case 1.*longest/.test(w)));
});
safe('guessable key is flagged', () => {
  const s = structuredClone(sample);
  s.cases[0].options[2].text = 'Check the PO is still in release, confirm the approver, then ask the Purchasing Manager to release it today';
  const { warnings } = parseGeminiStoryboard(JSON.stringify(s));
  check('length warning', warnings.some((w) => /Case 1.*longest/.test(w)));
});
safe('blocking problems are listed together', () => {
  const s = structuredClone(sample) as any;
  s.cases[0].options.forEach((o: any) => (o.correct = false));
  s.cases[1].options = [s.cases[1].options[0]];
  try {
    parseGeminiStoryboard(JSON.stringify(s));
    check('throws', false);
  } catch (err) {
    const p = (err as GeminiImportError).problems;
    eq('two problems', p.length, 2);
    check('no key', /Case 1.*no option marked/.test(p[0]));
    check('too few options', /Case 2.*at least 2 options/.test(p[1]));
  }
});
safe('no cases', () => {
  try { parseGeminiStoryboard('{"title":"x"}'); check('throws', false); } catch (err) { check('explains', /no "cases"/.test((err as Error).message)); }
});

group('simulation fields survive save and export');
safe('save/reopen round trip', () => {
  const { project } = parseGeminiStoryboard(JSON.stringify(sample));
  const reopened = normalizeProject(JSON.parse(JSON.stringify(project)));
  const q = reopened.screens[2].questions[0];
  check('retry kept', q.retry === true);
  eq('labels kept', [q.labelCorrect, q.labelIncorrect], ['Good call', 'Risky call']);
  eq('consequences kept', q.choices[0].consequences?.length, 3);
  eq('rule kept', q.choices[2].rule, 'SOP §6');
});
safe('plain quizzes stay plain', () => {
  const p = normalizeProject({ screens: [{ id: 's', kind: 'quiz', questions: [{ id: 'q', prompt: 'P', choices: [{ id: 'a', text: 'A', correct: true }, { id: 'b', text: 'B', correct: false }] }] }] });
  const q = p.screens[0].questions[0];
  check('no retry key', !('retry' in q));
  check('no consequence keys', !('consequences' in q.choices[0]) && !('rule' in q.choices[0]));
});
safe('export ships the fields and a valid player', () => {
  const { project } = parseGeminiStoryboard(JSON.stringify(sample));
  const files = buildFiles(project, { scorm: '1.2' });
  const course = files.find((f) => f.path === 'course.js')!.text!;
  check('consequences in course data', course.includes('"consequences"') && course.includes('T+1 week'));
  check('retry flag in course data', course.includes('"retry":true'));
  const player = files.find((f) => f.path === 'player.js')!.text!;
  let ok = true;
  try { new Function(player); } catch { ok = false; }
  check('player.js parses', ok);
  check('player scores the first attempt', player.includes('q.retry ? ans.first === true'));
});

process.exitCode = report() ? 1 : 0;
