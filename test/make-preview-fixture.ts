/**
 * Builds scratch/preview-project.json for the component preview harness.
 *
 * The demo deck plus four deliberately broken slides — one of each ambiguity
 * severity — so the review screen can be looked at with real content in it
 * rather than hand-written mock data that drifts from what the parser emits.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { demoDeck, DEMO_TITLE, panel } from './demo-deck.ts';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { buildReport } from '../src/core/parser/analysis.ts';

const deck = [
  ...demoDeck,

  // error — options listed, no key anywhere
  panel('15', 'GRADED QUIZ', 'Final Assessment', [
    'Which control prevents the failure described in Part Two?',
    'A) A weekly status email',
    'B) A named owner with a dated commitment',
    'C) A shared folder',
    'D) A longer deadline',
    '[Submit]',
  ], { notes: 'Four answer choices. Graded, counts toward the final score.' }),

  // warn — an explore interaction with only one item
  panel('16', 'EXPLORE (TABS)', 'Explore the Controls', ['▸ Only One Item', 'Its body copy.']),

  // error + conflict — badged as content, written as a quiz
  panel('17', 'CONTENT SCREEN', 'How the Escalation Works', [
    'Select the correct answer below.',
    'A) Escalate first',
    'B) Talk first',
  ]),

  // info — a reserved graphic and a video reference
  panel('18', 'CONTENT SCREEN', 'The Handoff Flow', [
    'Here is the end-to-end flow.',
    '[ screenshot: the handoff flow diagram ]',
  ], { notes: 'Embed the 90-second video walkthrough here.' }),
];

const pptx = await makePptx(deck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } });
const project = buildProject(await readPptx(pptx), 'demo.pptx');

mkdirSync('scratch', { recursive: true });
writeFileSync('scratch/preview-project.json', JSON.stringify(project));
// Also written as a real .pptx so the analysis screen can be exercised in the
// app itself. The clean demo deck deliberately raises nothing, which means it
// skips that step entirely — this one is the deck that shows it working.
writeFileSync('scratch/messy-storyboard.pptx', pptx);

const report = buildReport(project, deck.length);
console.log(
  `scratch/messy-storyboard.pptx + preview-project.json — ${report.screenCount} screens, ` +
    `${report.needsReview.length} need review (${report.errorCount} errors, ${report.warnCount} warnings)`,
);
for (const item of report.needsReview) {
  console.log(`  ${item.worst.padEnd(5)} ${item.number.padEnd(3)} ${item.title} → ${item.kind}`);
}
