import { useState, useEffect, useCallback } from "react";
import { useT } from "./i18n";
import { useVideoStore } from "./stores/videoStore";
import { useProjectStore } from "./stores/projectStore";
import { useSettingsStore } from "./stores/settingsStore";
import { useToastStore } from "./stores/toastStore";
import { useProject } from "./hooks/useProject";
import { useWindowTitle } from "./hooks/useWindowTitle";
import { useInitializeApp } from "./hooks/useInitializeApp";
import { MainLayout } from "./layouts/MainLayout";
import { WelcomePage } from "./pages/Welcome";
import { MergePage } from "./pages/MergePage";
import { RelocateVideoDialog } from "./components/RelocateVideoDialog";
import { ToastContainer } from "./components/ToastContainer";
import { CreateFolderDialog } from "./components/CreateFolderDialog";

export default function App() {
  const file = useVideoStore((s) => s.file);
  const pendingProject = useProjectStore((s) => s.pendingProject);
  const setPendingProject = useProjectStore((s) => s.setPendingProject);
  const setPendingProjectPath = useProjectStore((s) => s.setPendingProjectPath);

  const setProjectStorageFolder = useSettingsStore(
    (s) => s.setProjectStorageFolder,
  );
  const showToast = useToastStore((s) => s.showToast);
  const t = useT();

  /** Path that triggered the CreateFolderDialog (null = dialog is hidden). */
  const [createFolderPath, setCreateFolderPath] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<"editor" | "merge">("editor");

  const { loadProject, loadProjectFromPath, applyProject } = useProject();
  useWindowTitle();
  useInitializeApp();

  // ── plan_v2 §1: startup folder existence check ──────────────────────────────
  // Read from getState() so the empty deps array is intentionally correct —
  // we only want to run this once at mount, not re-run on every settings change.
  useEffect(() => {
    const electron = window.electron;
    if (!electron) return;
    const storedFolder = useSettingsStore.getState().projectStorageFolder;
    if (!storedFolder) return;

    electron.folderExists(storedFolder).then((exists) => {
      if (!exists) setCreateFolderPath(storedFolder);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreateFolderConfirm = useCallback(async () => {
    const electron = window.electron;
    if (!electron || !createFolderPath) return;
    await electron.createFolder(createFolderPath);
    showToast(t("app.folderCreated"), "success");
    setCreateFolderPath(null);
  }, [createFolderPath, showToast, t]);

  const handleCreateFolderCancel = useCallback(() => {
    // Reset the stored path so auto-save falls back to the default location
    setProjectStorageFolder(null);
    setCreateFolderPath(null);
  }, [setProjectStorageFolder]);

  // ── RelocateVideoDialog handlers ────────────────────────────────────────────
  async function handleRelocateConfirm(newVideoPath: string) {
    if (!pendingProject) return;
    const pcsPath = useProjectStore.getState().pendingProjectPath;
    setPendingProject(null);
    setPendingProjectPath(null);
    await applyProject(pendingProject, newVideoPath);
    useProjectStore.getState().markClean();
    if (pcsPath) {
      const name = pcsPath.split(/[\\/]/).pop() ?? pcsPath;
      window.electron?.addRecent({
        path: pcsPath,
        name,
        type: "project",
        openedAt: new Date().toISOString(),
      });
    }
  }

  function handleRelocateCancel() {
    setPendingProject(null);
    setPendingProjectPath(null);
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0a0a0c]">
      {activePage === "merge" ? (
        <MergePage onBack={() => setActivePage("editor")} />
      ) : file ? (
        <MainLayout onMerge={() => setActivePage("merge")} />
      ) : (
        <WelcomePage
          onOpenProject={loadProject}
          onOpenProjectPath={loadProjectFromPath}
          onMerge={() => setActivePage("merge")}
        />
      )}

      {pendingProject && (
        <RelocateVideoDialog
          project={pendingProject}
          onConfirm={handleRelocateConfirm}
          onCancel={handleRelocateCancel}
        />
      )}

      {createFolderPath && (
        <CreateFolderDialog
          folderPath={createFolderPath}
          onConfirm={handleCreateFolderConfirm}
          onCancel={handleCreateFolderCancel}
        />
      )}

      <ToastContainer />
    </div>
  );
}
