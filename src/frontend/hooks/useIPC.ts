/**
 * Thin typed wrapper around window.electron (contextBridge).
 * Returns null if running outside Electron (e.g. plain browser for tests).
 */
import type { IpcResult, RecentFile } from "@shared/types";

function getElectron() {
  if (typeof window === "undefined") return null;
  return window.electron ?? null;
}

// Built once: window.electron never changes, and callers put `ipc` in effect/callback
// deps — a fresh object per render made those effects re-run forever (IPC flood).
let cached: ReturnType<typeof buildIPC> | null = null;

export function useIPC() {
  return (cached ??= buildIPC());
}

function buildIPC() {
  const electron = getElectron();

  return {
    available: electron !== null,
    backendUrl: electron?.backendUrl ?? "http://127.0.0.1:8765",

    fileExists: (filePath: string): Promise<boolean> =>
      electron ? electron.fileExists(filePath) : Promise.resolve(false),

    openVideoFile: (): Promise<IpcResult<string>> =>
      electron
        ? electron.openVideoFile()
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    openVideoFiles: (): Promise<IpcResult<string[]>> =>
      electron
        ? electron.openVideoFiles()
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    openProject: (): Promise<IpcResult<string>> =>
      electron
        ? electron.openProject()
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    saveProject: (): Promise<IpcResult<string>> =>
      electron
        ? electron.saveProject()
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    saveFile: (defaultName?: string): Promise<IpcResult<string>> =>
      electron
        ? electron.saveFile(defaultName)
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    writeProject: (
      filePath: string,
      content: string,
    ): Promise<IpcResult<void>> =>
      electron
        ? electron.writeProject(filePath, content)
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    readProject: (filePath: string): Promise<IpcResult<unknown>> =>
      electron
        ? electron.readProject(filePath)
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    trashFile: (filePath: string): Promise<IpcResult<void>> =>
      electron
        ? electron.trashFile(filePath)
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    openFolder: (folderPath: string): Promise<IpcResult<void>> =>
      electron
        ? electron.openFolder(folderPath)
        : Promise.resolve({ success: false, error: "Not in Electron" }),

    getRecent: (): Promise<RecentFile[]> =>
      electron ? electron.getRecent() : Promise.resolve([]),

    addRecent: (item: RecentFile): Promise<IpcResult<void>> =>
      electron ? electron.addRecent(item) : Promise.resolve({ success: false }),

    clearRecent: (): Promise<IpcResult<void>> =>
      electron ? electron.clearRecent() : Promise.resolve({ success: false }),

    openDirectory: (): Promise<IpcResult<string>> =>
      electron
        ? electron.openDirectory()
        : Promise.resolve({ success: false, error: "Not in Electron" }),
  };
}
