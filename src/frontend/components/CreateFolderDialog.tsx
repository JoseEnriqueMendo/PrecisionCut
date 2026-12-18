/**
 * CreateFolderDialog — plan_v2 §1
 *
 * Shown when the project storage folder path is set in settings but the
 * directory no longer exists on disk (e.g. removed drive, renamed path).
 * Offers the user the choice to create it automatically or dismiss the
 * stored path so the default location is used instead.
 */
import { AnimatePresence, motion } from 'framer-motion'
import { FolderPlus, X } from 'lucide-react'
import { useT } from '../i18n'

interface Props {
  /** The folder path that does not exist. */
  folderPath: string
  /** Called when the user confirms folder creation. */
  onConfirm: () => void
  /** Called when the user dismisses / cancels. */
  onCancel: () => void
}

export function CreateFolderDialog({ folderPath, onConfirm, onCancel }: Readonly<Props>) {
  const t = useT()
  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
        <motion.div
          key="create-folder-dialog"
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="bg-[#1a1a22] border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-brand" />
              <h2 className="text-sm font-semibold text-foreground">{t('createFolder.title')}</h2>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label={t('common.dismiss')}
              className="w-7 h-7 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="px-5 py-4 space-y-3">
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('createFolder.body')}
            </p>
            <div className="bg-[#111115] border border-border rounded-lg px-3 py-2.5">
              <p className="text-[10px] text-muted-foreground mb-0.5">{t('createFolder.path')}</p>
              <p className="text-[11px] font-mono text-foreground break-all leading-relaxed">
                {folderPath}
              </p>
            </div>
            <p className="text-[10px] text-muted-foreground">
              {t('createFolder.cancelHint')}
            </p>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-1.5 rounded-lg text-xs border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="px-4 py-1.5 rounded-lg text-xs bg-brand text-white hover:bg-brand-bright transition-colors"
            >
              {t('createFolder.create')}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
