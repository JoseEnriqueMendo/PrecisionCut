import { useCallback } from 'react'
import { useVideoStore } from '../stores/videoStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useToastStore, type ToastType } from '../stores/toastStore'
import { t } from '../i18n'
import { useIPC } from './useIPC'
import { api } from '../services/api'
import type { VideoMetadata, Segment } from '@shared/types'

type IElectron = Window['electron']

function getElectron(): IElectron | null {
  return (globalThis as unknown as Window).electron ?? null
}

interface AutoSaveData {
  version: number
  videoPath: string
  lastOpened: string
  segments: Segment[]
  zoomLevel: number
  playheadPosition: number
}

// ── helpers extracted to keep loadVideo below the complexity threshold ────────

async function resolveStorageFolder(electron: IElectron): Promise<string> {
  let folder = useSettingsStore.getState().projectStorageFolder
  if (!folder) {
    folder = await electron.getDefaultStorageFolder()
    useSettingsStore.getState().setProjectStorageFolder(folder)
    await electron.createFolder(folder)
  }
  return folder
}

async function restoreAutoSave(
  electron: IElectron,
  videoId: string,
  showToast: (msg: string, type?: ToastType, ms?: number) => void,
): Promise<void> {
  const folder = await resolveStorageFolder(electron)
  const exists = await electron.checkAutoSaveExists(folder, videoId)

  if (!exists) {
    useSegmentStore.getState().reset()
    return
  }

  const res = await electron.readAutoSaveProject(folder, videoId)
  if (!res.success || !res.data) {
    useSegmentStore.getState().reset()
    return
  }

  const saved = res.data as AutoSaveData
  useSegmentStore.setState({
    segments: Array.isArray(saved.segments) ? saved.segments : [],
    selectedId: null,
    inPoint: null,
    _past: [],
    _future: [],
  })
  if (typeof saved.playheadPosition === 'number') {
    useProjectStore.getState().setPendingSeekTime(saved.playheadPosition)
  }
  showToast(t('load.restored'), 'success', 5000)
}

async function probeVideo(
  filePath: string,
  setMetadata: (m: VideoMetadata) => void,
): Promise<void> {
  try {
    const result = await api.probeVideo(filePath)
    if (result.success) setMetadata(result.metadata as VideoMetadata)
  } catch (e) {
    console.error('Probe failed:', e)
  }
}

// ── hook ──────────────────────────────────────────────────────────────────────

export function useLoadVideo() {
  const ipc         = useIPC()
  const openFile    = useVideoStore((s) => s.openFile)
  const setMetadata = useVideoStore((s) => s.setMetadata)
  const showToast   = useToastStore((s) => s.showToast)

  const loadVideo = useCallback(async (filePath: string) => {
    useProjectStore.getState().setProjectPath(null)
    useProjectStore.getState().setProjectCreatedAt(null)
    useProjectStore.getState().markClean()

    const electron = getElectron()

    // Derive a human-readable key from the video filename (no extension).
    // Windows-reserved chars are replaced with underscores so the key is safe
    // as a filesystem filename across all platforms.
    const rawBase = (filePath.split(/[\\/]/).pop() ?? '').replace(/\.[^/.]+$/, '')
    const videoId = rawBase.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 200) || null
    if (videoId) useProjectStore.getState().setCurrentVideoId(videoId)

    useProjectStore.getState().setIsApplyingProject(true)
    openFile(filePath)

    ipc.addRecent({
      path: filePath,
      name: filePath.split(/[\\/]/).pop() ?? filePath,
      type: 'video',
      openedAt: new Date().toISOString(),
    })

    // Restore or reset segments
    if (electron && videoId) {
      await restoreAutoSave(electron, videoId, showToast)
    } else {
      useSegmentStore.getState().reset()
    }

    setTimeout(() => useProjectStore.getState().setIsApplyingProject(false), 0)

    await probeVideo(filePath, setMetadata)
  }, [ipc, openFile, setMetadata, showToast])

  const openVideoFile = useCallback(async () => {
    const result = await ipc.openVideoFile()
    if (result.success && result.data) {
      await loadVideo(result.data)
    }
  }, [ipc, loadVideo])

  return { loadVideo, openVideoFile }
}
