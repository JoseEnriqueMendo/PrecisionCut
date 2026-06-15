import { useEffect } from 'react'
import { useJobStore } from '../stores/jobStore'
import { api } from '../services/api'

export function useInitializeApp() {
  const setGpuInfo = useJobStore((s) => s.setGpuInfo)
  const setLoadingGpuInfo = useJobStore((s) => s.setLoadingGpuInfo)

  useEffect(() => {
    setLoadingGpuInfo(true)
    api.getGpu()
      .then((r) => setGpuInfo(r.gpu))
      .catch(() => setGpuInfo(null))
      .finally(() => setLoadingGpuInfo(false))
  }, [setGpuInfo, setLoadingGpuInfo])
}
