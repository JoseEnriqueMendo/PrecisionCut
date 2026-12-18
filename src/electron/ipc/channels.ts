export const IPC = {
  FILE_EXISTS: "file:exists",
  FILE_TRASH: "file:trash",
  DIALOG_OPEN_FILE: "dialog:openFile",
  DIALOG_OPEN_FILES: "dialog:openFiles",
  DIALOG_OPEN_PROJECT: "dialog:openProject",
  DIALOG_SAVE_PROJECT: "dialog:saveProject",
  DIALOG_SAVE_FILE: "dialog:saveFile",
  DIALOG_OPEN_DIRECTORY: "dialog:openDirectory",
  PROJECT_SAVE: "project:save",
  PROJECT_LOAD: "project:load",
  BACKEND_START: "backend:start",
  BACKEND_STOP: "backend:stop",
  BACKEND_STATUS: "backend:status",
  BACKEND_PORT: "backend:port",
  APP_VERSION: "app:getVersion",
  APP_OPEN_FOLDER: "app:openFolder",
  RECENT_GET: "recent:get",
  RECENT_ADD: "recent:add",
  RECENT_CLEAR: "recent:clear",
  WINDOW_SET_DOCUMENT: "window:setDocument",
  // ── Auto-save persistence (plan_v2) ───────────────────────────────────────
  AUTOSAVE_GET_DEFAULT_STORAGE: "autosave:getDefaultStorage",
  AUTOSAVE_CREATE_FOLDER: "autosave:createFolder",
  AUTOSAVE_CALCULATE_VIDEO_ID: "autosave:calculateVideoId",
  AUTOSAVE_WRITE: "autosave:write",
  AUTOSAVE_READ: "autosave:read",
  AUTOSAVE_DELETE: "autosave:delete",
  AUTOSAVE_EXISTS: "autosave:exists",
  // ── Folder utilities (plan_v2) ────────────────────────────────────────────
  FOLDER_EXISTS: "folder:exists",
  OUTPUT_DEFAULT_FOLDER: "output:defaultFolder",
} as const;

export type IpcChannelKey = keyof typeof IPC;
export type IpcChannelValue = (typeof IPC)[IpcChannelKey];
