/**
 * What happens when a project file is not what the app assumes.
 * project:open does JSON.parse with no validation, so these shapes reach the
 * exporters and the preview builder directly.
 */
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { imsManifest } from '../src/core/export/scorm12.ts';
import { emptyProject, normalizeProject } from '../src/shared/types.ts';
import { check, group, report, safe } from './harness.ts';

const cases: Array<[string, unknown]> = [
  ['a bare JSON array', []],
  ['a bare JSON string', 'hello'],
  ['null', null],
  ['an unrelated JSON object', { hello: 'world' }],
  ['a project missing settings', { version: 1, theme: emptyProject().theme, screens: [], assets: [] }],
  ['a project missing theme', { version: 1, settings: emptyProject().settings, screens: [], assets: [] }],
  ['a project missing screens', { version: 1, settings: emptyProject().settings, theme: emptyProject().theme, assets: [] }],
  ['a project missing assets', { version: 1, settings: emptyProject().settings, theme: emptyProject().theme, screens: [] }],
  ['screens is not an array', { ...emptyProject(), screens: 'nope' }],
  ['a screen missing its arrays', { ...emptyProject(), screens: [{ id: 's1', title: 'X', published: true }] }],
  ['a future project version', { ...emptyProject(), version: 999 }],
];

/** Inputs that are not a project at all must be rejected with a clear message. */
const REJECTED = new Set(['a bare JSON array', 'a bare JSON string', 'null', 'an unrelated JSON object']);

group('opening a project file that is not a valid project');

for (const [name, value] of cases) {
  await safe(name, async () => {
    let project: unknown;
    let loadError = '';
    try {
      project = normalizeProject(value);
    } catch (err) {
      loadError = (err as Error).message;
    }

    if (REJECTED.has(name)) {
      check(`${name} — rejected with an explanatory message`, loadError.length > 10, loadError);
      return;
    }

    check(`${name} — accepted by the loader`, loadError === '', loadError);
    if (loadError) return;

    const failures: string[] = [];
    for (const [label, fn] of [
      ['standalone html', () => buildStandaloneHtml(project as never)],
      ['export files', () => buildFiles(project as never, { scorm: '1.2' })],
      ['manifest', () => imsManifest(project as never, ['index.html'])],
    ] as Array<[string, () => unknown]>) {
      try {
        fn();
      } catch (err) {
        failures.push(`${label}: ${(err as Error).message}`);
      }
    }
    check(`${name} — every export path succeeds after loading`, failures.length === 0, failures.join(' | ').slice(0, 200));
  });
}

group('normalisation details');

await safe('a screen missing every array gets usable defaults', async () => {
  const p = normalizeProject({ settings: {}, screens: [{ id: 's1', title: 'X' }] });
  const s = p.screens[0];
  check('questions is an array', Array.isArray(s.questions));
  check('tabs is an array', Array.isArray(s.tabs));
  check('fields is an array', Array.isArray(s.fields));
  check('branchOptions is an array', Array.isArray(s.branchOptions));
  check('images is an array', Array.isArray(s.images));
  check('blocks is an array', Array.isArray(s.blocks));
  check('published defaults to true', s.published === true);
});

await safe('dangling branch targets are cleared', async () => {
  const p = normalizeProject({
    settings: {},
    screens: [
      { id: 's1', title: 'A', branchOptions: [{ id: 'o1', label: 'Path A', targetScreenId: 'DELETED' }] },
    ],
  });
  check('target pointing at a missing screen was cleared', p.screens[0].branchOptions[0].targetScreenId === '');
});

await safe('out-of-range numbers are clamped', async () => {
  const p = normalizeProject({ settings: { passingScore: 500, estimatedMinutes: -3 }, screens: [] });
  check('passingScore clamped', p.settings.passingScore === 100, String(p.settings.passingScore));
  check('estimatedMinutes floored at 1', p.settings.estimatedMinutes === 1, String(p.settings.estimatedMinutes));
});

await safe('an unknown screen kind falls back to concept', async () => {
  const p = normalizeProject({ settings: {}, screens: [{ id: 's1', kind: 'not-a-kind' }] });
  check('kind coerced', p.screens[0].kind === 'concept', p.screens[0].kind);
});

await safe('assets without an id are dropped', async () => {
  const p = normalizeProject({
    settings: {},
    screens: [],
    assets: [{ name: 'orphan.png' }, { id: 'a1', name: 'ok.png', mime: 'image/png', data: 'AA' }],
  });
  check('only the identified asset survives', p.assets.length === 1 && p.assets[0].id === 'a1', JSON.stringify(p.assets));
});

await safe('a project with no resources field defaults to an empty list', async () => {
  const p = normalizeProject({ settings: {}, screens: [] });
  check('resources is an array', Array.isArray(p.resources));
  check('empty by default', p.resources.length === 0);
});

await safe('a resource pointing at a missing asset is dropped, a valid one survives', async () => {
  const p = normalizeProject({
    settings: {},
    screens: [],
    assets: [{ id: 'a1', name: 'handout.pdf', mime: 'application/pdf', data: 'AA' }],
    resources: [
      { id: 'r1', title: 'Handout', assetId: 'a1', fileName: 'handout.pdf' },
      { id: 'r2', title: 'Orphan', assetId: 'DELETED', fileName: 'gone.pdf' },
    ],
  });
  check('only the resource with a live asset survives',
    p.resources.length === 1 && p.resources[0].id === 'r1', JSON.stringify(p.resources));
});

group('player payload for a screen with missing arrays');

await safe('screen without questions/tabs/fields/branchOptions', async () => {
  const p: any = emptyProject();
  p.screens = [{ id: 's1', number: '1', title: 'Partial', kind: 'concept', badge: '', heading: '', blocks: [], narration: '', published: true, images: [] }];
  let msg = '';
  try {
    const html = buildStandaloneHtml(p);
    check('standalone html built', html.length > 0);
  } catch (err) {
    msg = (err as Error).message;
  }
  check('building did not throw', msg === '', msg);
});

process.exit(report() > 0 ? 1 : 0);
