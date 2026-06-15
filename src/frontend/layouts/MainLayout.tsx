import { useState, useEffect } from "react";
import { AppHeader } from "../components/AppHeader";
import { VideoInfoPanel } from "../components/VideoInfoPanel";
import { VideoPlayer } from "../components/VideoPlayer";
import { TransportControls } from "../components/TransportControls";
import { Timeline } from "../components/Timeline";
import { SegmentTable } from "../components/SegmentTable";
import { ExportDialog } from "../components/ExportDialog";
import { JobQueue } from "../components/JobQueue";
import { SettingsDialog } from "../components/SettingsDialog";
import { useProxyProgress } from "../hooks/useProxyProgress";
import { useProjectAutoSave } from "../hooks/useProjectAutoSave";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { useWaveform } from "../hooks/useWaveform";
import { useInitializeApp } from "../hooks/useInitializeApp";
import { useLoadVideo } from "../hooks/useLoadVideo";
import { useVideoStore } from "../stores/videoStore";
import { useSegmentStore } from "../stores/segmentStore";
import { useProjectStore } from "../stores/projectStore";
import { useSettingsStore } from "../stores/settingsStore";
import { cn } from "../lib/utils";

export function MainLayout({ onMerge }: Readonly<{ onMerge?: () => void }>) {
  const [exportOpen, setExportOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Panel state persisted in settingsStore
  const leftOpen = useSettingsStore((s) => s.leftPanelOpen);
  const rightOpen = useSettingsStore((s) => s.rightPanelOpen);
  const setLeft = useSettingsStore((s) => s.setLeftPanelOpen);
  const setRight = useSettingsStore((s) => s.setRightPanelOpen);

  const { openVideoFile } = useLoadVideo();

  useInitializeApp();
  useProxyProgress();
  useKeyboardShortcuts();
  useWaveform();
  useProjectAutoSave();

  const filePath = useVideoStore((s) => s.file?.path);
  const resetSegments = useSegmentStore((s) => s.reset);
  useEffect(() => {
    if (useProjectStore.getState().isApplyingProject) return;
    resetSegments();
  }, [filePath, resetSegments]);

  return (
    <div className="flex flex-col h-full">
      <AppHeader
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        onToggleLeft={() => setLeft(!leftOpen)}
        onToggleRight={() => setRight(!rightOpen)}
        onOpenSettings={() => setSettingsOpen(true)}
        onMerge={onMerge}
        onOpenFile={openVideoFile}
      />

      {/* Main content: left info | video | right segments */}
      <div className="flex flex-1 overflow-hidden min-h-0">
        {/* Left panel — file info, collapsible */}
        <aside
          className={cn(
            "flex-shrink-0 border-r border-border bg-[#111115] flex flex-col overflow-hidden transition-[width] duration-200",
            leftOpen ? "w-60" : "w-0",
          )}
        >
          <VideoInfoPanel />
        </aside>

        {/* Video — fills remaining space */}
        <main className="flex-1 bg-[#0a0a0c] overflow-hidden min-w-0">
          <VideoPlayer />
        </main>

        {/* Right panel — segments, collapsible */}
        <aside
          className={cn(
            "flex-shrink-0 border-l border-border bg-[#111115] flex flex-col overflow-hidden transition-[width] duration-200",
            rightOpen ? "w-72" : "w-0",
          )}
        >
          <SegmentTable onClose={() => setRight(false)} />
        </aside>
      </div>

      {/* Timeline */}
      <div className="h-20 border-t border-border flex-shrink-0">
        <Timeline />
      </div>

      {/* Transport Controls */}
      <TransportControls
        onExport={() => setExportOpen(true)}
        onQueue={() => setQueueOpen(true)}
      />

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <JobQueue open={queueOpen} onClose={() => setQueueOpen(false)} />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
