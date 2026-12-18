import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../ipc/channels";

const BACKEND_PORT = 8765;

const electronAPI = {
  // Backend info
  backendUrl: `http://127.0.0.1:${BACKEND_PORT}`,

  // File system
  fileExists: (filePath: string) =>
    ipcRenderer.invoke(IPC.FILE_EXISTS, filePath),
  trashFile: (filePath: string) =>
    ipcRenderer.invoke(IPC.FILE_TRASH, filePath),

  // Dialogs
  openVideoFile: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE),
  openVideoFiles: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_FILES),
  openProject: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_PROJECT),
  saveProject: () => ipcRenderer.invoke(IPC.DIALOG_SAVE_PROJECT),
  saveFile: (defaultName?: string) =>
    ipcRenderer.invoke(IPC.DIALOG_SAVE_FILE, defaultName),
  openDirectory: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_DIRECTORY),

  // Project persistence (.pcs manual save/load)
  writeProject: (filePath: string, content: string) =>
    ipcRenderer.invoke(IPC.PROJECT_SAVE, filePath, content),
  readProject: (filePath: string) =>
    ipcRenderer.invoke(IPC.PROJECT_LOAD, filePath),

  // App
  getVersion: () => ipcRenderer.invoke(IPC.APP_VERSION),
  openFolder: (folderPath: string) =>
    ipcRenderer.invoke(IPC.APP_OPEN_FOLDER, folderPath),

  // Recent files
  getRecent: () => ipcRenderer.invoke(IPC.RECENT_GET),
  addRecent: (item: unknown) => ipcRenderer.invoke(IPC.RECENT_ADD, item),
  clearRecent: () => ipcRenderer.invoke(IPC.RECENT_CLEAR),

  setWindowDocument: (title: string, edited: boolean) =>
    ipcRenderer.invoke(IPC.WINDOW_SET_DOCUMENT, { title, edited }),

  // ── Auto-save persistence (plan_v2) ─────────────────────────────────────────
  getDefaultStorageFolder: (): Promise<string> =>
    ipcRenderer.invoke(IPC.AUTOSAVE_GET_DEFAULT_STORAGE),
  createFolder: (folderPath: string) =>
    ipcRenderer.invoke(IPC.AUTOSAVE_CREATE_FOLDER, folderPath),
  calculateVideoId: (filePath: string) =>
    ipcRenderer.invoke(IPC.AUTOSAVE_CALCULATE_VIDEO_ID, filePath),
  writeAutoSaveProject: (
    folderPath: string,
    videoId: string,
    content: string,
  ) => ipcRenderer.invoke(IPC.AUTOSAVE_WRITE, folderPath, videoId, content),
  readAutoSaveProject: (folderPath: string, videoId: string) =>
    ipcRenderer.invoke(IPC.AUTOSAVE_READ, folderPath, videoId),
  deleteAutoSaveProject: (folderPath: string, videoId: string) =>
    ipcRenderer.invoke(IPC.AUTOSAVE_DELETE, folderPath, videoId),
  checkAutoSaveExists: (
    folderPath: string,
    videoId: string,
  ): Promise<boolean> =>
    ipcRenderer.invoke(IPC.AUTOSAVE_EXISTS, folderPath, videoId),

  // ── Folder utilities (plan_v2) ──────────────────────────────────────────────
  folderExists: (folderPath: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.FOLDER_EXISTS, folderPath),
  getDefaultFolder: (kind: "cut" | "merge" | "snapshot"): Promise<string> =>
    ipcRenderer.invoke(IPC.OUTPUT_DEFAULT_FOLDER, kind),
};

contextBridge.exposeInMainWorld("electron", electronAPI);

// Type declaration is co-located in src/frontend/types/electron.d.ts
