/**
 * The browser implementation of `window.api`.
 *
 * The desktop app reaches the file system through Electron (electron/preload.ts).
 * Everything the renderer needs from that bridge is file in / file out, which a
 * browser can do on its own: a hidden <input type="file"> to read, a download
 * to write. So the website runs the same renderer and the same core/ code, with
 * this file standing in for the desktop shell. Nothing leaves the browser.
 */
import { buildFiles, buildStandaloneHtml } from '../core/export/package.ts';
import { zipFiles } from '../core/export/zip.ts';
import { readPptx } from '../core/parser/pptx.ts';
import { buildProject } from '../core/parser/storyboard.ts';
import { normalizeProject, type CourseProject } from '../shared/types.ts';

const RECOVERY_KEY = 'storyboard-studio:recovery';
const MAX_PPTX_BYTES = 200 * 1024 * 1024;

type Picked = { name: string; mime: string; data: string; bytes: number };

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    let settled = false;
    const done = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => done(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => done([]));
    document.body.appendChild(input);
    input.click();
  });
}

async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function toPicked(file: File, fallbackMime: string): Promise<Picked> {
  return { name: file.name, mime: file.type || fallbackMime, data: await toBase64(file), bytes: file.size };
}

function download(name: string, data: string | Uint8Array, type: string): void {
  const part: BlobPart = typeof data === 'string' ? data : (data.slice().buffer as ArrayBuffer);
  const url = URL.createObjectURL(new Blob([part], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const baseName = (p: CourseProject) => p.settings.title.replace(/[^\w\s-]/g, '').trim() || 'course';

async function parseDeck(file: File): Promise<CourseProject> {
  if (file.size > MAX_PPTX_BYTES) throw new Error(`${file.name} is larger than 200 MB.`);
  const deck = await readPptx(new Uint8Array(await file.arrayBuffer()));
  return buildProject(deck, file.name);
}

/** Files dropped on the window, keyed by the token pathForFile() hands out. */
const dropped = new Map<string, File>();
let dropSeq = 0;
let dirty = false;

const MENU_KEYS: Array<{ key: string; shift: boolean; channel: string }> = [
  { key: 'i', shift: false, channel: 'menu:import' },
  { key: 'o', shift: false, channel: 'menu:open' },
  { key: 's', shift: false, channel: 'menu:save' },
  { key: 's', shift: true, channel: 'menu:saveAs' },
  { key: 'z', shift: false, channel: 'menu:undo' },
  { key: 'z', shift: true, channel: 'menu:redo' },
  { key: 'e', shift: false, channel: 'menu:exportHtml' },
  { key: 'p', shift: false, channel: 'menu:previewBrowser' },
];
const handlers = new Map<string, Set<() => void>>();

window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const hit = MENU_KEYS.find((m) => m.key === e.key.toLowerCase() && m.shift === e.shiftKey);
  if (!hit) return;
  // Inside a text field, undo/redo belong to the field, as users expect on the web.
  const t = e.target as HTMLElement | null;
  if ((hit.channel === 'menu:undo' || hit.channel === 'menu:redo') && t?.closest('input, textarea, [contenteditable]')) return;
  const set = handlers.get(hit.channel);
  if (!set?.size) return;
  e.preventDefault();
  set.forEach((fn) => fn());
});

window.addEventListener('beforeunload', (e) => {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = '';
});

export const webApi: Window['api'] = {
  async importPick() {
    const [file] = await pickFiles('.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', false);
    return file ? parseDeck(file) : null;
  },
  async importPath(token) {
    const file = dropped.get(token);
    dropped.delete(token);
    if (!file) throw new Error('The dropped file is no longer available. Drop it again.');
    return parseDeck(file);
  },
  pathForFile(file) {
    const token = `drop:${++dropSeq}`;
    dropped.set(token, file);
    return token;
  },

  async openProject() {
    const [file] = await pickFiles('.sbproj,.json,application/json', false);
    if (!file) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error(`${file.name} is not valid JSON, so it cannot be a course project.`);
    }
    return { project: normalizeProject(parsed), filePath: file.name };
  },
  async saveProject(project, filePath) {
    const name = filePath && /\.(sbproj|json)$/i.test(filePath) ? filePath : `${baseName(project)}.sbproj`;
    download(name, JSON.stringify(project, null, 2), 'application/json');
    try { localStorage.removeItem(RECOVERY_KEY); } catch { /* storage unavailable */ }
    return name;
  },

  async autosave(project, filePath) {
    try {
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({ savedAt: new Date().toISOString(), filePath, project }));
      return true;
    } catch {
      // Quota (large images or audio) or storage disabled: the author still has Save.
      return false;
    }
  },
  async getRecovery() {
    try {
      const raw = localStorage.getItem(RECOVERY_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { savedAt?: string; filePath?: string | null; project?: unknown };
      if (!parsed?.project) return null;
      return {
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
        filePath: typeof parsed.filePath === 'string' ? parsed.filePath : null,
        project: normalizeProject(parsed.project),
      };
    } catch {
      return null;
    }
  },
  async clearRecovery() {
    try { localStorage.removeItem(RECOVERY_KEY); } catch { /* storage unavailable */ }
    return true;
  },

  async exportScorm(project, version) {
    const name = `${baseName(project)}-${version === '2004' ? 'scorm2004' : 'scorm12'}.zip`;
    download(name, await zipFiles(buildFiles(project, { scorm: version })), 'application/zip');
    return name;
  },
  async exportHtml(project) {
    const name = `${baseName(project)}-html5.zip`;
    download(name, await zipFiles(buildFiles(project, { scorm: 'none' })), 'application/zip');
    return name;
  },

  async previewInBrowser(project, startAt) {
    const url = URL.createObjectURL(
      new Blob([buildStandaloneHtml(project, startAt ?? undefined)], { type: 'text/html' }),
    );
    const win = window.open(url, '_blank');
    if (!win) throw new Error('The preview tab was blocked. Allow pop-ups for this site and try again.');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return url;
  },
  async previewHtml(project, startAt) {
    return buildStandaloneHtml(project, startAt ?? undefined);
  },

  async pickImages() {
    const files = await pickFiles('image/png,image/jpeg,image/gif,image/svg+xml,image/webp', true);
    return Promise.all(files.map((f) => toPicked(f, 'application/octet-stream')));
  },
  async pickAudio() {
    const [file] = await pickFiles('audio/mpeg,audio/wav,audio/mp4,audio/aac,audio/ogg,.mp3,.wav,.m4a,.aac,.ogg', false);
    return file ? toPicked(file, 'audio/mpeg') : null;
  },
  async pickDocuments() {
    const files = await pickFiles('.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.rtf', true);
    return Promise.all(files.map((f) => toPicked(f, 'application/octet-stream')));
  },

  setDirty(next) {
    dirty = next;
  },
  closeWindow() {
    /* A browser tab closes itself; nothing to do. */
  },
  onMenu(channel, handler) {
    if (!handlers.has(channel)) handlers.set(channel, new Set());
    handlers.get(channel)!.add(handler);
    return () => handlers.get(channel)?.delete(handler);
  },
};
