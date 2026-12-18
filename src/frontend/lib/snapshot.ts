import { api } from "../services/api";
import { usePlayerStore } from "../stores/playerStore";
import { useVideoStore } from "../stores/videoStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useToastStore } from "../stores/toastStore";
import { t } from "../i18n";

// "00-01-23.456" — ':' isn't allowed in Windows file names
function fileTimecode(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}-${p(m)}-${p(s)}.${p(ms, 3)}`;
}

/** Save the current frame (full resolution, from the original file) as PNG into the snapshot folder. */
export async function takeSnapshot(): Promise<void> {
  const file = useVideoStore.getState().file;
  if (!file?.path || !window.electron) return;

  const player = usePlayerStore.getState();
  player.pause();
  const fps = file.metadata?.fps ?? 30;
  // Snap to the start of the displayed frame so ffmpeg doesn't round up to the next one.
  const time = Math.floor(player.currentTime * fps + 1e-6) / fps;

  const folder =
    useSettingsStore.getState().snapshotFolder ?? (await window.electron.getDefaultFolder("snapshot"));
  const base = file.name.replace(/\.[^.]+$/, "");
  const name = `${base}_${fileTimecode(time)}.png`;

  const { showToast } = useToastStore.getState();
  try {
    await api.snapshot(file.path, time, `${folder.replace(/[\\/]+$/, "")}\\${name}`);
    showToast(t("snapshot.saved", { name }), "success");
  } catch (err) {
    showToast(t("snapshot.failed", { error: err instanceof Error ? err.message : String(err) }), "error", 6000);
  }
}
