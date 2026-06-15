import { useEffect } from 'react'
import { useProjectStore } from '../stores/projectStore'
import { useVideoStore } from '../stores/videoStore'
import { useSegmentStore } from '../stores/segmentStore'
import { usePlayerStore } from '../stores/playerStore'
import { useTimelineStore } from '../stores/timelineStore'
import { api } from '../services/api'
import {
  PCS_VERSION,
  DEFAULT_PROJECT_SETTINGS,
  serializeProject,
  deserializeProjectData,
  ProjectParseError,
} from '@shared/project'
import type { Project, VideoMetadata } from '@shared/types'

const AUTO_SAVE_MS = DEFAULT_PROJECT_SETTINGS.autoSaveIntervalMs

function getElectron() {
  if (typeof window === 'undefined') return null
  return window.electron ?? null
}

export function useProject() {
  const {
    projectPath, isDirty,
    setProjectPath, setProjectCreatedAt,
    markDirty, markClean,
    setPendingProject, setPendingProjectPath,
    setPendingSeekTime, setIsApplyingProject,
  } = useProjectStore()

  // Dirty tracking: segment mutations outside applyProject
  useEffect(() => {
    return useSegmentStore.subscribe((s, ps) => {
      if (s.segments !== ps.segments && !useProjectStore.getState().isApplyingProject) {
        markDirty()
      }
    })
  }, [markDirty])

  // Dirty tracking: timeline zoom/scroll changes
  useEffect(() => {
    return useTimelineStore.subscribe((s, ps) => {
      if (
        !useProjectStore.getState().isApplyingProject &&
        (s.zoomLevel !== ps.zoomLevel || s.scrollOffset !== ps.scrollOffset)
      ) {
        markDirty()
      }
    })
  }, [markDirty])

  // Seek restore once the player reports duration > 0
  const duration = usePlayerStore((s) => s.duration)
  const pendingSeekTime = useProjectStore((s) => s.pendingSeekTime)
  useEffect(() => {
    if (pendingSeekTime != null && duration > 0) {
      usePlayerStore.getState().seekTo(pendingSeekTime)
      setPendingSeekTime(null)
    }
  }, [duration, pendingSeekTime, setPendingSeekTime])

  // Auto-save every 5 minutes when there is a dirty saved project
  useEffect(() => {
    const timer = setInterval(() => {
      const state = useProjectStore.getState()
      if (state.projectPath && state.isDirty) doSave(false)
    }, AUTO_SAVE_MS)
    return () => clearInterval(timer)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard: Ctrl+S, Ctrl+Shift+S, Ctrl+O
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const ctrl = e.ctrlKey || e.metaKey
      if (!ctrl) return
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault()
        doSave(e.shiftKey)
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault()
        loadProject()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function buildProject(): Project {
    const video = useVideoStore.getState().file
    if (!video) throw new Error('No video loaded')
    const { segments } = useSegmentStore.getState()
    const { zoomLevel, scrollOffset } = useTimelineStore.getState()
    const { currentTime } = usePlayerStore.getState()
    const { projectCreatedAt } = useProjectStore.getState()
    return {
      version: PCS_VERSION,
      created: projectCreatedAt ?? new Date().toISOString(),
      updated: new Date().toISOString(),
      video,
      segments,
      timeline: { zoomLevel, scrollOffset, playheadPosition: currentTime },
      settings: { ...DEFAULT_PROJECT_SETTINGS },
    }
  }

  async function applyProject(project: Project, overrideVideoPath?: string) {
    const electron = getElectron()
    const videoPath = overrideVideoPath ?? project.video.path

    setIsApplyingProject(true)

    try {
      useVideoStore.getState().openFile(videoPath)

      electron?.addRecent({
        path: videoPath,
        name: videoPath.split(/[\\/]/).pop() ?? videoPath,
        type: 'video',
        openedAt: new Date().toISOString(),
      })

      try {
        const probe = await api.probeVideo(videoPath)
        if (probe.success) useVideoStore.getState().setMetadata(probe.metadata as VideoMetadata)
      } catch { /* non-fatal */ }


      useSegmentStore.setState({
        segments: project.segments,
        selectedId: null,
        inPoint: null,
        _past: [],
        _future: [],
      })

      setTimeout(() => {
        useTimelineStore.getState().setZoom(project.timeline.zoomLevel)
        useTimelineStore.getState().setScroll(project.timeline.scrollOffset)
      }, 0)

      setPendingSeekTime(project.timeline.playheadPosition)
    } finally {
      setTimeout(() => setIsApplyingProject(false), 0)
    }
  }

  async function doSave(forceSaveAs = false) {
    const electron = getElectron()
    if (!electron) return

    let savePath = useProjectStore.getState().projectPath

    if (!savePath || forceSaveAs) {
      const res = await electron.saveProject()
      if (!res.success || !res.data) return
      savePath = res.data
    }

    try {
      const project = buildProject()
      const json = serializeProject(project)
      const res = await electron.writeProject(savePath, json)
      if (!res.success) return

      useProjectStore.getState().setProjectPath(savePath)
      useProjectStore.getState().setProjectCreatedAt(project.created)
      useProjectStore.getState().markClean()

      const name = savePath.split(/[\\/]/).pop() ?? savePath
      electron.addRecent({ path: savePath, name, type: 'project', openedAt: new Date().toISOString() })
    } catch (err) {
      console.error('Save failed:', err)
    }
  }

  async function loadProjectFromPath(pcsPath: string) {
    const electron = getElectron()
    if (!electron) return

    const res = await electron.readProject(pcsPath)
    if (!res.success || !res.data) return

    let project: Project
    try {
      project = deserializeProjectData(res.data)
    } catch (err) {
      const message = err instanceof ProjectParseError ? err.message : 'Invalid project file'
      console.error('Load failed:', message)
      return
    }

    useProjectStore.getState().setProjectPath(pcsPath)
    useProjectStore.getState().setProjectCreatedAt(project.created)

    const videoExists = await electron.fileExists(project.video.path)
    if (!videoExists) {
      useProjectStore.getState().setPendingProject(project)
      useProjectStore.getState().setPendingProjectPath(pcsPath)
      return
    }

    await applyProject(project)
    useProjectStore.getState().markClean()

    const name = pcsPath.split(/[\\/]/).pop() ?? pcsPath
    electron.addRecent({ path: pcsPath, name, type: 'project', openedAt: new Date().toISOString() })
  }

  async function loadProject() {
    const electron = getElectron()
    if (!electron) return
    const res = await electron.openProject()
    if (!res.success || !res.data) return
    await loadProjectFromPath(res.data)
  }

  return {
    saveProject: () => doSave(false),
    saveProjectAs: () => doSave(true),
    loadProject,
    loadProjectFromPath,
    applyProject,
    projectPath,
    isDirty,
  }
}
