import { useQuery } from '@tanstack/react-query'
import { useTokenStore } from '@/store/auth'
import { apiClient } from '@/api/client'

export function useAdminAccess() {
  const user = useTokenStore(s=>s.userId)
  return useQuery({
    queryKey:['quota-admin',user], enabled:!!user, retry:false, gcTime:0,
    refetchOnMount:'always', refetchOnWindowFocus:'always',
    queryFn:async ()=>(await apiClient.get<{enabled:boolean}>('/mcp/quota-admin')).data?.enabled === true
  })
}
