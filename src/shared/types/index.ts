// ─── Video ────────────────────────────────────────────────────────────────────

export interface VideoStream {
  index: number
  codec_name: string
  codec_type: 'video' | 'audio' | 'subtitle'
  width?: number
  height?: number
  fps?: number
  bit_rate?: number
  sample_rate?: number
  channels?: number
}

export interface VideoMetadata {
  path: string
  duration: number        // seconds
  size: number            // bytes
  format_name: string
  bit_rate: number
  video_codec: string
  audio_codec: string
  width: number
  height: number
  fps: number
  total_frames: number
  streams: VideoStream[]
}

export interface VideoFile {
  path: string
  name: string
  metadata: VideoMetadata | null
  proxyPath: string | null
  proxyReady: boolean
}

// ─── Segments ─────────────────────────────────────────────────────────────────

export interface Segment {
  id: string
  start: number           // seconds with decimals e.g. 674.412
  end: number             // seconds with decimals e.g. 675.306
  name?: string
  color?: string
  locked?: boolean
}

// ─── Project ──────────────────────────────────────────────────────────────────

export interface ProjectTimeline {
  zoomLevel: number
  scrollOffset: number
  playheadPosition: number
}

export interface ProjectSettings {
  defaultExportFormat: 'mp4' | 'mkv' | 'mov'
  defaultQualityProfile: 'maximum' | 'balanced' | 'fast'
  autoSaveEnabled: boolean
  autoSaveIntervalMs: number
  proxyEnabled: boolean
  proxyResolution: '1280x720' | '1920x1080' | '854x480'
}

export interface Project {
  version: string
  created: string         // ISO-8601
  updated: string         // ISO-8601
  video: VideoFile
  segments: Segment[]
  timeline: ProjectTimeline
  settings: ProjectSettings
}

// ─── Export ───────────────────────────────────────────────────────────────────

export type ExportJobStatus = 'pending' | 'running' | 'gpu_fallback_pending' | 'completed' | 'failed' | 'cancelled'

export type QualityProfile = 'maximum' | 'balanced' | 'fast'

export interface ExportConfig {
  outputPath?: string
  output_path?: string
  format: 'mp4' | 'mkv' | 'mov'
  videoCodec?: 'h264' | 'hevc' | 'av1'
  video_codec?: 'h264' | 'hevc' | 'av1'
  qualityProfile?: QualityProfile
  quality_profile?: QualityProfile
  gpuEncoder?: string     // e.g. 'hevc_nvenc', 'libx265'
  gpu_encoder?: string
  segments: Segment[]
  sourceVideoPath?: string
  source_video_path?: string
}

export interface ExportJob {
  id: string
  status: ExportJobStatus
  config: ExportConfig
  progress: number        // 0-100
  speed?: number          // e.g. 2.5x
  fps?: number
  eta?: number            // seconds remaining
  error?: string
  created: string
  started?: string
  finished?: string
  outputPath?: string
}

export interface ExportProgress {
  job_id: string
  status: ExportJobStatus
  progress: number
  speed?: number
  fps?: number
  eta?: number
  current_time?: number
  total_time?: number
  error?: string
}

// ─── System ───────────────────────────────────────────────────────────────────

export interface GpuInfo {
  name: string
  type: 'nvidia' | 'amd' | 'intel' | 'software'
  encoder_hevc?: string
  encoder_h264?: string
  encoder_av1?: string
  vram_total?: number
  vram_used?: number
  utilization?: number
  /** All installed GPU device names (informational — only one is probed/used above). */
  all_names?: string[]
}

export interface SystemStats {
  cpu_percent: number
  ram_used: number        // bytes
  ram_total: number       // bytes
  gpu?: GpuInfo
  fps_playback?: number
}

// ─── IPC Channels ─────────────────────────────────────────────────────────────

export type IpcChannel =
  | 'dialog:openFile'
  | 'dialog:openProject'
  | 'dialog:saveProject'
  | 'dialog:saveFile'
  | 'project:save'
  | 'project:load'
  | 'backend:start'
  | 'backend:stop'
  | 'backend:status'
  | 'app:getVersion'
  | 'app:openFolder'
  | 'recent:get'
  | 'recent:add'
  | 'recent:clear'
  | 'window:setDocument'

export interface IpcResult<T = unknown> {
  success: boolean
  data?: T
  error?: string
}

export interface RecentFile {
  path: string
  name: string
  type: 'video' | 'project'
  openedAt: string        // ISO-8601
}
