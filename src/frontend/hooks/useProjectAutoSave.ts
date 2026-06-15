/**
 * useProjectAutoSave — plan_v2
 *
 * Subscribes to segment, timeline, and playhead changes and debounces
 * writes to <projectStorageFolder>/<videoId>.json at most once every 800ms.
 *
 * The hook is mounted inside MainLayout so it is active only while a video
 * is loaded.  It suppresses saves while `isApplyingProject` is true (i.e.
 * during the restore step) to avoid immediately overwriting loaded data.
 */
import { useEffect, useRef } from 'react'
import { useSegmentStore } from '../stores/segmentStore'
import { useTimelineStore } from '../stores/timelineStore'
import { usePlayerStore } from '../stores/playerStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useVideoStore } from '../stores/videoStore'

const DEBOUNCE_MS = 800

function getElectron() {
  if (typeof window === 'undefined') return null
  return window.electron ?? null
}

/** Build the JSON payload that gets written to disk. */
function buildPayload() {
  const videoFile = useVideoStore.getState().file
  if (!videoFile) return null

  const { segments } = useSegmentStore.getState()
  const { zoomLevel } = useTimelineStore.getState()
  const { currentTime } = usePlayerStore.getState()
  const videoId = useProjectStore.getState().currentVideoId
  if (!videoId) return null

  return {
    version: 1,
    videoPath: videoFile.path,
    lastOpened: new Date().toISOString(),
    segments: segments.map((s) => ({
      id: s.id,
      start: s.start,
      end: s.end,
      name: s.name,
      color: s.color,
    })),
    zoomLevel,
    playheadPosition: currentTime,
  }
}

export function useProjectAutoSave() {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function scheduleProjectSave() {
    if (useProjectStore.getState().isApplyingProject) return
    if (!useProjectStore.getState().currentVideoId) return

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      const electron = getElectron()
      if (!electron) return

      const videoId = useProjectStore.getState().currentVideoId
      if (!videoId) return

      let folder = useSettingsStore.getState().projectStorageFolder
      if (!folder) {
        folder = await electron.getDefaultStorageFolder()
        useSettingsStore.getState().setProjectStorageFolder(folder)
      }

      // Ensure the folder exists silently
      await electron.createFolder(folder)

      const payload = buildPayload()
      if (!payload) return

      await electron.writeAutoSaveProject(folder, videoId, JSON.stringify(payload, null, 2))
    }, DEBOUNCE_MS)
  }

  // Subscribe to segment changes
  useEffect(() => {
    return useSegmentStore.subscribe((_s, _ps) => {
      scheduleProjectSave()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to timeline zoom changes
  useEffect(() => {
    return useTimelineStore.subscribe((s, ps) => {
      if (s.zoomLevel !== ps.zoomLevel || s.scrollOffset !== ps.scrollOffset) {
        scheduleProjectSave()
      }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to playhead changes — throttled by the store's update rate
  useEffect(() => {
    return usePlayerStore.subscribe((s, ps) => {
      if (Math.abs(s.currentTime - ps.currentTime) > 0.5) {
        // Only save if playhead moved more than 0.5s to avoid excessive writes during playback
        scheduleProjectSave()
      }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])
}
