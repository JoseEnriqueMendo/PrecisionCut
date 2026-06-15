import { useQuery } from '@tanstack/react-query'
import { api } from '../services/api'

export interface SystemStats {
  cpu: number
  ramUsed: number
  ramTotal: number
  ramPercent: number
}

function formatBytes(b: number): string {
  if (b >= 1_073_741_824) return `${(b / 1_073_741_824).toFixed(1)}G`
  if (b >= 1_048_576) return `${(b / 1_048_576).toFixed(0)}M`
  return `${b}B`
}

export function useSystemStats() {
  const { data } = useQuery({
    queryKey: ['system', 'stats'],
    queryFn: ({ signal }) => api.getStats(signal),
    refetchInterval: 2000,
    staleTime: 1800,
  })

  if (!data) return { cpu: null, ram: null }

  return {
    cpu: `${Math.round(data.cpu_percent)}%`,
    ram: `${formatBytes(data.ram_used)}/${formatBytes(data.ram_total)}`,
  }
}
