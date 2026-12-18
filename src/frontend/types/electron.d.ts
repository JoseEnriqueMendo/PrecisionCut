import type { IpcResult, RecentFile } from "@shared/types";

interface ElectronAPI {
  backendUrl: string;
  fileExists: (filePath: string) => Promise<boolean>;
  trashFile: (filePath: string) => Promise<IpcResult<void>>;
  openVideoFile: () => Promise<IpcResult<string>>;
  openVideoFiles: () => Promise<IpcResult<string[]>>;
  openProject: () => Promise<IpcResult<string>>;
  saveProject: () => Promise<IpcResult<string>>;
  saveFile: (defaultName?: string) => Promise<IpcResult<string>>;
  openDirectory: () => Promise<IpcResult<string>>;
  writeProject: (filePath: string, content: string) => Promise<IpcResult<void>>;
  readProject: (filePath: string) => Promise<IpcResult<unknown>>;
  getVersion: () => Promise<string>;
  openFolder: (folderPath: string) => Promise<IpcResult<void>>;
  getRecent: () => Promise<RecentFile[]>;
  addRecent: (item: RecentFile) => Promise<IpcResult<void>>;
  clearRecent: () => Promise<IpcResult<void>>;
  setWindowDocument: (
    title: string,
    edited: boolean,
  ) => Promise<{ success: boolean }>;
  // ── Auto-save persistence (plan_v2) ──────────────────────────────────────────
  getDefaultStorageFolder: () => Promise<string>;
  createFolder: (folderPath: string) => Promise<IpcResult<void>>;
  calculateVideoId: (filePath: string) => Promise<IpcResult<string>>;
  writeAutoSaveProject: (
    folderPath: string,
    videoId: string,
    content: string,
  ) => Promise<IpcResult<void>>;
  readAutoSaveProject: (
    folderPath: string,
    videoId: string,
  ) => Promise<IpcResult<unknown>>;
  deleteAutoSaveProject: (
    folderPath: string,
    videoId: string,
  ) => Promise<IpcResult<void>>;
  checkAutoSaveExists: (
    folderPath: string,
    videoId: string,
  ) => Promise<boolean>;
  // ── Folder utilities (plan_v2) ──────────────────────────────────────────────
  folderExists: (folderPath: string) => Promise<boolean>;
  getDefaultFolder: (kind: "cut" | "merge" | "snapshot") => Promise<string>;
}

declare global {
  const __BUILD_DATE__: string;
  interface Window {
    electron: ElectronAPI;
  }
}

export {};
