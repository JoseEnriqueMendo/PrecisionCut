import { useEffect, useState, useCallback } from 'react'
import { Film, FolderOpen } from 'lucide-react'
import { useIPC } from '../hooks/useIPC'
import type { RecentFile } from '@shared/types'

interface Props {
  readonly onOpen: (path: string) => void
  readonly onOpenProject?: (path: string) => void
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export function RecentFiles({ onOpen, onOpenProject }: Props) {
  const ipc = useIPC()
  const [recents, setRecents] = useState<RecentFile[]>([])

  const load = useCallback(async () => {
    if (!ipc.available) return
    try {
      const files = await ipc.getRecent()
      setRecents(files.slice(0, 6))
    } catch {
      // no-op
    }
  }, [ipc])

  useEffect(() => { load() }, [load])

  if (recents.length === 0) return null

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          Recent
        </p>
        <button
          onClick={() => {
            ipc.clearRecent()
            setRecents([])
          }}
          className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          Clear
        </button>
      </div>

      <ul className="flex flex-col gap-0.5">
        {recents.map((f) => (
          <li key={f.path}>
            <button
              onClick={() => f.type === 'project' ? onOpenProject?.(f.path) : onOpen(f.path)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-accent transition-colors text-left group"
              title={f.path}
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
                <span className="block text-[10px] text-muted-foreground">
                  {timeAgo(f.openedAt)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
