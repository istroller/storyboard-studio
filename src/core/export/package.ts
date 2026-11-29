/**
 * Turns a CourseProject into deliverable files.
 *
 *   buildFiles()          -> the file list for a folder or zip (HTML5 or SCORM)
 *   buildStandaloneHtml() -> one self-contained .html (used for live preview
 *                            in the editor and for the single-file export)
 */

import type { CourseProject, Screen } from '../../shared/types.ts';
import { playerCss } from '../runtime/styles.ts';
import { playerJs } from '../runtime/player.ts';
import { toVtt } from '../runtime/captions.ts';
import { imsManifest, scormApiJs } from './scorm12.ts';
import { imsManifest2004, scormApiJs2004 } from './scorm2004.ts';

export interface OutFile {
  path: string;
  /** Exactly one of text / base64 is set. */
  text?: string;
  base64?: string;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'weba',
};

function assetFileName(id: string, mime: string, name: string): string {
  const fromName = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const ext = EXT_BY_MIME[mime] ?? (fromName || 'bin');
  return `assets/${id}.${ext}`;
}

/** Strip editor-only fields; the player never needs design notes. */
function publicScreen(screen: Screen, includeNarration: boolean): Record<string, unknown> {
  return {
    id: screen.id,
    number: screen.number,
    title: screen.title,
    kind: screen.kind,
    badge: screen.badge,
    heading: screen.heading,
    blocks: screen.blocks.map((b) =>
      b.kind === 'image'
        ? { kind: b.kind, text: b.text, assetId: b.assetId ?? '', alt: b.alt ?? '', size: b.size ?? 'full' }
        : b.kind === 'button'
          ? { kind: b.kind, text: b.text, action: b.action ?? { kind: 'none', target: '', newTab: true } }
          : { kind: b.kind, text: b.text },
    ),
    // The script ships only where the player will render it as the transcript
    // for attached audio. Anywhere else it is production wording that would sit
    // unrendered in the learner's browser, readable by anyone who opens the
    // page source — a voice-over draft is not published copy.
    narration: includeNarration ? screen.narration : '',
    audio: screen.audioAssetId,
    // Captions ride with the audio, never without it: with no voice-over there
    // is nothing to caption, and the cues would just be the script again.
    captions: screen.audioAssetId ? screen.captions : [],
    questions: screen.questions,
    branchOptions: screen.branchOptions,
    tabs: screen.tabs,
    fields: screen.fields,
    images: screen.images,
    dark: screen.dark,
    gateContinue: screen.gateContinue,
  };
}

function courseData(project: CourseProject, assetUrls: Record<string, string>): string {
  const payload = {
    settings: project.settings,
    assets: assetUrls,
    resources: project.resources.map((r) => ({
      id: r.id,
      title: r.title,
      assetId: r.assetId,
      fileName: r.fileName,
    })),
    screens: project.screens
      .filter((s) => s.published)
      // Keyed on audio alone, not on showTranscript: a screen with voice-over
      // always ships its script, because the transcript is that audio's
      // required text alternative whether it renders open or collapsed. A
      // screen without voice-over never ships it, because nothing would
      // render it.
      .map((s) => publicScreen(s, s.audioAssetId !== '')),
  };
  // </script> inside the JSON would close the tag early in the inlined build.
  const json = JSON.stringify(payload).replace(/<\//g, '<\\/');
  return `window.__COURSE__ = ${json};\n`;
}

function indexHtml(project: CourseProject, scorm: boolean): string {
  const title = project.settings.title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="styles.css">
</head>
<body>
<div id="app" class="app"></div>
<script src="course.js"></script>
${scorm ? '<script src="scorm.js"></script>\n' : ''}<script src="player.js"></script>
</body>
</html>
`;
}

/**
 * Which packaging standard to wrap the course in.
 *
 * An enum rather than a boolean because there are now three answers, and the
 * two SCORM versions differ in every identifier they use — a boolean would have
 * forced the difference into a second flag that could contradict the first.
 */
export type ScormVersion = 'none' | '1.2' | '2004';

export interface BuildOptions {
  scorm: ScormVersion;
}

export function buildFiles(project: CourseProject, options: BuildOptions): OutFile[] {
  const assetUrls: Record<string, string> = {};
  const assetFiles: OutFile[] = [];
  for (const asset of project.assets) {
    const path = assetFileName(asset.id, asset.mime, asset.name);
    assetUrls[asset.id] = path;
    assetFiles.push({ path, base64: asset.data });
  }

  const scorm = options.scorm !== 'none';
  // A .vtt per narrated screen, so the captions are usable outside this player
  // — dropped into a video editor, or a media player that wants a <track>.
  const vttFiles: OutFile[] = project.screens
    .filter((s) => s.published && s.audioAssetId && s.captions.length > 0)
    .map((s) => ({ path: `captions/${s.id}.vtt`, text: toVtt(s.captions) }));

  const files: OutFile[] = [
    { path: 'index.html', text: indexHtml(project, scorm) },
    { path: 'styles.css', text: playerCss(project.theme) },
    { path: 'course.js', text: courseData(project, assetUrls) },
    { path: 'player.js', text: playerJs() },
    ...assetFiles,
    ...vttFiles,
  ];

  if (scorm) {
    // Both versions publish the same window.__SCORM__ facade, so the runtime
    // file has the same name in either package and player.js is byte-identical
    // across all three exports.
    files.push({
      path: 'scorm.js',
      text: options.scorm === '2004' ? scormApiJs2004() : scormApiJs(),
    });
    // Listed after the runtime so the manifest declares every file including
    // itself's siblings; the manifest must not list itself.
    const listed = files.map((f) => f.path);
    files.push({
      path: 'imsmanifest.xml',
      text:
        options.scorm === '2004'
          ? imsManifest2004(project, listed)
          : imsManifest(project, listed),
    });
  }

  return files;
}

/**
 * One HTML file with everything inlined — used for the editor preview.
 * `startAt` opens the player directly on a given screen id.
 */
export function buildStandaloneHtml(project: CourseProject, startAt?: string): string {
  const assetUrls: Record<string, string> = {};
  for (const asset of project.assets) {
    assetUrls[asset.id] = `data:${asset.mime};base64,${asset.data}`;
  }
  const title = project.settings.title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${playerCss(project.theme)}</style>
</head>
<body>
<div id="app" class="app"></div>
<script>${courseData(project, assetUrls)}</script>
${startAt ? `<script>window.__START_AT__ = ${JSON.stringify(startAt)};</script>\n` : ''}<script>${playerJs()}</script>
</body>
</html>
`;
}

