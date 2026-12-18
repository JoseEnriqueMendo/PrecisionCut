import { FolderOpen, AlertTriangle } from 'lucide-react'
import type { Project } from '@shared/types'
import { useT } from '../i18n'

interface Props {
  project: Project
  onConfirm: (newVideoPath: string) => void
  onCancel: () => void
}

export function RelocateVideoDialog({ project, onConfirm, onCancel }: Props) {
  const t = useT()
  async function handleBrowse() {
    if (typeof window === 'undefined' || !window.electron) return
    const res = await window.electron.openVideoFile()
    if (res.success && res.data) onConfirm(res.data)
  }

  const missingPath = project.video.path
  const fileName = missingPath.split(/[\\/]/).pop() ?? missingPath

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#1a1a22] border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6 flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t('relocate.title')}</h2>
            <p className="text-xs text-muted-foreground mt-1">
              {t('relocate.body')}
            </p>
          </div>
        </div>

        <div className="bg-[#111115] border border-border rounded-lg px-3 py-2">
          <p className="text-[11px] text-muted-foreground font-mono truncate" title={missingPath}>
            {fileName}
          </p>
          <p className="text-[10px] text-muted-foreground/50 font-mono truncate mt-0.5" title={missingPath}>
            {missingPath}
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2 px-4 rounded-lg text-sm border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={handleBrowse}
            className="flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg text-sm bg-brand text-white hover:bg-brand-bright transition-colors"
          >
            <FolderOpen className="w-4 h-4" />
            {t('relocate.browse')}
          </button>
        </div>
      </div>
    </div>
  )
}
