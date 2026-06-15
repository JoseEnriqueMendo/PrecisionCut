import { create } from 'zustand'

export type ToastType = 'success' | 'info' | 'error'

interface ToastState {
  message: string | null
  type: ToastType | null
  /** Show a toast. Auto-dismisses after `durationMs` (default 4000ms). */
  showToast: (message: string, type?: ToastType, durationMs?: number) => void
  hideToast: () => void
}

let _timer: ReturnType<typeof setTimeout> | null = null

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  type: null,

  showToast: (message, type = 'info', durationMs = 4000) => {
    if (_timer) clearTimeout(_timer)
    set({ message, type })
    _timer = setTimeout(() => set({ message: null, type: null }), durationMs)
  },

  hideToast: () => {
    if (_timer) { clearTimeout(_timer); _timer = null }
    set({ message: null, type: null })
  },
}))
