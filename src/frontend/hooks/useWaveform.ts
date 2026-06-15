import { useEffect } from 'react'
import { useVideoStore } from '../stores/videoStore'
import { useTimelineStore } from '../stores/timelineStore'
import { api } from '../services/api'

export function useWaveform() {
  const filePath    = useVideoStore((s) => s.file?.path)
  const hasMetadata = useVideoStore((s) => !!s.file?.metadata)

  const setWaveformPath    = useTimelineStore((s) => s.setWaveformPath)
  const setLoadingWaveform = useTimelineStore((s) => s.setLoadingWaveform)
  const resetTimeline      = useTimelineStore((s) => s.reset)

  useEffect(() => {
    if (!filePath || !hasMetadata) return

    resetTimeline()
    setLoadingWaveform(true)

    const controller = new AbortController()

    api.getWaveform(filePath, controller.signal)
      .then((r) => {
        setWaveformPath(r.waveform_path)
        setLoadingWaveform(false)
      })
      .catch((e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') {
          setLoadingWaveform(false)
        }
      })

    return () => controller.abort()
  }, [filePath, hasMetadata]) // eslint-disable-line react-hooks/exhaustive-deps
}
