import { useCallback, useEffect, useState } from 'react';
import { Eraser, List, RotateCcw, Search, X } from 'lucide-react';
import api from '../services/api';
import { useServerEvents } from '../services/useServerEvents';
import { Button, Pagination, Select } from '../design/components';
import ConfirmModal from './ConfirmModal';
import EnvioDaFila from './fila/EnvioDaFila';
import { ESTADOS, agruparPorDia, plural } from '../utils/fila';
import './FilaDePostagens.css';

/**
 * A fila de postagens, por envio.
 *
 * Era uma tabela com uma linha por mídia: um envio de dez vídeos virava dez
 * linhas com o mesmo nome e a mesma hora. Agora cada envio é um cartão, e as
 * mídias e o resultado de cada conta ficam dentro dele.
 *
 * As contagens do topo são de MÍDIAS e vêm do servidor, da fila inteira — não
 * da página. Views desconhecidas aparecem como traço, nunca como zero.
 */

const SITUACOES = ['processando', 'pendente', 'concluido', 'parcial', 'erro', 'cancelado'];
const FORMATOS = [
  { value: 'todos', label: 'Todos os formatos' },
  { value: 'reel', label: 'Reels' },
  { value: 'post', label: 'Posts' },
  { value: 'story', label: 'Stories' },
];
const SEM_FILTRO = { status: '', formato: 'todos', busca: '' };

const mensagemDe = e => e.response?.data?.error || e.message;

export default function FilaDePostagens({ mod = 'publicar' }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [filtros, setFiltros] = useState(SEM_FILTRO);
  const [texto, setTexto] = useState('');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [atualizando, setAtualizando] = useState(true);
  const [abertos, setAbertos] = useState(() => new Set());
  const [confirmar, setConfirmar] = useState(null);
  const [ocupado, setOcupado] = useState('');

  /* Quem quer recarregar incrementa; o efeito abaixo é o único que busca. */
  const [recarga, setRecarga] = useState(0);
  const recarregar = useCallback(() => setRecarga(n => n + 1), []);
  useServerEvents(['posts'], recarregar);

  const mudarFiltro = useCallback(mudanca => {
    setAtualizando(true);
    setFiltros(f => ({ ...f, ...mudanca }));
    setPagina(1);
  }, []);

  useEffect(() => {
    if (texto.trim() === filtros.busca) return undefined;
    const t = setTimeout(() => mudarFiltro({ busca: texto.trim() }), 300);
    return () => clearTimeout(t);
  }, [texto, filtros.busca, mudarFiltro]);

  useEffect(() => {
    // Duas trocas de filtro rápidas podem responder fora de ordem.
    let ignorar = false;
    api.get('/posts/fila/envios', {
      params: {
        ...(filtros.status ? { status: filtros.status } : {}),
        ...(filtros.formato !== 'todos' ? { formato: filtros.formato } : {}),
        ...(filtros.busca ? { busca: filtros.busca } : {}),
        page: pagina, limit: porPagina,
      },
    }).then(({ data }) => {
      if (ignorar) return;
      setDados(data);
      setErro('');
      // Depois de limpar ou apagar, a página em que se estava pode não existir mais.
      if (pagina > data.paginacao.paginas) setPagina(data.paginacao.paginas);
    }).catch(e => { if (!ignorar) setErro(mensagemDe(e)); })
      .finally(() => { if (!ignorar) setAtualizando(false); });
    return () => { ignorar = true; };
  }, [filtros, pagina, porPagina, recarga]);

  const buscarMidias = useCallback(params => api.get('/posts/fila', { params }).then(r => r.data), []);

  const executar = useCallback(async (chave, acao) => {
    setOcupado(chave);
    try { await acao(); setErro(''); recarregar(); }
    catch (e) { setErro(mensagemDe(e)); }
    finally { setOcupado(''); }
  }, [recarregar]);

  const tentarDeNovo = useCallback(id => executar(id, () => api.post(`/posts/${id}/retry`)), [executar]);
  const reenviarEnvio = useCallback(envio => executar(envio.id, () => (envio.jobId
    ? api.post('/posts/retry-errors', { job: envio.jobId })
    : api.post(`/posts/${envio.id}/retry`))), [executar]);

  const fecharConfirmacao = useCallback(() => setConfirmar(null), []);
  async function confirmarAcao() {
    await executar('confirmar', () => (confirmar.tipo === 'limpar'
      ? api.post('/posts/fila/limpar')
      : api.delete(`/posts/${confirmar.id}`)));
    setConfirmar(null);
  }

  const alternar = id => setAbertos(atual => {
    const novo = new Set(atual);
    if (!novo.delete(id)) novo.add(id);
    return novo;
  });
  const limparFiltros = () => { setTexto(''); mudarFiltro(SEM_FILTRO); };

  const contagens = dados?.contagens || {};
  const totalDeMidias = Object.values(contagens).reduce((a, b) => a + b, 0);
  const filtrando = !!filtros.status || filtros.formato !== 'todos' || !!filtros.busca;
  const p = dados?.paginacao;

  return (
    <section className="fila" style={{ '--mf-mod': `var(--mf-mod-${mod})` }} aria-label="Fila de postagens">
      <div className="fila-panorama" role="group" aria-label="Filtrar por situação">
        <Situacao rotulo="Todas as mídias" n={dados && totalDeMidias} ativa={!filtros.status} onClick={() => mudarFiltro({ status: '' })} />
        {SITUACOES.map(s => (
          <Situacao key={s} rotulo={ESTADOS[s].rotulo} tom={ESTADOS[s].tom} n={dados && (contagens[s] || 0)}
            ativa={filtros.status === s} onClick={() => mudarFiltro({ status: filtros.status === s ? '' : s })} />
        ))}
      </div>

      <div className="fila-barra">
        <div className="fila-busca">
          <Search size={15} aria-hidden="true" />
          <input type="search" className="inp" value={texto} onChange={e => setTexto(e.target.value)}
            placeholder="Buscar por envio ou @conta" aria-label="Buscar por envio ou conta" />
        </div>
        <Select value={filtros.formato} onValueChange={formato => mudarFiltro({ formato })} options={FORMATOS} aria-label="Formato" />
        {filtrando && <Button variant="ghost" onClick={limparFiltros}><X size={14} /> Limpar filtros</Button>}
        <span className="fila-barra__espaco" />
        {(contagens.erro > 0 || contagens.parcial > 0) && (
          <Button loading={ocupado === 'todas'} onClick={() => executar('todas', () => api.post('/posts/retry-errors'))}
            title="Coloca de novo na fila tudo o que falhou; cada mídia sai só nas contas em que ainda não saiu.">
            <RotateCcw size={14} /> Reenviar falhas
          </Button>
        )}
        {(contagens.erro > 0 || contagens.cancelado > 0) && (
          <Button variant="ghost" onClick={() => setConfirmar({ tipo: 'limpar' })}>
            <Eraser size={14} /> Limpar falhas e canceladas
          </Button>
        )}
      </div>

      {erro && <p className="fila-erro" role="alert">{erro}</p>}

      <div className="fila-lista" aria-busy={atualizando} data-atualizando={(atualizando && !!dados) || undefined}>
        {!dados && !erro && <Esqueleto />}
        {dados?.envios.length === 0 && (
          <div className="mf-card mf-empty">
            <span className="mf-empty__ico"><List size={20} /></span>
            <p className="mf-empty__t">{filtrando ? 'Nada com esses filtros' : 'A fila está vazia'}</p>
            <p className="mf-empty__d">
              {filtrando ? 'Tente outra situação, outro formato ou outra busca.' : 'O que você postar em Publicar aparece aqui, envio por envio.'}
            </p>
            {filtrando && <Button onClick={limparFiltros}>Limpar filtros</Button>}
          </div>
        )}
        {agruparPorDia(dados?.envios || []).map(({ dia, envios }) => (
          <div key={dia} className="fila-dia">
            <h2 className="fila-dia__titulo">{dia}</h2>
            {envios.map(envio => (
              <EnvioDaFila key={envio.id} envio={envio} status={filtros.status} recarga={recarga}
                aberto={abertos.has(envio.id)} onAlternar={() => alternar(envio.id)} ocupado={ocupado === envio.id}
                buscarMidias={buscarMidias} onReenviar={reenviarEnvio} onTentar={tentarDeNovo}
                onApagar={item => setConfirmar({ tipo: 'apagar', id: item.id })} />
            ))}
          </div>
        ))}
      </div>

      {p?.total > 0 && (
        <div className="fila-rodape">
          <span>{p.de}–{p.ate} de {plural(p.total, 'envio', 'envios')}</span>
          <Pagination page={p.pagina} totalPages={p.paginas} onPageChange={n => { setAtualizando(true); setPagina(n); }}
            pageSize={porPagina} pageSizeOptions={[10, 25, 50]} onPageSizeChange={n => { setAtualizando(true); setPorPagina(n); setPagina(1); }} />
        </div>
      )}

      <ConfirmModal open={!!confirmar} carregando={ocupado === 'confirmar'} onCancel={fecharConfirmacao} onConfirm={confirmarAcao}
        {...(confirmar?.tipo === 'limpar'
          ? {
            title: 'Limpar falhas e canceladas?', confirmLabel: 'Limpar',
            message: 'Todas as mídias que falharam ou foram canceladas saem da fila, mesmo as que não aparecem nos filtros atuais. As parciais e as que ainda vão sair ficam.',
          }
          : {
            title: 'Apagar esta mídia da fila?', confirmLabel: 'Apagar',
            message: 'O registro sai da fila e não dá para desfazer. O que já foi publicado continua no Instagram.',
          })} />
    </section>
  );
}

function Situacao({ rotulo, tom, n, ativa, onClick }) {
  return (
    <button type="button" className="fila-situacao" data-tom={tom} data-zero={n === 0 || undefined} aria-pressed={ativa} onClick={onClick}>
      <strong>{n === null ? '–' : n.toLocaleString('pt-BR')}</strong>
      <span>{rotulo}</span>
    </button>
  );
}

function Esqueleto() {
  return (
    <div className="fila-dia" role="status" aria-label="Carregando a fila">
      {[0, 1, 2, 3].map(i => (
        <div key={i} className="fila-envio">
          <div className="fila-envio__topo">
            <div className="mf-skel" style={{ width: 54, height: 72 }} />
            <div className="fila-envio__corpo" style={{ display: 'grid', gap: 10 }}>
              <div className="mf-skel" style={{ width: `${62 - i * 8}%`, height: 15 }} />
              <div className="mf-skel" style={{ width: '38%', height: 11 }} />
            </div>
            <div className="fila-progresso"><div className="mf-skel" style={{ height: 8 }} /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
