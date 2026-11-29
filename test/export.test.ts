/** Export pipeline: HTML5 files, standalone HTML, SCORM 1.2 package + manifest. */
import JSZip from 'jszip';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import { imsManifest } from '../src/core/export/scorm12.ts';
import { emptyProject, emptyScreen } from '../src/shared/types.ts';
import type { CourseProject, Screen } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

function projectWith(mutate: (p: CourseProject) => void): CourseProject {
  const p = emptyProject();
  mutate(p);
  return p;
}

function quizScreen(id: string, correctIdx = 0): Screen {
  return {
    ...emptyScreen(id, 'quiz'),
    title: 'Check',
    questions: [
      {
        id: `${id}-q`,
        prompt: 'Which one?',
        choices: [
          { id: `${id}-c1`, text: 'One', correct: correctIdx === 0 },
          { id: `${id}-c2`, text: 'Two', correct: correctIdx === 1 },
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

/** Pull window.__COURSE__ out of a generated bundle without executing it. */
function courseJson(text: string): any {
  const m = text.match(/window\.__COURSE__ = ([\s\S]*?);\n/);
  if (!m) throw new Error('no __COURSE__ assignment found');
  return JSON.parse(m[1].replace(/<\\\//g, '</'));
}

// ---------------------------------------------------------------------------
group('file set');

await safe('HTML5 export emits the expected files', async () => {
  const p = projectWith((p) => {
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const files = buildFiles(p, { scorm: 'none' });
  const paths = files.map((f) => f.path).sort();
  eq('paths', paths, ['course.js', 'index.html', 'player.js', 'styles.css']);
  check('no scorm.js', !paths.includes('scorm.js'));
  check('no manifest', !paths.includes('imsmanifest.xml'));
});

await safe('SCORM export adds scorm.js and the manifest', async () => {
  const p = projectWith((p) => {
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const files = buildFiles(p, { scorm: '1.2' });
  const paths = files.map((f) => f.path);
  check('scorm.js present', paths.includes('scorm.js'));
  check('manifest present', paths.includes('imsmanifest.xml'));
  const html = files.find((f) => f.path === 'index.html')!.text!;
  check('index loads scorm.js before player.js', html.indexOf('scorm.js') < html.indexOf('player.js'));
});

await safe('manifest lists every packaged file', async () => {
  const p = projectWith((p) => {
    p.screens = [emptyScreen('s1', 'intro')];
    p.assets = [{ id: 'asset-1', name: 'pic.png', mime: 'image/png', data: 'AAAA' }];
  });
  const files = buildFiles(p, { scorm: '1.2' });
  const manifest = files.find((f) => f.path === 'imsmanifest.xml')!.text!;
  const listed = [...manifest.matchAll(/<file href="([^"]+)"\/>/g)].map((m) => m[1]);
  const shipped = files.map((f) => f.path).filter((f) => f !== 'imsmanifest.xml');
  const missing = shipped.filter((f) => !listed.includes(f));
  eq('every shipped file is declared', missing, []);
  const phantom = listed.filter((f) => !shipped.includes(f));
  eq('no declared file is missing from the package', phantom, []);
});

await safe('zip round-trips with correct contents', async () => {
  const p = projectWith((p) => {
    p.settings.title = 'Zip Test';
    p.screens = [emptyScreen('s1', 'intro')];
    p.assets = [{ id: 'asset-1', name: 'pic.png', mime: 'image/png', data: 'iVBORw0KGgo=' }];
  });
  const files = buildFiles(p, { scorm: '1.2' });
  const bytes = await zipFiles(files);
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).sort();
  for (const f of files) {
    check(`zip contains ${f.path}`, names.includes(f.path), names.join(','));
  }
  const back = await zip.file('assets/asset-1.png')!.async('base64');
  eq('binary asset survives the zip', back, 'iVBORw0KGgo=');
});

// ---------------------------------------------------------------------------
group('escaping / injection');

await safe('script-closing sequence in content cannot break out', async () => {
  const p = projectWith((p) => {
    p.settings.title = 'Break</script><script>alert(1)</script>';
    const s = emptyScreen('s1', 'concept');
    s.title = '</script><img src=x onerror=alert(2)>';
    s.blocks = [{ id: 'b1', kind: 'paragraph', text: '</script>evil' }];
    p.screens = [s];
  });
  const html = buildStandaloneHtml(p);
  const between = html.slice(html.indexOf('window.__COURSE__'), html.indexOf('</script>', html.indexOf('window.__COURSE__')));
  check('no raw </script> inside the data block', !between.includes('</script>'), between.slice(0, 200));
  const files = buildFiles(p, { scorm: 'none' });
  check('course.js escapes it too', !files.find((f) => f.path === 'course.js')!.text!.includes('</script>'));
});

await safe('HTML metacharacters in the title are escaped in <title>', async () => {
  const p = projectWith((p) => {
    p.settings.title = '<script>alert(1)</script> & "quotes"';
    p.screens = [emptyScreen('s1', 'intro')];
  });
  for (const html of [
    buildStandaloneHtml(p),
    buildFiles(p, { scorm: 'none' }).find((f) => f.path === 'index.html')!.text!,
  ]) {
    const titleTag = html.match(/<title>([\s\S]*?)<\/title>/)![1];
    check('no raw < in <title>', !titleTag.includes('<'), titleTag);
    check('no raw > in <title>', !titleTag.includes('>'), titleTag);
  }
});

await safe('manifest stays valid XML with hostile settings', async () => {
  const p = projectWith((p) => {
    p.settings.title = 'A & B <c> "d" \'e\'';
    p.settings.identifier = '../../etc/passwd & <evil>';
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const xml = imsManifest(p, ['index.html', 'a&b.png']);
  const valid = XMLValidator.validate(xml);
  check('well-formed XML', valid === true, JSON.stringify(valid));
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(xml);
  const id = parsed.manifest['@_identifier'];
  check('identifier has no XML-hostile chars', !/[<>&"']/.test(id), id);
  check('identifier starts with a letter or underscore', /^[A-Za-z_]/.test(id), id);
});

await safe('manifest is valid for a variety of identifiers', async () => {
  for (const identifier of ['', '123', '---', 'Ünïcödé', 'a b c', '<>&', '.....']) {
    const p = projectWith((p) => {
      p.settings.identifier = identifier;
      p.screens = [emptyScreen('s1', 'intro')];
    });
    const xml = imsManifest(p, ['index.html']);
    const valid = XMLValidator.validate(xml);
    check(`identifier ${JSON.stringify(identifier)} yields valid XML`, valid === true, JSON.stringify(valid));
    const id = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(xml).manifest['@_identifier'];
    check(`identifier ${JSON.stringify(identifier)} is a valid NMTOKEN start`, /^[A-Za-z_]/.test(id), id);
  }
});

// ---------------------------------------------------------------------------
group('payload correctness');

await safe('design notes never reach the published payload', async () => {
  const p = projectWith((p) => {
    const s = emptyScreen('s1', 'concept');
    s.designNotes = 'SECRET-INTERNAL-NOTE';
    p.screens = [s];
  });
  for (const text of [
    buildStandaloneHtml(p),
    buildFiles(p, { scorm: '1.2' }).map((f) => f.text ?? '').join('\n'),
  ]) {
    check('notes absent from output', !text.includes('SECRET-INTERNAL-NOTE'));
  }
});

await safe('unpublished screens are excluded', async () => {
  const p = projectWith((p) => {
    const a = emptyScreen('s1', 'intro');
    a.title = 'Published Screen';
    const b = emptyScreen('s2', 'appendix');
    b.title = 'APPENDIX-ONLY-TITLE';
    b.published = false;
    p.screens = [a, b];
  });
  const data = courseJson(buildFiles(p, { scorm: 'none' }).find((f) => f.path === 'course.js')!.text!);
  eq('1 screen in payload', data.screens.length, 1);
  check('appendix title absent', !JSON.stringify(data).includes('APPENDIX-ONLY-TITLE'));
});

await safe('asset urls differ between folder export and standalone', async () => {
  const p = projectWith((p) => {
    p.screens = [{ ...emptyScreen('s1', 'concept'), images: ['asset-1'] }];
    p.assets = [{ id: 'asset-1', name: 'pic.png', mime: 'image/png', data: 'AAA' }];
  });
  const folder = courseJson(buildFiles(p, { scorm: 'none' }).find((f) => f.path === 'course.js')!.text!);
  eq('relative path in folder export', folder.assets['asset-1'], 'assets/asset-1.png');
  const standalone = courseJson(buildStandaloneHtml(p));
  check('data uri in standalone', standalone.assets['asset-1'].startsWith('data:image/png;base64,'), standalone.assets['asset-1']);
});

group('resources');

await safe('a course resource ships in the payload and its file is packaged', async () => {
  const p = projectWith((p) => {
    p.assets = [{ id: 'doc-1', name: 'handout.pdf', mime: 'application/pdf', data: 'AAA' }];
    p.resources = [{ id: 'r1', title: 'Field Handout', assetId: 'doc-1', fileName: 'handout.pdf' }];
    p.screens = [emptyScreen('s1', 'concept')];
  });

  const folderFiles = buildFiles(p, { scorm: 'none' });
  const folder = courseJson(folderFiles.find((f) => f.path === 'course.js')!.text!);
  eq('one resource in the payload', folder.resources.length, 1);
  eq('title carried through', folder.resources[0].title, 'Field Handout');
  eq('assetId carried through', folder.resources[0].assetId, 'doc-1');
  check('the underlying document is a packaged file', folderFiles.some((f) => f.path === 'assets/doc-1.pdf'),
    folderFiles.map((f) => f.path).join(','));

  const standalone = courseJson(buildStandaloneHtml(p));
  check('standalone resolves it to a data uri', standalone.assets['doc-1'].startsWith('data:application/pdf;base64,'),
    standalone.assets['doc-1']);
});

await safe('a course with no resources ships an empty list, not undefined', async () => {
  const p = projectWith((p) => {
    p.screens = [emptyScreen('s1', 'concept')];
  });
  const payload = courseJson(buildStandaloneHtml(p));
  check('resources is an array', Array.isArray(payload.resources));
  eq('empty', payload.resources.length, 0);
});

await safe('asset extension derives from mime, then name, then .bin', async () => {
  const p = projectWith((p) => {
    p.assets = [
      { id: 'a1', name: 'x.png', mime: 'image/png', data: '' },
      { id: 'a2', name: 'weird.tiff', mime: 'application/octet-stream', data: '' },
      { id: 'a3', name: 'noext', mime: 'application/octet-stream', data: '' },
    ];
    p.screens = [emptyScreen('s1', 'concept')];
  });
  const paths = buildFiles(p, { scorm: 'none' }).map((f) => f.path);
  check('mime wins', paths.includes('assets/a1.png'), paths.join(','));
  check('falls back to name ext', paths.includes('assets/a2.tiff'), paths.join(','));
  check('falls back to .bin', paths.includes('assets/a3.bin'), paths.join(','));
});

await safe('generated JS is syntactically valid', async () => {
  const p = projectWith((p) => {
    p.settings.title = 'Syntax "test" \\   </script>';
    p.screens = [quizScreen('s1'), emptyScreen('s2', 'closing')];
  });
  const files = buildFiles(p, { scorm: '1.2' });
  for (const name of ['course.js', 'player.js', 'scorm.js']) {
    const src = files.find((f) => f.path === name)!.text!;
    try {
      new Function(src);
      check(`${name} parses`, true);
    } catch (err) {
      check(`${name} parses`, false, (err as Error).message);
    }
  }
});

await safe('CSS carries the theme values through', async () => {
  const p = projectWith((p) => {
    p.theme.primary = '#123456';
    p.theme.accent = '#ABCDEF';
    p.theme.radius = 20;
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const css = buildFiles(p, { scorm: 'none' }).find((f) => f.path === 'styles.css')!.text!;
  check('primary', css.includes('--primary:#123456'));
  check('accent', css.includes('--accent:#ABCDEF'));
  check('radius', css.includes('--radius:20px'));
});

// ---------------------------------------------------------------------------
group('degenerate projects');

await safe('project with zero screens still exports', async () => {
  const p = emptyProject();
  const files = buildFiles(p, { scorm: '1.2' });
  check('files produced', files.length > 0);
  const data = courseJson(files.find((f) => f.path === 'course.js')!.text!);
  eq('empty screens array', data.screens, []);
  const valid = XMLValidator.validate(files.find((f) => f.path === 'imsmanifest.xml')!.text!);
  check('manifest valid', valid === true, JSON.stringify(valid));
});

await safe('project where every screen is unpublished', async () => {
  const p = projectWith((p) => {
    p.screens = [{ ...emptyScreen('s1', 'appendix'), published: false }];
  });
  const data = courseJson(buildStandaloneHtml(p));
  eq('no screens survive', data.screens.length, 0);
});

await safe('passing score out of range still yields a sane mastery score', async () => {
  for (const [given, expected] of [
    [150, 100],
    [-20, 0],
    [80.6, 81],
  ] as Array<[number, number]>) {
    const p = projectWith((p) => {
      p.settings.passingScore = given;
      p.screens = [emptyScreen('s1', 'intro')];
    });
    const xml = imsManifest(p, ['index.html']);
    const mastery = Number(xml.match(/<adlcp:masteryscore>(\d+)<\/adlcp:masteryscore>/)![1]);
    eq(`passingScore ${given} -> mastery ${expected}`, mastery, expected);
  }
});

await safe('NaN passing score does not produce invalid XML', async () => {
  const p = projectWith((p) => {
    p.settings.passingScore = Number.NaN;
    p.screens = [emptyScreen('s1', 'intro')];
  });
  const xml = imsManifest(p, ['index.html']);
  const valid = XMLValidator.validate(xml);
  check('still well-formed', valid === true, JSON.stringify(valid));
  const mastery = xml.match(/<adlcp:masteryscore>([^<]*)<\/adlcp:masteryscore>/)![1];
  check('mastery is a number', /^\d+$/.test(mastery), `got "${mastery}"`);
});

await safe('large deck exports in reasonable time and size', async () => {
  const p = projectWith((p) => {
    p.screens = Array.from({ length: 300 }, (_, i) => ({
      ...emptyScreen(`s${i}`, 'concept'),
      title: `Screen ${i}`,
      blocks: Array.from({ length: 10 }, (_, j) => ({
        id: `b${i}-${j}`,
        kind: 'paragraph' as const,
        text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(4),
      })),
    }));
  });
  const t0 = Date.now();
  const bytes = await zipFiles(buildFiles(p, { scorm: '1.2' }));
  const ms = Date.now() - t0;
  check('zipped under 15s', ms < 15000, `${ms}ms`);
  check('zip is non-trivial', bytes.length > 1000, `${bytes.length} bytes`);
});

process.exit(report() > 0 ? 1 : 0);
