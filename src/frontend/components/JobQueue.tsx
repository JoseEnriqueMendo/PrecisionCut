import { useCallback, useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, Download, Loader2, CheckCircle2, AlertCircle,
  Trash2, FolderOpen, PlayCircle, PauseCircle, Clock,
} from 'lucide-react'
import { useJobStore } from '../stores/jobStore'
import { useIPC } from '../hooks/useIPC'
import { api } from '../services/api'
import type { ExportJob } from '@shared/types'

interface Props {
  open: boolean
  onClose: () => void
}

function formatEta(seconds?: number): string {
  if (seconds == null || !Number.isFinite(seconds)) return '--:--'
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function JobItem({ job, onCancel, onOpenFolder }: { job: ExportJob; onCancel: (id: string) => void; onOpenFolder: (path: string) => void }) {
  const isPending = job.status === 'pending'
  const isRunning = job.status === 'running'
  const isCompleted = job.status === 'completed'
  const isFailed = job.status === 'failed'
  const isCancelled = job.status === 'cancelled'

  const statusIcon = (() => {
    if (isPending) return <Clock className="w-3.5 h-3.5 text-muted-foreground" />
    if (isRunning) return <Loader2 className="w-3.5 h-3.5 text-brand animate-spin" />
    if (isCompleted) return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
    if (isFailed) return <AlertCircle className="w-3.5 h-3.5 text-destructive" />
    if (isCancelled) return <PauseCircle className="w-3.5 h-3.5 text-muted-foreground" />
    return null
  })()

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-[#111115] border border-border rounded-lg p-3 flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {statusIcon}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-foreground truncate" title={job.config?.output_path}>
              {job.config?.output_path?.split(/[\\/]/).pop() ?? 'Export'}
            </p>
            <p className="text-[10px] text-muted-foreground capitalize">
              {job.status}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {isRunning && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {isCompleted && job.config?.output_path && (
            <button
              type="button"
              onClick={() => onOpenFolder(job.config.output_path!)}
              className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title="Open folder"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {(isRunning || isCompleted || isFailed || isCancelled) && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span className="font-mono tabular-nums">
              {Math.round(job.progress)}%
              {job.speed != null && isRunning && <span className="ml-2">{job.speed.toFixed(1)}x</span>}
              {job.eta != null && isRunning && <span className="ml-2">ETA {formatEta(job.eta)}</span>}
            </span>
          </div>
          <div className="h-1 bg-[#0a0a0e] rounded-full overflow-hidden">
            <div
              className={[
                'h-full transition-all duration-300 rounded-full',
                isFailed ? 'bg-destructive' : isCompleted ? 'bg-emerald-500' : 'bg-brand',
              ].join(' ')}
              style={{ width: `${Math.min(100, job.progress)}%` }}
            />
          </div>
          {job.error && (
            <p className="text-[10px] text-destructive">{job.error}</p>
          )}
        </div>
      )}
    </motion.div>
  )
}

export function JobQueue({ open, onClose }: Props) {
  const ipc = useIPC()
  const jobs = useJobStore((s) => s.jobs)
  const setJobs = useJobStore((s) => s.setJobs)
  const updateJob = useJobStore((s) => s.updateJob)
  const clearCompletedJobs = useJobStore((s) => s.clearCompletedJobs)
  const activeStreamJobId = useJobStore((s) => s.activeStreamJobId)
  const setActiveStreamJobId = useJobStore((s) => s.setActiveStreamJobId)

  const [loadingInitial, setLoadingInitial] = useState(true)
  const esRefs = useRef<Map<string, EventSource>>(new Map())

  // Load initial jobs on open
  useEffect(() => {
    if (!open) return
    setLoadingInitial(true)
    api.listJobs().then((r) => setJobs(r.jobs)).finally(() => setLoadingInitial(false))
  }, [open, setJobs])

  // Setup SSE streams for all running/pending jobs
  useEffect(() => {
    if (!open) return
    jobs.forEach((job) => {
      if (['pending', 'running'].includes(job.status) && !esRefs.current.has(job.id)) {
        const base = typeof window !== 'undefined' && window.electron?.backendUrl
          ? window.electron.backendUrl
          : 'http://127.0.0.1:8765'
        const es = new EventSource(`${base}/export/${job.id}/progress`)
        esRefs.current.set(job.id, es)

        es.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data)
            updateJob(job.id, {
              status: data.status,
              progress: data.progress,
              speed: data.speed,
              fps: data.fps,
              eta: data.eta,
              error: data.error,
            })
            if (['completed', 'failed', 'cancelled'].includes(data.status)) {
              es.close()
              esRefs.current.delete(job.id)
            }
          } catch { /* ignore */ }
        }

        es.onerror = () => {
          es.close()
          esRefs.current.delete(job.id)
        }
      }
    })

    // Clean up SSE streams for jobs that are done
    esRefs.current.forEach((es, id) => {
      const job = jobs.find((j) => j.id === id)
      if (!job || !['pending', 'running'].includes(job.status)) {
        es.close()
        esRefs.current.delete(id)
      }
    })

    return () => {
      esRefs.current.forEach((es) => es.close())
      esRefs.current.clear()
    }
  }, [open, jobs, updateJob])

  const handleCancel = useCallback(async (jobId: string) => {
    await api.cancelJob(jobId).catch(() => {})
    updateJob(jobId, { status: 'cancelled' })
  }, [updateJob])

  const handleOpenFolder = useCallback((outputPath: string) => {
    const folder = outputPath.replace(/[\\/][^\\/]+$/, '')
    ipc.openFolder(folder)
  }, [ipc])

  const handleClearCompleted = useCallback(async () => {
    await api.clearCompleted().catch(() => {})
    clearCompletedJobs()
  }, [clearCompletedJobs])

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
              <h2 className="text-sm font-semibold text-foreground">Export Queue</h2>
            </div>
            <div className="flex items-center gap-1">
              {jobs.some((j) => ['completed', 'failed', 'cancelled'].includes(j.status)) && (
                <button
                  type="button"
                  onClick={handleClearCompleted}
                  className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                  title="Clear completed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3">
            {loadingInitial ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
              </div>
            ) : jobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center gap-2">
                <PlayCircle className="w-10 h-10 text-muted-foreground/30" />
                <p className="text-xs text-muted-foreground">No exports queued</p>
                <p className="text-[10px] text-muted-foreground/60">Start an export from the main window</p>
              </div>
            ) : (
              jobs.map((job) => (
                <JobItem
                  key={job.id}
                  job={job}
                  onCancel={handleCancel}
                  onOpenFolder={handleOpenFolder}
                />
              ))
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-4 border-t border-border flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              Close
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
