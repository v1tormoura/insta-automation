import { useCallback, useState } from 'react';
import { Eraser, List, RotateCcw } from 'lucide-react';
import api from '../services/api';
import { Button } from '../design/components';
import ConfirmModal from './ConfirmModal';
import EnvioDaFila from './fila/EnvioDaFila';
import { Barra, Rodape } from './fila/Barra';
import { controlarEnvio, perguntaDeCancelar } from './fila/controlarEnvio';
import { useConsulta } from './fila/useConsulta';
import { ESTADOS, agruparPorDia } from '../utils/fila';
import './FilaDePostagens.css';

/**
 * A fila de postagens, por envio.
 *
 * Era uma tabela com uma linha por mídia: um envio de dez vídeos virava dez
 * linhas com o mesmo nome e a mesma hora. Agora cada envio é um cartão, e as
 * mídias e o resultado de cada conta ficam dentro dele.
 *
 * As contagens do topo são de MÍDIAS e vêm do servidor, da fila inteira — não
 * da página — com as que ainda esperam a vez dentro de um envio. Views
 * desconhecidas aparecem como traço, nunca como zero.
 */

const SITUACOES = ['processando', 'pendente', 'concluido', 'parcial', 'erro', 'cancelado'];
const SEM_FILTRO = { status: '', formato: 'todos', busca: '' };

export default function FilaDePostagens({ mod = 'publicar' }) {
  const consulta = useConsulta('/posts/fila/envios', SEM_FILTRO);
  const { dados, erro, atualizando, recarga, ocupado, executar, filtros, mudarFiltro, limparFiltros } = consulta;
  const [abertos, setAbertos] = useState(() => new Set());
  const [confirmar, setConfirmar] = useState(null);

  const buscarMidias = useCallback(params => api.get('/posts/fila', { params }).then(r => r.data), []);
  const tentarDeNovo = useCallback(id => executar(id, () => api.post(`/posts/${id}/retry`)), [executar]);
  const reenviarEnvio = useCallback(envio => executar(envio.id, () => (envio.jobId
    ? api.post('/posts/retry-errors', { job: envio.jobId })
    : api.post(`/posts/${envio.id}/retry`))), [executar]);
  const controlar = useCallback((envio, acao) => (acao === 'cancelar'
    ? setConfirmar({ tipo: 'cancelar', envio })
    : executar(envio.id, () => controlarEnvio(envio, acao))), [executar]);

  const fecharConfirmacao = useCallback(() => setConfirmar(null), []);
  async function confirmarAcao() {
    await executar('confirmar', () => {
      if (confirmar.tipo === 'limpar') return api.post('/posts/fila/limpar');
      if (confirmar.tipo === 'cancelar') return controlarEnvio(confirmar.envio, 'cancelar');
      return api.delete(`/posts/${confirmar.id}`);
    });
    setConfirmar(null);
  }

  const alternar = id => setAbertos(atual => {
    const novo = new Set(atual);
    if (!novo.delete(id)) novo.add(id);
    return novo;
  });

  const contagens = dados?.contagens || {};
  const totalDeMidias = Object.values(contagens).reduce((a, b) => a + b, 0);
  const outrosFiltros = filtros.formato !== 'todos' || !!filtros.busca;
  const filtrando = !!filtros.status || outrosFiltros;

  return (
    <section className="fila" style={{ '--mf-mod': `var(--mf-mod-${mod})` }} aria-label="Fila de postagens">
      <div className="fila-panorama" role="group" aria-label="Filtrar por situação">
        <Situacao rotulo="Todas as mídias" n={dados && totalDeMidias} ativa={!filtros.status} onClick={() => mudarFiltro({ status: '' })} />
        {SITUACOES.map(s => (
          <Situacao key={s} rotulo={ESTADOS[s].rotulo} tom={ESTADOS[s].tom} n={dados && (contagens[s] || 0)}
            ativa={filtros.status === s} onClick={() => mudarFiltro({ status: filtros.status === s ? '' : s })} />
        ))}
      </div>

      <Barra consulta={consulta} dica="Buscar por envio ou @conta" filtrando={filtrando}>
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
      </Barra>

      {erro && <p className="fila-erro" role="alert">{erro}</p>}

      <div className="fila-lista" aria-busy={atualizando} data-atualizando={(atualizando && !!dados) || undefined}>
        {!dados && !erro && <Esqueleto />}
        {dados?.envios.length === 0 && (
          <Vazia {...(filtros.status === 'pendente' && !outrosFiltros
            ? { titulo: 'Nada esperando a vez', texto: 'O que você agendar em Publicar fica aqui até sair.' }
            : filtrando
              ? { titulo: 'Nada com esses filtros', texto: 'Tente outra situação, outro formato ou outra busca.' }
              : { titulo: 'A fila está vazia', texto: 'O que você postar em Publicar aparece aqui, envio por envio.' })}>
            {filtrando && <Button onClick={() => limparFiltros()}>Limpar filtros</Button>}
          </Vazia>
        )}
        {agruparPorDia(dados?.envios || []).map(({ dia, itens }) => (
          <div key={dia} className="fila-dia">
            <h2 className="fila-dia__titulo">{dia}</h2>
            {itens.map(envio => (
              <EnvioDaFila key={envio.id} envio={envio} status={filtros.status} recarga={recarga}
                aberto={abertos.has(envio.id)} onAlternar={() => alternar(envio.id)} ocupado={ocupado === envio.id}
                buscarMidias={buscarMidias} onReenviar={reenviarEnvio} onTentar={tentarDeNovo} onControlar={controlar}
                onApagar={item => setConfirmar({ tipo: 'apagar', id: item.id })} />
            ))}
          </div>
        ))}
      </div>

      <Rodape consulta={consulta} nomes={['envio', 'envios']} />

      <ConfirmModal open={!!confirmar} carregando={ocupado === 'confirmar'} onCancel={fecharConfirmacao} onConfirm={confirmarAcao}
        {...(confirmar?.tipo === 'cancelar' ? perguntaDeCancelar(confirmar.envio) : confirmar?.tipo === 'limpar'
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

function Vazia({ titulo, texto, children }) {
  return (
    <div className="mf-card mf-empty">
      <span className="mf-empty__ico"><List size={20} /></span>
      <p className="mf-empty__t">{titulo}</p>
      <p className="mf-empty__d">{texto}</p>
      {children}
    </div>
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
