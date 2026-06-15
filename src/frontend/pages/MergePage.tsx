import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Film,
  Trash2,
  ArrowUp,
  ArrowDown,
  FolderOpen,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Play,
  Pause,
  Info,
  Plus,
  Shield,
  Zap,
  Wrench,
  RefreshCw,
  CheckCircle,
  AlertTriangle,
  XCircle,
} from "lucide-react";
import { useMergeStore } from "../stores/mergeStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useToastStore } from "../stores/toastStore";
import { useIPC } from "../hooks/useIPC";
import { api, getApiBase } from "../services/api";

interface Props {
  onBack: () => void;
}

function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
}

function formatDuration(seconds: number): string {
  if (seconds == null || !Number.isFinite(seconds)) return "00:00";
  const totalSecs = Math.max(0, Math.round(seconds));
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function MergePage({ onBack }: Props) {
  const ipc = useIPC();
  const toast = useToastStore();

  const {
    files,
    outputFolder,
    outputName,
    activeMergeJobId,
    isProbing,
    probingError,
    addFiles,
    removeFile,
    moveUp,
    moveDown,
    setOutputFolder,
    setOutputName,
    setActiveMergeJobId,
    reset,
  } = useMergeStore();

  const compatibilityReport = useMergeStore((s) => s.compatibilityReport);
  const isAnalyzing = useMergeStore((s) => s.isAnalyzing);
  const analysisError = useMergeStore((s) => s.analysisError);
  const selectedMergeMode = useMergeStore((s) => s.selectedMergeMode);
  const setSelectedMergeMode = useMergeStore((s) => s.setSelectedMergeMode);
  const runAnalysis = useMergeStore((s) => s.runAnalysis);

  const projectStorageFolder = useSettingsStore((s) => s.projectStorageFolder);

  // Real-time job status states
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  const [jobProgress, setJobProgress] = useState<number>(0);
  const [jobSpeed, setJobSpeed] = useState<number | null>(null);
  const [jobFps, setJobFps] = useState<number | null>(null);
  const [jobEta, setJobEta] = useState<number | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);

  // Set default output folder based on settings or first added file
  useEffect(() => {
    if (!outputFolder) {
      if (projectStorageFolder) {
        setOutputFolder(projectStorageFolder);
      } else if (files.length > 0) {
        // Extract parent directory of the first file
        const firstPath = files[0].path;
        const match = firstPath.match(/^(.*)[\\/][^\\/]+$/);
        if (match && match[1]) {
          setOutputFolder(match[1]);
        }
      }
    }
  }, [files, outputFolder, projectStorageFolder, setOutputFolder]);

  // Auto-trigger analysis whenever the file list changes (with 1.5s debounce)
  useEffect(() => {
    if (files.length < 2) return;
    const timer = setTimeout(() => {
      runAnalysis();
    }, 1500);
    return () => clearTimeout(timer);
  }, [files, runAnalysis]);

  // Monitor active job via Server-Sent Events (SSE)
  useEffect(() => {
    if (!activeMergeJobId) {
      // Clean up previous event source if activeJobId becomes null
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    const base = getApiBase();
    const es = new EventSource(`${base}/export/${activeMergeJobId}/progress`);
    eventSourceRef.current = es;

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        setJobStatus(data.status);
        setJobProgress(data.progress);
        setJobSpeed(data.speed);
        setJobFps(data.fps);
        setJobEta(data.eta);
        setJobError(data.error);

        if (["completed", "failed", "cancelled"].includes(data.status)) {
          es.close();
          eventSourceRef.current = null;
        }
      } catch (err) {
        console.error("Failed to parse progress event:", err);
      }
    };

    es.onerror = () => {
      es.close();
      eventSourceRef.current = null;
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [activeMergeJobId]);

  // Select video files using Electron dialog
  const handleSelectFiles = async () => {
    try {
      const res = await ipc.openVideoFiles();
      if (res.success && res.data && res.data.length > 0) {
        await addFiles(res.data);
      }
    } catch (err) {
      toast.showToast("Failed to select files", "error");
    }
  };

  // Select output folder using Electron dialog
  const handleSelectFolder = async () => {
    try {
      const res = await ipc.openDirectory();
      if (res.success && res.data) {
        setOutputFolder(res.data);
      }
    } catch (err) {
      toast.showToast("Failed to select directory", "error");
    }
  };

  // Start the video merge process
  const handleMerge = async () => {
    if (files.length < 2) {
      toast.showToast("Please select at least 2 videos to merge.", "info");
      return;
    }
    if (!outputFolder) {
      toast.showToast("Please specify an output folder.", "info");
      return;
    }
    if (!outputName.trim()) {
      toast.showToast("Please specify an output filename.", "info");
      return;
    }

    setIsSubmitting(true);
    setJobError(null);

    // Ensure extension matches the first file's extension (e.g. mp4, mkv)
    const firstExt = files[0].path.split(".").pop() || "mp4";
    let filename = outputName.trim();
    if (!filename.toLowerCase().endsWith(`.${firstExt.toLowerCase()}`)) {
      filename = `${filename}.${firstExt}`;
    }

    const output_path = `${outputFolder}/${filename}`.replace(/\/+/g, "/");

    try {
      // 1. Validate merge on the backend
      const valRes = await api.validateMerge({
        files: files.map((f) => ({
          path: f.path,
          duration: f.duration,
          size: f.size,
        })),
        output_path,
      });

      if (!valRes.success) {
        throw new Error("Validation failed.");
      }

      // 2. Start the merge job
      const startRes = await api.startMerge({
        files: files.map((f) => ({
          path: f.path,
          duration: f.duration,
          size: f.size,
        })),
        output_path,
        mode: selectedMergeMode,
        target_width:
          compatibilityReport?.file_analyses[0]?.video?.width ?? undefined,
        target_height:
          compatibilityReport?.file_analyses[0]?.video?.height ?? undefined,
        target_fps:
          compatibilityReport?.file_analyses[0]?.video?.fps ?? undefined,
      });

      setActiveMergeJobId(startRes.job_id);
      setJobStatus(startRes.status);
      setJobProgress(0);
    } catch (err: any) {
      const detail = err.message || "Verification or processing error.";
      setJobError(detail);
      toast.showToast(detail, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Cancel merge job
  const handleCancelMerge = async () => {
    if (!activeMergeJobId) return;
    try {
      await api.cancelJob(activeMergeJobId);
      setJobStatus("cancelled");
      setActiveMergeJobId(null);
      toast.showToast("Merge cancelled by user", "info");
    } catch (err) {
      toast.showToast("Failed to cancel merge", "error");
    }
  };

  // Open the output folder containing the merged video
  const handleOpenFolder = () => {
    if (!outputFolder) return;
    ipc.openFolder(outputFolder);
  };

  // Calculate sum totals
  const totalDuration = files.reduce((acc, f) => acc + f.duration, 0);
  const totalSize = files.reduce((acc, f) => acc + f.size, 0);

  // Status flags
  const isPending = jobStatus === "pending";
  const isRunning = jobStatus === "running";
  const isCompleted = jobStatus === "completed";
  const isFailed = jobStatus === "failed";
  const isCancelled = jobStatus === "cancelled";
  const isProcessing = isPending || isRunning;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden text-foreground">
      {/* Header */}
      <header className="h-14 border-b border-border flex items-center justify-between px-6 bg-[#0f0f13]/80 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            disabled={isProcessing}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="h-4 w-[1px] bg-border" />
          <h1 className="text-sm font-semibold tracking-wide">
            Merge Videos (Fusión de Videos)
          </h1>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden min-h-0 bg-[#070709]">
        {/* Left Column: Playlist */}
        <div className="flex-1 flex flex-col min-w-0 border-r border-border p-6 overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              Video Playlist
            </h2>
            {files.length > 0 && !isProcessing && (
              <button
                onClick={handleSelectFiles}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-brand text-brand-foreground hover:bg-brand-hover transition-colors shadow-lg shadow-brand/10"
              >
                <Plus className="w-3.5 h-3.5" /> Add Videos
              </button>
            )}
          </div>

          {probingError && (
            <div className="mb-4 p-3 bg-destructive/10 border border-destructive/25 rounded-lg text-xs text-destructive flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{probingError}</span>
            </div>
          )}

          {isProbing && (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Loader2 className="w-8 h-8 text-brand animate-spin" />
              <p className="text-xs text-muted-foreground">
                Probing media streams and calculating file details...
              </p>
            </div>
          )}

          {!isProbing && files.length === 0 ? (
            /* Interactive Drag & Drop Area */
            <div
              onClick={handleSelectFiles}
              className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-border/40 hover:border-brand/40 rounded-2xl bg-[#0f0f13]/30 hover:bg-[#0f0f13]/60 cursor-pointer transition-all duration-300 py-16 group"
            >
              <div className="w-14 h-14 rounded-full bg-[#16161f] border border-border/60 flex items-center justify-center mb-4 text-muted-foreground group-hover:text-brand transition-colors shadow-inner">
                <Film className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-medium mb-1">
                Select Videos to Merge
              </h3>
              <p className="text-xs text-muted-foreground text-center max-w-xs px-4">
                Click here to browse files on your computer. Reorder and merge
                them seamlessly into a single file.
              </p>
            </div>
          ) : (
            /* Playlist Items */
            <div className="flex flex-col gap-2 min-h-0 overflow-y-auto pr-1">
              <AnimatePresence initial={false}>
                {files.map((item, index) => (
                  <motion.div
                    key={`${item.path}-${index}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="group bg-[#0f0f13] hover:bg-[#131318] border border-border/50 hover:border-border rounded-xl p-3.5 flex items-center justify-between gap-4 transition-all duration-200"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span className="w-6 h-6 rounded-full bg-[#16161f] border border-border/80 text-[10px] font-mono flex items-center justify-center shrink-0 text-muted-foreground group-hover:text-foreground transition-colors">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-xs font-semibold text-foreground truncate"
                          title={item.path}
                        >
                          {item.name}
                        </p>
                        <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground font-mono">
                          <span>{formatDuration(item.duration)}</span>
                          <span className="w-1 h-1 rounded-full bg-border" />
                          <span>{formatBytes(item.size)}</span>
                        </div>
                      </div>
                    </div>

                    {!isProcessing && (
                      <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => moveUp(index)}
                          disabled={index === 0}
                          className="p-1.5 rounded hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-20 disabled:hover:bg-transparent"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => moveDown(index)}
                          disabled={index === files.length - 1}
                          className="p-1.5 rounded hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-20 disabled:hover:bg-transparent"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => removeFile(index)}
                          className="p-1.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                          title="Remove File"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* Right Column: Settings & Progress */}
        <div className="w-80 border-l border-border p-6 flex flex-col gap-6 overflow-y-auto shrink-0 bg-[#0b0b0f]">
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Target Settings
            </h2>
            <div className="space-y-4">
              {/* Output Directory Field */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Output Folder
                </label>
                <div className="flex items-center gap-2">
                  <div
                    className="flex-1 min-w-0 bg-[#0f0f13] border border-border/80 rounded-lg px-3 py-2 text-xs font-mono truncate text-muted-foreground"
                    title={outputFolder || ""}
                  >
                    {outputFolder || "No folder chosen"}
                  </div>
                  <button
                    onClick={handleSelectFolder}
                    disabled={isProcessing}
                    className="p-2 rounded-lg bg-[#16161f] border border-border text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors shrink-0 disabled:opacity-30"
                    title="Choose Folder"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Filename Field */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Output Filename
                </label>
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="e.g. Vacation - FULL"
                  disabled={isProcessing}
                  className="w-full bg-[#0f0f13] border border-border/80 focus:border-brand rounded-lg px-3 py-2 text-xs focus:outline-none transition-colors placeholder:text-muted-foreground/40 disabled:opacity-50"
                />
                <p className="text-[9px] text-muted-foreground/60 italic font-sans mt-0.5">
                  Extension will match the first video.
                </p>
              </div>
            </div>
          </div>

          <div className="h-[1px] bg-border/40" />

          {/* Compatibility Analysis */}
          {files.length >= 2 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Compatibility
                </h2>
                {!isAnalyzing && (
                  <button
                    onClick={runAnalysis}
                    disabled={isProcessing}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
                    title="Re-analyze compatibility"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Re-analyze
                  </button>
                )}
              </div>

              {isAnalyzing && (
                <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Analyzing compatibility…
                </div>
              )}

              {analysisError && !isAnalyzing && (
                <div className="text-xs text-destructive py-2">
                  {analysisError}
                </div>
              )}

              {compatibilityReport && !isAnalyzing && (
                <div className="space-y-3">
                  {/* Status badge */}
                  <div
                    className={[
                      "flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border",
                      compatibilityReport.status === "compatible"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                        : compatibilityReport.status ===
                            "compatible_with_reencode"
                          ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
                          : "bg-destructive/10 border-destructive/30 text-destructive",
                    ].join(" ")}
                  >
                    {compatibilityReport.status === "compatible" ? (
                      <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                    ) : compatibilityReport.status ===
                      "compatible_with_reencode" ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p>
                        {compatibilityReport.status === "compatible"
                          ? "Compatible — Direct Merge Available"
                          : compatibilityReport.status ===
                              "compatible_with_reencode"
                            ? "Compatible with Re-encode"
                            : "Merge May Fail"}
                      </p>
                      <p className="text-[10px] opacity-70 mt-0.5">
                        {compatibilityReport.summary}
                      </p>
                    </div>
                  </div>

                  {/* Confidence */}
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Confidence</span>
                    <span className="font-mono font-semibold text-foreground">
                      {compatibilityReport.confidence}%
                    </span>
                  </div>
                  <div className="h-1 bg-[#070709] rounded-full overflow-hidden">
                    <div
                      className={[
                        "h-full rounded-full transition-all duration-500",
                        compatibilityReport.confidence >= 90
                          ? "bg-emerald-500"
                          : compatibilityReport.confidence >= 60
                            ? "bg-amber-500"
                            : "bg-destructive",
                      ].join(" ")}
                      style={{ width: `${compatibilityReport.confidence}%` }}
                    />
                  </div>

                  {/* Issues list */}
                  {compatibilityReport.issues.length > 0 && (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                      {compatibilityReport.issues.map((issue, i) => (
                        <div
                          key={i}
                          className={[
                            "px-2.5 py-2 rounded-lg text-[10px] border",
                            issue.severity === "critical"
                              ? "bg-destructive/10 border-destructive/20 text-destructive"
                              : "bg-amber-500/10 border-amber-500/20 text-amber-400",
                          ].join(" ")}
                        >
                          <p className="font-semibold">{issue.description}</p>
                          {issue.suggested_fix && (
                            <p className="opacity-70 mt-0.5">
                              Fix: {issue.suggested_fix}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Merge mode selector */}
                  <div className="space-y-2">
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                      Merge Mode
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        {
                          id: "fast" as const,
                          label: "Fast",
                          icon: Zap,
                          desc: "Stream copy",
                          disabled: compatibilityReport.status !== "compatible",
                        },
                        {
                          id: "safe" as const,
                          label: "Safe",
                          icon: Shield,
                          desc: "Re-encode",
                          disabled: false,
                        },
                        {
                          id: "force" as const,
                          label: "Force",
                          icon: Wrench,
                          desc: "Normalize",
                          disabled: false,
                        },
                      ].map((m) => (
                        <button
                          key={m.id}
                          onClick={() => setSelectedMergeMode(m.id)}
                          disabled={m.disabled || isProcessing}
                          title={
                            m.disabled
                              ? "Only available when all files are fully compatible"
                              : m.desc
                          }
                          className={[
                            "flex flex-col items-center gap-1 py-2 px-1 rounded-lg text-[10px] border transition-all",
                            selectedMergeMode === m.id
                              ? "bg-brand/20 border-brand/50 text-brand"
                              : "bg-[#0f0f13] border-border/50 text-muted-foreground hover:text-foreground hover:border-border",
                            m.disabled ? "opacity-30 pointer-events-none" : "",
                          ].join(" ")}
                        >
                          <m.icon className="w-3.5 h-3.5" />
                          <span className="font-semibold">{m.label}</span>
                          <span className="opacity-60">{m.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Merge Summary */}
          <div>
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Merge Summary
            </h2>
            <div className="bg-[#0f0f13]/60 border border-border/40 rounded-xl p-3.5 space-y-2.5 font-mono text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Total Files:</span>
                <span className="text-foreground font-semibold">
                  {files.length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Total Duration:</span>
                <span className="text-foreground font-semibold">
                  {formatDuration(totalDuration)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Combined Size:</span>
                <span className="text-foreground font-semibold">
                  {formatBytes(totalSize)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-end">
            {!activeMergeJobId ? (
              /* Execute Merge Button */
              <button
                onClick={handleMerge}
                disabled={
                  files.length < 2 ||
                  !outputFolder ||
                  !outputName ||
                  isSubmitting
                }
                className="w-full py-2.5 rounded-xl font-semibold text-sm bg-brand text-brand-foreground hover:bg-brand-hover active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none shadow-xl shadow-brand/10"
              >
                {isSubmitting ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Verifying...
                  </span>
                ) : (
                  "Merge Videos"
                )}
              </button>
            ) : (
              /* Processing UI */
              <div className="space-y-4">
                <div className="bg-[#0f0f13] border border-border/80 rounded-xl p-4 space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold capitalize text-brand">
                      {jobStatus}
                    </span>
                    <span className="text-muted-foreground font-mono">
                      {Math.round(jobProgress)}%
                    </span>
                  </div>

                  <div className="h-1.5 w-full bg-[#070709] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand rounded-full transition-all duration-300"
                      style={{ width: `${jobProgress}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10px] text-muted-foreground font-mono">
                    {jobSpeed != null && isRunning && (
                      <div>
                        Speed:{" "}
                        <span className="text-foreground font-semibold">
                          {jobSpeed.toFixed(1)}x
                        </span>
                      </div>
                    )}
                    {jobFps != null && isRunning && (
                      <div>
                        FPS:{" "}
                        <span className="text-foreground font-semibold">
                          {jobFps.toFixed(0)}
                        </span>
                      </div>
                    )}
                    {jobEta != null && isRunning && (
                      <div className="col-span-2">
                        ETA:{" "}
                        <span className="text-foreground font-semibold">
                          {formatDuration(jobEta)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  onClick={handleCancelMerge}
                  className="w-full py-2 rounded-xl text-xs font-semibold border border-destructive/40 text-destructive hover:bg-destructive/10 transition-colors"
                >
                  Cancel Merge
                </button>
              </div>
            )}

            {/* Completion / Failed Notification Screen Overlay */}
            <AnimatePresence>
              {(isCompleted || isFailed || isCancelled) && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
                >
                  <div className="bg-[#101014] border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl text-center space-y-4">
                    {isCompleted ? (
                      <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center mx-auto text-destructive">
                        <AlertCircle className="w-6 h-6" />
                      </div>
                    )}

                    <div>
                      <h3 className="text-sm font-bold tracking-wide">
                        {isCompleted
                          ? "Merge Completed Successfully!"
                          : isCancelled
                            ? "Merge Cancelled"
                            : "Merge Failed"}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                        {isCompleted
                          ? "Videos have been merged and re-encoded using FFmpeg."
                          : isCancelled
                            ? "The operation was stopped at your request."
                            : jobError ||
                              "An error occurred during FFmpeg execution."}
                      </p>
                    </div>

                    {isCompleted && (
                      <div className="p-3 bg-[#0a0a0d] border border-border/80 rounded-lg text-xs font-mono text-left truncate text-muted-foreground select-all">
                        {outputFolder}/{outputName}
                      </div>
                    )}

                    <div className="flex flex-col gap-2 pt-2">
                      {isCompleted && (
                        <button
                          onClick={handleOpenFolder}
                          className="w-full py-2.5 rounded-lg text-xs font-bold bg-[#16161f] border border-border hover:bg-white/5 text-foreground transition-all flex items-center justify-center gap-2"
                        >
                          <FolderOpen className="w-4 h-4" /> Open Output Folder
                        </button>
                      )}
                      <button
                        onClick={() => {
                          reset();
                          setJobStatus(null);
                          setJobProgress(0);
                          setJobSpeed(null);
                          setJobFps(null);
                          setJobEta(null);
                          setJobError(null);
                        }}
                        className="w-full py-2.5 rounded-lg text-xs font-bold bg-brand text-brand-foreground hover:bg-brand-hover active:scale-95 transition-all"
                      >
                        {isCompleted ? "Merge Another Video" : "Retry"}
                      </button>
                      <button
                        onClick={() => {
                          setJobStatus(null);
                          onBack();
                        }}
                        className="w-full py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-lg transition-all"
                      >
                        Back to Home
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
