import { useEffect, useRef } from 'react'
import { useVideoStore } from '../stores/videoStore'

const getBase = () =>
  typeof window !== 'undefined' && window.electron?.backendUrl
    ? window.electron.backendUrl
    : 'http://127.0.0.1:8765'

/**
 * Subscribes to the SSE stream for proxy generation progress.
 * Updates the videoStore automatically when progress changes.
 */
export function useProxyProgress() {
  const taskId = useVideoStore((s) => s.proxyTaskId)
  const setProgress = useVideoStore((s) => s.setProxyProgress)
  const setReady = useVideoStore((s) => s.setProxyReady)
  const setError = useVideoStore((s) => s.setProxyError)

  const esRef = useRef<EventSource | null>(null)

  useEffect(() => {
    if (!taskId) return

    const url = `${getBase()}/video/proxy/${taskId}/progress`
    const es = new EventSource(url)
    esRef.current = es

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data) as {
          status: string
          progress: number
          proxy_path: string | null
          error: string | null
        }

        if (data.status === 'running') {
          setProgress(data.progress)
        } else if (data.status === 'completed' && data.proxy_path) {
          setReady(data.proxy_path)
          es.close()
        } else if (data.status === 'failed') {
          setError(data.error ?? 'Proxy generation failed')
          es.close()
        }
      } catch {
        // ignore parse errors
      }
    }

    es.onerror = () => {
      es.close()
    }

    return () => {
      es.close()
      esRef.current = null
    }
  }, [taskId, setProgress, setReady, setError])
}
