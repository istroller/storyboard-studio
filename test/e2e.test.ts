/**
 * End-to-end: a realistic 14-screen storyboard deck, built the way an
 * instructional designer actually builds one (grouped shapes, soft line
 * breaks, a table screen, an appendix), through import -> edit -> export.
 */
import JSZip from 'jszip';
import { XMLValidator } from 'fast-xml-parser';
import { makePptx, PNG_1PX } from './make-pptx.mjs';
import { demoDeck as deckSpec, DEMO_TITLE } from './demo-deck.ts';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import { normalizeProject, publishedScreens, totalGradedWeight } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

const buffer = await makePptx(deckSpec, {
  title: DEMO_TITLE,
  media: { 'diagram.png': PNG_1PX },
});
const deck = await readPptx(buffer);
const project = buildProject(deck, '/tmp/clean-handoffs.pptx');

// ---------------------------------------------------------------------------
group('import');

eq('all 15 slides became screens', project.screens.length, 15);
eq('course title from docProps', project.settings.title, 'Clean Handoffs');
eq('passing score read from the notes', project.settings.passingScore, 70);
eq('duration read from the narration', project.settings.estimatedMinutes, 25);
eq('theme primary from the appendix', project.theme.primary, '#1E2761');
eq('one image asset', project.assets.length, 1);

await safe('screen kinds are as authored', async () => {
  eq('kinds', project.screens.map((s) => s.kind), [
    'hook', 'objectives', 'section', 'concept', 'tabs', 'quiz', 'section',
    'branch', 'branchOutcome', 'branchOutcome', 'convergence', 'quiz',
    'reflection', 'closing', 'appendix',
  ]);
});

await safe('grouped shapes were read, not dropped', async () => {
  const s = project.screens[3];
  check('concept screen has its body copy', s.blocks.length >= 2, JSON.stringify(s.blocks.map((b) => b.text)));
  check('text from inside the group survived',
    s.blocks.some((b) => /three moving parts|context, ownership/i.test(b.text)),
    JSON.stringify(s.blocks.map((b) => b.text)));
});

await safe('tabs extracted with bodies', async () => {
  const s = project.screens[4];
  eq('3 tabs', s.tabs.length, 3);
  eq('labels', s.tabs.map((t) => t.label), ['Context', 'Ownership', 'Deadline']);
  check('every tab has a body', s.tabs.every((t) => t.body.length > 0));
  eq('gated', s.gateContinue, true);
});

await safe('non-graded check is not scored', async () => {
  const q = project.screens[5].questions[0];
  check('question found', !!q);
  eq('not graded', q?.graded, false);
  eq('key is the middle option', q?.choices.map((c) => c.correct), [false, true, false]);
});

await safe('branch resolves to the 9A / 9B outcomes', async () => {
  const branch = project.screens[7];
  eq('2 paths', branch.branchOptions.length, 2);
  eq('A -> 9A', branch.branchOptions[0].targetScreenId, project.screens[8].id);
  eq('B -> 9B', branch.branchOptions[1].targetScreenId, project.screens[9].id);
});

await safe('graded quiz keyed from the design notes', async () => {
  const q = project.screens[11].questions[0];
  check('question found', !!q, JSON.stringify(project.screens[11].blocks));
  eq('graded', q?.graded, true);
  eq('C is the key', q?.choices.map((c) => c.correct), [false, false, true]);
  eq('no stray Submit block', project.screens[11].blocks.filter((b) => b.kind === 'button').length, 0);
});

await safe('reflection fields extracted', async () => {
  eq('2 fields', project.screens[12].fields.length, 2);
});

await safe('closing checklist did not become a quiz', async () => {
  eq('no questions', project.screens[13].questions.length, 0);
  eq('3 bullets', project.screens[13].blocks.filter((b) => b.kind === 'bullet').length, 3);
  eq('image attached', project.screens[13].images.length, 1);
});

await safe('appendix excluded from the course', async () => {
  eq('unpublished', project.screens[14].published, false);
  eq('14 published screens', publishedScreens(project).length, 14);
});

await safe('no design notes leaked into learner content', async () => {
  for (const s of project.screens) {
    const body = s.blocks.map((b) => b.text).join(' ');
    check(`screen ${s.number} has no "Correct =" in its blocks`, !/correct\s*=/i.test(body), body.slice(0, 120));
  }
});

// ---------------------------------------------------------------------------
group('save / reopen');

await safe('project survives a save-and-reopen cycle', async () => {
  const reopened = normalizeProject(JSON.parse(JSON.stringify(project)));
  eq('same screen count', reopened.screens.length, project.screens.length);
  eq('same titles', reopened.screens.map((s) => s.title), project.screens.map((s) => s.title));
  eq('same graded weight', totalGradedWeight(reopened), totalGradedWeight(project));
  eq('branch targets intact', reopened.screens[7].branchOptions.map((o) => o.targetScreenId),
    project.screens[7].branchOptions.map((o) => o.targetScreenId));
});

// ---------------------------------------------------------------------------
group('export');

await safe('SCORM package is complete and valid', async () => {
  const files = buildFiles(project, { scorm: '1.2' });
  const bytes = await zipFiles(files);
  const zip = await JSZip.loadAsync(bytes);

  const manifest = await zip.file('imsmanifest.xml')!.async('string');
  check('manifest is well-formed XML', XMLValidator.validate(manifest) === true);
  check('manifest declares a sco', manifest.includes('adlcp:scormtype="sco"'));
  check('mastery score matches the deck', manifest.includes('<adlcp:masteryscore>70</adlcp:masteryscore>'));

  const listed = [...manifest.matchAll(/<file href="([^"]+)"\/>/g)].map((m) => m[1]);
  const missing = listed.filter((f) => !zip.file(f));
  eq('every declared file is present in the zip', missing, []);

  const courseJs = await zip.file('course.js')!.async('string');
  check('appendix content is not in the package', !courseJs.includes('Design Reference'));
  check('design notes are not in the package', !courseJs.includes('Correct = C'));
  check('image was packaged', !!zip.file('assets/asset-1.png'));
});

await safe('standalone preview is self-contained', async () => {
  const html = buildStandaloneHtml(project);
  check('no external references', !/(src|href)="(https?:)?\/\//.test(html), 'found an external URL');
  check('image inlined as a data uri', html.includes('data:image/png;base64,'));
  check('single file over 20kb', html.length > 20000, `${html.length} bytes`);
});

process.exit(report() > 0 ? 1 : 0);
