import { useCallback, useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X, Download, Loader2, CheckCircle2, AlertCircle,
  Trash2, FolderOpen, PlayCircle, PauseCircle, Clock,
} from 'lucide-react'
import { useJobStore } from '../stores/jobStore'
import { useIPC } from '../hooks/useIPC'
import { api } from '../services/api'
import { useT, type TKey } from '../i18n'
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

function JobItem({ job, onCancel, onOpenFolder, onConfirmFallback }: {
  job: ExportJob
  onCancel: (id: string) => void
  onOpenFolder: (path: string) => void
  onConfirmFallback: (id: string, confirmed: boolean) => void
}) {
  const isPending = job.status === 'pending'
  const isRunning = job.status === 'running'
  const isCompleted = job.status === 'completed'
  const isFailed = job.status === 'failed'
  const isCancelled = job.status === 'cancelled'
  const isFallbackPending = job.status === 'gpu_fallback_pending'
  const t = useT()

  const statusIcon = (() => {
    if (isPending) return <Clock className="w-3.5 h-3.5 text-muted-foreground" />
    if (isRunning) return <Loader2 className="w-3.5 h-3.5 text-brand animate-spin" />
    if (isFallbackPending) return <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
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
              {job.config?.output_path?.split(/[\\/]/).pop() ?? t('queue.exportFallback')}
            </p>
            <p className="text-[10px] text-muted-foreground capitalize">
              {t(`status.${job.status}` as TKey)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {(isRunning || isFallbackPending) && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title={t('queue.cancel')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {isCompleted && job.config?.output_path && (
            <button
              type="button"
              onClick={() => onOpenFolder(job.config.output_path!)}
              className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title={t('common.openFolder')}
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {isFallbackPending && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 flex flex-col gap-2.5">
          <p className="text-[11px] text-amber-400 font-medium">{t('queue.gpuFailed')}</p>
          <p className="text-[10px] text-muted-foreground">
            {t('queue.gpuFailedBody')}
          </p>
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => onConfirmFallback(job.id, false)}
              className="px-2.5 py-1 text-[10px] rounded border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              {t('queue.cancelExport')}
            </button>
            <button
              type="button"
              onClick={() => onConfirmFallback(job.id, true)}
              className="px-2.5 py-1 text-[10px] rounded bg-amber-500 text-black hover:bg-amber-400 transition-colors font-medium"
            >
              {t('queue.continueCpu')}
            </button>
          </div>
        </div>
      )}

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
  const t = useT()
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

  const handleConfirmFallback = useCallback(async (jobId: string, confirmed: boolean) => {
    await api.confirmFallback(jobId, confirmed).catch(() => {})
    if (!confirmed) updateJob(jobId, { status: 'cancelled' })
  }, [updateJob])

  // Setup SSE streams for all running/pending/gpu_fallback_pending jobs.
  // No return-cleanup here: returning a cleanup would close ALL SSEs on every
  // `jobs` update (e.g. each SSE message), immediately causing a reconnect
  // storm. Each SSE self-manages via onmessage/onerror. Unmount cleanup is
  // handled by the separate effect below.
  useEffect(() => {
    if (!open) return

    jobs.forEach((job) => {
      if (['pending', 'running', 'gpu_fallback_pending'].includes(job.status) && !esRefs.current.has(job.id)) {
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
            if (['completed', 'failed', 'cancelled'].includes(data.status as string)) {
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

    // Remove SSEs for jobs that are no longer active
    esRefs.current.forEach((es, id) => {
      const job = jobs.find((j) => j.id === id)
      if (!job || !['pending', 'running', 'gpu_fallback_pending'].includes(job.status)) {
        es.close()
        esRefs.current.delete(id)
      }
    })
  }, [open, jobs, updateJob])

  // Close all SSEs on unmount (panel closed / component removed)
  useEffect(() => {
    return () => {
      esRefs.current.forEach((es) => es.close())
      esRefs.current.clear()
    }
  }, [])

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
              <h2 className="text-sm font-semibold text-foreground">{t('queue.title')}</h2>
            </div>
            <div className="flex items-center gap-1">
              {jobs.some((j) => ['completed', 'failed', 'cancelled'].includes(j.status)) && (
                <button
                  type="button"
                  onClick={handleClearCompleted}
                  className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                  title={t('queue.clearCompleted')}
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
                <p className="text-xs text-muted-foreground">{t('queue.empty')}</p>
                <p className="text-[10px] text-muted-foreground/60">{t('queue.emptyHint')}</p>
              </div>
            ) : (
              jobs.map((job) => (
                <JobItem
                  key={job.id}
                  job={job}
                  onCancel={handleCancel}
                  onOpenFolder={handleOpenFolder}
                  onConfirmFallback={handleConfirmFallback}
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
              {t('common.close')}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
