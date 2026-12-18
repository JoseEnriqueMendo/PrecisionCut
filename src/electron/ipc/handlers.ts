import { ipcMain, dialog, app, shell, BrowserWindow } from "electron";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { IPC } from "./channels";

const MAX_RECENT = 10;

function getRecentFilePath(): string {
  return path.join(app.getPath("userData"), "recent.json");
}

function loadRecent(): unknown[] {
  try {
    return JSON.parse(fs.readFileSync(getRecentFilePath(), "utf-8"));
  } catch {
    return [];
  }
}

function saveRecent(items: unknown[]): void {
  const filePath = getRecentFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(items, null, 2));
}

// Last folder used per open dialog — "cut" (Open File) and "merge" are remembered separately.
type DirKey = "cut" | "merge";

function getLastDirsPath(): string {
  return path.join(app.getPath("userData"), "last-dirs.json");
}

function getLastDir(key: DirKey): string | undefined {
  try {
    const dir = JSON.parse(fs.readFileSync(getLastDirsPath(), "utf-8"))[key];
    return dir && fs.existsSync(dir) ? dir : undefined;
  } catch {
    return undefined;
  }
}

function setLastDir(key: DirKey, filePath: string): void {
  let dirs: Record<string, string> = {};
  try { dirs = JSON.parse(fs.readFileSync(getLastDirsPath(), "utf-8")); } catch { /* first write */ }
  dirs[key] = path.dirname(filePath);
  try { fs.writeFileSync(getLastDirsPath(), JSON.stringify(dirs, null, 2)); } catch { /* non-critical */ }
}

export function registerIpcHandlers(): void {
  ipcMain.handle(IPC.FILE_EXISTS, (_e, filePath: string) => {
    return fs.existsSync(filePath);
  });

  ipcMain.handle(IPC.DIALOG_OPEN_FILE, async () => {
    const result = await dialog.showOpenDialog({
      title: "Open Video File",
      defaultPath: getLastDir("cut"),
      filters: [
        {
          name: "Video Files",
          extensions: ["mp4", "mkv", "avi", "mov", "ts", "webm", "m2ts", "mts"],
        },
        { name: "All Files", extensions: ["*"] },
      ],
      properties: ["openFile"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false };
    }
    setLastDir("cut", result.filePaths[0]);
    return { success: true, data: result.filePaths[0] };
  });

  ipcMain.handle(IPC.DIALOG_OPEN_FILES, async () => {
    const result = await dialog.showOpenDialog({
      title: "Select Videos to Merge",
      defaultPath: getLastDir("merge"),
      filters: [
        {
          name: "Video Files",
          extensions: ["mp4", "mkv", "avi", "mov", "ts", "webm", "m2ts", "mts"],
        },
        { name: "All Files", extensions: ["*"] },
      ],
      properties: ["openFile", "multiSelections"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false };
    }
    setLastDir("merge", result.filePaths[0]);
    return { success: true, data: result.filePaths };
  });

  ipcMain.handle(IPC.DIALOG_OPEN_PROJECT, async () => {
    const result = await dialog.showOpenDialog({
      title: "Open PrecisionCut Project",
      filters: [{ name: "PrecisionCut Project", extensions: ["pcs"] }],
      properties: ["openFile"],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false };
    }
    return { success: true, data: result.filePaths[0] };
  });

  ipcMain.handle(IPC.DIALOG_SAVE_PROJECT, async () => {
    const result = await dialog.showSaveDialog({
      title: "Save Project",
      filters: [{ name: "PrecisionCut Project", extensions: ["pcs"] }],
      defaultPath: "project.pcs",
    });
    if (result.canceled || !result.filePath) {
      return { success: false };
    }
    return { success: true, data: result.filePath };
  });

  ipcMain.handle(IPC.DIALOG_SAVE_FILE, async (_e, defaultName: string) => {
    const result = await dialog.showSaveDialog({
      title: "Export Video",
      defaultPath: defaultName || "output.mp4",
      filters: [
        { name: "MP4 Video", extensions: ["mp4"] },
        { name: "MKV Video", extensions: ["mkv"] },
        { name: "MOV Video", extensions: ["mov"] },
      ],
    });
    if (result.canceled || !result.filePath) {
      return { success: false };
    }
    return { success: true, data: result.filePath };
  });

  ipcMain.handle(
    IPC.PROJECT_SAVE,
    async (_e, filePath: string, content: string) => {
      try {
        fs.writeFileSync(filePath, content, "utf-8");
        return { success: true };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    },
  );

  ipcMain.handle(IPC.PROJECT_LOAD, async (_e, filePath: string) => {
    try {
      const content = fs.readFileSync(filePath, "utf-8");
      return { success: true, data: JSON.parse(content) };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle(IPC.APP_VERSION, () => {
    return app.getVersion();
  });

  // Recycle Bin, not unlink — recoverable if the user regrets it.
  ipcMain.handle(IPC.FILE_TRASH, async (_e, filePath: string) => {
    try {
      await shell.trashItem(filePath);
      return { success: true };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle(IPC.APP_OPEN_FOLDER, async (_e, folderPath: string) => {
    await shell.openPath(folderPath);
    return { success: true };
  });

  ipcMain.handle(IPC.RECENT_GET, () => {
    return loadRecent();
  });

  ipcMain.handle(IPC.RECENT_ADD, (_e, item: unknown) => {
    const recent = loadRecent();
    const filtered = (recent as Array<{ path: string }>).filter(
      (r) => r.path !== (item as { path: string }).path,
    );
    filtered.unshift(item as { path: string });
    saveRecent(filtered.slice(0, MAX_RECENT));
    return { success: true };
  });

  ipcMain.handle(IPC.RECENT_CLEAR, () => {
    saveRecent([]);
    return { success: true };
  });

  ipcMain.handle(
    IPC.WINDOW_SET_DOCUMENT,
    (event, payload: { title: string; edited: boolean }) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) {
        win.setTitle(payload.title);
        win.setDocumentEdited(payload.edited);
      }
      return { success: true };
    },
  );

  // ── Auto-save persistence (plan_v2) ─────────────────────────────────────────

  ipcMain.handle(IPC.DIALOG_OPEN_DIRECTORY, async () => {
    const result = await dialog.showOpenDialog({
      title: "Select Project Storage Folder",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || result.filePaths.length === 0)
      return { success: false };
    return { success: true, data: result.filePaths[0] };
  });

  ipcMain.handle(IPC.OUTPUT_DEFAULT_FOLDER, (_e, kind: "cut" | "merge" | "snapshot") => {
    if (kind === "snapshot") return path.join(app.getPath("pictures"), "PrecisionCut");
    return path.join(app.getPath("videos"), "PrecisionCut", kind === "merge" ? "Merge" : "Cut");
  });

  ipcMain.handle(IPC.AUTOSAVE_GET_DEFAULT_STORAGE, () => {
    return path.join(app.getPath("userData"), "projects");
  });

  ipcMain.handle(IPC.AUTOSAVE_CREATE_FOLDER, (_e, folderPath: string) => {
    try {
      fs.mkdirSync(folderPath, { recursive: true });
      return { success: true };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle(IPC.AUTOSAVE_CALCULATE_VIDEO_ID, (_e, filePath: string) => {
    try {
      const stats = fs.statSync(filePath);
      const raw = filePath + stats.size + stats.mtimeMs;
      const hash = crypto.createHash("sha256").update(raw).digest("hex");
      return { success: true, data: hash };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  });

  ipcMain.handle(
    IPC.AUTOSAVE_WRITE,
    (_e, folderPath: string, videoId: string, content: string) => {
      try {
        fs.mkdirSync(folderPath, { recursive: true });
        fs.writeFileSync(
          path.join(folderPath, `${videoId}.json`),
          content,
          "utf-8",
        );
        return { success: true };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    },
  );

  ipcMain.handle(
    IPC.AUTOSAVE_READ,
    (_e, folderPath: string, videoId: string) => {
      try {
        const filePath = path.join(folderPath, `${videoId}.json`);
        const content = fs.readFileSync(filePath, "utf-8");
        return { success: true, data: JSON.parse(content) };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    },
  );

  ipcMain.handle(
    IPC.AUTOSAVE_DELETE,
    (_e, folderPath: string, videoId: string) => {
      try {
        const filePath = path.join(folderPath, `${videoId}.json`);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        return { success: true };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    },
  );

  ipcMain.handle(
    IPC.AUTOSAVE_EXISTS,
    (_e, folderPath: string, videoId: string) => {
      try {
        const filePath = path.join(folderPath, `${videoId}.json`);
        return fs.existsSync(filePath);
      } catch {
        return false;
      }
    },
  );

  ipcMain.handle(IPC.FOLDER_EXISTS, (_e, folderPath: string) => {
    try {
      const stat = fs.statSync(folderPath);
      return stat.isDirectory();
    } catch {
      return false;
    }
  });
}
