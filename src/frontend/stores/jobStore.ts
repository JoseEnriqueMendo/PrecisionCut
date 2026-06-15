import { create } from 'zustand'
import type { ExportJob, GpuInfo } from '@shared/types'

interface JobState {
  jobs: ExportJob[]
  gpuInfo: GpuInfo | null
  isLoadingGpuInfo: boolean
  isLoadingJobs: boolean
  activeStreamJobId: string | null

  setGpuInfo: (info: GpuInfo | null) => void
  setLoadingGpuInfo: (loading: boolean) => void
  setJobs: (jobs: ExportJob[]) => void
  addJob: (job: ExportJob) => void
  updateJob: (jobId: string, updates: Partial<ExportJob>) => void
  removeJob: (jobId: string) => void
  clearCompletedJobs: () => void
  setActiveStreamJobId: (jobId: string | null) => void
}

export const useJobStore = create<JobState>((set, get) => ({
  jobs: [],
  gpuInfo: null,
  isLoadingGpuInfo: false,
  isLoadingJobs: false,
  activeStreamJobId: null,

  setGpuInfo: (info) => set({ gpuInfo: info, isLoadingGpuInfo: false }),
  setLoadingGpuInfo: (loading) => set({ isLoadingGpuInfo: loading }),
  setJobs: (jobs) => set({ jobs }),
  addJob: (job) => set((s) => ({ jobs: [job, ...s.jobs] })),
  updateJob: (jobId, updates) =>
    set((s) => ({
      jobs: s.jobs.map((j) => (j.id === jobId ? { ...j, ...updates } : j)),
    })),
  removeJob: (jobId) =>
    set((s) => ({ jobs: s.jobs.filter((j) => j.id !== jobId) })),
  clearCompletedJobs: () =>
    set((s) => ({
      jobs: s.jobs.filter(
        (j) => !['completed', 'failed', 'cancelled'].includes(j.status)
      ),
    })),
  setActiveStreamJobId: (jobId) => set({ activeStreamJobId: jobId }),
}))
