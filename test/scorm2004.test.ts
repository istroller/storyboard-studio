/**
 * SCORM 2004 packaging.
 *
 * Most of what breaks a 2004 package on a real LMS is silent: a 1.2 data-model
 * path that is simply rejected, a CMITimespan where an ISO 8601 duration was
 * expected, a score written only to `raw` so every learner reports 0%. None of
 * those throw — they just produce a course that runs and reports nothing.
 *
 * So these tests assert on the generated runtime source and manifest directly,
 * including the *absence* of the 1.2 spellings.
 */

import JSZip from 'jszip';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { buildFiles } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import { imsManifest2004, scormApiJs2004 } from '../src/core/export/scorm2004.ts';
import { scormApiJs } from '../src/core/export/scorm12.ts';
import { playerJs } from '../src/core/runtime/player.ts';
import { emptyProject, emptyScreen } from '../src/shared/types.ts';
import type { CourseProject, Screen } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

function projectWith(mutate: (p: CourseProject) => void): CourseProject {
  const p = emptyProject();
  mutate(p);
  return p;
}

function quizScreen(id: string): Screen {
  return {
    ...emptyScreen(id, 'quiz'),
    title: 'Check',
    questions: [
      {
        id: `${id}-q`,
        prompt: 'Which one?',
        choices: [
          { id: `${id}-c1`, text: 'One', correct: true },
          { id: `${id}-c2`, text: 'Two', correct: false },
        ],
        graded: true,
        feedbackCorrect: 'Yes.',
        feedbackIncorrect: 'No.',
        attempts: 1,
        weight: 1,
      },
    ],
    gateContinue: true,
  };
}

const demo = projectWith((p) => {
  p.settings.title = 'Clean Handoffs';
  p.settings.identifier = 'CLEAN-HANDOFFS';
  p.settings.passingScore = 70;
  p.screens = [emptyScreen('s1', 'intro'), quizScreen('s2'), emptyScreen('s3', 'closing')];
});

const runtime = scormApiJs2004();
const manifestXml = imsManifest2004(demo, ['index.html', 'player.js']);

// ---------------------------------------------------------------------------
group('file set');

await safe('a 2004 export emits a runtime and a manifest', async () => {
  const paths = buildFiles(demo, { scorm: '2004' })
    .map((f) => f.path)
    .sort();
  eq('paths', paths, [
    'course.js',
    'imsmanifest.xml',
    'index.html',
    'player.js',
    'scorm.js',
    'styles.css',
  ]);
});

await safe('the three exports differ only in their SCORM files', async () => {
  const names = (v: 'none' | '1.2' | '2004') =>
    buildFiles(demo, { scorm: v }).map((f) => f.path).sort();
  const html = names('none');
  const v12 = names('1.2');
  const v2004 = names('2004');
  eq('1.2 and 2004 ship the same file names', v12, v2004);
  eq('HTML5 adds nothing SCORM', html, ['course.js', 'index.html', 'player.js', 'styles.css']);

  // The whole point of the shared facade: one player, three packages. If this
  // ever diverges, a bug fixed in one export silently survives in the others.
  const playerOf = (v: 'none' | '1.2' | '2004') =>
    buildFiles(demo, { scorm: v }).find((f) => f.path === 'player.js')!.text;
  check('player.js is byte-identical across all three', playerOf('none') === playerOf('1.2') && playerOf('1.2') === playerOf('2004'));
});

await safe('the two SCORM runtimes are genuinely different', async () => {
  const a = buildFiles(demo, { scorm: '1.2' }).find((f) => f.path === 'scorm.js')!.text!;
  const b = buildFiles(demo, { scorm: '2004' }).find((f) => f.path === 'scorm.js')!.text!;
  check('scorm.js differs by version', a !== b);
  check('1.2 runtime shipped for 1.2', a.includes('LMSInitialize'));
  check('2004 runtime shipped for 2004', b.includes('API_1484_11'));
});

// ---------------------------------------------------------------------------
group('2004 runtime');

await safe('it binds to the 2004 API and method names', async () => {
  check('finds API_1484_11', runtime.includes('API_1484_11'));
  check('Initialize', runtime.includes('api.Initialize('));
  check('Terminate', runtime.includes('api.Terminate('));
  check('GetValue', runtime.includes('api.GetValue('));
  check('SetValue', runtime.includes('api.SetValue('));
  check('Commit', runtime.includes('api.Commit('));
});

await safe('no 1.2 spellings leak into the 2004 runtime', async () => {
  // Each of these is accepted by the compiler, rejected by the LMS at runtime,
  // and invisible until someone checks a report and finds it empty.
  for (const banned of [
    'LMSInitialize',
    'LMSFinish',
    'LMSGetValue',
    'LMSSetValue',
    'LMSCommit',
    'cmi.core.',
    'student_response',
  ]) {
    check(`no ${banned}`, !runtime.includes(banned));
  }
});

await safe('completion and success are tracked separately', async () => {
  check('writes completion_status', runtime.includes('cmi.completion_status'));
  check('writes success_status', runtime.includes('cmi.success_status'));
  // An unscored course must not claim a pass or a fail, or the LMS reports a
  // pass rate for a course that never assessed anyone.
  check(
    'success_status is only asserted when graded',
    /if \(isGraded\) set\('cmi\.success_status'/.test(runtime),
  );
});

await safe('the score is reported on the scaled -1..1 axis', async () => {
  check('writes score.scaled', runtime.includes('cmi.score.scaled'));
  check('clamps to the legal range', runtime.includes('Math.max(-1, Math.min(1'));
  check('divides by 100', runtime.includes('pct / 100'));
  // raw/min/max are still written because many LMS report screens read them.
  check('writes score.raw too', runtime.includes('cmi.score.raw'));
});

await safe('times are ISO 8601 durations', async () => {
  check('builds a PT duration', runtime.includes("var out = 'PT'"));
  check('hours component', runtime.includes("out += hours + 'H'"));
  // The 1.2 CMITimespan shape (HHHH:MM:SS.SS) must not appear.
  check('no colon-separated timespan', !/p2\(hours\) \+ ':' \+ p2\(minutes\)/.test(runtime));
});

await safe('interactions use the 2004 element names', async () => {
  check('learner_response', runtime.includes('learner_response'));
  check('timestamp', runtime.includes("'timestamp'"));
  check("result is 'incorrect', not 'wrong'", runtime.includes("'incorrect'") && !runtime.includes("'wrong'"));
});

await safe('the larger suspend budget is used', async () => {
  check('64000 characters', runtime.includes('var SUSPEND_MAX = 64000'));
  check('1000-character location', runtime.includes('var LOCATION_MAX = 1000'));
  const twelve = scormApiJs();
  check('1.2 keeps its own smaller budget', twelve.includes('var SUSPEND_MAX = 4096'));
  check('1.2 keeps its 255-char location', twelve.includes('var LOCATION_MAX = 255'));
});

await safe('both runtimes expose the identical facade', async () => {
  // player.js is emitted verbatim into all three packages, so any method it
  // calls must exist in both runtimes or that package breaks at runtime only.
  const player = playerJs();
  const called = new Set<string>();
  const re = /\bS\.([A-Za-z]+)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(player)) !== null) called.add(m[1]);

  check('the player actually calls into SCORM', called.size >= 8, [...called].join(','));
  const twelve = scormApiJs();
  for (const method of [...called].sort()) {
    check(`1.2 implements ${method}`, new RegExp(`${method}: function`).test(twelve));
    check(`2004 implements ${method}`, new RegExp(`${method}: function`).test(runtime));
  }
});

// ---------------------------------------------------------------------------
group('2004 manifest');

await safe('it is well-formed XML', async () => {
  const result = XMLValidator.validate(manifestXml);
  check('valid', result === true, JSON.stringify(result));
});

await safe('it declares SCORM 2004', async () => {
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(
    manifestXml,
  );
  const manifest = parsed.manifest;
  eq('schema', manifest.metadata.schema, 'ADL SCORM');
  eq('version', String(manifest.metadata.schemaversion), '2004 3rd Edition');
  eq('adlcp v1p3', manifest['@xmlns:adlcp'], 'http://www.adlnet.org/xsd/adlcp_v1p3');
  eq('imscp v1p1', manifest['@xmlns'], 'http://www.imsglobal.org/xsd/imscp_v1p1');
  // 2004 capitalises the attribute differently from 1.2 (scormType vs
  // scormtype), and an LMS that does not find it treats the resource as an
  // asset — the course launches but never reports anything.
  eq('resource is a sco', manifest.resources.resource['@adlcp:scormType'], 'sco');
});

await safe('the passing score is declared on the scaled axis', async () => {
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(
    manifestXml,
  );
  const item = parsed.manifest.organizations.organization.item;
  const objective = item['imsss:sequencing']['imsss:objectives']['imsss:primaryObjective'];
  eq('satisfiedByMeasure', objective['@satisfiedByMeasure'], 'true');
  // 70% in the deck becomes 0.7 on the -1..1 axis cmi.score.scaled uses.
  // Compared numerically because the XML parser coerces the value; the literal
  // text in the manifest is asserted separately below.
  eq('minNormalizedMeasure', Number(objective['imsss:minNormalizedMeasure']), 0.7);
  check(
    'written with decimal places, not as an integer',
    manifestXml.includes('<imsss:minNormalizedMeasure>0.7000</imsss:minNormalizedMeasure>'),
  );
});

await safe('a nonsense passing score cannot poison the manifest', async () => {
  const broken = projectWith((p) => {
    p.settings.passingScore = Number.NaN;
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const xml = imsManifest2004(broken, ['index.html']);
  check('still valid XML', XMLValidator.validate(xml) === true);
  check('no NaN', !xml.includes('NaN'));
});

await safe('a hostile course title cannot break the XML', async () => {
  const nasty = projectWith((p) => {
    p.settings.title = 'Data & Privacy: "2026" <script>alert(1)</script>';
    p.settings.identifier = '../../etc/passwd';
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const xml = imsManifest2004(nasty, ['index.html']);
  check('still valid XML', XMLValidator.validate(xml) === true, JSON.stringify(XMLValidator.validate(xml)));
  check('no raw script tag', !xml.includes('<script>'));
  check('identifier is a safe NMTOKEN', /identifier="[A-Za-z_][A-Za-z0-9_.-]*-MANIFEST"/.test(xml));
});

await safe('every packaged file is declared', async () => {
  const files = buildFiles(demo, { scorm: '2004' });
  const manifest = files.find((f) => f.path === 'imsmanifest.xml')!.text!;
  for (const file of files) {
    if (file.path === 'imsmanifest.xml') continue;
    check(`declares ${file.path}`, manifest.includes(`href="${file.path}"`));
  }
  check('the manifest does not declare itself', !manifest.includes('href="imsmanifest.xml"'));
});

// ---------------------------------------------------------------------------
group('2004 package');

await safe('the zip opens and contains a launchable course', async () => {
  const bytes = await zipFiles(buildFiles(demo, { scorm: '2004' }));
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).sort();
  check('has a manifest at the root', names.includes('imsmanifest.xml'));
  check('has index.html at the root', names.includes('index.html'));

  const index = await zip.file('index.html')!.async('string');
  check('index loads the SCORM runtime', index.includes('scorm.js'));
  check('index loads the player after it', index.indexOf('scorm.js') < index.indexOf('player.js'));

  const scorm = await zip.file('scorm.js')!.async('string');
  check('the packaged runtime is the 2004 one', scorm.includes('API_1484_11'));
});

await safe('the package makes no external requests', async () => {
  const files = buildFiles(demo, { scorm: '2004' });
  const joined = files.map((f) => f.text ?? '').join('\n');
  // An LMS often serves SCOs from a sandboxed origin with no outbound access,
  // so anything fetched from the internet simply fails to load there.
  const external = joined.match(/https?:\/\/(?!www\.(w3|imsglobal|adlnet)\.org|www\.imsproject\.org)[^\s"')]+/g);
  check('no external URLs', external === null, (external ?? []).slice(0, 3).join(' '));
});

report();
