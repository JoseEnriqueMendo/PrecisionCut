import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react'
import { useToastStore } from '../stores/toastStore'
import { useT } from '../i18n'

export function ToastContainer() {
  const message = useToastStore((s) => s.message)
  const type = useToastStore((s) => s.type)
  const hideToast = useToastStore((s) => s.hideToast)
  const t = useT()

  const configs = {
    success: {
      icon: CheckCircle2,
      bg: 'bg-emerald-500/10 border-emerald-500/30',
      text: 'text-emerald-400',
      iconColor: 'text-emerald-400',
    },
    info: {
      icon: Info,
      bg: 'bg-brand/10 border-brand/30',
      text: 'text-brand',
      iconColor: 'text-brand',
    },
    error: {
      icon: AlertCircle,
      bg: 'bg-destructive/10 border-destructive/30',
      text: 'text-destructive',
      iconColor: 'text-destructive',
    },
  }

  const cfg = type ? configs[type] : configs.info

  return (
    <div className="fixed bottom-6 right-6 z-[100] pointer-events-none">
      <AnimatePresence>
        {message && (
          <motion.div
            key="toast"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className={[
              'pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl',
              'border shadow-xl backdrop-blur-sm',
              cfg.bg,
            ].join(' ')}
          >
            <cfg.icon className={`w-4 h-4 flex-shrink-0 ${cfg.iconColor}`} />
            <span className={`text-xs font-medium ${cfg.text}`}>{message}</span>
            <button
              type="button"
              onClick={hideToast}
              className="ml-1 text-muted-foreground hover:text-foreground transition-colors"
              aria-label={t('common.dismiss')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
