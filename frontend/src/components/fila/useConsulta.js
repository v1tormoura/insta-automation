import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { useServerEvents } from '../../services/useServerEvents';

export const mensagemDe = e => e.response?.data?.error || e.message;

const soPreenchidos = ({ formato, ...filtros }) => Object.fromEntries(
  Object.entries({ ...filtros, formato: formato === 'todos' ? '' : formato }).filter(([, v]) => v));

/**
 * Lista paginada e filtrada no servidor, relida a cada evento da fila. É a
 * mesma leitura na Fila e nos Logs; muda a rota e o que cada tela filtra.
 */
export function useConsulta(url, filtrosIniciais, itensPorPagina = 10) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [filtros, setFiltros] = useState(filtrosIniciais);
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(itensPorPagina);
  const [atualizando, setAtualizando] = useState(true);
  const [ocupado, setOcupado] = useState('');
  const iniciais = useRef(filtrosIniciais);

  /* Quem quer recarregar incrementa; o efeito abaixo é o único que busca. */
  const [recarga, setRecarga] = useState(0);
  const recarregar = useCallback(() => setRecarga(n => n + 1), []);
  useServerEvents(['posts', 'jobs'], recarregar);

  const mudarFiltro = useCallback(mudanca => {
    setAtualizando(true);
    setFiltros(f => ({ ...f, ...mudanca }));
    setPagina(1);
  }, []);
  const limparFiltros = useCallback(mantidos => {
    setTexto('');
    mudarFiltro({ ...iniciais.current, ...mantidos });
  }, [mudarFiltro]);

  useEffect(() => {
    if (texto.trim() === filtros.busca) return undefined;
    const t = setTimeout(() => mudarFiltro({ busca: texto.trim() }), 300);
    return () => clearTimeout(t);
  }, [texto, filtros.busca, mudarFiltro]);

  useEffect(() => {
    // Duas trocas de filtro rápidas podem responder fora de ordem.
    let ignorar = false;
    api.get(url, { params: { ...soPreenchidos(filtros), page: pagina, limit: porPagina } }).then(({ data }) => {
      if (ignorar) return;
      setDados(data);
      setErro('');
      // Depois de limpar ou apagar, a página em que se estava pode não existir mais.
      if (pagina > data.paginacao.paginas) setPagina(data.paginacao.paginas);
    }).catch(e => { if (!ignorar) setErro(mensagemDe(e)); })
      .finally(() => { if (!ignorar) setAtualizando(false); });
    return () => { ignorar = true; };
  }, [url, filtros, pagina, porPagina, recarga]);

  /** Roda a ação, mostra a recusa se houver e relê a lista. `chave` diz qual botão está girando. */
  const executar = useCallback(async (chave, acao) => {
    setOcupado(chave);
    try { await acao(); setErro(''); recarregar(); }
    catch (e) { setErro(mensagemDe(e)); }
    finally { setOcupado(''); }
  }, [recarregar]);

  return {
    dados, erro, atualizando, recarga, ocupado, executar,
    filtros, mudarFiltro, limparFiltros, texto, setTexto,
    paginacao: dados?.paginacao, porPagina,
    irPara: n => { setAtualizando(true); setPagina(n); },
    mudarPorPagina: n => { setAtualizando(true); setPorPagina(n); setPagina(1); },
  };
}
