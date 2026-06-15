import { useQuery } from '@tanstack/react-query'
import { api } from '../services/api'

export type BackendStatus = 'connecting' | 'ready' | 'error'

export function useBackendStatus() {
  const { data, isError, isLoading } = useQuery({
    queryKey: ['backend', 'health'],
    queryFn: ({ signal }) => api.health(signal),
    refetchInterval: 5000,
    retry: 10,
    retryDelay: 1000,
    staleTime: 4000,
  })

  const status: BackendStatus = isLoading
    ? 'connecting'
    : isError
      ? 'error'
      : 'ready'

  return { status, version: data?.version }
}
