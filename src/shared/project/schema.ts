import type { ProjectSettings, Segment, VideoMetadata } from '../types'

/** Current `.pcs` file format version. */
export const PCS_VERSION = '1.0'

/** On-disk video block (paths only — no runtime proxy flags). */
export interface ProjectDocumentVideo {
  path: string
  proxy: string | null
  metadata: VideoMetadata | null
}

/** Timeline state persisted in a project file. */
export interface ProjectDocumentTimeline {
  zoomLevel: number
  scrollOffset: number
  /** Playhead position in seconds (extension over base schema). */
  playheadPosition: number
}

/**
 * JSON schema for PrecisionCut `.pcs` project files.
 * @see PLAN.md Fase 6.1
 */
export interface ProjectDocument {
  version: string
  created: string
  updated: string
  video: ProjectDocumentVideo
  segments: Segment[]
  timeline: ProjectDocumentTimeline
  settings: ProjectSettings
}

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  defaultExportFormat: 'mp4',
  defaultQualityProfile: 'balanced',
  autoSaveEnabled: true,
  autoSaveIntervalMs: 5 * 60 * 1000,
  proxyEnabled: true,
  proxyResolution: '1280x720',
}
