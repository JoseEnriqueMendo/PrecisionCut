/**
 * useLoadVideo — shared hook for opening a video file from any view.
 *
 * Handles: resetting project state, calculating the video ID (plan_v2),
 * opening the file in the player, restoring an auto-saved project, and
 * probing metadata + generating a proxy.
 */
import { useCallback } from 'react'
import { useVideoStore } from '../stores/videoStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useToastStore } from '../stores/toastStore'
import { useIPC } from './useIPC'
import { api } from '../services/api'
import type { VideoMetadata, Segment } from '@shared/types'

/** Shape of the JSON written by the auto-save system. */
interface AutoSaveData {
  version: number
  videoPath: string
  lastOpened: string
  segments: Segment[]
  zoomLevel: number
  playheadPosition: number
}

export function useLoadVideo() {
  const ipc         = useIPC()
  const openFile    = useVideoStore((s) => s.openFile)
  const setMetadata = useVideoStore((s) => s.setMetadata)
  const setProxyTask  = useVideoStore((s) => s.setProxyTask)
  const setProxyReady = useVideoStore((s) => s.setProxyReady)
  const showToast   = useToastStore((s) => s.showToast)

  /** Full load sequence: reset → open → restore auto-save → probe → proxy. */
  const loadVideo = useCallback(async (filePath: string) => {
    useProjectStore.getState().setProjectPath(null)
    useProjectStore.getState().setProjectCreatedAt(null)
    useProjectStore.getState().markClean()

    // ── plan_v2: calculate video ID ──────────────────────────────────────────
    const electron = window.electron
    let videoId: string | null = null
    if (electron) {
      const idResult = await electron.calculateVideoId(filePath)
      if (idResult.success && idResult.data) {
        videoId = idResult.data
        useProjectStore.getState().setCurrentVideoId(videoId)
      }
    }

    // Open the file in the player immediately (don't wait for restore)
    useProjectStore.getState().setIsApplyingProject(true)
    openFile(filePath)

    ipc.addRecent({
      path: filePath,
      name: filePath.split(/[\\/]/).pop() ?? filePath,
      type: 'video',
      openedAt: new Date().toISOString(),
    })

    // ── plan_v2: check for and restore auto-saved project ────────────────────
    if (electron && videoId) {
      let folder = useSettingsStore.getState().projectStorageFolder
      if (!folder) {
        folder = await electron.getDefaultStorageFolder()
        useSettingsStore.getState().setProjectStorageFolder(folder)
        await electron.createFolder(folder)
      }

      const exists = await electron.checkAutoSaveExists(folder, videoId)
      if (exists) {
        const res = await electron.readAutoSaveProject(folder, videoId)
        if (res.success && res.data) {
          const saved = res.data as AutoSaveData
          useSegmentStore.setState({
            segments: Array.isArray(saved.segments) ? saved.segments : [],
            selectedId: null,
            inPoint: null,
            _past: [],
            _future: [],
          })
          // Zoom is intentionally NOT restored — timeline always starts fitted.
          if (typeof saved.playheadPosition === 'number') {
            useProjectStore.getState().setPendingSeekTime(saved.playheadPosition)
          }
          showToast('Proyecto restaurado automáticamente ✓', 'success', 5000)
        }
      }
    }

    setTimeout(() => useProjectStore.getState().setIsApplyingProject(false), 0)

    // ── Probe metadata & generate proxy ─────────────────────────────────────
    try {
      const result = await api.probeVideo(filePath)
      if (result.success) setMetadata(result.metadata as VideoMetadata)
    } catch (e) {
      console.error('Probe failed:', e)
    }

    try {
      const r = await api.generateProxy(filePath)
      if (r.cached && r.proxy_path) {
        setProxyReady(r.proxy_path)
      } else if (r.task_id) {
        setProxyTask(r.task_id)
      }
    } catch (e) {
      console.error('Proxy failed:', e)
    }
  }, [ipc, openFile, setMetadata, setProxyTask, setProxyReady, showToast])

  /** Opens the native file picker and loads the chosen video. */
  const openVideoFile = useCallback(async () => {
    const result = await ipc.openVideoFile()
    if (result.success && result.data) {
      await loadVideo(result.data)
    }
  }, [ipc, loadVideo])

  return { loadVideo, openVideoFile }
}
