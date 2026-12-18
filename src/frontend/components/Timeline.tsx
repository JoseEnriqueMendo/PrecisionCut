import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ZoomIn, ZoomOut, Maximize2, AudioLines } from "lucide-react";
import { usePlayerStore } from "../stores/playerStore";
import { useVideoStore } from "../stores/videoStore";
import { MIN_ZOOM, MAX_ZOOM, useTimelineStore } from "../stores/timelineStore";
import { useSegmentStore } from "../stores/segmentStore";
import { useSettingsStore } from "../stores/settingsStore";
import { cn } from "../lib/utils";
import { getApiBase } from "../services/api";
import { useT } from "../i18n";

// ── Constants ─────────────────────────────────────────────────────────────────

const RULER_H = 22; // px

// ── Helpers ───────────────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function maxScroll(duration: number, zoom: number, cw: number) {
  return Math.max(0, duration - cw / zoom);
}

function rulerInterval(zoom: number): number {
  const minSecs = 80 / zoom;
  const nice = [
    0.04, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600,
  ];
  return nice.find((n) => n >= minSecs) ?? 3600;
}

function fmtRuler(t: number, interval: number): string {
  if (t < 0) return "";
  if (interval < 1) {
    const m = Math.floor(t / 60);
    const s = (t % 60).toFixed(1);
    return `${m}:${s.padStart(4, "0")}`;
  }
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  if (h === 0) return `${m}:${String(s).padStart(2, "0")}`;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function drawRuler(
  canvas: HTMLCanvasElement,
  zoom: number,
  scroll: number,
  cw: number,
) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = cw * dpr;
  canvas.height = RULER_H * dpr;
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${RULER_H}px`;

  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);

  ctx.fillStyle = "#0e0e12";
  ctx.fillRect(0, 0, cw, RULER_H);
  ctx.fillStyle = "#25253a";
  ctx.fillRect(0, RULER_H - 1, cw, 1);

  const interval = rulerInterval(zoom);
  const visEnd = scroll + cw / zoom;
  const firstT = Math.floor(scroll / interval) * interval;

  ctx.font = "9px ui-monospace, monospace";
  ctx.textBaseline = "middle";

  for (let t = firstT; t <= visEnd + interval; t = +(t + interval).toFixed(6)) {
    const x = Math.round((t - scroll) * zoom);
    if (x < -80 || x > cw + 80) continue;
    ctx.fillStyle = "#3a3a55";
    ctx.fillRect(x, RULER_H - 8, 1, 8);
    if (x > 8 && x < cw - 8) {
      ctx.fillStyle = "#7070a8";
      ctx.textAlign = "center";
      ctx.fillText(fmtRuler(t, interval), x, RULER_H / 2 - 1);
    }
  }

  const minor = interval / 5;
  if (minor * zoom > 6) {
    for (let t = firstT; t <= visEnd + minor; t = +(t + minor).toFixed(6)) {
      const frac = +(t / interval).toFixed(4) % 1;
      if (frac < 0.01 || frac > 0.99) continue;
      const x = Math.round((t - scroll) * zoom);
      if (x < 0 || x > cw) continue;
      ctx.fillStyle = "#252535";
      ctx.fillRect(x, RULER_H - 4, 1, 4);
    }
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

export function Timeline() {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const [cw, setCw] = useState(0);
  const isDragging = useRef(false);

  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const file = useVideoStore((s) => s.file);

  const zoomLevel = useTimelineStore((s) => s.zoomLevel);
  const scrollOffset = useTimelineStore((s) => s.scrollOffset);
  const waveformPath = useTimelineStore((s) => s.waveformPath);
  const isLoadingWaveform = useTimelineStore((s) => s.isLoadingWaveform);
  const setZoom = useTimelineStore((s) => s.setZoom);
  const setScroll = useTimelineStore((s) => s.setScroll);
  const fitToWindow = useTimelineStore((s) => s.fitToWindow);
  const isFitMode = useTimelineStore((s) => s.isFitMode);
  const setFitMode = useTimelineStore((s) => s.setFitMode);

  const showWaveform = useSettingsStore((s) => s.showWaveform);
  const setShowWaveform = useSettingsStore((s) => s.setShowWaveform);
  const autoFitTimeline = useSettingsStore((s) => s.autoFitTimeline);
  const keyIn = useSettingsStore((s) => s.keyIn);
  const keyOut = useSettingsStore((s) => s.keyOut);

  const segments = useSegmentStore((s) => s.segments);
  const selectedId = useSegmentStore((s) => s.selectedId);
  const inPoint = useSegmentStore((s) => s.inPoint);
  const selectSegment = useSegmentStore((s) => s.selectSegment);
  const clearDraft = useSegmentStore((s) => s.clearDraft);
  const handleI = useSegmentStore((s) => s.handleI);
  const handleO = useSegmentStore((s) => s.handleO);

  // ── Measure container ───────────────────────────────────────────────────────

  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      setCw(entries[0].contentRect.width);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // ── Auto-fit: on new file load, or on resize while in fit mode ─────────────

  // Reset fit mode whenever a new file is opened, unless the user disabled auto-fit
  useEffect(() => {
    setFitMode(autoFitTimeline);
  }, [file?.path, autoFitTimeline, setFitMode]);

  // Re-fit whenever the container width changes (resize) OR duration first
  // becomes available, as long as fit mode is active.
  useEffect(() => {
    if (duration > 0 && cw > 0 && isFitMode) {
      fitToWindow(duration, cw);
    }
  }, [duration, cw, isFitMode, fitToWindow]);

  // ── Ruler redraws ───────────────────────────────────────────────────────────

  useEffect(() => {
    if (rulerRef.current && cw > 0) {
      drawRuler(rulerRef.current, zoomLevel, scrollOffset, cw);
    }
  }, [zoomLevel, scrollOffset, cw]);

  // ── Auto-scroll during playback ─────────────────────────────────────────────

  const scrollRef = useRef(scrollOffset);
  useEffect(() => {
    scrollRef.current = scrollOffset;
  }, [scrollOffset]);

  useEffect(() => {
    if (!isPlaying || duration === 0 || cw === 0) return;
    const px = (currentTime - scrollRef.current) * zoomLevel;
    if (px > cw * 0.85) {
      setScroll(
        clamp(
          currentTime - (cw * 0.1) / zoomLevel,
          0,
          maxScroll(duration, zoomLevel, cw),
        ),
      );
    } else if (px < 0) {
      setScroll(clamp(currentTime, 0, maxScroll(duration, zoomLevel, cw)));
    }
  }, [currentTime, isPlaying, duration, cw, zoomLevel, setScroll]);

  // ── Wheel — zoom / scroll ────────────────────────────────────────────────────

  const stateRef = useRef({ scrollOffset, zoomLevel, duration, cw });
  useEffect(() => {
    stateRef.current = { scrollOffset, zoomLevel, duration, cw };
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { scrollOffset, zoomLevel, duration, cw } = stateRef.current;
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseT = scrollOffset + mouseX / zoomLevel;
        const factor = e.deltaY > 0 ? 0.8 : 1.25;
        const newZoom = clamp(zoomLevel * factor, MIN_ZOOM, MAX_ZOOM);
        setZoom(newZoom);
        setScroll(
          clamp(mouseT - mouseX / newZoom, 0, maxScroll(duration, newZoom, cw)),
        );
      } else {
        const delta = (e.deltaX !== 0 ? e.deltaX : e.deltaY) * 0.5;
        setScroll(
          clamp(
            scrollOffset + delta / zoomLevel,
            0,
            maxScroll(duration, zoomLevel, cw),
          ),
        );
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setZoom, setScroll]);

  // ── Click / drag to seek ────────────────────────────────────────────────────

  const getTime = useCallback(
    (e: React.MouseEvent): number => {
      if (!containerRef.current) return 0;
      const rect = containerRef.current.getBoundingClientRect();
      return clamp(
        scrollOffset + (e.clientX - rect.left) / zoomLevel,
        0,
        duration,
      );
    },
    [scrollOffset, zoomLevel, duration],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      isDragging.current = true;
      seekTo(getTime(e));
    },
    [seekTo, getTime],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDragging.current) return;
      seekTo(getTime(e));
    },
    [seekTo, getTime],
  );

  const stopDrag = useCallback(() => {
    isDragging.current = false;
  }, []);

  // ── Zoom helpers ────────────────────────────────────────────────────────────

  const zoomBy = useCallback(
    (factor: number) => {
      const newZoom = clamp(zoomLevel * factor, MIN_ZOOM, MAX_ZOOM);
      setZoom(newZoom);
      setScroll(clamp(scrollOffset, 0, maxScroll(duration, newZoom, cw)));
    },
    [zoomLevel, scrollOffset, duration, cw, setZoom, setScroll],
  );

  // ── Visible segments ────────────────────────────────────────────────────────

  const visibleSegments = useMemo(() => {
    return segments.filter((s) => {
      const xEnd = (s.end - scrollOffset) * zoomLevel;
      const xStart = (s.start - scrollOffset) * zoomLevel;
      return xEnd > -20 && xStart < cw + 20;
    });
  }, [segments, scrollOffset, zoomLevel, cw]);

  // Draft segment: live preview while inPoint is set (outside confirmed segments)
  const draftStart = inPoint;
  const draftEnd = inPoint !== null ? currentTime : null;

  // ── Derived ──────────────────────────────────────────────────────────────────

  const playheadX = Math.round((currentTime - scrollOffset) * zoomLevel);
  const phVisible = playheadX >= 0 && playheadX <= cw;
  const totalPx = duration * zoomLevel;
  const scrollPx = scrollOffset * zoomLevel;
  const waveformSrc = waveformPath
    ? `${getApiBase()}/video/waveform/image?path=${encodeURIComponent(waveformPath)}`
    : null;

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-[#0d0d10] select-none overflow-hidden flex flex-col"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={stopDrag}
      onMouseLeave={stopDrag}
    >
      {/* Ruler */}
      <canvas
        ref={rulerRef}
        className="w-full flex-shrink-0 cursor-pointer"
        style={{ height: RULER_H }}
      />

      {/* ── Color bar track ─────────────────────────────────────────────────── */}
      <div
        className={cn(
          "relative overflow-hidden cursor-pointer bg-[#0a0a0e]",
          showWaveform ? "flex-shrink-0" : "flex-1",
        )}
        style={showWaveform ? { height: 34 } : undefined}
      >
        {duration > 0 && (
          <>
            {/* Full video base bar */}
            <div
              className="absolute top-1/2 -translate-y-1/2 rounded-sm bg-[#1e1e2c]"
              style={{
                left: -scrollOffset * zoomLevel,
                width: duration * zoomLevel,
                height: 10,
              }}
            />

            {/* Draft segment (live preview: inPoint → currentTime) */}
            {draftStart !== null &&
              draftEnd !== null &&
              (() => {
                const lo = Math.min(draftStart, draftEnd);
                const hi = Math.max(draftStart, draftEnd);
                const x = (lo - scrollOffset) * zoomLevel;
                const w = (hi - lo) * zoomLevel;
                if (x + w < 0 || x > cw) return null;
                return (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 rounded-sm"
                    style={{
                      left: x,
                      width: Math.max(w, 2),
                      height: 18,
                      background: "rgba(99,102,241,0.25)",
                      border: "1.5px dashed rgba(99,102,241,0.7)",
                    }}
                  />
                );
              })()}

            {/* Confirmed segment blocks */}
            {visibleSegments.map((seg) => {
              const x = (seg.start - scrollOffset) * zoomLevel;
              const w = (seg.end - seg.start) * zoomLevel;
              const color = seg.color ?? "#7c3aed";
              const isSel = seg.id === selectedId;
              return (
                <div
                  key={seg.id}
                  className="absolute top-1/2 -translate-y-1/2 rounded-sm cursor-pointer"
                  style={{
                    left: x,
                    width: Math.max(w, 2),
                    height: isSel ? 24 : 18,
                    background: isSel
                      ? color
                      : `linear-gradient(180deg,${color}dd 0%,${color}99 100%)`,
                    boxShadow: isSel
                      ? `0 0 0 1.5px ${color},0 2px 8px ${color}66`
                      : `0 1px 3px ${color}44`,
                    transition: "height 80ms",
                    zIndex: isSel ? 2 : 1,
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    clearDraft();
                    selectSegment(seg.id);
                    seekTo(getTime(e));
                    isDragging.current = true;
                  }}
                />
              );
            })}
          </>
        )}
      </div>

      {/* ── Waveform track ──────────────────────────────────────────────────── */}
      {showWaveform && (
        <div className="flex-1 relative overflow-hidden cursor-pointer min-h-0 border-t border-border/20">
          {waveformSrc ? (
            <img
              src={waveformSrc}
              alt="waveform"
              className="absolute inset-y-0 pointer-events-none"
              style={{
                left: -scrollPx,
                width: totalPx,
                height: "100%",
                objectFit: "fill",
              }}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-[11px] text-muted-foreground">
                {isLoadingWaveform ? t("timeline.generatingWaveform") : t("timeline.noAudio")}
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── inPoint marker (draft start) ─────────────────────────────────────── */}
      {inPoint !== null &&
        (() => {
          const x = Math.round((inPoint - scrollOffset) * zoomLevel);
          if (x < -2 || x > cw + 2) return null;
          return (
            <div
              className="absolute top-0 bottom-0 z-[18] pointer-events-none"
              style={{ left: x }}
            >
              <div className="absolute inset-y-0 w-px bg-indigo-400/70" />
              <div className="absolute top-[2px] left-1 bg-indigo-600 text-white text-[8px] font-bold px-0.5 rounded-sm leading-none py-px">
                I
              </div>
            </div>
          );
        })()}

      {/* ── Playhead ─────────────────────────────────────────────────────────── */}
      {phVisible && (
        <div
          className="absolute top-0 bottom-0 z-20 pointer-events-none"
          style={{ left: playheadX }}
        >
          <div
            className="absolute top-0 left-1/2 -translate-x-1/2 w-3 h-2 bg-brand"
            style={{ clipPath: "polygon(50% 100%, 0 0, 100% 0)" }}
          />
          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-px bg-brand opacity-80" />
        </div>
      )}

      {/* ── Zoom controls ────────────────────────────────────────────────────── */}
      <div
        className="absolute bottom-1.5 right-2 flex items-center gap-1 z-30"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={() => handleI(currentTime)}
          title={t("timeline.markIn", { key: keyIn.toUpperCase() })}
          className="w-6 h-6 rounded border border-indigo-500/50 text-indigo-400 hover:bg-indigo-500/10 flex items-center justify-center text-[10px] font-bold transition-colors"
        >
          I
        </button>
        <button
          onClick={() => handleO(currentTime)}
          title={t("timeline.markOut", { key: keyOut.toUpperCase() })}
          className="w-6 h-6 rounded border border-amber-500/50 text-amber-400 hover:bg-amber-500/10 flex items-center justify-center text-[10px] font-bold transition-colors"
        >
          O
        </button>
        <div className="w-px h-4 bg-border mx-0.5" />
        <button
          onClick={() => setShowWaveform(!showWaveform)}
          title={showWaveform ? t("timeline.hideWaveform") : t("timeline.showWaveform")}
          className={cn(
            "w-6 h-6 rounded flex items-center justify-center transition-colors",
            showWaveform
              ? "bg-brand/20 text-brand hover:bg-brand/30"
              : "bg-[#26262e] hover:bg-accent text-muted-foreground",
          )}
        >
          <AudioLines className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-border mx-0.5" />
        <button
          onClick={() => zoomBy(0.7)}
          className="w-6 h-6 rounded bg-[#26262e] hover:bg-accent text-muted-foreground flex items-center justify-center transition-colors"
          title={t("timeline.zoomOut")}
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[10px] text-muted-foreground tabular-nums w-14 text-center">
          {zoomLevel >= 10
            ? `${Math.round(zoomLevel)}px/s`
            : `${zoomLevel.toFixed(1)}px/s`}
        </span>
        <button
          onClick={() => zoomBy(1.4)}
          className="w-6 h-6 rounded bg-[#26262e] hover:bg-accent text-muted-foreground flex items-center justify-center transition-colors"
          title={t("timeline.zoomIn")}
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => fitToWindow(duration, cw)}
          title={isFitMode ? t("timeline.fitActive") : t("timeline.fit")}
          className={cn(
            "w-6 h-6 rounded flex items-center justify-center transition-colors",
            isFitMode
              ? "bg-brand/20 text-brand hover:bg-brand/30"
              : "bg-[#26262e] hover:bg-accent text-muted-foreground",
          )}
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
