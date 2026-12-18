import { useCallback, useState } from "react";
import { motion } from "framer-motion";
import { Scissors, FolderOpen, Upload, Film, Settings } from "lucide-react";
import { useBackendStatus } from "../hooks/useBackendStatus";
import { useLoadVideo } from "../hooks/useLoadVideo";
import { RecentFiles } from "../components/RecentFiles";
import { SettingsDialog } from "../components/SettingsDialog";
import { useT } from "../i18n";

interface WelcomePageProps {
  onOpenProject?: () => void;
  onOpenProjectPath?: (path: string) => void;
  onMerge?: () => void;
}

export function WelcomePage({
  onOpenProject,
  onOpenProjectPath,
  onMerge,
}: WelcomePageProps) {
  const { status } = useBackendStatus();
  const { loadVideo, openVideoFile } = useLoadVideo();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const t = useT();

  const handleOpenFile = openVideoFile;

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      const path = (file as unknown as { path?: string }).path ?? "";
      if (path) loadVideo(path);
    },
    [loadVideo],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, []);

  const backendReady = status === "ready";

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[#0a0a0c] relative overflow-hidden">
      {/* Gradient orb */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full bg-brand/5 blur-3xl pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="relative z-10 flex flex-col items-center gap-8 w-full max-w-xl px-8"
      >
        {/* Logo */}
        <div className="flex flex-col items-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-brand/10 border border-brand/20 flex items-center justify-center">
            <Scissors className="w-8 h-8 text-brand" />
          </div>
          <div className="text-center">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              PrecisionCut Studio
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {t("welcome.tagline")}
            </p>
          </div>
        </div>

        {/* Drop Zone */}
        <button
          type="button"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onClick={handleOpenFile}
          disabled={!backendReady}
          className="w-full border-2 border-dashed border-border rounded-xl p-10 flex flex-col items-center gap-3 cursor-pointer hover:border-brand/40 hover:bg-brand/5 transition-all duration-200 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Upload className="w-8 h-8 text-muted-foreground group-hover:text-brand transition-colors" />
          <p className="text-sm font-medium text-foreground">
            {t("welcome.drop")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("welcome.formats")}
          </p>
        </button>

        {/* Actions */}
        <div className="grid grid-cols-3 gap-3 w-full">
          <ActionButton
            icon={FolderOpen}
            label={t("common.openFile")}
            onClick={handleOpenFile}
            primary
            disabled={!backendReady}
          />
          <ActionButton
            icon={Settings}
            label={t("common.settings")}
            onClick={() => setSettingsOpen(true)}
          />
          <ActionButton
            icon={Film}
            label={t("common.mergeVideos")}
            onClick={() => onMerge?.()}
            disabled={!backendReady || !onMerge}
          />
        </div>

        {/* Recent files */}
        <div className="w-full">
          <RecentFiles
            onOpen={loadVideo}
            onOpenProject={onOpenProjectPath ?? (() => onOpenProject?.())}
          />
        </div>

        {/* Backend status hint */}
        {status === "connecting" && (
          <p className="text-[11px] text-muted-foreground animate-pulse">
            {t("welcome.startingBackend")}
          </p>
        )}
        {status === "error" && (
          <p className="text-[11px] text-destructive">
            {t("welcome.backendOffline")}
          </p>
        )}
      </motion.div>

      <p className="absolute bottom-3 left-4 text-[10px] text-muted-foreground/40 tabular-nums">
        build {new Date(__BUILD_DATE__).toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "numeric" })}{" "}
        {new Date(__BUILD_DATE__).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" })}
      </p>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  primary,
  disabled,
}: Readonly<{
  icon: React.ElementType;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}>) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={[
        "flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-medium whitespace-nowrap",
        "transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed",
        primary
          ? "bg-brand text-white hover:bg-brand-bright"
          : "bg-[#18181d] border border-border text-foreground hover:bg-[#26262e]",
      ].join(" ")}
    >
      <Icon className="w-4 h-4" />
      {label}
    </button>
  );
}
