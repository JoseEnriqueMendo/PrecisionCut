import { useEffect, useState, useCallback } from 'react'
import { Film, FolderOpen } from 'lucide-react'
import { useIPC } from '../hooks/useIPC'
import { useToastStore } from '../stores/toastStore'
import { useT, type TKey } from '../i18n'
import type { RecentFile } from '@shared/types'

interface Props {
  readonly onOpen: (path: string) => void
  readonly onOpenProject?: (path: string) => void
}

function timeAgo(iso: string, t: (k: TKey, v?: Record<string, number>) => string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return t('recent.justNow')
  if (m < 60) return t('recent.minutesAgo', { n: m })
  const h = Math.floor(m / 60)
  if (h < 24) return t('recent.hoursAgo', { n: h })
  return t('recent.daysAgo', { n: Math.floor(h / 24) })
}

export function RecentFiles({ onOpen, onOpenProject }: Props) {
  const ipc = useIPC()
  const [recents, setRecents] = useState<RecentFile[]>([])
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const showToast = useToastStore((s) => s.showToast)
  const t = useT()

  const load = useCallback(async () => {
    if (!ipc.available) return
    try {
      const files = (await ipc.getRecent()).slice(0, 6)
      setRecents(files)
      const exists = await Promise.all(files.map((f) => ipc.fileExists(f.path)))
      setMissing(new Set(files.filter((_, i) => !exists[i]).map((f) => f.path)))
    } catch {
      // no-op
    }
  }, [ipc])

  useEffect(() => { load() }, [load])

  // Re-check on click: the file may have been moved/deleted after the list loaded.
  const handleOpen = useCallback(async (f: RecentFile) => {
    if (!(await ipc.fileExists(f.path))) {
      setMissing((m) => new Set(m).add(f.path))
      showToast(t('recent.notFoundPath', { path: f.path }), 'error', 6000)
      return
    }
    if (f.type === 'project') onOpenProject?.(f.path)
    else onOpen(f.path)
  }, [ipc, onOpen, onOpenProject, showToast, t])

  if (recents.length === 0) return null

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          {t('recent.title')}
        </p>
        <button
          onClick={() => {
            ipc.clearRecent()
            setRecents([])
          }}
          className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {t('recent.clear')}
        </button>
      </div>

      <ul className="flex flex-col gap-0.5">
        {recents.map((f) => {
          const isMissing = missing.has(f.path)
          return (
          <li key={f.path}>
            <button
              onClick={() => handleOpen(f)}
              disabled={isMissing}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-accent transition-colors text-left group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
              title={isMissing ? t('recent.notFoundPath', { path: f.path }) : f.path}
            >
              {f.type === 'video' ? (
                <Film className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0 group-hover:text-brand" />
              ) : (
                <FolderOpen className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0 group-hover:text-brand" />
              )}
              <span className="flex-1 min-w-0">
                <span className="block text-[12px] text-foreground font-medium truncate">
                  {f.name}
                </span>
                {isMissing ? (
                  <span className="block text-[10px] text-destructive">{t('recent.notFound')}</span>
                ) : (
                  <span className="block text-[10px] text-muted-foreground">
                    {timeAgo(f.openedAt, t)}
                  </span>
                )}
              </span>
            </button>
          </li>
          )
        })}
      </ul>
    </div>
  )
}
