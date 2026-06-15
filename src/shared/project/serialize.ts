import type { Project, VideoFile } from '../types'
import {
  PCS_VERSION,
  DEFAULT_PROJECT_SETTINGS,
  type ProjectDocument,
  type ProjectDocumentVideo,
} from './schema'

export class ProjectParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectParseError'
  }
}

function basename(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new ProjectParseError(`Invalid or missing "${key}"`)
  }
  return value
}

function requireNumber(obj: Record<string, unknown>, key: string): number {
  const value = obj[key]
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new ProjectParseError(`Invalid or missing "${key}"`)
  }
  return value
}

function parseVideoBlock(raw: unknown): ProjectDocumentVideo {
  if (!isRecord(raw)) throw new ProjectParseError('Invalid "video" block')
  const path = requireString(raw, 'path')
  const proxy = raw.proxy == null ? null : String(raw.proxy)
  const metadata = isRecord(raw.metadata) ? (raw.metadata as unknown as ProjectDocumentVideo['metadata']) : null
  return { path, proxy, metadata }
}

function parseSegments(raw: unknown): Project['segments'] {
  if (!Array.isArray(raw)) throw new ProjectParseError('Invalid "segments" array')
  return raw.map((item, index) => {
    if (!isRecord(item)) throw new ProjectParseError(`Invalid segment at index ${index}`)
    const id = requireString(item, 'id')
    const start = requireNumber(item, 'start')
    const end = requireNumber(item, 'end')
    if (end <= start) throw new ProjectParseError(`Segment "${id}" has invalid range`)
    return {
      id,
      start,
      end,
      name: typeof item.name === 'string' ? item.name : undefined,
      color: typeof item.color === 'string' ? item.color : undefined,
      locked: typeof item.locked === 'boolean' ? item.locked : undefined,
    }
  })
}

function parseTimeline(raw: unknown): ProjectDocument['timeline'] {
  if (!isRecord(raw)) {
    return { zoomLevel: 1, scrollOffset: 0, playheadPosition: 0 }
  }
  return {
    zoomLevel: typeof raw.zoomLevel === 'number' ? raw.zoomLevel : 1,
    scrollOffset: typeof raw.scrollOffset === 'number' ? raw.scrollOffset : 0,
    playheadPosition: typeof raw.playheadPosition === 'number' ? raw.playheadPosition : 0,
  }
}

function parseSettings(raw: unknown): Project['settings'] {
  if (!isRecord(raw)) return { ...DEFAULT_PROJECT_SETTINGS }
  return {
    ...DEFAULT_PROJECT_SETTINGS,
    ...(raw as Partial<Project['settings']>),
  }
}

/** Validate and parse raw JSON (already decoded) into a typed ProjectDocument. */
export function parseProjectDocument(data: unknown): ProjectDocument {
  if (!isRecord(data)) throw new ProjectParseError('Project file must be a JSON object')

  const version = requireString(data, 'version')
  if (version !== PCS_VERSION) {
    throw new ProjectParseError(`Unsupported project version "${version}" (expected ${PCS_VERSION})`)
  }

  return {
    version,
    created: requireString(data, 'created'),
    updated: requireString(data, 'updated'),
    video: parseVideoBlock(data.video),
    segments: parseSegments(data.segments),
    timeline: parseTimeline(data.timeline),
    settings: parseSettings(data.settings),
  }
}

export function parseProjectJson(json: string): ProjectDocument {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new ProjectParseError('Project file is not valid JSON')
  }
  return parseProjectDocument(parsed)
}

function videoFileToDocumentVideo(video: VideoFile): ProjectDocumentVideo {
  return {
    path: video.path,
    proxy: video.proxyPath,
    metadata: video.metadata,
  }
}

function documentVideoToVideoFile(block: ProjectDocumentVideo): VideoFile {
  return {
    path: block.path,
    name: basename(block.path),
    metadata: block.metadata,
    proxyPath: block.proxy,
    proxyReady: block.proxy != null,
  }
}

/** Convert runtime Project state to the on-disk document format. */
export function projectToDocument(project: Project): ProjectDocument {
  return {
    version: project.version,
    created: project.created,
    updated: project.updated,
    video: videoFileToDocumentVideo(project.video),
    segments: project.segments,
    timeline: { ...project.timeline },
    settings: { ...project.settings },
  }
}

/** Convert a parsed document into runtime Project state. */
export function documentToProject(doc: ProjectDocument): Project {
  return {
    version: doc.version,
    created: doc.created,
    updated: doc.updated,
    video: documentVideoToVideoFile(doc.video),
    segments: doc.segments,
    timeline: { ...doc.timeline },
    settings: { ...doc.settings },
  }
}

/** Serialize a Project to pretty-printed JSON for `.pcs` files. */
export function serializeProject(project: Project): string {
  return JSON.stringify(projectToDocument(project), null, 2)
}

/** Parse JSON text and return a runtime Project (validates schema). */
export function deserializeProject(json: string): Project {
  return documentToProject(parseProjectJson(json))
}

/** Parse already-decoded JSON from IPC and return a runtime Project. */
export function deserializeProjectData(data: unknown): Project {
  return documentToProject(parseProjectDocument(data))
}
