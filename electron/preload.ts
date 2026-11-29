import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { CourseProject } from '../src/shared/types.ts';

type MenuChannel =
  | 'menu:import'
  | 'menu:open'
  | 'menu:save'
  | 'menu:saveAs'
  | 'menu:undo'
  | 'menu:redo'
  | 'menu:exportScorm12'
  | 'menu:exportScorm2004'
  | 'menu:exportHtml'
  | 'menu:previewBrowser'
  | 'menu:saveAndClose';

const api = {
  importPick: (): Promise<CourseProject | null> => ipcRenderer.invoke('import:pick'),
  importPath: (filePath: string): Promise<CourseProject> => ipcRenderer.invoke('import:path', filePath),

  openProject: (): Promise<{ project: CourseProject; filePath: string } | null> =>
    ipcRenderer.invoke('project:open'),
  saveProject: (project: CourseProject, filePath: string | null): Promise<string | null> =>
    ipcRenderer.invoke('project:save', project, filePath),

  autosave: (project: CourseProject, filePath: string | null): Promise<boolean> =>
    ipcRenderer.invoke('project:autosave', project, filePath),
  getRecovery: (): Promise<{
    savedAt: string;
    filePath: string | null;
    project: CourseProject;
  } | null> => ipcRenderer.invoke('project:recovery'),
  clearRecovery: (): Promise<boolean> => ipcRenderer.invoke('project:clearRecovery'),
  exportScorm: (project: CourseProject, version: '1.2' | '2004'): Promise<string | null> =>
    ipcRenderer.invoke('export:scorm', project, version),
  exportHtml: (project: CourseProject): Promise<string | null> =>
    ipcRenderer.invoke('export:html', project),

  previewInBrowser: (project: CourseProject, startAt: string | null): Promise<string> =>
    ipcRenderer.invoke('preview:browser', project, startAt),
  previewHtml: (project: CourseProject, startAt: string | null): Promise<string> =>
    ipcRenderer.invoke('preview:html', project, startAt),

  /** Electron 32+ removed File.path; this is the supported replacement. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),

  pickImages: (): Promise<Array<{ name: string; mime: string; data: string; bytes: number }>> =>
    ipcRenderer.invoke('asset:pickImages'),
  pickAudio: (): Promise<{ name: string; mime: string; data: string; bytes: number } | null> =>
    ipcRenderer.invoke('asset:pickAudio'),
  pickDocuments: (): Promise<Array<{ name: string; mime: string; data: string; bytes: number }>> =>
    ipcRenderer.invoke('asset:pickDocuments'),

  /** Lets the main process warn before closing with unsaved work. */
  setDirty: (dirty: boolean): void => ipcRenderer.send('state:dirty', dirty),
  closeWindow: (): void => ipcRenderer.send('window:close'),

  onMenu: (channel: MenuChannel, handler: () => void): (() => void) => {
    const listener = () => handler();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
};

contextBridge.exposeInMainWorld('api', api);

export type StudioApi = typeof api;
