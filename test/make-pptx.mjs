/**
 * Minimal PPTX fixture builder.
 *
 * Produces real OOXML .pptx buffers from a compact slide spec so the parser can
 * be driven with controlled input. Only the parts readPptx() looks at are
 * emitted (slides, rels, media, notes, docProps/core.xml).
 */
import JSZip from 'jszip';

const EMU = 9525;

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * shape spec:
 *   { text: 'a\nb' | ['a','b'], x, y, w, h, name, bullet: bool|number[],
 *     bold, sizePt, noGeom: bool }
 *   { table: [[...],[...]], x, y, w, h }
 *   { pic: 'image1.png', x, y, w, h }
 */
function shapeXml(sp) {
  const name = esc(sp.name ?? 'Shape');
  const x = Math.round((sp.x ?? 0) * EMU);
  const y = Math.round((sp.y ?? 0) * EMU);
  const w = Math.round((sp.w ?? 300) * EMU);
  const h = Math.round((sp.h ?? 60) * EMU);
  const xfrm = sp.noGeom
    ? ''
    : `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;

  // A real p:grpSp. Children keep their own slide coordinates and the group's
  // chOff/chExt are set to match its off/ext, so the transform is identity —
  // exactly what PowerPoint writes when you group without resizing.
  if (sp.group) {
    const xs = sp.group.map((c) => c.x ?? 0);
    const ys = sp.group.map((c) => c.y ?? 0);
    const x2s = sp.group.map((c) => (c.x ?? 0) + (c.w ?? 300));
    const y2s = sp.group.map((c) => (c.y ?? 0) + (c.h ?? 60));
    const gx = Math.round(Math.min(...xs) * EMU);
    const gy = Math.round(Math.min(...ys) * EMU);
    const gcx = Math.round((Math.max(...x2s) - Math.min(...xs)) * EMU);
    const gcy = Math.round((Math.max(...y2s) - Math.min(...ys)) * EMU);
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr><a:xfrm><a:off x="${gx}" y="${gy}"/><a:ext cx="${gcx}" cy="${gcy}"/>
<a:chOff x="${gx}" y="${gy}"/><a:chExt cx="${gcx}" cy="${gcy}"/></a:xfrm></p:grpSpPr>
${sp.group.map(shapeXml).join('\n')}</p:grpSp>`;
  }

  if (sp.pic) {
    return `<p:pic><p:nvPicPr><p:cNvPr id="1" name="${name}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
<p:blipFill><a:blip r:embed="${sp.rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
<p:spPr>${xfrm}</p:spPr></p:pic>`;
  }

  if (sp.table) {
    const rows = sp.table
      .map(
        (row) =>
          `<a:tr h="370840">${row
            .map(
              (cell) =>
                `<a:tc><a:txBody><a:bodyPr/>${String(cell)
                  .split('\n')
                  .map((l) => `<a:p><a:r><a:t>${esc(l)}</a:t></a:r></a:p>`)
                  .join('')}</a:txBody><a:tcPr/></a:tc>`,
            )
            .join('')}</a:tr>`,
      )
      .join('');
    return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="${name}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>
<p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></p:xfrm>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid/>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  }

  const lines = Array.isArray(sp.text) ? sp.text : String(sp.text ?? '').split('\n');
  const bulletSet = Array.isArray(sp.bullet) ? new Set(sp.bullet) : null;
  const paras = lines
    .map((line, i) => {
      const bulleted = bulletSet ? bulletSet.has(i) : Boolean(sp.bullet);
      const lvl = sp.levels?.[i] ?? 0;
      const pPr = `<a:pPr${lvl ? ` lvl="${lvl}"` : ''}>${
        bulleted ? '<a:buChar char="&#8226;"/>' : ''
      }</a:pPr>`;
      const rPr = `<a:rPr lang="en-US"${sp.bold ? ' b="1"' : ''}${
        sp.sizePt ? ` sz="${sp.sizePt * 100}"` : ''
      }/>`;
      if (line === '') return `<a:p>${pPr}<a:endParaRPr/></a:p>`;
      return `<a:p>${pPr}<a:r>${rPr}<a:t>${esc(line)}</a:t></a:r></a:p>`;
    })
    .join('');

  return `<p:sp><p:nvSpPr><p:cNvPr id="3" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
<p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
}

/**
 * @param {Array<{shapes:Array, notes?:string}>} slides
 * @param {{title?:string, media?:Record<string,Buffer|Uint8Array>, corrupt?:string}} opts
 */
export async function makePptx(slides, opts = {}) {
  const zip = new JSZip();
  const media = opts.media ?? {};

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`,
  );

  if (opts.title !== undefined) {
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${esc(opts.title)}</dc:title></cp:coreProperties>`,
    );
  }

  const sldIds = slides
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`)
    .join('');
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<p:sldIdLst>${sldIds}</p:sldIdLst>
<p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
  );

  for (const [name, data] of Object.entries(media)) {
    zip.file(`ppt/media/${name}`, data);
  }

  slides.forEach((slide, i) => {
    const n = i + 1;
    const rels = [];
    let ridN = 100;

    const shapes = (slide.shapes ?? []).map((sp) => {
      if (sp.pic) {
        const rid = `rId${ridN++}`;
        rels.push(
          `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${sp.pic}"/>`,
        );
        return { ...sp, rid };
      }
      return sp;
    });

    if (slide.notes) {
      rels.push(
        `<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`,
      );
      zip.file(
        `ppt/notesSlides/notesSlide${n}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>
<p:sp><p:nvSpPr><p:cNvPr id="1" name="Slide Number Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:fld id="x" type="slidenum"><a:t>${n}</a:t></a:fld></a:p></p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${String(
          slide.notes,
        )
          .split('\n')
          .map((l) => `<a:p><a:r><a:t>${esc(l)}</a:t></a:r></a:p>`)
          .join('')}</p:txBody></p:sp>
</p:spTree></p:cSld></p:notes>`,
      );
    }

    zip.file(
      `ppt/slides/_rels/slide${n}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join(
        '',
      )}</Relationships>`,
    );

    zip.file(
      `ppt/slides/slide${n}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree>
<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
${shapes.map(shapeXml).join('\n')}
</p:spTree></p:cSld></p:sld>`,
    );
  });

  return zip.generateAsync({ type: 'nodebuffer' });
}

/** 1x1 transparent PNG. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
