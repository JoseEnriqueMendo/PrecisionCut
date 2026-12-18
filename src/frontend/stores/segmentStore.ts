import { create } from "zustand";
import type { Segment } from "@shared/types";

const MAX_HISTORY = 50;

const COLORS = [
  "#7c3aed",
  "#2563eb",
  "#059669",
  "#d97706",
  "#dc2626",
  "#0891b2",
  "#db2777",
];

function nextColor(segs: Segment[]): string {
  return COLORS[segs.length % COLORS.length];
}

function pushHistory(past: Segment[][], current: Segment[]): Segment[][] {
  return [...past.slice(-(MAX_HISTORY - 1)), current];
}

/** Returns the segment that contains `time` (inclusive bounds). */
function findContaining(segs: Segment[], time: number): Segment | null {
  return segs.find((s) => time >= s.start && time <= s.end) ?? null;
}

/**
 * Farthest left the start of `seg` can move before hitting the previous segment's end.
 * Returns 0 if there are no segments to the left.
 */
function leftBarrier(segs: Segment[], seg: Segment): number {
  let max = 0;
  for (const s of segs) {
    if (s.id !== seg.id && s.end <= seg.start) max = Math.max(max, s.end);
  }
  return max;
}

/**
 * Farthest right the end of `seg` can move before hitting the next segment's start.
 * Returns Infinity if there are no segments to the right.
 */
function rightBarrier(segs: Segment[], seg: Segment): number {
  let min = Infinity;
  for (const s of segs) {
    if (s.id !== seg.id && s.start >= seg.end) min = Math.min(min, s.start);
  }
  return min;
}

interface SegmentState {
  segments: Segment[];
  selectedId: string | null;
  /** Draft start — set when pressing I outside all segments. */
  inPoint: number | null;
  _past: Segment[][];
  _future: Segment[][];

  // ── Smart I/O (LosslessCut behavior) ──────────────────────────────────────
  /**
   * Priority:
   *  1. Selected segment exists → set its start to `time` (no matter where playhead is).
   *  2. Segment contains playhead → select it + set its start to `time`.
   *  3. Neither → begin draft (set inPoint).
   */
  handleI: (time: number) => void;
  /**
   * Priority:
   *  1. Selected segment exists → set its end to `time`.
   *  2. Segment contains playhead → select it + set its end to `time`.
   *  3. Active draft (inPoint set) → confirm: create segment, auto-select it.
   *  4. Nothing → no-op.
   */
  handleO: (time: number) => void;

  setInPoint: (time: number | null) => void;
  clearDraft: () => void;

  // ── CRUD ──────────────────────────────────────────────────────────────────
  addSegmentAt: (start: number, end: number) => void;
  updateSegment: (id: string, patch: Partial<Omit<Segment, "id">>) => void;

  removeSegment: (id: string) => void;
  removeSelected: () => void;
  removeAtTime: (time: number) => void;
  duplicateSegment: (id: string) => void;
  splitAtTime: (id: string, time: number, fps: number) => void;
  reorderSegments: (fromIndex: number, toIndex: number) => void;
  selectSegment: (id: string | null) => void;
  clearSegments: () => void;
  undo: () => void;
  redo: () => void;
  reset: () => void;
}

export const useSegmentStore = create<SegmentState>((set, get) => ({
  segments: [],
  selectedId: null,
  inPoint: null,
  _past: [],
  _future: [],

  // ── Smart I/O ──────────────────────────────────────────────────────────────

  handleI: (time) => {
    const { segments, selectedId, inPoint, _past } = get();

    // Priority 1: selected segment exists → edit its start, then release focus.
    // ⚠️ CRITICAL: must deselect after editing so the next I starts a fresh draft.
    if (selectedId) {
      const seg = segments.find((s) => s.id === selectedId);
      if (seg) {
        const minStart = leftBarrier(segments, seg);
        const newStart = Math.max(Math.min(time, seg.end - 0.033), minStart);
        set({
          segments: segments.map((s) =>
            s.id === selectedId ? { ...s, start: newStart } : s,
          ),
          selectedId: null,
          inPoint: null,
          _past: pushHistory(_past, segments),
          _future: [],
        });
        return;
      }
    }

    // Priority 2: draft is active → move the in-point (reposition draft start).
    // Checked before "segment under playhead" so the user can freely reposition
    // the draft start without accidentally switching to editing an existing segment.
    if (inPoint !== null) {
      set({ inPoint: time });
      return;
    }

    // Priority 3: segment contains the playhead → edit its start, then release focus.
    // ⚠️ CRITICAL: deselect after editing so the next I starts a fresh draft.
    const containing = findContaining(segments, time);
    if (containing) {
      const minStart = leftBarrier(segments, containing);
      const newStart = Math.max(Math.min(time, containing.end - 0.033), minStart);
      set({
        segments: segments.map((s) =>
          s.id === containing.id ? { ...s, start: newStart } : s,
        ),
        selectedId: null,
        inPoint: null,
        _past: pushHistory(_past, segments),
        _future: [],
      });
      return;
    }

    // Priority 4: nothing selected, nothing under playhead → begin draft
    set({ inPoint: time });
  },

  handleO: (time) => {
    const { segments, selectedId, inPoint, _past } = get();

    // Priority 1: selected segment exists → edit its end, then release focus.
    // ⚠️ CRITICAL: must deselect after editing so the next I/O starts a fresh draft.
    if (selectedId) {
      const seg = segments.find((s) => s.id === selectedId);
      if (seg) {
        const maxEnd = rightBarrier(segments, seg);
        const newEnd = Math.min(Math.max(time, seg.start + 0.033), maxEnd);
        set({
          segments: segments.map((s) =>
            s.id === selectedId ? { ...s, end: newEnd } : s,
          ),
          selectedId: null,
          inPoint: null,
          _past: pushHistory(_past, segments),
          _future: [],
        });
        return;
      }
    }

    // Priority 2: active draft → confirm it as a new segment.
    // Checked before "segment under playhead" so pressing O always completes
    // the current creation flow even if the playhead lands inside an existing segment.
    if (inPoint !== null) {
      const rawStart = Math.min(inPoint, time);
      const rawEnd   = Math.max(inPoint, time);
      // Clamp to the gap between adjacent segments so the draft never overlaps.
      const leftEdge  = segments.filter(s => s.end   <= rawStart).reduce((m, s) => Math.max(m, s.end),   0);
      const rightEdge = segments.filter(s => s.start >= rawEnd  ).reduce((m, s) => Math.min(m, s.start), Infinity);
      const start = Math.max(rawStart, leftEdge);
      const end   = Math.min(rawEnd,   rightEdge);
      if (end - start < 0.033) return; // too short (< 1 frame at 30fps)
      const id = crypto.randomUUID();
      const seg: Segment = {
        id,
        start,
        end,
        name: `Segment ${segments.length + 1}`,
        color: nextColor(segments),
      };
      set({
        segments: [...segments, seg],
        selectedId: null,
        inPoint: null,
        _past: pushHistory(_past, segments),
        _future: [],
      });
      return;
    }

    // Priority 3: segment contains the playhead → edit its end, then release focus.
    // ⚠️ CRITICAL: deselect after editing so the next I starts a fresh draft.
    const containing = findContaining(segments, time);
    if (containing) {
      const maxEnd = rightBarrier(segments, containing);
      const newEnd = Math.min(Math.max(time, containing.start + 0.033), maxEnd);
      set({
        segments: segments.map((s) =>
          s.id === containing.id ? { ...s, end: newEnd } : s,
        ),
        selectedId: null,
        inPoint: null,
        _past: pushHistory(_past, segments),
        _future: [],
      });
    }
  },

  setInPoint: (time) => set({ inPoint: time }),
  clearDraft: () => set({ inPoint: null }),

  // ── CRUD ───────────────────────────────────────────────────────────────────

  addSegmentAt: (start, end) => {
    const { segments, _past } = get();
    if (end <= start) return;
    const id = crypto.randomUUID();
    const seg: Segment = {
      id,
      start,
      end,
      name: `Segment ${segments.length + 1}`,
      color: nextColor(segments),
    };
    set({
      segments: [...segments, seg],
      selectedId: id,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  updateSegment: (id, patch) => {
    const { segments, _past } = get();
    set({
      segments: segments.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  removeSegment: (id) => {
    const { segments, selectedId, _past } = get();
    set({
      segments: segments.filter((s) => s.id !== id),
      selectedId: selectedId === id ? null : selectedId,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  removeSelected: () => {
    const { segments, selectedId, _past } = get();
    if (!selectedId) return;
    set({
      segments: segments.filter((s) => s.id !== selectedId),
      selectedId: null,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  removeAtTime: (time) => {
    const { segments, selectedId, _past } = get();
    const target = findContaining(segments, time);
    if (!target) return;
    set({
      segments: segments.filter((s) => s.id !== target.id),
      selectedId: selectedId === target.id ? null : selectedId,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  duplicateSegment: (id) => {
    const { segments, _past } = get();
    const src = segments.find((s) => s.id === id);
    if (!src) return;
    const copy: Segment = {
      ...src,
      id: crypto.randomUUID(),
      name: `${src.name || "Segment"} (copy)`,
    };
    set({
      segments: [...segments, copy],
      selectedId: copy.id,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  splitAtTime: (id, time, fps) => {
    const { segments, _past } = get();
    const idx = segments.findIndex((s) => s.id === id);
    if (idx === -1) return;
    const seg = segments[idx];
    const minDur = 1 / fps;
    if (time <= seg.start + minDur || time >= seg.end - minDur) return;
    const idA = crypto.randomUUID();
    const idB = crypto.randomUUID();
    const newSegs: Segment[] = [
      ...segments.slice(0, idx),
      { ...seg, id: idA, end: time },
      { ...seg, id: idB, start: time, name: `${seg.name || "Segment"} (2)` },
      ...segments.slice(idx + 1),
    ];
    set({
      segments: newSegs,
      selectedId: null,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  reorderSegments: (fromIndex, toIndex) => {
    const { segments, _past } = get();
    if (fromIndex === toIndex) return;
    const arr = [...segments];
    const [moved] = arr.splice(fromIndex, 1);
    arr.splice(toIndex, 0, moved);
    set({ segments: arr, _past: pushHistory(_past, segments), _future: [] });
  },

  selectSegment: (id) => set({ selectedId: id }),

  clearSegments: () => {
    const { segments, _past } = get();
    set({
      segments: [],
      selectedId: null,
      inPoint: null,
      _past: pushHistory(_past, segments),
      _future: [],
    });
  },

  undo: () => {
    const { _past, segments, _future } = get();
    if (_past.length === 0) return;
    set({
      segments: _past[_past.length - 1],
      _past: _past.slice(0, -1),
      _future: [segments, ..._future],
      selectedId: null,
    });
  },

  redo: () => {
    const { _future, segments, _past } = get();
    if (_future.length === 0) return;
    set({
      segments: _future[0],
      _past: [..._past, segments],
      _future: _future.slice(1),
      selectedId: null,
    });
  },

  reset: () =>
    set({
      segments: [],
      selectedId: null,
      inPoint: null,
      _past: [],
      _future: [],
    }),
}));
