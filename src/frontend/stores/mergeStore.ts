import { create } from "zustand";
import { api, type CompatibilityReport } from "../services/api";

export type MergeMode = "fast" | "safe" | "force";

export interface MergeItem {
  path: string;
  name: string;
  size: number;
  duration: number;
}

interface MergeState {
  files: MergeItem[];
  outputFolder: string | null;
  outputName: string;
  activeMergeJobId: string | null;
  isProbing: boolean;
  probingError: string | null;
  compatibilityReport: CompatibilityReport | null;
  isAnalyzing: boolean;
  analysisError: string | null;
  selectedMergeMode: MergeMode;

  addFiles: (paths: string[]) => Promise<void>;
  removeFile: (index: number) => void;
  moveUp: (index: number) => void;
  moveDown: (index: number) => void;
  setOutputFolder: (folder: string | null) => void;
  setOutputName: (name: string) => void;
  setActiveMergeJobId: (jobId: string | null) => void;
  reset: () => void;
  setCompatibilityReport: (r: CompatibilityReport | null) => void;
  setIsAnalyzing: (v: boolean) => void;
  setAnalysisError: (e: string | null) => void;
  setSelectedMergeMode: (mode: MergeMode) => void;
  runAnalysis: () => Promise<void>;
}

export const useMergeStore = create<MergeState>((set, get) => ({
  files: [],
  outputFolder: null,
  outputName: "",
  activeMergeJobId: null,
  isProbing: false,
  probingError: null,
  compatibilityReport: null,
  isAnalyzing: false,
  analysisError: null,
  selectedMergeMode: "safe" as MergeMode,

  addFiles: async (paths: string[]) => {
    if (paths.length === 0) return;
    set({ isProbing: true, probingError: null });
    try {
      const newItems: MergeItem[] = [];
      for (const p of paths) {
        // Prevent duplicate files in the merge list (optional, but let's allow duplicates in case the user wants to join the same clip twice. So no deduplication needed or maybe keep it simple)
        const res = await api.probeVideo(p);
        if (res.success && res.metadata) {
          const meta = res.metadata as { duration: number; size: number };
          newItems.push({
            path: p,
            name: p.split(/[\\/]/).pop() || "Video",
            size: meta.size,
            duration: meta.duration,
          });
        } else {
          throw new Error(`Failed to read metadata for file: ${p}`);
        }
      }

      const updatedFiles = [...get().files, ...newItems];
      set({ files: updatedFiles });

      // Generate suggested output name if it's not set yet
      if (!get().outputName && updatedFiles.length >= 2) {
        const nameRes = await api
          .generateMergeName(updatedFiles.map((f) => f.path))
          .catch(() => ({ name: "Merged - FULL" }));
        set({ outputName: nameRes.name });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ probingError: msg });
    } finally {
      set({ isProbing: false });
    }
  },

  removeFile: (index: number) => {
    const updated = get().files.filter((_, i) => i !== index);
    set({ files: updated });

    // Recalculate suggested output name
    if (updated.length >= 2) {
      api
        .generateMergeName(updated.map((f) => f.path))
        .then((res) => set({ outputName: res.name }))
        .catch(() => {});
    }
  },

  moveUp: (index: number) => {
    if (index <= 0) return;
    const updated = [...get().files];
    const temp = updated[index];
    updated[index] = updated[index - 1];
    updated[index - 1] = temp;
    set({ files: updated });
  },

  moveDown: (index: number) => {
    if (index >= get().files.length - 1) return;
    const updated = [...get().files];
    const temp = updated[index];
    updated[index] = updated[index + 1];
    updated[index + 1] = temp;
    set({ files: updated });
  },

  setOutputFolder: (folder: string | null) => set({ outputFolder: folder }),
  setOutputName: (name: string) => set({ outputName: name }),
  setActiveMergeJobId: (jobId: string | null) =>
    set({ activeMergeJobId: jobId }),

  setCompatibilityReport: (r) => set({ compatibilityReport: r }),
  setIsAnalyzing: (v) => set({ isAnalyzing: v }),
  setAnalysisError: (e) => set({ analysisError: e }),
  setSelectedMergeMode: (mode) => set({ selectedMergeMode: mode }),

  runAnalysis: async () => {
    const { files } = get();
    if (files.length < 2) return;
    set({ isAnalyzing: true, analysisError: null });
    try {
      const report = await api.analyzeCompatibility(files.map((f) => f.path));
      set({
        compatibilityReport: report,
        selectedMergeMode: report.recommended_mode as MergeMode,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ analysisError: msg });
    } finally {
      set({ isAnalyzing: false });
    }
  },

  reset: () =>
    set({
      files: [],
      outputFolder: null,
      outputName: "",
      activeMergeJobId: null,
      isProbing: false,
      probingError: null,
      compatibilityReport: null,
      isAnalyzing: false,
      analysisError: null,
      selectedMergeMode: "safe",
    }),
}));
