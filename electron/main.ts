import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPptx } from '../src/core/parser/pptx.ts';
import { buildProject } from '../src/core/parser/storyboard.ts';
import type { ScormVersion } from '../src/core/export/package.ts';
import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import { zipFiles } from '../src/core/export/zip.ts';
import type { CourseProject } from '../src/shared/types.ts';
import { normalizeProject } from '../src/shared/types.ts';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
let mainWindow: BrowserWindow | null = null;
/** Mirrors the renderer's unsaved-changes state so close can be intercepted. */
let hasUnsavedChanges = false;
let forceClose = false;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1580,
    height: 980,
    minWidth: 1100,
    minHeight: 700,
    title: 'Storyboard Studio',
    backgroundColor: '#F2F4FA',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  // A .sbproj holds the only copy of the author's edits, so closing with
  // unsaved work has to be a deliberate choice rather than a silent loss.
  mainWindow.on('close', (event) => {
    if (forceClose || !hasUnsavedChanges || !mainWindow) return;
    event.preventDefault();
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Save…', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      message: 'This course has unsaved changes.',
      detail: 'Save your project before closing?',
    });
    if (choice === 2) return;
    if (choice === 1) {
      forceClose = true;
      mainWindow.close();
      return;
    }
    send('menu:saveAndClose');
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function send(channel: string, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Import Storyboard…',
          accelerator: 'CmdOrCtrl+I',
          click: () => send('menu:import'),
        },
        { type: 'separator' },
        { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: () => send('menu:open') },
        { label: 'Save Project', accelerator: 'CmdOrCtrl+S', click: () => send('menu:save') },
        { label: 'Save Project As…', accelerator: 'Shift+CmdOrCtrl+S', click: () => send('menu:saveAs') },
        { type: 'separator' },
        { label: 'Export HTML5…', accelerator: 'CmdOrCtrl+E', click: () => send('menu:exportHtml') },
        { label: 'Export SCORM 1.2…', click: () => send('menu:exportScorm12') },
        { label: 'Export SCORM 2004…', click: () => send('menu:exportScorm2004') },
        { type: 'separator' },
        { label: 'Preview in Browser', accelerator: 'CmdOrCtrl+P', click: () => send('menu:previewBrowser') },
        { type: 'separator' },
        isMac ? { role: 'close' as const } : { role: 'quit' as const },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        // Document-level undo, not the OS text-field undo: the renderer decides
        // which one applies based on where focus is.
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('menu:undo') },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: () => send('menu:redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

async function parseDeck(filePath: string): Promise<CourseProject> {
  const buffer = await readFile(filePath);
  const deck = await readPptx(buffer);
  return buildProject(deck, filePath);
}

ipcMain.handle('import:pick', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Import storyboard',
    filters: [{ name: 'PowerPoint storyboard', extensions: ['pptx'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return parseDeck(result.filePaths[0]);
});

ipcMain.handle('import:path', async (_e, filePath: string) => parseDeck(filePath));

ipcMain.handle('project:open', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Open course project',
    filters: [{ name: 'Storyboard Studio project', extensions: ['sbproj', 'json'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const text = await readFile(filePath, 'utf8');

  // The dialog accepts .json, and a .sbproj is hand-editable, so what comes
  // back here is arbitrary text until proven otherwise.
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${path.basename(filePath)} is not valid JSON, so it cannot be a course project.`);
  }
  try {
    return { project: normalizeProject(parsed), filePath };
  } catch (err) {
    throw new Error(`${path.basename(filePath)} could not be opened: ${(err as Error).message}`);
  }
});

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/** Pick one or more images and return them ready to become project assets. */
ipcMain.handle('asset:pickImages', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Add images',
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || result.filePaths.length === 0) return [];

  const picked = [];
  for (const filePath of result.filePaths) {
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    picked.push({
      name: path.basename(filePath),
      mime: IMAGE_MIME[ext] ?? 'application/octet-stream',
      data: data.toString('base64'),
      bytes: data.length,
    });
  }
  return picked;
});

const DOCUMENT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.rtf': 'application/rtf',
};

/** Pick one or more reference documents for the course Resources tab. */
ipcMain.handle('asset:pickDocuments', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Add resources',
    filters: [
      { name: 'Documents', extensions: Object.keys(DOCUMENT_MIME).map((e) => e.slice(1)) },
      { name: 'All files', extensions: ['*'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || result.filePaths.length === 0) return [];

  const picked = [];
  for (const filePath of result.filePaths) {
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    picked.push({
      name: path.basename(filePath),
      mime: DOCUMENT_MIME[ext] ?? 'application/octet-stream',
      data: data.toString('base64'),
      bytes: data.length,
    });
  }
  return picked;
});

const AUDIO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
};

/** Pick one narration recording for the current screen. */
ipcMain.handle('asset:pickAudio', async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Import voice-over',
    filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const data = await readFile(filePath);
  return {
    name: path.basename(filePath),
    mime: AUDIO_MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    data: data.toString('base64'),
    bytes: data.length,
  };
});

ipcMain.on('state:dirty', (_e, dirty: boolean) => {
  hasUnsavedChanges = dirty;
});

ipcMain.on('window:close', () => {
  forceClose = true;
  mainWindow?.close();
});

/**
 * Crash recovery (§23).
 *
 * One rolling snapshot in userData, written on a debounce by the renderer. It
 * deliberately does NOT write over the author's own .sbproj: an autosave that
 * overwrites the saved file turns a crash mid-edit into a corrupted document,
 * and removes the author's ability to abandon a session's changes by simply not
 * saving. The snapshot records where the project came from so recovery can
 * offer to restore it to the right place.
 *
 * Cleared on every successful explicit save, so a snapshot existing at startup
 * means exactly one thing: the last session ended with unsaved work.
 */
function recoveryPath(): string {
  return path.join(app.getPath('userData'), 'recovery.json');
}

ipcMain.handle(
  'project:autosave',
  async (_e, project: CourseProject, filePath: string | null) => {
    try {
      await writeFile(
        recoveryPath(),
        JSON.stringify({ savedAt: new Date().toISOString(), filePath, project }),
        'utf8',
      );
      return true;
    } catch {
      // Autosave is a safety net, not a feature the author invoked. A failure
      // here must never surface as an error over their work — the explicit save
      // path is what reports problems.
      return false;
    }
  },
);

ipcMain.handle('project:recovery', async () => {
  try {
    const raw = await readFile(recoveryPath(), 'utf8');
    const parsed = JSON.parse(raw) as {
      savedAt?: string;
      filePath?: string | null;
      project?: unknown;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.project) return null;
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      filePath: typeof parsed.filePath === 'string' ? parsed.filePath : null,
      project: normalizeProject(parsed.project),
    };
  } catch {
    // No snapshot, unreadable, or not a project. All mean the same thing here.
    return null;
  }
});

ipcMain.handle('project:clearRecovery', async () => {
  await rm(recoveryPath(), { force: true });
  return true;
});

ipcMain.handle('project:save', async (_e, project: CourseProject, filePath: string | null) => {
  let target = filePath;
  if (!target) {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'Save course project',
      defaultPath: `${project.settings.title.replace(/[^\w\s-]/g, '').trim() || 'course'}.sbproj`,
      filters: [{ name: 'Storyboard Studio project', extensions: ['sbproj'] }],
    });
    if (result.canceled || !result.filePath) return null;
    target = result.filePath;
  }
  await writeFile(target, JSON.stringify(project, null, 2), 'utf8');
  // The work is safely on disk where the author put it, so the crash snapshot
  // has nothing left to protect.
  await rm(recoveryPath(), { force: true });
  return target;
});

ipcMain.handle('export:scorm', async (_e, project: CourseProject, version: ScormVersion) => {
  const base = project.settings.title.replace(/[^\w\s-]/g, '').trim() || 'course';
  const label = version === '2004' ? 'SCORM 2004' : 'SCORM 1.2';
  const suffix = version === '2004' ? 'scorm2004' : 'scorm12';
  const result = await dialog.showSaveDialog(mainWindow!, {
    title: `Export ${label} package`,
    defaultPath: `${base}-${suffix}.zip`,
    filters: [{ name: 'SCORM package', extensions: ['zip'] }],
  });
  if (result.canceled || !result.filePath) return null;
  const files = buildFiles(project, { scorm: version });
  const zip = await zipFiles(files);
  await writeFile(result.filePath, zip);
  return result.filePath;
});

ipcMain.handle('export:html', async (_e, project: CourseProject) => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: 'Choose a folder for the HTML5 course',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const base = project.settings.title.replace(/[^\w\s-]/g, '').trim() || 'course';
  const outDir = path.join(result.filePaths[0], base);
  const files = buildFiles(project, { scorm: 'none' });
  for (const file of files) {
    const full = path.join(outDir, file.path);
    await mkdir(path.dirname(full), { recursive: true });
    if (file.base64 !== undefined) await writeFile(full, Buffer.from(file.base64, 'base64'));
    else await writeFile(full, file.text ?? '', 'utf8');
  }
  return outDir;
});

ipcMain.handle('preview:browser', async (_e, project: CourseProject, startAt: string | null) => {
  const dir = path.join(tmpdir(), 'storyboard-studio-preview');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'preview.html');
  await writeFile(file, buildStandaloneHtml(project, startAt ?? undefined), 'utf8');
  await shell.openExternal(`file://${file}`);
  return file;
});

ipcMain.handle('preview:html', async (_e, project: CourseProject, startAt: string | null) =>
  buildStandaloneHtml(project, startAt ?? undefined),
);

// ---------------------------------------------------------------------------

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
