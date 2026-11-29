/**
 * Low-level PPTX reader.
 *
 * Turns a .pptx buffer into a flat, order-stable list of shapes per slide.
 * It knows about OOXML; it knows nothing about storyboards. All storyboard
 * conventions live in storyboard.ts.
 */

import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';

/** English Metric Units per pixel (914400 EMU = 1in = 96px). */
const EMU_PER_PX = 9525;

export interface RawParagraph {
  text: string;
  /** Indent level from a:pPr/@lvl. */
  level: number;
  /** Paragraph carries a bullet character. */
  bulleted: boolean;
  bold: boolean;
  /** Font size in points, if explicitly set. */
  sizePt: number | null;
}

export interface RawShape {
  name: string;
  kind: 'text' | 'table' | 'picture';
  paragraphs: RawParagraph[];
  /** Populated when kind === 'table'. */
  table: string[][];
  /** Populated when kind === 'picture'. */
  assetId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hasGeometry: boolean;
  docIndex: number;
}

export interface RawSlide {
  index: number;
  shapes: RawShape[];
  notes: string;
}

export interface RawMedia {
  id: string;
  name: string;
  mime: string;
  base64: string;
}

export interface RawDeck {
  slides: RawSlide[];
  media: RawMedia[];
  title: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Depth-first search for the first node with the given key. */
function findNode(node: any, key: string): any {
  if (node === null || typeof node !== 'object') return undefined;
  if (key in node) return node[key];
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') {
      const hit = findNode(value, key);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/**
 * Text of a single a:p, joining runs and turning <a:br/> into newlines.
 *
 * fast-xml-parser groups children by tag name, so the interleaving of <a:r>
 * and <a:br> is not recoverable from the parsed object. The one shape that
 * matters — a line typed with Shift+Enter, which produces the strict
 * alternation r br r br r — is recoverable, because there the break count is
 * exactly one less than the run count. Anything else (breaks combined with
 * mid-line formatting runs) falls back to plain concatenation, which is what
 * this did before; the alternative would be splitting a line at a guessed
 * position.
 */
function paragraphText(p: any): string {
  if (p === null || p === undefined) return '';
  if (typeof p === 'string') return p;

  const runs = toArray(p.r).map((run) => textOf(run?.t));
  const breaks = toArray(p.br).length;
  const pieces = [...runs];

  // a:fld carries generated text such as slide numbers.
  for (const fld of toArray(p.fld)) {
    pieces.push(textOf(fld?.t));
  }
  if (pieces.length === 0 && p.t !== undefined) {
    pieces.push(textOf(p.t));
  }

  const separator = breaks > 0 && breaks === runs.length - 1 && pieces.length === runs.length ? '\n' : '';
  return pieces.join(separator);
}

function textOf(t: any): string {
  if (t === undefined || t === null) return '';
  if (typeof t === 'string') return t;
  if (typeof t === 'number') return String(t);
  if (typeof t === 'object' && '#text' in t) return String(t['#text']);
  return '';
}

function readParagraphs(txBody: any): RawParagraph[] {
  const out: RawParagraph[] = [];
  for (const p of toArray(txBody?.p)) {
    const text = paragraphText(p).replace(/ /g, ' ');
    const pPr = p?.pPr;
    const level = pPr?.['@_lvl'] ? Number(pPr['@_lvl']) : 0;
    // buNone explicitly suppresses a bullet; buChar/buAutoNum add one.
    const bulleted = Boolean(pPr && (pPr.buChar !== undefined || pPr.buAutoNum !== undefined));
    const firstRun = toArray(p?.r)[0];
    const rPr = firstRun?.rPr ?? p?.pPr?.defRPr;
    const bold = rPr?.['@_b'] === '1';
    const sz = rPr?.['@_sz'];
    out.push({
      text,
      level: Number.isFinite(level) ? level : 0,
      bulleted,
      bold,
      sizePt: sz ? Number(sz) / 100 : null,
    });
  }
  return out;
}

/**
 * Maps a shape's own coordinates onto the slide.
 *
 * Shapes inside a p:grpSp are positioned in the group's child coordinate
 * space, so their raw offsets are meaningless on the slide until the group's
 * xfrm (off/ext against chOff/chExt) is applied. Groups can nest, so these
 * compose.
 */
type Xform = (x: number, y: number, w: number, h: number) => { x: number; y: number; w: number; h: number };

const IDENTITY: Xform = (x, y, w, h) => ({ x, y, w, h });

function groupXform(grpSpPr: any, parent: Xform): Xform {
  const xfrm = grpSpPr?.xfrm;
  const off = xfrm?.off;
  const ext = xfrm?.ext;
  const chOff = xfrm?.chOff;
  const chExt = xfrm?.chExt;
  if (!off || !ext || !chOff || !chExt) return parent;

  const ox = Number(off['@_x'] ?? 0) / EMU_PER_PX;
  const oy = Number(off['@_y'] ?? 0) / EMU_PER_PX;
  const cx = Number(ext['@_cx'] ?? 0) / EMU_PER_PX;
  const cy = Number(ext['@_cy'] ?? 0) / EMU_PER_PX;
  const chx = Number(chOff['@_x'] ?? 0) / EMU_PER_PX;
  const chy = Number(chOff['@_y'] ?? 0) / EMU_PER_PX;
  const chcx = Number(chExt['@_cx'] ?? 0) / EMU_PER_PX;
  const chcy = Number(chExt['@_cy'] ?? 0) / EMU_PER_PX;
  if (!chcx || !chcy) return parent;

  const sx = cx / chcx;
  const sy = cy / chcy;
  return (x, y, w, h) => parent(ox + (x - chx) * sx, oy + (y - chy) * sy, w * sx, h * sy);
}

function readGeometry(
  spPr: any,
  xform: Xform = IDENTITY,
): { x: number; y: number; w: number; h: number; ok: boolean } {
  const xfrm = spPr?.xfrm;
  const off = xfrm?.off;
  const ext = xfrm?.ext;
  if (!off || !ext) return { x: 0, y: 0, w: 0, h: 0, ok: false };
  const mapped = xform(
    Number(off['@_x'] ?? 0) / EMU_PER_PX,
    Number(off['@_y'] ?? 0) / EMU_PER_PX,
    Number(ext['@_cx'] ?? 0) / EMU_PER_PX,
    Number(ext['@_cy'] ?? 0) / EMU_PER_PX,
  );
  return { ...mapped, ok: true };
}

function readTable(graphicFrame: any): string[][] {
  const tbl = findNode(graphicFrame?.graphic, 'tbl');
  if (!tbl) return [];
  const rows: string[][] = [];
  for (const tr of toArray(tbl.tr)) {
    const cells: string[] = [];
    for (const tc of toArray(tr.tc)) {
      const paras = readParagraphs(tc?.txBody).map((p) => p.text);
      cells.push(paras.join('\n').trim());
    }
    rows.push(cells);
  }
  return rows;
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
  emf: 'image/emf',
  wmf: 'image/wmf',
};

function mimeForName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

/** Map r:id -> target filename for one slide's .rels file. */
async function readRels(zip: JSZip, slidePath: string): Promise<Record<string, string>> {
  const relPath = slidePath.replace(/([^/]+)$/, '_rels/$1.rels');
  const file = zip.file(relPath);
  if (!file) return {};
  const xml = parser.parse(await file.async('string'));
  const rels: Record<string, string> = {};
  for (const rel of toArray(findNode(xml, 'Relationship'))) {
    const id = rel?.['@_Id'];
    const target = rel?.['@_Target'];
    if (id && target) rels[id] = String(target);
  }
  return rels;
}

/** Resolve "../media/image1.png" relative to "ppt/slides/slideN.xml". */
function resolveTarget(slidePath: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const baseParts = slidePath.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') baseParts.pop();
    else if (part !== '.') baseParts.push(part);
  }
  return baseParts.join('/');
}

function slideNumber(path: string): number {
  const m = path.match(/slide(\d+)\.xml$/);
  return m ? Number(m[1]) : 0;
}

export async function readPptx(buffer: ArrayBuffer | Uint8Array): Promise<RawDeck> {
  const zip = await JSZip.loadAsync(buffer);

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => slideNumber(a) - slideNumber(b));

  const media: RawMedia[] = [];
  const mediaIdByPath = new Map<string, string>();

  const slides: RawSlide[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const xml = parser.parse(await zip.file(slidePath)!.async('string'));
    const spTree = findNode(xml, 'spTree');
    const rels = await readRels(zip, slidePath);
    const shapes: RawShape[] = [];
    let docIndex = 0;

    const push = (shape: Omit<RawShape, 'docIndex'>) => {
      shapes.push({ ...shape, docIndex: docIndex++ });
    };

    // Shapes can be nested inside p:grpSp to any depth, and decks group things
    // constantly (a panel label with its box, an icon with its caption). Walk
    // groups recursively or that content is lost without a trace.
    const collect = async (node: any, xform: Xform): Promise<void> => {
      for (const sp of toArray(node?.sp)) {
        const geom = readGeometry(sp?.spPr, xform);
        const paragraphs = readParagraphs(sp?.txBody);
        if (paragraphs.every((p) => !p.text.trim())) continue;
        push({
          name: String(findNode(sp?.nvSpPr, 'cNvPr')?.['@_name'] ?? ''),
          kind: 'text',
          paragraphs,
          table: [],
          assetId: '',
          x: geom.x,
          y: geom.y,
          w: geom.w,
          h: geom.h,
          hasGeometry: geom.ok,
        });
      }

      for (const gf of toArray(node?.graphicFrame)) {
        const table = readTable(gf);
        if (table.length === 0) continue;
        const geom = readGeometry(gf, xform);
        push({
          name: String(findNode(gf?.nvGraphicFramePr, 'cNvPr')?.['@_name'] ?? ''),
          kind: 'table',
          paragraphs: [],
          table,
          assetId: '',
          x: geom.x,
          y: geom.y,
          w: geom.w,
          h: geom.h,
          hasGeometry: geom.ok,
        });
      }

      for (const pic of toArray(node?.pic)) {
        const embed = findNode(pic?.blipFill, 'blip')?.['@_embed'];
        if (!embed) continue;
        const target = rels[embed];
        if (!target) continue;
        const mediaPath = resolveTarget(slidePath, target);
        let assetId = mediaIdByPath.get(mediaPath) ?? '';
        if (!assetId) {
          const file = zip.file(mediaPath);
          if (!file) continue;
          const name = mediaPath.split('/').pop() ?? 'image';
          assetId = `asset-${media.length + 1}`;
          media.push({
            id: assetId,
            name,
            mime: mimeForName(name),
            base64: await file.async('base64'),
          });
          mediaIdByPath.set(mediaPath, assetId);
        }
        const geom = readGeometry(pic?.spPr, xform);
        push({
          name: String(findNode(pic?.nvPicPr, 'cNvPr')?.['@_name'] ?? ''),
          kind: 'picture',
          paragraphs: [],
          table: [],
          assetId,
          x: geom.x,
          y: geom.y,
          w: geom.w,
          h: geom.h,
          hasGeometry: geom.ok,
        });
      }

      for (const grp of toArray(node?.grpSp)) {
        await collect(grp, groupXform(grp?.grpSpPr, xform));
      }
    };

    await collect(spTree, IDENTITY);

    // Prefer visual order when every shape reports geometry — it survives decks
    // whose XML order does not match reading order. Otherwise trust doc order.
    const allPositioned = shapes.length > 0 && shapes.every((s) => s.hasGeometry);
    if (allPositioned) {
      // Group into rows so side-by-side panels read left-to-right.
      const rowTolerance = 24;
      shapes.sort((a, b) => {
        if (Math.abs(a.y - b.y) > rowTolerance) return a.y - b.y;
        if (Math.abs(a.x - b.x) > 1) return a.x - b.x;
        return a.docIndex - b.docIndex;
      });
    }

    slides.push({
      index: i,
      shapes,
      notes: await readNotes(zip, slidePath),
    });
  }

  const title = await readDeckTitle(zip);
  return { slides, media, title };
}

async function readNotes(zip: JSZip, slidePath: string): Promise<string> {
  const rels = await readRels(zip, slidePath);
  const notesTarget = Object.values(rels).find((t) => t.includes('notesSlide'));
  if (!notesTarget) return '';
  const notesPath = resolveTarget(slidePath, notesTarget);
  const file = zip.file(notesPath);
  if (!file) return '';
  const xml = parser.parse(await file.async('string'));
  // The notes body is the placeholder of type "body"; grabbing all text and
  // dropping the slide-number field is close enough for authoring notes.
  const spTree = findNode(xml, 'spTree');
  const chunks: string[] = [];
  for (const sp of toArray(spTree?.sp)) {
    const ph = findNode(sp?.nvSpPr, 'ph');
    if (ph?.['@_type'] === 'sldNum') continue;
    const text = readParagraphs(sp?.txBody)
      .map((p) => p.text)
      .join('\n')
      .trim();
    if (text) chunks.push(text);
  }
  return chunks.join('\n\n').trim();
}

async function readDeckTitle(zip: JSZip): Promise<string> {
  const file = zip.file('docProps/core.xml');
  if (!file) return '';
  const xml = parser.parse(await file.async('string'));
  const title = findNode(xml, 'title');
  return typeof title === 'string' ? title.trim() : textOf(title).trim();
}

/** Convenience for shape text as a single string. */
export function shapeText(shape: RawShape): string {
  return shape.paragraphs
    .map((p) => p.text)
    .join('\n')
    .trim();
}
