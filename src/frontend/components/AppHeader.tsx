import {
  PanelLeft,
  PanelRight,
  Scissors,
  Circle,
  Settings,
  Film,
  FolderOpen,
} from "lucide-react";
import { useVideoStore } from "../stores/videoStore";
import { useProjectStore } from "../stores/projectStore";
import { useBackendStatus } from "../hooks/useBackendStatus";
import { useSystemStats } from "../hooks/useSystemStats";
import { cn } from "../lib/utils";
import { useT } from "../i18n";

interface Props {
  readonly leftOpen?: boolean;
  readonly rightOpen?: boolean;
  readonly onToggleLeft?: () => void;
  readonly onToggleRight?: () => void;
  readonly onOpenSettings?: () => void;
  readonly onMerge?: () => void;
  readonly onOpenFile?: () => void;
  readonly onGoHome?: () => void;
}

export function AppHeader({
  leftOpen,
  rightOpen,
  onToggleLeft,
  onToggleRight,
  onOpenSettings,
  onMerge,
  onOpenFile,
  onGoHome,
}: Props) {
  const file = useVideoStore((s) => s.file);
  const projectPath = useProjectStore((s) => s.projectPath);
  const isDirty = useProjectStore((s) => s.isDirty);
  const { status } = useBackendStatus();
  const { cpu, ram } = useSystemStats();
  const t = useT();

  const projectName = projectPath ? projectPath.split(/[\\/]/).pop() : null;

  return (
    <header className="drag-region h-10 flex items-center justify-between px-2 border-b border-border bg-[#111115] flex-shrink-0">
      {/* Left — panel toggle + logo + file name */}
      <div className="no-drag flex items-center gap-1">
        {onToggleLeft && (
          <PanelToggleBtn
            onClick={onToggleLeft}
            active={!!leftOpen}
            title={leftOpen ? t("header.hideInfo") : t("header.showInfo")}
          >
            <PanelLeft className="w-4 h-4" />
          </PanelToggleBtn>
        )}

        <button
          type="button"
          onClick={onGoHome}
          title={t("header.home")}
          disabled={!onGoHome}
          className="flex items-center gap-1.5 px-2 py-1 rounded transition-colors disabled:cursor-default hover:enabled:bg-accent/50"
        >
          <Scissors className="w-3.5 h-3.5 text-brand" />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            PrecisionCut
          </span>
        </button>

        {projectName && (
          <>
            <span className="text-muted-foreground text-xs">/</span>
            <span className="text-xs text-muted-foreground truncate max-w-[200px]">
              {projectName}
            </span>
            {isDirty && (
              <span
                className="text-brand text-xs leading-none"
                title={t("header.unsaved")}
              >
                •
              </span>
            )}
          </>
        )}
        {!projectName && file && (
          <>
            <span className="text-muted-foreground text-xs">/</span>
            <span className="text-xs text-muted-foreground truncate max-w-[260px]">
              {file.name}
            </span>
          </>
        )}
        {file && onOpenFile && (
          <button
            onClick={onOpenFile}
            title={t("header.openAnother")}
            className="ml-0.5 w-6 h-6 rounded flex items-center justify-center text-muted-foreground/40 hover:text-foreground hover:bg-accent transition-colors"
          >
            <FolderOpen className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Right — stats + backend status + right panel toggle */}
      <div className="no-drag flex items-center gap-3">
        {cpu && <StatBadge label="CPU" value={cpu} />}
        {ram && <StatBadge label="RAM" value={ram} />}
        <StatBadge label="build" value={new Date(__BUILD_DATE__).toLocaleDateString("es-PE", { day: "2-digit", month: "2-digit", year: "2-digit" })} />
        <BackendBadge status={status} />

        {onMerge && (
          <button
            onClick={onMerge}
            title={t("common.mergeVideos")}
            className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <Film className="w-4 h-4" />
          </button>
        )}

        {onOpenSettings && (
          <button
            onClick={onOpenSettings}
            title={t("common.settings")}
            className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        )}

        {onToggleRight && (
          <PanelToggleBtn
            onClick={onToggleRight}
            active={!!rightOpen}
            title={rightOpen ? t("header.hideSegments") : t("header.showSegments")}
          >
            <PanelRight className="w-4 h-4" />
          </PanelToggleBtn>
        )}
      </div>
    </header>
  );
}

function PanelToggleBtn({
  onClick,
  active,
  title,
  children,
}: Readonly<{
  onClick: () => void;
  active: boolean;
  title: string;
  children: React.ReactNode;
}>) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn(
        "w-7 h-7 rounded flex items-center justify-center transition-colors",
        active
          ? "text-brand bg-brand/10 hover:bg-brand/20"
          : "text-muted-foreground hover:text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function StatBadge({
  label,
  value,
}: Readonly<{ label: string; value: string }>) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-mono text-muted-foreground">
        {label}
      </span>
      <span className="text-[10px] font-mono text-foreground tabular-nums">
        {value}
      </span>
    </div>
  );
}

function BackendBadge({
  status,
}: Readonly<{ status: "connecting" | "ready" | "error" }>) {
  const colors = {
    connecting: "text-yellow-400",
    ready: "text-emerald-400",
    error: "text-destructive",
  };
  const t = useT();
  const labels = { connecting: t("header.connecting"), ready: t("header.ready"), error: t("header.offline") };
  return (
    <div className="flex items-center gap-1">
      <Circle className={cn("w-2 h-2 fill-current", colors[status])} />
      <span className={cn("text-[10px] font-mono", colors[status])}>
        {labels[status]}
      </span>
    </div>
  );
}
