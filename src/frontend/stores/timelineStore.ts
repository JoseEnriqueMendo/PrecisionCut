import { create } from "zustand";

export const MIN_ZOOM = 1; // 1 px/s — very long videos
export const MAX_ZOOM = 10_000; // 10 000 px/s — frame-level

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

interface TimelineState {
  zoomLevel: number; // pixels per second
  scrollOffset: number; // seconds at left edge of the visible area
  waveformPath: string | null;
  isLoadingWaveform: boolean;
  /** True while the timeline is "locked" to the fit-to-window zoom.
   *  Auto-refits on container resize. Cleared when the user manually zooms. */
  isFitMode: boolean;

  setZoom: (z: number) => void;
  setScroll: (s: number) => void;
  setWaveformPath: (path: string | null) => void;
  setLoadingWaveform: (v: boolean) => void;
  setFitMode: (v: boolean) => void;
  fitToWindow: (duration: number, containerWidth: number) => void;
  reset: () => void;
}

export const useTimelineStore = create<TimelineState>((set) => ({
  zoomLevel: 50,
  scrollOffset: 0,
  waveformPath: null,
  isLoadingWaveform: false,
  isFitMode: true,

  // Manual zoom exits fit mode
  setZoom: (z) =>
    set({ zoomLevel: clamp(z, MIN_ZOOM, MAX_ZOOM), isFitMode: false }),
  setScroll: (s) => set({ scrollOffset: Math.max(0, s) }),
  setWaveformPath: (path) => set({ waveformPath: path }),
  setLoadingWaveform: (v) => set({ isLoadingWaveform: v }),
  setFitMode: (v) => set({ isFitMode: v }),

  // Fitting the window (re)enters fit mode
  fitToWindow: (duration, containerWidth) => {
    if (duration <= 0 || containerWidth <= 0) return;
    set({
      zoomLevel: clamp(containerWidth / duration, MIN_ZOOM, MAX_ZOOM),
      scrollOffset: 0,
      isFitMode: true,
    });
  },

  reset: () =>
    set({
      zoomLevel: 50,
      scrollOffset: 0,
      waveformPath: null,
      isLoadingWaveform: false,
      isFitMode: true,
    }),
}));
