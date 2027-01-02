import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, RotateCcw } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../ConfirmModal';
import Midia from '../fila/Midia';
import { useConsulta } from '../fila/useConsulta';
import { Button } from '../../design/components';
import { nomeProprioDoEnvio, situacaoDoRegistro } from '../../utils/fila';
import '../FilaDePostagens.css';

const TUDO = { filtro: 'todos', formato: 'todos', busca: '' };

/** O que acabou de sair ou vai sair, com o resultado de cada conta. O histórico inteiro fica em Logs. */
export default function UltimasPublicacoes() {
  const { dados, erro, ocupado, executar } = useConsulta('/posts/logs', TUDO, 5);
  const [apagar, setApagar] = useState(null);
  if (!dados?.itens?.length) return null;
  const falhas = dados.contagens?.erro || 0;

  return (
    <section className="fila ultimas" aria-label="Últimas publicações">
      <div className="ultimas__topo">
        <h2><ListChecks size={16} aria-hidden="true" /> Últimas publicações</h2>
        {falhas > 0 && (
          <Button size="sm" loading={ocupado === 'todas'} onClick={() => executar('todas', () => api.post('/posts/retry-errors'))}
            title="Coloca de novo na fila o que falhou; cada mídia sai só nas contas em que ainda não saiu.">
            <RotateCcw size={13} /> Reenviar falhas ({falhas.toLocaleString('pt-BR')})
          </Button>
        )}
        <Link to="/logs">Ver todas</Link>
      </div>
      {erro && <p className="fila-erro" role="alert">{erro}</p>}
      <ul className="fila-midias">
        {dados.itens.map(item => (
          <Midia key={item.id} solta item={item} situacao={situacaoDoRegistro(item)} envio={nomeProprioDoEnvio(item)}
            onTentar={id => executar(id, () => api.post(`/posts/${id}/retry`))} onApagar={setApagar} />
        ))}
      </ul>
      <ConfirmModal open={!!apagar} carregando={ocupado === 'apagar'} onCancel={() => setApagar(null)}
        onConfirm={async () => { await executar('apagar', () => api.delete(`/posts/${apagar.id}`)); setApagar(null); }}
        title="Apagar este registro?" confirmLabel="Apagar"
        message="O registro sai dos Logs e da Fila, e não dá para desfazer. O que já foi publicado continua no Instagram." />
    </section>
  );
}
