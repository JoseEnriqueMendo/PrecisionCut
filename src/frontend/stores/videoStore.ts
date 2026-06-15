import { create } from 'zustand'
import type { VideoFile, VideoMetadata } from '@shared/types'

interface VideoState {
  file: VideoFile | null
  isLoadingMetadata: boolean
  isGeneratingProxy: boolean
  proxyProgress: number          // 0-100
  proxyTaskId: string | null

  openFile: (path: string) => void
  setMetadata: (metadata: VideoMetadata) => void
  setProxyTask: (taskId: string) => void
  setProxyProgress: (progress: number) => void
  setProxyReady: (proxyPath: string) => void
  setProxyError: (error: string) => void
  clearVideo: () => void
}

export const useVideoStore = create<VideoState>((set) => ({
  file: null,
  isLoadingMetadata: false,
  isGeneratingProxy: false,
  proxyProgress: 0,
  proxyTaskId: null,

  openFile: (path) => {
    const name = path.split(/[\\/]/).pop() ?? path
    // Play the original file immediately — no proxy needed for standard H.264/H.265
    set({
      file: { path, name, metadata: null, proxyPath: path, proxyReady: true },
      isLoadingMetadata: true,
      isGeneratingProxy: false,
      proxyProgress: 0,
      proxyTaskId: null,
    })
  },

  setMetadata: (metadata) =>
    set((s) => ({
      file: s.file ? { ...s.file, metadata } : null,
      isLoadingMetadata: false,
    })),

  setProxyTask: (taskId) =>
    set({ proxyTaskId: taskId, isGeneratingProxy: true, proxyProgress: 0 }),

  setProxyProgress: (proxyProgress) => set({ proxyProgress }),

  setProxyReady: (proxyPath) =>
    set((s) => ({
      file: s.file ? { ...s.file, proxyPath, proxyReady: true } : null,
      isGeneratingProxy: false,
      proxyProgress: 100,
    })),

  setProxyError: (_error) =>
    set({ isGeneratingProxy: false }),

  clearVideo: () =>
    set({
      file: null,
      isLoadingMetadata: false,
      isGeneratingProxy: false,
      proxyProgress: 0,
      proxyTaskId: null,
    }),
}))
