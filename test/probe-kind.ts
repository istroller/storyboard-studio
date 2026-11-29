import { makePptx } from './make-pptx.mjs';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';

const panelSlide = (n: number, badge: string, title: string, onscreen: string[]) => ({
  shapes: [
    { text: String(n), x: 40, y: 30, w: 40, h: 30 },
    { text: badge, x: 100, y: 30, w: 300, h: 30 },
    { text: title, x: 100, y: 70, w: 500, h: 40 },
    { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
    { text: onscreen, x: 100, y: 160, w: 400, h: 220 },
  ],
});

// Titles that contain a rule keyword only as an innocent substring.
const titles = [
  'The Latest Guidelines',        // "latest" contains TEST
  'Establishing Trust',           // "establishing" contains TAB
  'Contents of the Handbook',     // "contents" contains CONTENT
  'A Bridge Too Far',             // BRIDGE
  'Introducing the Team',         // INTRO
  'Testing Assumptions',          // TEST
  'Portable Equipment Checks',    // "portable" contains TAB
  'Notable Achievements',         // "notable" contains TAB
  'Vegetable Safety',             // "vegetable" contains TAB
  'Protests and Disruption',      // "protests" contains TEST
];

const slides = [panelSlide(1, 'INTRO', 'Course Opening', ['x'])];
for (let i = 0; i < titles.length; i++) {
  slides.push(panelSlide(i + 2, 'CONTENT SCREEN', titles[i], ['Body copy for this screen.']));
}

const deck = await readPptx(await makePptx(slides));
const project = buildProject(deck, 'probe.pptx');
console.log('Badge on every screen below is "CONTENT SCREEN" — expected kind: concept\n');
for (const s of project.screens.slice(1)) {
  const flag = s.kind === 'concept' ? '   ' : '>>>';
  console.log(`${flag} "${s.title}"  ->  ${s.kind}`);
}
