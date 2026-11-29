import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';

const buf = await makePptx(
  [
    {
      shapes: [
        { text: '1', x: 40, y: 30, w: 40, h: 30 },
        { text: 'OPENING HOOK', x: 100, y: 30, w: 300, h: 30 },
        { text: 'The Cost of a Bad Handoff', x: 100, y: 70, w: 500, h: 40 },
        { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
        {
          text: ['Every year, 12% of projects fail.', 'The cause is rarely technical.'],
          x: 100,
          y: 160,
          w: 400,
          h: 120,
        },
        { text: 'NARRATION (AUDIO)', x: 560, y: 130, w: 300, h: 24 },
        { text: 'Picture the last time a project slipped.', x: 560, y: 160, w: 400, h: 120 },
        { text: 'VISUAL & INTERACTION NOTES', x: 100, y: 320, w: 300, h: 24 },
        { text: 'Full-bleed dark background. Fade in over 2s.', x: 100, y: 350, w: 800, h: 60 },
        { text: 'SCREEN 1 OF 3', x: 100, y: 520, w: 200, h: 20 },
      ],
    },
    {
      shapes: [
        { text: '2', x: 40, y: 30, w: 40, h: 30 },
        { text: 'GRADED QUIZ', x: 100, y: 30, w: 300, h: 30 },
        { text: 'Knowledge Check', x: 100, y: 70, w: 500, h: 40 },
        { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
        {
          text: [
            'What is the first step in a clean handoff?',
            '○ Send the files',
            '● Confirm the receiving team can act on it',
            '○ Update the tracker',
          ],
          x: 100,
          y: 160,
          w: 400,
          h: 200,
        },
        { text: 'SCREEN 2 OF 3', x: 100, y: 520, w: 200, h: 20 },
      ],
      notes: 'Correct = B. This is graded and counts toward the final score.',
    },
    {
      shapes: [
        { text: '3', x: 40, y: 30, w: 40, h: 30 },
        { text: 'CLOSING', x: 100, y: 30, w: 300, h: 30 },
        { text: 'Wrap Up', x: 100, y: 70, w: 500, h: 40 },
        { pic: 'image1.png', x: 100, y: 160, w: 300, h: 200 },
        { text: 'SCREEN 3 OF 3', x: 100, y: 520, w: 200, h: 20 },
      ],
    },
  ],
  { title: 'Clean Handoffs', media: { 'image1.png': PNG_1PX } },
);

const deck = await readPptx(buf);
console.log('slides:', deck.slides.length, 'media:', deck.media.length, 'title:', deck.title);
const project = buildProject(deck, 'smoke.pptx');
for (const s of project.screens) {
  console.log(
    `#${s.number} [${s.kind}] "${s.title}" badge="${s.badge}" blocks=${s.blocks.length} q=${s.questions.length} img=${s.images.length} narr=${s.narration.length} notes=${s.designNotes.length}`,
  );
  for (const b of s.blocks) console.log(`    (${b.kind}) ${b.text}`);
  for (const q of s.questions) {
    console.log(`    Q graded=${q.graded}: ${q.prompt}`);
    for (const c of q.choices) console.log(`      [${c.correct ? 'x' : ' '}] ${c.text}`);
  }
}
console.log('assets:', project.assets.map((a) => `${a.id} ${a.name} ${a.mime} ${a.data.length}b64`));
