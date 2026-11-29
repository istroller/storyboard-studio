/**
 * Attaches narration audio to a parsed deck and exports the result.
 *
 *   node scripts/attach-vo.ts <deck.pptx> <audioDir> <outDir>
 *
 * Audio files are matched to screens by name: a file called 01.mp3, s01.mp3 or
 * screen-01.mp3 attaches to the screen numbered "01". Screens with no matching
 * file simply keep their transcript.
 */
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import { hashScript } from '../src/shared/types.ts';

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
};

const [deckPath, audioDir, outDir = 'out'] = process.argv.slice(2);
if (!deckPath || !audioDir) {
  console.error('usage: node scripts/attach-vo.ts <deck.pptx> <audioDir> [outDir]');
  process.exit(1);
}

const project = buildProject(await readPptx(await readFile(deckPath)), deckPath);

/** "s01.mp3" / "01.mp3" / "screen-1.mp3" -> "01" / "1" */
function screenKey(fileName: string): string {
  const m = basename(fileName, extname(fileName)).match(/(\d{1,3}[A-Za-z]?)$/);
  return m ? m[1] : '';
}

const files = (await readdir(audioDir)).filter((f) => MIME_BY_EXT[extname(f).toLowerCase()]);
let attached = 0;
let bytes = 0;

for (const file of files) {
  const key = screenKey(file);
  if (!key) continue;
  // Match "01" against a screen numbered "01" or "1".
  const screen = project.screens.find(
    (s) => s.number === key || s.number.replace(/^0+/, '') === key.replace(/^0+/, ''),
  );
  if (!screen) {
    console.warn(`  no screen matches ${file} (key "${key}")`);
    continue;
  }
  const data = await readFile(join(audioDir, file));
  const id = `vo-${screen.number}`;
  project.assets.push({
    id,
    name: file,
    mime: MIME_BY_EXT[extname(file).toLowerCase()],
    data: data.toString('base64'),
  });
  screen.audioAssetId = id;
  screen.audioScriptHash = hashScript(screen.narration);
  attached++;
  bytes += data.length;
  console.log(`  screen ${screen.number.padEnd(3)} <- ${file} (${(data.length / 1024).toFixed(0)} KB)`);
}

await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'preview.html'), buildStandaloneHtml(project));
const pkg = buildFiles(project, { scorm: '1.2' });
const zip = await zipFiles(pkg);
await writeFile(join(outDir, 'scorm12.zip'), zip);
await writeFile(join(outDir, `${project.settings.identifier || 'course'}.sbproj`), JSON.stringify(project, null, 2));

console.log(`\nattached   ${attached} of ${project.screens.length} screens (${(bytes / 1048576).toFixed(2)} MB audio)`);
console.log(`preview    ${(Buffer.byteLength(await readFile(join(outDir, 'preview.html'), 'utf8')) / 1048576).toFixed(2)} MB`);
console.log(`scorm zip  ${(zip.length / 1048576).toFixed(2)} MB`);
