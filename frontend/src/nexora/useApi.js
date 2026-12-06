/* Leitura com releitura periódica, como o react-query do Nexora antigo:
   mantém o dado anterior enquanto busca o novo, relê a cada `intervalo` ms com
   a aba visível, e `refetch` lê na hora (tempo real, botão "atualizar"). */

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';

export function useApi(url, { params, intervalo = 0, ativo = true } = {}) {
  const [estado, setEstado] = useState({ data: undefined, error: null, isFetching: false, updatedAt: 0 });
  const chave = `${url}?${JSON.stringify(params || {})}`;
  const atual = useRef(chave);
  atual.current = chave;

  const refetch = useCallback(async () => {
    if (!ativo) return;
    const pedida = chave;
    setEstado(s => ({ ...s, isFetching: true }));
    try {
      const { data } = await api.get(url, { params });
      if (atual.current === pedida) setEstado({ data, error: null, isFetching: false, updatedAt: Date.now() });
    } catch (error) {
      if (atual.current === pedida) setEstado(s => ({ ...s, error, isFetching: false }));
    }
    // `chave` resume url e params: lida no lugar dos dois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, ativo]);

  useEffect(() => {
    if (!ativo) return undefined;
    const t0 = setTimeout(refetch, 0);
    const t = intervalo ? setInterval(() => { if (document.visibilityState === 'visible') refetch(); }, intervalo) : null;
    const aoVoltar = () => { if (document.visibilityState === 'visible') refetch(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { clearTimeout(t0); if (t) clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [refetch, intervalo, ativo]);

  return { ...estado, isLoading: estado.data === undefined && !estado.error, refetch };
}

/** Relógio que anda sozinho (para "há 5 minutos" se atualizar). */
export function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
