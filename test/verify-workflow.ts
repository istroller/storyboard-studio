/** §39 proof: a real .pptx through import → course → all three exports. */
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { demoDeck, DEMO_TITLE } from './demo-deck.ts';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { buildReport } from '../src/core/parser/analysis.ts';
import { buildFiles } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import { normalizeProject, totalGradedWeight } from '../src/shared/types.ts';

const out = 'scratch/workflow';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// 1. a real .pptx on disk
const pptx = await makePptx(demoDeck, { title: DEMO_TITLE, media: { 'diagram.png': PNG_1PX } });
await writeFile(join(out, 'storyboard.pptx'), pptx);
console.log(`1. storyboard.pptx           ${pptx.length.toLocaleString()} bytes`);

// 2. parse + interpret
const project = buildProject(await readPptx(pptx), join(out, 'storyboard.pptx'));
const report = buildReport(project, demoDeck.length);
console.log(`2. parsed                    ${report.slideCount} slides → ${report.screenCount} screens, ${report.needsReview.length} need review`);
console.log(`   kinds                     ${report.byKind.map((k) => `${k.count} ${k.label}`).join(', ')}`);

// 3. project file round-trips
await writeFile(join(out, 'course.sbproj'), JSON.stringify(project, null, 2));
const reopened = normalizeProject(JSON.parse(JSON.stringify(project)));
console.log(`3. save/reopen               ${reopened.screens.length} screens, graded weight ${totalGradedWeight(reopened)}`);

// 4. edit it the way an author would
reopened.screens[0].title = 'When the Handoff Fails (edited)';
reopened.screens[0].blocks.push({ id: 'b-new', kind: 'paragraph', text: 'An added line.' });

// 5. all three exports
for (const [label, version, name] of [
  ['HTML5', 'none', 'html5'],
  ['SCORM 1.2', '1.2', 'scorm12'],
  ['SCORM 2004', '2004', 'scorm2004'],
] as const) {
  const files = buildFiles(reopened, { scorm: version });
  const zip = await zipFiles(files);
  await writeFile(join(out, `${name}.zip`), zip);
  const manifest = files.find((f) => f.path === 'imsmanifest.xml');
  console.log(
    `5. ${label.padEnd(11)} ${String(files.length).padStart(2)} files  ${String(zip.length).padStart(7).toLocaleString()} bytes  ${manifest ? 'imsmanifest.xml ✓' : ''}`,
  );
}
console.log(`\nwritten to ${out}/`);
