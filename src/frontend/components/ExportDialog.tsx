import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, FolderOpen, Download, ChevronDown, ChevronUp,
  Loader2, CheckCircle2, AlertCircle, Cpu,
} from 'lucide-react'
import { useVideoStore } from '../stores/videoStore'
import { useSegmentStore } from '../stores/segmentStore'
import { useJobStore } from '../stores/jobStore'
import { useIPC } from '../hooks/useIPC'
import { api } from '../services/api'
import type { ExportJobStatus, GpuInfo, QualityProfile } from '@shared/types'

type ExportFormat = 'mp4' | 'mkv' | 'mov'
type VideoCodec = 'h264' | 'hevc' | 'av1'

interface Props {
  open: boolean
  onClose: () => void
}

interface ExportProgress {
  status: ExportJobStatus
  progress: number
  speed?: number
  eta?: number
  error?: string
}

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: 'mp4', label: 'MP4' },
  { value: 'mkv', label: 'MKV' },
  { value: 'mov', label: 'MOV' },
]

const CODECS: { value: VideoCodec; label: string }[] = [
  { value: 'h264', label: 'H.264' },
  { value: 'hevc', label: 'HEVC (H.265)' },
  { value: 'av1', label: 'AV1' },
]

const PROFILES: { value: QualityProfile; label: string; hint: string }[] = [
  { value: 'maximum', label: 'Maximum Quality', hint: 'preset p7 · CQ 18' },
  { value: 'balanced', label: 'Balanced', hint: 'preset p5 · CQ 23' },
  { value: 'fast', label: 'High Speed', hint: 'preset p1 · CQ 28' },
]

const LAST_EXPORT_DIR_KEY = 'pcs_last_export_dir'

function getLastExportDir(): string {
  try { return localStorage.getItem(LAST_EXPORT_DIR_KEY) ?? '' } catch { return '' }
}

function saveLastExportDir(filePath: string): void {
  try {
    const sep = filePath.includes('\\') ? '\\' : '/'
    const dir = filePath.split(/[/\\]/).slice(0, -1).join(sep)
    if (dir) localStorage.setItem(LAST_EXPORT_DIR_KEY, dir)
  } catch { /* ignore */ }
}

function defaultOutputName(sourcePath: string, format: ExportFormat): string {
  const sep = sourcePath.includes('\\') ? '\\' : '/'
  const parts = sourcePath.split(/[/\\]/)
  const filename = parts.pop() ?? 'export'
  const base = filename.replace(/\.[^.]+$/, '')
  const dir = getLastExportDir() || parts.join(sep)
  return dir ? `${dir}${sep}${base}_cut.${format}` : `${base}_cut.${format}`
}

function detectFormat(sourcePath: string): ExportFormat {
  const ext = sourcePath.split('.').pop()?.toLowerCase()
  if (ext === 'mkv') return 'mkv'
  if (ext === 'mov') return 'mov'
  return 'mp4'
}

function detectCodec(codecName?: string | null): VideoCodec {
  const c = (codecName ?? '').toLowerCase()
  if (c.includes('hevc') || c.includes('h265') || c === 'hevc') return 'hevc'
  if (c.includes('h264') || c.includes('avc')) return 'h264'
  if (c.includes('av1')) return 'av1'
  return 'hevc'
}

function formatEta(seconds?: number): string {
  if (seconds == null || !Number.isFinite(seconds)) return '--:--'
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export function ExportDialog({ open, onClose }: Props) {
  const ipc = useIPC()
  const file = useVideoStore((s) => s.file)
  const segments = useSegmentStore((s) => s.segments)
  const gpu = useJobStore((s) => s.gpuInfo)
  const addJob = useJobStore((s) => s.addJob)
  const updateJob = useJobStore((s) => s.updateJob)

  const [format, setFormat] = useState<ExportFormat>('mp4')
  const [videoCodec, setVideoCodec] = useState<VideoCodec>('hevc')
  const [qualityProfile, setQualityProfile] = useState<QualityProfile>('balanced')
  const [encoderType, setEncoderType] = useState<'auto' | 'software' | 'nvidia' | 'amd' | 'intel'>('auto')
  const [outputPath, setOutputPath] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [commandPreview, setCommandPreview] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)

  const [exporting, setExporting] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const esRef = useRef<EventSource | null>(null)

  const sourcePath = file?.path ?? ''
  const totalDuration = useMemo(
    () => segments.reduce((sum, s) => sum + (s.end - s.start), 0),
    [segments],
  )

  // Auto-detect format and codec from source file when dialog opens
  useEffect(() => {
    if (!open || !sourcePath) return
    const detectedFormat = detectFormat(sourcePath)
    const detectedCodec = detectCodec(file?.metadata?.video_codec)
    setFormat(detectedFormat)
    setVideoCodec(detectedCodec)
  }, [open, sourcePath]) // eslint-disable-line react-hooks/exhaustive-deps

  // Recompute output path when source or format changes
  useEffect(() => {
    if (!open || !sourcePath) return
    setOutputPath(defaultOutputName(sourcePath, format))
  }, [open, sourcePath, format])

  const exportConfig = useMemo(() => ({
    source_video_path: sourcePath,
    output_path: outputPath,
    format,
    video_codec: videoCodec,
    quality_profile: qualityProfile,
    gpu_encoder: resolveManualEncoder(videoCodec, encoderType, gpu),
    segments: segments.map((s) => ({
      id: s.id,
      start: s.start,
      end: s.end,
      name: s.name,
      color: s.color,
      locked: s.locked,
    })),
  }), [sourcePath, outputPath, format, videoCodec, qualityProfile, gpu, segments])

  useEffect(() => {
    if (!open || !showAdvanced || segments.length === 0 || !outputPath) {
      setCommandPreview('')
      return
    }

    const timer = setTimeout(async () => {
      setPreviewLoading(true)
      try {
        const res = await api.previewExport(exportConfig)
        setCommandPreview(res.command)
      } catch {
        setCommandPreview('Unable to generate command preview.')
      } finally {
        setPreviewLoading(false)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [open, showAdvanced, exportConfig, segments.length, outputPath])

  useEffect(() => {
    if (!open) {
      esRef.current?.close()
      esRef.current = null
      setExporting(false)
      setJobId(null)
      setProgress(null)
    }
  }, [open])

  const handleBrowseOutput = useCallback(async () => {
    const res = await ipc.saveFile(outputPath || 'export.mp4')
    if (res.success && res.data) {
      setOutputPath(res.data)
      saveLastExportDir(res.data)
    }
  }, [ipc, outputPath])

  const handleStart = useCallback(async () => {
    if (!sourcePath || segments.length === 0) return

    let path = outputPath
    if (!path) {
      const res = await ipc.saveFile(defaultOutputName(sourcePath, format))
      if (!res.success || !res.data) return
      path = res.data
      setOutputPath(path)
    }
    saveLastExportDir(path)

    setExporting(true)
    setProgress({ status: 'pending', progress: 0 })

    try {
      const res = await api.startExport({ ...exportConfig, output_path: path })
      setJobId(res.job_id)

      // Create a temporary job object and add it to the store
      const newJob = {
        id: res.job_id,
        status: 'pending' as ExportJobStatus,
        config: { ...exportConfig, output_path: path },
        progress: 0,
        created: new Date().toISOString(),
      }
      addJob(newJob as any)

      const base = typeof window !== 'undefined' && window.electron?.backendUrl
        ? window.electron.backendUrl
        : 'http://127.0.0.1:8765'
      const es = new EventSource(`${base}/export/${res.job_id}/progress`)
      esRef.current = es

      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as any
          setProgress({
            status: data.status,
            progress: data.progress,
            speed: data.speed,
            eta: data.eta,
            error: data.error,
          })
          // Update the job in the store too!
          updateJob(res.job_id, {
            status: data.status,
            progress: data.progress,
            speed: data.speed,
            fps: data.fps,
            eta: data.eta,
            error: data.error,
          })
          if (['completed', 'failed', 'cancelled'].includes(data.status)) {
            es.close()
            esRef.current = null
            setExporting(false)
          }
        } catch { /* ignore */ }
      }

      es.onerror = () => {
        es.close()
        esRef.current = null
      }
    } catch (err) {
      setProgress({
        status: 'failed',
        progress: 0,
        error: err instanceof Error ? err.message : 'Export failed',
      })
      setExporting(false)
    }
  }, [sourcePath, segments.length, outputPath, exportConfig, format, ipc, addJob, updateJob])

  const handleCancel = useCallback(async () => {
    if (jobId) await api.cancelJob(jobId).catch(() => {})
    esRef.current?.close()
    esRef.current = null
    setExporting(false)
    setProgress((p) => p ? { ...p, status: 'cancelled' } : null)
  }, [jobId])

  const handleOpenFolder = useCallback(() => {
    if (!outputPath) return
    const folder = outputPath.replace(/[\\/][^\\/]+$/, '')
    ipc.openFolder(folder)
  }, [outputPath, ipc])

  const canExport = segments.length > 0 && !!sourcePath && !exporting
  const isDone = progress?.status === 'completed'
  const isFailed = progress?.status === 'failed'

  if (!open) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18 }}
          className="bg-[#1a1a22] border border-border rounded-xl shadow-2xl w-full max-w-lg mx-4 flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-2.5">
              <Download className="w-4 h-4 text-brand" />
              <h2 className="text-sm font-semibold text-foreground">Export Video</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={exporting && progress?.status === 'running'}
              className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
            {/* Summary */}
            <div className="bg-[#111115] border border-border rounded-lg px-3 py-2.5 text-xs space-y-1">
              <p className="text-muted-foreground">
                <span className="text-foreground font-medium">{segments.length}</span> segment{segments.length !== 1 ? 's' : ''}
                {' · '}
                <span className="text-foreground font-medium tabular-nums">{totalDuration.toFixed(2)}s</span> total
              </p>
              <p className="text-[10px] text-muted-foreground/70 font-mono truncate" title={sourcePath}>
                Source: {file?.name} (original file)
              </p>
              {gpu && (
                <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Cpu className="w-3 h-3" />
                  Encoder: {gpu.name}
                  {gpu.type !== 'software' && ` · ${videoCodec.toUpperCase()} GPU`}
                </p>
              )}
            </div>

            {/* Output path */}
            <Field label="Output file">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={outputPath}
                  onChange={(e) => setOutputPath(e.target.value)}
                  disabled={exporting}
                  className="flex-1 min-w-0 bg-[#111115] border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-50"
                  placeholder="Choose output path…"
                />
                <button
                  type="button"
                  onClick={handleBrowseOutput}
                  disabled={exporting}
                  className="px-3 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors disabled:opacity-40"
                  title="Browse"
                >
                  <FolderOpen className="w-4 h-4" />
                </button>
              </div>
            </Field>

            {/* Format + Codec row */}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Format">
                <Select
                  value={format}
                  onChange={(v) => setFormat(v as ExportFormat)}
                  disabled={exporting}
                  options={FORMATS}
                />
              </Field>
              <Field label="Video codec">
                <Select
                  value={videoCodec}
                  onChange={(v) => setVideoCodec(v as VideoCodec)}
                  disabled={exporting}
                  options={CODECS}
                />
              </Field>
            </div>

            {/* Encoder */}
            <Field label="Encoder">
              <Select
                value={encoderType}
                onChange={(v) => setEncoderType(v as typeof encoderType)}
                disabled={exporting}
                options={[
                  { value: 'auto', label: gpu && gpu.type !== 'software' ? `Auto · ${gpu.name}` : 'Auto · Software (CPU)' },
                  { value: 'software', label: 'Software (CPU)' },
                  { value: 'nvidia', label: 'NVIDIA NVENC' },
                  { value: 'amd', label: 'AMD AMF' },
                  { value: 'intel', label: 'Intel QSV' },
                ]}
              />
            </Field>

            {/* Quality profile */}
            <Field label="Quality profile">
              <div className="flex flex-col gap-1">
                {PROFILES.map((p) => (
                  <label
                    key={p.value}
                    className={[
                      'flex items-center gap-3 px-3 py-2 rounded-lg border cursor-pointer transition-colors',
                      qualityProfile === p.value
                        ? 'border-brand/50 bg-brand/10'
                        : 'border-border hover:bg-accent/40',
                      exporting ? 'opacity-50 pointer-events-none' : '',
                    ].join(' ')}
                  >
                    <input
                      type="radio"
                      name="quality"
                      value={p.value}
                      checked={qualityProfile === p.value}
                      onChange={() => setQualityProfile(p.value)}
                      className="accent-brand"
                    />
                    <span className="flex-1">
                      <span className="block text-xs font-medium text-foreground">{p.label}</span>
                      <span className="block text-[10px] text-muted-foreground">{p.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </Field>

            {/* Advanced: FFmpeg preview */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                Advanced — FFmpeg command preview
              </button>
              {showAdvanced && (
                <div className="mt-2 relative">
                  {previewLoading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#111115]/80 rounded-lg">
                      <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                    </div>
                  )}
                  <pre className="bg-[#111115] border border-border rounded-lg p-3 text-[10px] font-mono text-muted-foreground overflow-x-auto max-h-32 whitespace-pre-wrap break-all">
                    {commandPreview || 'Loading preview…'}
                  </pre>
                  <p className="text-[10px] text-muted-foreground/60 mt-1">
                    Uses filter_complex trim/atrim + concat — never stream copy.
                  </p>
                </div>
              )}
            </div>

            {/* Progress */}
            {progress && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground capitalize flex items-center gap-1.5">
                    {progress.status === 'running' && <Loader2 className="w-3 h-3 animate-spin" />}
                    {progress.status === 'completed' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                    {progress.status === 'failed' && <AlertCircle className="w-3 h-3 text-destructive" />}
                    {progress.status}
                  </span>
                  <span className="font-mono tabular-nums text-foreground">
                    {Math.round(progress.progress)}%
                    {progress.eta != null && progress.status === 'running' && (
                      <span className="text-muted-foreground ml-2">ETA {formatEta(progress.eta)}</span>
                    )}
                  </span>
                </div>
                <div className="h-1.5 bg-[#111115] rounded-full overflow-hidden">
                  <div
                    className={[
                      'h-full transition-all duration-300 rounded-full',
                      isFailed ? 'bg-destructive' : isDone ? 'bg-emerald-500' : 'bg-brand',
                    ].join(' ')}
                    style={{ width: `${Math.min(100, progress.progress)}%` }}
                  />
                </div>
                {progress.error && (
                  <p className="text-[11px] text-destructive">{progress.error}</p>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-4 border-t border-border flex gap-3">
            {exporting && progress?.status === 'running' ? (
              <button
                type="button"
                onClick={handleCancel}
                className="flex-1 py-2 px-4 rounded-lg text-sm border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                Cancel
              </button>
            ) : isDone ? (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2 px-4 rounded-lg text-sm border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg text-sm bg-brand text-white hover:bg-brand-bright transition-colors"
                >
                  <FolderOpen className="w-4 h-4" />
                  Open folder
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2 px-4 rounded-lg text-sm border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={!canExport}
                  className="flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg text-sm bg-brand text-white hover:bg-brand-bright transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Download className="w-4 h-4" />
                  Start Export
                </button>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}

function Field({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}

function Select({
  value,
  onChange,
  options,
  disabled,
}: Readonly<{
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
}>) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className="w-full bg-[#111115] border border-border rounded-lg px-3 py-2 text-xs text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-50"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )
}

function resolveGpuEncoder(codec: VideoCodec, gpu: GpuInfo | null): string | null {
  if (!gpu || gpu.type === 'software') return null
  if (codec === 'h264') return gpu.encoder_h264 ?? null
  if (codec === 'av1') return gpu.encoder_av1 ?? null
  return gpu.encoder_hevc ?? null
}

const GPU_ENCODER_MAP: Record<string, Record<VideoCodec, string>> = {
  nvidia: { h264: 'h264_nvenc', hevc: 'hevc_nvenc', av1: 'av1_nvenc' },
  amd:    { h264: 'h264_amf',   hevc: 'hevc_amf',   av1: 'av1_amf'   },
  intel:  { h264: 'h264_qsv',   hevc: 'hevc_qsv',   av1: 'av1_qsv'   },
}

function resolveManualEncoder(
  codec: VideoCodec,
  type: 'auto' | 'software' | 'nvidia' | 'amd' | 'intel',
  gpu: GpuInfo | null,
): string | null {
  if (type === 'auto') return resolveGpuEncoder(codec, gpu)
  if (type === 'software') return null
  return GPU_ENCODER_MAP[type]?.[codec] ?? null
}
