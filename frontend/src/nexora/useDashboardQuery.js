import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { useServerEvents } from '../services/useServerEvents';

export function useDashboardQuery(url, { params, intervalo, eventos, ativo = true } = {}) {
  const client = useQueryClient();
  useServerEvents(ativo ? eventos || [] : [], () => {
    void client.invalidateQueries({ queryKey: [url] }, { cancelRefetch: false });
  });
  return useQuery({
    queryKey: [url, params || {}],
    queryFn: ({ signal }) => api.get(url, { params, signal }).then(r => r.data),
    enabled: ativo,
    staleTime: 3_000,
    refetchInterval: intervalo,
    refetchIntervalInBackground: false,
  });
}
