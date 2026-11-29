/**
 * Parses a deck and writes a preview HTML plus a SCORM 1.2 zip.
 * Usage: node scripts/test-export.ts <file.pptx> <outDir>
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';

const [file, outDir = 'out'] = process.argv.slice(2);
const deck = await readPptx(await readFile(file));
const project = buildProject(deck, file);

await mkdir(outDir, { recursive: true });

const html = buildStandaloneHtml(project);
await writeFile(join(outDir, 'preview.html'), html);

const files = buildFiles(project, { scorm: '1.2' });
const zip = await zipFiles(files);
await writeFile(join(outDir, 'scorm12.zip'), zip);

await writeFile(
  join(outDir, 'imsmanifest.xml'),
  files.find((f) => f.path === 'imsmanifest.xml')!.text!,
);

console.log('preview.html   ', html.length, 'bytes');
console.log('scorm12.zip    ', zip.length, 'bytes');
console.log('package files  ', files.map((f) => f.path).join(', '));
const published = project.screens.filter((s) => s.published).length;
console.log('published      ', published, 'of', project.screens.length, 'screens');
