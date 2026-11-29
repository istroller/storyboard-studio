/** Prints the inference verdict for every screen of the demo deck. */

import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { demoDeck, DEMO_TITLE } from './demo-deck.ts';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { REVIEW_THRESHOLD } from '../src/core/parser/infer.ts';

const deck = await readPptx(
  await makePptx(demoDeck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } }),
);
const project = buildProject(deck, 'demo.pptx');

for (const s of project.screens) {
  const inf = s.inference!;
  const flag = inf.confidence < REVIEW_THRESHOLD || inf.ambiguities.length ? '⚑' : ' ';
  const alt = inf.alternatives.length ? `  (alt: ${inf.alternatives.join(', ')})` : '';
  console.log(
    `${flag} ${s.number.padEnd(4)} ${s.kind.padEnd(14)} ${inf.confidence.toFixed(2)}  ${s.title.slice(0, 40)}${alt}`,
  );
  for (const e of inf.evidence) console.log(`        · ${e}`);
  for (const a of inf.ambiguities) {
    console.log(`        ${a.severity.toUpperCase().padEnd(5)} [${a.code}] ${a.message}`);
  }
}
