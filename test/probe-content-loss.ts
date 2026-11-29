/** Two structures real PowerPoint decks contain constantly. */
import JSZip from 'jszip';
import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function deck(spTreeInner: string) {
  const zip = new JSZip();
  zip.file('ppt/media/image1.png', PNG);
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`,
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>${spTreeInner}</p:spTree></p:cSld></p:sld>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

const sp = (name: string, paras: string, x = 100, y = 100) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="1" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
<p:spPr><a:xfrm><a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="3000000" cy="1000000"/></a:xfrm></p:spPr>
<p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`;

// ---- 1. soft line breaks (Shift+Enter in PowerPoint) ----------------------
console.log('--- <a:br/> soft line breaks ---');
{
  const paras = `<a:p><a:r><a:t>First line</a:t></a:r><a:br/><a:r><a:t>Second line</a:t></a:r></a:p>`;
  const d = await readPptx(await deck(sp('Body', paras)));
  const text = d.slides[0].shapes[0]?.paragraphs[0]?.text;
  console.log('  raw text  :', JSON.stringify(text));
  console.log(
    text === 'First line\nSecond line'
      ? '  OK — break became a newline'
      : '  >>> LOSS — the two lines are welded together',
  );
}

// ---- 2. grouped shapes (p:grpSp) -----------------------------------------
console.log('\n--- grouped shapes (p:grpSp) ---');
{
  const inner =
    sp('Loose', `<a:p><a:r><a:t>Text outside the group</a:t></a:r></a:p>`, 100, 100) +
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group 1"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5000000" cy="3000000"/></a:xfrm></p:grpSpPr>
${sp('Grouped1', `<a:p><a:r><a:t>ON-SCREEN TEXT</a:t></a:r></a:p>`, 100, 300)}
${sp('Grouped2', `<a:p><a:r><a:t>Text inside the group</a:t></a:r></a:p>`, 100, 340)}
</p:grpSp>`;
  const d = await readPptx(await deck(inner));
  const all = d.slides[0].shapes.map((s) => s.paragraphs.map((p) => p.text).join(' / '));
  console.log('  shapes found:', JSON.stringify(all));
  const project = buildProject(d, 'x.pptx');
  const blocks = project.screens[0].blocks.map((b) => b.text);
  console.log('  blocks      :', JSON.stringify(blocks));
  console.log(
    blocks.some((b) => b.includes('inside the group'))
      ? '  OK — grouped text was read'
      : '  >>> LOSS — every shape inside the group was dropped',
  );
}

// ---- 3. nested group ------------------------------------------------------
console.log('\n--- picture nested in a group ---');
{
  const inner = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:pic><p:nvPicPr><p:cNvPr id="4" name="Pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
<p:blipFill><a:blip r:embed="rId9"/></p:blipFill><p:spPr/></p:pic></p:grpSp>`;
  const d = await readPptx(await deck(inner));
  console.log('  pictures found:', d.slides[0].shapes.filter((s) => s.kind === 'picture').length);
  console.log(
    d.slides[0].shapes.some((s) => s.kind === 'picture')
      ? '  OK'
      : '  >>> LOSS — grouped images are dropped',
  );
}
