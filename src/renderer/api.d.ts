import type { CourseProject } from '../shared/types.ts';

declare global {
  interface Window {
    api: {
      importPick(): Promise<CourseProject | null>;
      importPath(filePath: string): Promise<CourseProject>;
      openProject(): Promise<{ project: CourseProject; filePath: string } | null>;
      saveProject(project: CourseProject, filePath: string | null): Promise<string | null>;
      autosave(project: CourseProject, filePath: string | null): Promise<boolean>;
      getRecovery(): Promise<{
        savedAt: string;
        filePath: string | null;
        project: CourseProject;
      } | null>;
      clearRecovery(): Promise<boolean>;
      exportScorm(project: CourseProject, version: '1.2' | '2004'): Promise<string | null>;
      exportHtml(project: CourseProject): Promise<string | null>;
      previewInBrowser(project: CourseProject, startAt: string | null): Promise<string>;
      previewHtml(project: CourseProject, startAt: string | null): Promise<string>;
      pathForFile(file: File): string;
      pickImages(): Promise<Array<{ name: string; mime: string; data: string; bytes: number }>>;
      pickAudio(): Promise<{ name: string; mime: string; data: string; bytes: number } | null>;
      pickDocuments(): Promise<Array<{ name: string; mime: string; data: string; bytes: number }>>;
      setDirty(dirty: boolean): void;
      closeWindow(): void;
      onMenu(channel: string, handler: () => void): () => void;
    };
  }
}

export {};
