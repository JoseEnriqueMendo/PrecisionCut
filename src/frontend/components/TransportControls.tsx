import {
  ChevronsLeft,
  ChevronLeft,
  Play,
  Pause,
  ChevronRight,
  ChevronsRight,
  Volume2,
  VolumeX,
  Scissors,
  Download,
  List,
  Camera,
} from "lucide-react";
import { usePlayerStore } from "../stores/playerStore";
import { useVideoStore } from "../stores/videoStore";
import { useSegmentStore } from "../stores/segmentStore";
import { useJobStore } from "../stores/jobStore";
import { useSettingsStore } from "../stores/settingsStore";
import { cn } from "../lib/utils";
import { takeSnapshot } from "../lib/snapshot";
import { useT } from "../i18n";

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return (
    String(h).padStart(2, "0") +
    ":" +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0") +
    "." +
    String(ms).padStart(3, "0")
  );
}

const EMPTY_TIME = "--:--:--.---";

export function TransportControls({
  onExport,
  onQueue,
}: Readonly<{ onExport?: () => void; onQueue?: () => void }>) {
  const t = useT();
  const jobs = useJobStore((s) => s.jobs);
  const hasFallbackPending = jobs.some((j) => j.status === 'gpu_fallback_pending');
  const hasActiveJobs = hasFallbackPending || jobs.some((j) =>
    ["pending", "running"].includes(j.status),
  );
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const seekToStart = usePlayerStore((s) => s.seekToStart);
  const seekToEnd = usePlayerStore((s) => s.seekToEnd);
  const nextFrame = usePlayerStore((s) => s.nextFrame);
  const prevFrame = usePlayerStore((s) => s.prevFrame);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);

  const file = useVideoStore((s) => s.file);
  const fps = file?.metadata?.fps ?? 30;

  const currentFrame = Math.round(currentTime * fps);
  const totalFrames = duration > 0 ? Math.round(duration * fps) : 0;
  const frameWidth = String(totalFrames).length || 5;

  const inPoint = useSegmentStore((s) => s.inPoint);
  const segments = useSegmentStore((s) => s.segments);
  const selectedId = useSegmentStore((s) => s.selectedId);
  const handleI = useSegmentStore((s) => s.handleI);
  const handleO = useSegmentStore((s) => s.handleO);
  const clearDraft = useSegmentStore((s) => s.clearDraft);
  const splitAtTime = useSegmentStore((s) => s.splitAtTime);
  const keyIn = useSettingsStore((s) => s.keyIn).toUpperCase();
  const keyOut = useSettingsStore((s) => s.keyOut).toUpperCase();

  // The selected segment (edit target for I/O) — takes priority over playhead position
  const selectedSeg = segments.find((s) => s.id === selectedId) ?? null;

  // Split is only possible when playhead is strictly inside the selected segment
  const canSplit =
    selectedSeg != null &&
    currentTime > selectedSeg.start &&
    currentTime < selectedSeg.end;

  // What to display in the I/O info row:
  // • If a segment is selected: show its current start/end regardless of playhead
  // • If a draft is active: show inPoint (start) and currentTime (live end)
  // • Otherwise: empty
  const displayStart = selectedSeg?.start ?? inPoint;
  const displayEnd =
    selectedSeg?.end ?? (inPoint !== null ? currentTime : null);
  const isEditingExisting = selectedSeg !== null;
  const isDraft = inPoint !== null && selectedSeg === null;

  return (
    <div className="border-t border-border bg-[#18181d] flex flex-col flex-shrink-0">
      {/* ── Main row: Volume | Play controls | Export ──────────────────────── */}
      <div className="h-16 flex items-center px-4 gap-2">
        {/* Left: Volume + speed */}
        <div className="flex items-center gap-2 w-44 flex-shrink-0">
          <button
            onClick={toggleMute}
            title={muted ? t("transport.unmute") : t("transport.mute")}
            className="w-8 h-8 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors flex-shrink-0"
          >
            {muted ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="w-20 accent-brand cursor-pointer"
            title={t("transport.volume", { n: Math.round(volume * 100) })}
          />
          <select
            value={playbackRate}
            onChange={(e) => setPlaybackRate(Number(e.target.value))}
            title={t("transport.speed")}
            className="text-xs bg-[#26262e] border border-border rounded px-1.5 py-1 text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={1.5}>1.5×</option>
            <option value={2}>2×</option>
          </select>
        </div>

        {/* Center: timecode + navigation */}
        <div className="flex-1 flex flex-col items-center gap-1.5">
          <div className="flex items-baseline gap-2 select-none">
            <span className="font-mono text-sm tabular-nums text-brand font-medium">
              {formatTime(currentTime)}
            </span>
            <span className="text-muted-foreground text-xs">/</span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {formatTime(duration)}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground/60 ml-1">
              F
              <span className="text-muted-foreground">
                {String(currentFrame).padStart(frameWidth, "0")}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1">
            <NavBtn onClick={seekToStart} title={t("transport.toStart")}>
              <ChevronsLeft className="w-4 h-4" />
            </NavBtn>
            <NavBtn onClick={() => prevFrame(fps)} title={t("transport.prevFrame")}>
              <ChevronLeft className="w-4 h-4" />
            </NavBtn>

            <button
              onClick={togglePlay}
              title={isPlaying ? t("transport.pause") : t("transport.play")}
              className="w-11 h-11 rounded-full bg-brand hover:bg-brand-bright flex items-center justify-center transition-colors flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand mx-1"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 text-white" />
              ) : (
                <Play className="w-5 h-5 text-white ml-0.5" />
              )}
            </button>

            <NavBtn onClick={() => nextFrame(fps)} title={t("transport.nextFrame")}>
              <ChevronRight className="w-4 h-4" />
            </NavBtn>
            <NavBtn onClick={seekToEnd} title={t("transport.toEnd")}>
              <ChevronsRight className="w-4 h-4" />
            </NavBtn>
            <NavBtn onClick={takeSnapshot} title={t("transport.snapshot")}>
              <Camera className="w-4 h-4" />
            </NavBtn>
          </div>
        </div>

        {/* Right: Queue + Export */}
        <div className="flex items-center gap-2 w-44 flex-shrink-0 justify-end">
          <button
            onClick={onQueue}
            disabled={!onQueue}
            title={t("transport.queueTitle")}
            className="relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors disabled:opacity-30 bg-[#26262e] hover:bg-accent text-foreground"
          >
            <List className="w-3.5 h-3.5" />
            {t("transport.queue")}
            {hasActiveJobs && (
              <span className={[
                "absolute -top-1 -right-1 w-2 h-2 rounded-full",
                hasFallbackPending ? "bg-amber-400 animate-pulse" : "bg-brand",
              ].join(' ')} />
            )}
          </button>

          <button
            onClick={onExport}
            disabled={segments.length === 0 || !onExport}
            title={
              segments.length === 0
                ? t("transport.noSegments")
                : t("transport.exportTitle")
            }
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <Download className="w-4 h-4" />
            {t("transport.export")}
          </button>
        </div>
      </div>

      {/* ── I/O row ────────────────────────────────────────────────────────── */}
      <div className="h-8 border-t border-border/30 flex items-center gap-2 px-4">
        {/* I button */}
        <IOKey
          label="I"
          title={
            isEditingExisting
              ? t("transport.moveStart", { key: keyIn })
              : t("transport.markIn", { key: keyIn })
          }
          color={isEditingExisting ? "violet" : "indigo"}
          onClick={() => handleI(currentTime)}
        />

        {/* Start time display */}
        <span
          className={cn(
            "font-mono text-[10px] tabular-nums w-[88px]",
            isEditingExisting
              ? "text-violet-400"
              : isDraft
                ? "text-indigo-400"
                : "text-muted-foreground/40",
          )}
        >
          {displayStart !== null ? formatTime(displayStart) : EMPTY_TIME}
        </span>

        <span className="text-muted-foreground/30 text-[10px]">→</span>

        {/* O button */}
        <IOKey
          label="O"
          title={
            isEditingExisting
              ? t("transport.moveEnd", { key: keyOut })
              : isDraft
                ? t("transport.setOut", { key: keyOut })
                : t("transport.markOut", { key: keyOut })
          }
          color={isEditingExisting ? "violet" : "amber"}
          onClick={() => handleO(currentTime)}
        />

        {/* End time display */}
        <span
          className={cn(
            "font-mono text-[10px] tabular-nums w-[88px]",
            isEditingExisting ? "text-violet-400" : "text-muted-foreground/40",
          )}
        >
          {displayEnd !== null
            ? formatTime(displayEnd)
            : isDraft
              ? formatTime(currentTime)
              : EMPTY_TIME}
        </span>

        {/* Context hint */}
        <span className="text-[10px] text-muted-foreground/40 italic ml-1">
          {isEditingExisting
            ? t("transport.editing")
            : isDraft
              ? t("transport.draftHint", { key: keyOut })
              : t("transport.startHint", { key: keyIn })}
        </span>

        {/* Clear draft button */}
        {isDraft && (
          <button
            onClick={clearDraft}
            title={t("transport.cancelDraft")}
            className="ml-auto text-[10px] text-muted-foreground/50 hover:text-muted-foreground transition-colors"
          >
            {t("transport.cancel")}
          </button>
        )}

        {/* Split button — only shows when inside a segment */}
        {canSplit && !isDraft && (
          <button
            onClick={() => splitAtTime(selectedSeg!.id, currentTime, fps)}
            title={t("transport.splitTitle")}
            className="ml-auto flex items-center gap-1 px-2 py-1 rounded text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <Scissors className="w-3 h-3" />
            {t("transport.split")}
          </button>
        )}
      </div>
    </div>
  );
}

function NavBtn({
  onClick,
  title,
  children,
}: Readonly<{
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}>) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors flex-shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
    >
      {children}
    </button>
  );
}

function IOKey({
  label,
  title,
  color,
  onClick,
}: Readonly<{
  label: string;
  title: string;
  color: "indigo" | "amber" | "violet";
  onClick: () => void;
}>) {
  const cls = {
    indigo: "border-indigo-500/50 text-indigo-400 hover:bg-indigo-500/10",
    amber: "border-amber-500/50  text-amber-400  hover:bg-amber-500/10",
    violet: "border-violet-500/50 text-violet-400 hover:bg-violet-500/10",
  }[color];
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn(
        "w-6 h-6 rounded border flex items-center justify-center text-[10px] font-bold transition-colors flex-shrink-0",
        cls,
      )}
    >
      {label}
    </button>
  );
}
