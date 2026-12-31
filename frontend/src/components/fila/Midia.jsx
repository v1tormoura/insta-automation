import { useId, useState } from 'react';
import {
  AlertTriangle, Ban, CalendarClock, CheckCircle2, ChevronDown, CircleDashed, Clock, ExternalLink, Eye, Film,
  Image as Imagem, Pause, RotateCcw, Trash2, XCircle,
} from 'lucide-react';
import { Avatar, Badge, Button } from '../../design/components';
import { urlDoAvatar } from '../../utils/avatar';
import {
  CONTAS_VISIVEIS, ESTADOS, agruparResultados, frase, horaDe, nomeDoFormato, plural, previsaoDe, urlDaImagem,
} from '../../utils/fila';

const ICONES = {
  pendente: Clock, agendado: CalendarClock, aguardando: Clock, processando: null, concluido: CheckCircle2, parcial: AlertTriangle,
  erro: XCircle, pausado: Pause, cancelado: Ban,
};
const ICONE_DO_FORMATO = { reel: Film, post: Imagem, story: CircleDashed };

export function Situacao({ valor }) {
  const { rotulo, tom } = ESTADOS[valor] || { rotulo: valor, tom: 'neutral' };
  const Icone = ICONES[valor];
  return <Badge tone={tom} dot={!Icone}>{Icone && <Icone size={12} aria-hidden="true" />}{rotulo}</Badge>;
}

export function Miniatura({ src, formato }) {
  const [falhou, setFalhou] = useState(null);
  const Icone = ICONE_DO_FORMATO[formato] || Film;
  return (
    <span className="fila-mini">
      {src && falhou !== src
        ? <img src={urlDaImagem(src)} alt="" loading="lazy" onError={() => setFalhou(src)} />
        : <Icone size={16} aria-hidden="true" />}
    </span>
  );
}

export function VerTodas({ total, todas, onClick }) {
  if (total <= CONTAS_VISIVEIS) return null;
  return (
    <li className="fila-vertodas">
      <button type="button" onClick={onClick}>{todas ? 'Mostrar menos' : `Ver as ${total} contas`}</button>
    </li>
  );
}

/**
 * Uma mídia e o que aconteceu em cada conta. Nos Logs vem `solta`: diz de que
 * envio é (`envio`, se ele tem nome) e qual foi o motivo sem precisar abrir.
 */
export default function Midia({ item, unica = false, solta = false, envio = '', situacao = item.status, onTentar, onApagar }) {
  const [escolha, setEscolha] = useState(null);
  const [reenviando, setReenviando] = useState(false);
  const idDasContas = useId();
  const aberta = escolha ?? unica;

  const contar = situacoes => item.resultados.filter(r => situacoes.includes(r.situacao)).length;
  const falhas = contar(['erro']);
  const saiu = contar(['publicado', 'aviso']);
  const total = item.resultados.length + item.removidas;
  const esperando = item.status === 'pendente';
  const legenda = item.legenda || (item.formato === 'story' ? '' : 'Sem legenda');
  const motivos = solta ? [...new Set(agruparResultados(item.resultados).map(g => g.motivo).filter(Boolean))] : [];

  async function tentar() {
    setReenviando(true);
    try { await onTentar(item.id); } finally { setReenviando(false); }
  }

  return (
    <li className="fila-midia">
      <div className="fila-midia__topo">
        <Miniatura src={item.imagem} formato={item.formato} />
        <div className="fila-midia__corpo">
          <div className="fila-midia__linha">
            <Situacao valor={situacao} />
            <span className="fila-midia__meta">
              <span>{nomeDoFormato(item.formato)}</span>
              {situacao !== 'pausado' && <span>{esperando ? previsaoDe(item) : horaDe(item.quando)}</span>}
              {item.views !== null && <span><Eye size={12} aria-hidden="true" /> {item.views.toLocaleString('pt-BR')} views</span>}
            </span>
          </div>
          <p className="fila-midia__legenda mf-trunc">
            {envio && <strong>{envio}</strong>}{envio && legenda && ' · '}{legenda}
          </p>
        </div>
        {!item.porSair && (
          <div className="fila-midia__acoes">
            {/* Num envio de uma mídia, o botão de reenviar o envio já faz isto. */}
            {(unica ? ['cancelado'] : ['erro', 'parcial', 'cancelado']).includes(item.status) && (
              <Button variant="ghost" size="sm" icon loading={reenviando} onClick={tentar} aria-label="Tentar de novo"
                title="Tentar de novo (só nas contas em que ainda não saiu)">
                {!reenviando && <RotateCcw size={14} />}
              </Button>
            )}
            <Button variant="ghost" size="sm" icon onClick={() => onApagar(item)} aria-label="Apagar esta mídia" title="Apagar da fila">
              <Trash2 size={14} />
            </Button>
          </div>
        )}
      </div>

      {motivos.length > 0 && !aberta && (
        <p className="fila-midia__motivo" data-tipo={falhas ? 'erro' : 'aviso'}>
          {falhas ? <XCircle size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
          <span>{frase(motivos[0])}{motivos.length > 1 && ` (e mais ${plural(motivos.length - 1, 'motivo', 'motivos')})`}</span>
        </p>
      )}

      <button type="button" className="fila-midia__contas" aria-expanded={aberta}
        aria-controls={aberta ? idDasContas : undefined} onClick={() => setEscolha(!aberta)}>
        <ChevronDown size={14} aria-hidden="true" />
        {aberta ? 'Ocultar contas' : 'Ver por conta'}
        <span>
          {esperando && !saiu ? plural(total, 'conta', 'contas') : `${saiu} de ${plural(total, 'conta', 'contas')}`}{falhas > 0 && ` · ${plural(falhas, 'falhou', 'falharam')}`}
        </span>
      </button>

      {aberta && (
        <div className="fila-contas" id={idDasContas}>
          {agruparResultados(item.resultados).map(g => <GrupoDeContas key={g.chave} {...g} />)}
          {item.removidas > 0 && (
            <p className="fila-nota">
              {plural(item.removidas, 'conta deste envio não está', 'contas deste envio não estão')} mais no painel.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

const GRUPOS = {
  erro:       { rotulo: 'Falhou',            Icone: XCircle },
  aviso:      { rotulo: 'Saiu, com aviso',   Icone: AlertTriangle },
  aguardando: { rotulo: 'Aguardando',        Icone: Clock },
  cancelado:  { rotulo: 'Cancelado',         Icone: Ban },
  publicado:  { rotulo: 'Publicado',         Icone: CheckCircle2 },
};

function GrupoDeContas({ situacao, motivo, contas }) {
  const [todas, setTodas] = useState(false);
  const { rotulo, Icone } = GRUPOS[situacao];
  const visiveis = todas ? contas : contas.slice(0, CONTAS_VISIVEIS);

  return (
    <div className="fila-grupo" data-situacao={situacao}>
      <p className="fila-grupo__titulo">
        <Icone size={14} aria-hidden="true" />
        <span><strong>{rotulo} em {plural(contas.length, 'conta', 'contas')}</strong>{motivo && ` — ${frase(motivo)}`}</span>
      </p>
      <ul className="fila-grupo__lista">
        {visiveis.map(c => (
          <li key={c.id || c.username} className="fila-conta">
            <Avatar src={urlDoAvatar(c.avatar)} name={c.username} size="sm" />
            <span className="mf-trunc" title={`@${c.username}`}>@{c.username}</span>
            {c.removida && <span className="fila-conta__info">removida</span>}
            {c.views !== null && (
              <span className="fila-conta__info"><Eye size={12} aria-label="views" /> {c.views.toLocaleString('pt-BR')}</span>
            )}
            {c.permalink && (
              <a href={c.permalink} target="_blank" rel="noreferrer" aria-label={`Abrir no Instagram: @${c.username}`} title="Abrir no Instagram">
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
        <VerTodas total={contas.length} todas={todas} onClick={() => setTodas(t => !t)} />
      </ul>
    </div>
  );
}
