import { create } from 'zustand'
import type { Project } from '@shared/types'

interface ProjectState {
  projectPath: string | null
  isDirty: boolean
  projectCreatedAt: string | null
  /** Project awaiting video relocation (video file was not found at saved path). */
  pendingProject: Project | null
  pendingProjectPath: string | null
  /** Seek to this time once the player reports duration > 0 after a project load. */
  pendingSeekTime: number | null
  /**
   * Set to true during applyProject to suppress the automatic segment-reset
   * useEffect in MainLayout (which fires on filePath change).
   */
  isApplyingProject: boolean
  /** SHA-256 hash identifying the currently loaded video (plan_v2). */
  currentVideoId: string | null

  setProjectPath: (path: string | null) => void
  setProjectCreatedAt: (at: string | null) => void
  markDirty: () => void
  markClean: () => void
  setPendingProject: (p: Project | null) => void
  setPendingProjectPath: (p: string | null) => void
  setPendingSeekTime: (t: number | null) => void
  setIsApplyingProject: (v: boolean) => void
  setCurrentVideoId: (id: string | null) => void
}

export const useProjectStore = create<ProjectState>((set) => ({
  projectPath: null,
  isDirty: false,
  projectCreatedAt: null,
  pendingProject: null,
  pendingProjectPath: null,
  pendingSeekTime: null,
  isApplyingProject: false,
  currentVideoId: null,

  setProjectPath:        (path) => set({ projectPath: path }),
  setProjectCreatedAt:   (at)   => set({ projectCreatedAt: at }),
  markDirty:             ()     => set({ isDirty: true }),
  markClean:             ()     => set({ isDirty: false }),
  setPendingProject:     (p)    => set({ pendingProject: p }),
  setPendingProjectPath: (p)    => set({ pendingProjectPath: p }),
  setPendingSeekTime:    (t)    => set({ pendingSeekTime: t }),
  setIsApplyingProject:  (v)    => set({ isApplyingProject: v }),
  setCurrentVideoId:     (id)   => set({ currentVideoId: id }),
}))
