import { useEffect } from 'react'
import { useVideoStore } from '../stores/videoStore'
import { useProjectStore } from '../stores/projectStore'

const APP_NAME = 'PrecisionCut Studio'

export function useWindowTitle() {
  const file = useVideoStore((s) => s.file)
  const projectPath = useProjectStore((s) => s.projectPath)
  const isDirty = useProjectStore((s) => s.isDirty)

  useEffect(() => {
    const electron = typeof window !== 'undefined' ? window.electron : undefined
    if (!electron?.setWindowDocument) return

    const projectName = projectPath ? projectPath.split(/[\\/]/).pop() : null
    const label = projectName ?? file?.name ?? APP_NAME
    const prefix = isDirty && (projectName || file) ? '• ' : ''
    const title = label === APP_NAME ? APP_NAME : `${prefix}${label} — ${APP_NAME}`

    electron.setWindowDocument(title, isDirty)
  }, [file?.name, projectPath, isDirty])
}
