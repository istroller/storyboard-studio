/**
 * Parses a storyboard deck and prints a readable summary.
 * Usage: node scripts/test-parse.ts <file.pptx> [screenNumber...]
 */
import { readFile } from 'node:fs/promises';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';

const [file, ...detail] = process.argv.slice(2);
if (!file) {
  console.error('usage: node scripts/test-parse.ts <file.pptx> [screen#...]');
  process.exit(1);
}

const buf = await readFile(file);
const deck = await readPptx(buf);
const project = buildProject(deck, file);

console.log('='.repeat(72));
console.log('TITLE      :', project.settings.title);
console.log('SUBTITLE   :', project.settings.subtitle);
console.log('IDENTIFIER :', project.settings.identifier);
console.log('PASS SCORE :', project.settings.passingScore + '%');
console.log('DURATION   :', project.settings.estimatedMinutes, 'min');
console.log('THEME      :', project.theme.primary, project.theme.secondary, project.theme.accent);
console.log('FONTS      :', project.theme.headingFont, '/', project.theme.bodyFont);
console.log('ASSETS     :', project.assets.length);
console.log('SCREENS    :', project.screens.length);
console.log('='.repeat(72));

for (const s of project.screens) {
  const bits: string[] = [];
  if (s.questions.length) bits.push(`${s.questions.length}Q`);
  if (s.tabs.length) bits.push(`${s.tabs.length} tabs`);
  if (s.fields.length) bits.push(`${s.fields.length} fields`);
  if (s.branchOptions.length) bits.push(`${s.branchOptions.length} paths`);
  if (s.images.length) bits.push(`${s.images.length} img`);
  if (!s.published) bits.push('UNPUBLISHED');
  console.log(
    `#${s.number.padEnd(4)} ${s.kind.padEnd(14)} ${s.title.slice(0, 40).padEnd(42)} ` +
      `blocks=${String(s.blocks.length).padStart(2)} narr=${String(s.narration.length).padStart(4)} ` +
      `notes=${String(s.designNotes.length).padStart(4)} ${bits.join(' ')}`,
  );
}

for (const num of detail) {
  const s = project.screens.find((x) => x.number === num);
  if (!s) continue;
  console.log('\n' + '='.repeat(72));
  console.log(`SCREEN ${s.number} — ${s.title}  [${s.kind}]  badge="${s.badge}"`);
  console.log(`heading: ${s.heading}`);
  console.log('-- blocks --');
  for (const b of s.blocks) console.log(`   (${b.kind}) ${b.text.slice(0, 120)}`);
  for (const q of s.questions) {
    console.log(`-- question (graded=${q.graded}, attempts=${q.attempts}) --`);
    console.log(`   prompt: ${q.prompt.slice(0, 120)}`);
    for (const c of q.choices) console.log(`   [${c.correct ? 'x' : ' '}] ${c.text.slice(0, 110)}`);
    console.log(`   +fb: ${q.feedbackCorrect.slice(0, 90)}`);
    console.log(`   -fb: ${q.feedbackIncorrect.slice(0, 90)}`);
  }
  for (const t of s.tabs) console.log(`-- tab "${t.label}": ${t.body.slice(0, 90)}`);
  for (const f of s.fields) console.log(`-- field: ${f.prompt.slice(0, 100)}`);
  for (const b of s.branchOptions)
    console.log(`-- ${b.label}: ${b.text.slice(0, 80)} -> ${b.targetScreenId || '(none)'}`);
  console.log(`-- narration: ${s.narration.slice(0, 200)}`);
  console.log(`-- notes: ${s.designNotes.slice(0, 200)}`);
}
