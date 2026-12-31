import { useCallback, useState } from 'react';
import { FileText, RotateCcw } from 'lucide-react';
import api from '../services/api';
import PageShell from '../components/PageShell';
import Segmentado from '../components/Segmentado';
import ConfirmModal from '../components/ConfirmModal';
import { EsqueletoLista } from '../components/Estados';
import { Badge, Button } from '../design/components';
import Midia from '../components/fila/Midia';
import { Barra, Rodape } from '../components/fila/Barra';
import { useConsulta } from '../components/fila/useConsulta';
import { agruparPorDia, tituloDoEnvio } from '../utils/fila';
import '../components/FilaDePostagens.css';

/**
 * Logs: cada publicação, do mais recente para o mais antigo, com o resultado
 * de cada conta. As abas e as contagens vêm do servidor, do histórico inteiro:
 * antes a tela filtrava só as últimas 50, e Agendado e Pendente ficavam vazias.
 */

const ABAS = {
  atividade:   { rotulo: 'Atividade',   vazia: 'Nenhuma publicação ainda', texto: 'O que você publicar em Postar, Loop ou Stories aparece aqui.' },
  todos:       { rotulo: 'Todos',       vazia: 'Nenhuma publicação ainda', texto: 'O que você publicar ou agendar aparece aqui.' },
  concluido:   { rotulo: 'Concluído',   vazia: 'Nada concluído ainda', texto: 'O que sair em todas as contas aparece aqui.' },
  erro:        { rotulo: 'Erro',        vazia: 'Nenhum erro', texto: 'O que falhar em alguma conta aparece aqui, com o motivo.' },
  processando: { rotulo: 'Processando', vazia: 'Nada saindo agora', texto: 'O que estiver sendo publicado neste momento aparece aqui.' },
  agendado:    { rotulo: 'Agendado',    vazia: 'Nada agendado', texto: 'O que tiver hora marcada para sair aparece aqui.' },
  pendente:    { rotulo: 'Pendente',    vazia: 'Nada pendente', texto: 'O que espera a vez sem hora marcada, como um envio pausado, aparece aqui.' },
};
const SEM_FILTRO = { filtro: 'atividade', formato: 'todos', busca: '' };

const futura = item => !!item.quando && new Date(item.quando) > new Date();
const situacaoDe = item => (item.status !== 'pendente' ? item.status : item.pausado ? 'pausado' : futura(item) ? 'agendado' : 'aguardando');

export default function Logs() {
  const consulta = useConsulta('/posts/logs', SEM_FILTRO);
  const { dados, erro, atualizando, ocupado, executar, filtros, mudarFiltro, limparFiltros } = consulta;
  const [apagar, setApagar] = useState(null);

  const tentarDeNovo = useCallback(id => executar(id, () => api.post(`/posts/${id}/retry`)), [executar]);
  const fechar = useCallback(() => setApagar(null), []);
  async function confirmar() {
    await executar('apagar', () => api.delete(`/posts/${apagar.id}`));
    setApagar(null);
  }

  const contagens = dados?.contagens || {};
  const aba = ABAS[filtros.filtro];
  const filtrando = filtros.formato !== 'todos' || !!filtros.busca;
  const itens = (dados?.itens || []).map(i => ({ ...i, emAndamento: i.status === 'pendente' && !futura(i) }));

  return (
    <PageShell icon={<FileText size={18} />} title="Logs do Sistema" subtitle="Cada publicação, com o resultado em cada conta."
      accent="cyan" actions={<Badge tone="success" dot>Tempo real</Badge>}>
      <section className="fila" style={{ '--mf-mod': 'var(--mf-mod-publicar)' }} aria-label="Logs">
        <Segmentado rotulo="Filtrar os logs" valor={filtros.filtro} onChange={filtro => mudarFiltro({ filtro })}
          opcoes={Object.entries(ABAS).map(([value, { rotulo }]) => ({
            value, label: <>{rotulo}{dados && <span className="logs-n">{(contagens[value] || 0).toLocaleString('pt-BR')}</span>}</>,
          }))} />

        <Barra consulta={{ ...consulta, limparFiltros: () => limparFiltros({ filtro: filtros.filtro }) }}
          dica="Buscar @conta, envio ou erro" filtrando={filtrando}>
          {filtros.filtro === 'erro' && contagens.erro > 0 && (
            <Button loading={ocupado === 'todas'} onClick={() => executar('todas', () => api.post('/posts/retry-errors'))}
              title="Coloca de novo na fila tudo o que falhou; cada mídia sai só nas contas em que ainda não saiu.">
              <RotateCcw size={14} /> Reenviar falhas
            </Button>
          )}
        </Barra>

        {erro && <p className="fila-erro" role="alert">{erro}</p>}

        <div className="fila-lista" aria-busy={atualizando} data-atualizando={(atualizando && !!dados) || undefined}>
          {!dados && !erro && <EsqueletoLista itens={6} />}
          {dados && !itens.length && (
            <div className="mf-card mf-empty">
              <span className="mf-empty__ico"><FileText size={20} /></span>
              <p className="mf-empty__t">{filtrando ? 'Nada com essa busca' : aba.vazia}</p>
              <p className="mf-empty__d">{filtrando ? 'Tente outro formato, outra busca ou outra aba.' : aba.texto}</p>
              {filtrando && <Button onClick={() => limparFiltros({ filtro: filtros.filtro })}>Limpar filtros</Button>}
            </div>
          )}
          {agruparPorDia(itens).map(({ dia, itens: doDia }, i) => (
            <div key={`${dia}-${i}`} className="fila-dia">
              <h2 className="fila-dia__titulo">{doDia[0].emAndamento ? 'Esperando a vez' : dia}</h2>
              <ul className="fila-midias">
                {doDia.map(item => (
                  <Midia key={item.id} solta item={item} situacao={situacaoDe(item)} envio={nomeDoEnvio(item)}
                    onTentar={tentarDeNovo} onApagar={setApagar} />
                ))}
              </ul>
            </div>
          ))}
        </div>

        <Rodape consulta={consulta} nomes={['registro', 'registros']} />
      </section>

      <ConfirmModal open={!!apagar} carregando={ocupado === 'apagar'} onCancel={fechar} onConfirm={confirmar}
        title="Apagar este registro?" confirmLabel="Apagar"
        message="O registro sai dos Logs e da Fila, e não dá para desfazer. O que já foi publicado continua no Instagram." />
    </PageShell>
  );
}

/** O nome que a pessoa deu ao envio; o automático só repete a data. */
function nomeDoEnvio(item) {
  const { titulo, proprio } = tituloDoEnvio({ nome: item.envio, quando: item.quando, midias: 1, formatos: [item.formato] });
  return proprio ? titulo : '';
}
