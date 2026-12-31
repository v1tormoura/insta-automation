import { useEffect, useId, useState } from 'react';
import {
  AlertTriangle, Ban, CheckCircle2, ChevronDown, CircleDashed, Clock, ExternalLink, Eye, Film,
  Image as Imagem, Pause, RotateCcw, Trash2, XCircle,
} from 'lucide-react';
import { Avatar, Badge, Button } from '../../design/components';
import { urlDoAvatar } from '../../utils/avatar';
import {
  ESTADOS, agruparResultados, contagemDeMidias, frase, horaDe, nomeDoFormato, plural, tituloDoEnvio, urlDaImagem,
} from '../../utils/fila';

const ICONES = {
  pendente: Clock, processando: null, concluido: CheckCircle2, parcial: AlertTriangle,
  erro: XCircle, pausado: Pause, cancelado: Ban,
};
const ICONE_DO_FORMATO = { reel: Film, post: Imagem, story: CircleDashed };

const POR_VEZ = 10;
const CONTAS_VISIVEIS = 12;

/**
 * Um envio na fila. Fechado, responde "quanto saiu, e o que deu errado?";
 * aberto, mostra os motivos com as contas de cada um e as mídias do envio.
 */
export default function EnvioDaFila({ envio, aberto, onAlternar, status, recarga, buscarMidias, onReenviar, onTentar, onApagar, ocupado }) {
  const idDoDetalhe = useId();
  const { titulo, proprio } = tituloDoEnvio(envio);
  const contas = envio.totalDeContas;

  return (
    <article className="fila-envio" data-situacao={envio.situacao} data-aberto={aberto || undefined}>
      <div className="fila-envio__topo">
        <Pilha imagens={envio.imagens} formato={envio.formatos[0]} midias={envio.midias} />

        <div className="fila-envio__corpo">
          <h3 className="fila-envio__titulo">
            <button type="button" className="fila-envio__abrir" aria-expanded={aberto}
              aria-controls={aberto ? idDoDetalhe : undefined} onClick={onAlternar} title={titulo}>
              {titulo}
            </button>
          </h3>
          <p className="fila-envio__meta">
            {[
              envio.loop && 'Loop',
              proprio && contagemDeMidias(envio),
              proprio && horaDe(envio.quando),
              envio.proximaRodada && `próxima rodada às ${horaDe(envio.proximaRodada)}`,
            ].filter(Boolean).map(parte => <span key={parte}>{parte}</span>)}
          </p>
          <div className="fila-envio__contas">
            {envio.contas.length > 0 && (
              <span className="fila-avatares" aria-hidden="true">
                {envio.contas.map(c => <Avatar key={c.id} src={urlDoAvatar(c.avatar)} name={c.username} size="sm" />)}
              </span>
            )}
            <span className="mf-trunc">
              {contas === 1 && envio.contas.length === 1 ? `@${envio.contas[0].username}` : plural(contas, 'conta', 'contas')}
              {envio.contasRemovidas > 0 && ` (${plural(envio.contasRemovidas, 'removida', 'removidas')})`}
            </span>
          </div>
        </div>

        <Progresso {...envio} />

        <div className="fila-envio__views" title={envio.views === null ? 'Sem métrica ainda' : undefined}>
          <strong>{envio.views === null ? '—' : envio.views.toLocaleString('pt-BR')}</strong>
          <span>views</span>
        </div>

        <div className="fila-envio__fim">
          <Situacao valor={envio.situacao} />
          <ChevronDown className="fila-envio__seta" size={16} aria-hidden="true" />
        </div>
      </div>

      {!aberto && envio.motivos.length > 0 && <ResumoDosMotivos motivos={envio.motivos} />}

      {aberto && (
        <div className="fila-envio__detalhe" id={idDoDetalhe}>
          {envio.podeRepetir && (
            <div className="fila-envio__acoes">
              <Button variant="secondary" size="sm" loading={ocupado} onClick={() => onReenviar(envio)}
                title="Cada mídia sai só nas contas em que ainda não saiu.">
                <RotateCcw size={13} /> Reenviar o que falhou neste envio
              </Button>
            </div>
          )}
          {/* Com uma mídia só, a lista por conta logo abaixo já diz o mesmo. */}
          {envio.midias > 1 && <Motivos motivos={envio.motivos} />}
          <Midias envio={envio} status={status} recarga={recarga} buscarMidias={buscarMidias}
            onTentar={onTentar} onApagar={onApagar} />
        </div>
      )}
    </article>
  );
}

function Situacao({ valor }) {
  const { rotulo, tom } = ESTADOS[valor] || { rotulo: valor, tom: 'neutral' };
  const Icone = ICONES[valor];
  return <Badge tone={tom} dot={!Icone}>{Icone && <Icone size={12} aria-hidden="true" />}{rotulo}</Badge>;
}

function Miniatura({ src, formato }) {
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

function Pilha({ imagens, formato, midias }) {
  const lista = imagens.length ? imagens : [null];
  return (
    <div className="fila-pilha" data-n={lista.length} aria-hidden="true">
      {lista.map((src, i) => <Miniatura key={i} src={src} formato={formato} />)}
      {midias > 1 && <span className="fila-pilha__total">{midias}</span>}
    </div>
  );
}

function Progresso({ total, publicadas, falhas, canceladas, restantes, loop }) {
  const partes = [
    { chave: 'publicadas', n: publicadas, rotulo: ['publicada', 'publicadas'] },
    { chave: 'falhas', n: falhas, rotulo: ['falhou', 'falharam'] },
    { chave: 'canceladas', n: canceladas, rotulo: ['cancelada', 'canceladas'] },
    { chave: 'restantes', n: restantes, rotulo: ['na fila', 'na fila'] },
  ].filter(p => p.n > 0);
  const texto = partes.map(p => plural(p.n, ...p.rotulo)).join(', ');

  return (
    <div className="fila-progresso">
      <p className="fila-progresso__topo">
        <strong>{publicadas.toLocaleString('pt-BR')}</strong>
        {loop ? (publicadas === 1 ? ' publicada' : ' publicadas') : ` de ${plural(total, 'publicação', 'publicações')}`}
      </p>
      <div className="fila-progresso__barra" role="img" aria-label={texto || 'Nada publicado ainda'}>
        {partes.map(p => (
          <span key={p.chave} data-parte={p.chave} style={{ flexGrow: p.n }} title={plural(p.n, ...p.rotulo)} />
        ))}
      </div>
      {partes.some(p => p.chave !== 'publicadas') && (
        <p className="fila-progresso__legenda" aria-hidden="true">
          {partes.filter(p => p.chave !== 'publicadas').map(p => (
            <span key={p.chave} data-parte={p.chave}>{plural(p.n, ...p.rotulo)}</span>
          ))}
        </p>
      )}
    </div>
  );
}

const quantasContas = m => (m.contas.length ? plural(m.contas.length, 'conta', 'contas') : plural(m.vezes, 'vez', 'vezes'));

function ResumoDosMotivos({ motivos }) {
  const [primeiro, ...outros] = [...motivos].sort((a, b) => (a.tipo === 'erro' ? 0 : 1) - (b.tipo === 'erro' ? 0 : 1));
  const Icone = primeiro.tipo === 'erro' ? XCircle : AlertTriangle;
  return (
    <div className="fila-resumo" data-tipo={primeiro.tipo}>
      <Icone size={14} aria-hidden="true" />
      <span className="mf-trunc">{frase(primeiro.mensagem)}</span>
      <span className="fila-resumo__n">
        {quantasContas(primeiro)}{outros.length > 0 && ` · mais ${plural(outros.length, 'motivo', 'motivos')}`}
      </span>
    </div>
  );
}

function Motivos({ motivos }) {
  const blocos = [
    ['erro', 'O que falhou'],
    ['aviso', 'Publicado, com aviso'],
  ].map(([tipo, titulo]) => ({ tipo, titulo, lista: motivos.filter(m => m.tipo === tipo) })).filter(b => b.lista.length);

  return blocos.map(({ tipo, titulo, lista }) => (
    <section key={tipo} className="fila-secao">
      <h4 className="fila-secao__titulo">{titulo}</h4>
      <ul className="fila-motivos">
        {lista.map(m => (
          <li key={m.mensagem} className="fila-motivo" data-tipo={tipo}>
            <p className="fila-motivo__texto">
              {tipo === 'erro' ? <XCircle size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
              <span>{frase(m.mensagem)}</span>
              <span className="fila-motivo__n">{quantasContas(m)}</span>
            </p>
            {m.contas.length > 0 && <Arrobas contas={m.contas} />}
          </li>
        ))}
      </ul>
    </section>
  ));
}

function Arrobas({ contas }) {
  const [todas, setTodas] = useState(false);
  const visiveis = todas ? contas : contas.slice(0, CONTAS_VISIVEIS);
  return (
    <ul className="fila-arrobas">
      {visiveis.map(c => <li key={c}>@{c}</li>)}
      <VerTodas total={contas.length} todas={todas} onClick={() => setTodas(t => !t)} />
    </ul>
  );
}

function VerTodas({ total, todas, onClick }) {
  if (total <= CONTAS_VISIVEIS) return null;
  return (
    <li className="fila-vertodas">
      <button type="button" onClick={onClick}>{todas ? 'Mostrar menos' : `Ver as ${total} contas`}</button>
    </li>
  );
}

function Midias({ envio, status, recarga, buscarMidias, onTentar, onApagar }) {
  const [dados, setDados] = useState(null);
  const [limite, setLimite] = useState(POR_VEZ);
  const [erro, setErro] = useState('');
  const { id, jobId } = envio;

  useEffect(() => {
    let ignorar = false;
    buscarMidias({ ...(jobId ? { job: jobId } : { post: id }), ...(status ? { status } : {}), limit: limite })
      .then(d => { if (!ignorar) { setDados(d); setErro(''); } })
      .catch(e => { if (!ignorar) setErro(e.response?.data?.error || e.message); });
    return () => { ignorar = true; };
  }, [id, jobId, status, limite, recarga, buscarMidias]);

  const itens = dados?.itens || [];
  const total = dados?.paginacao.total ?? 0;

  return (
    <section className="fila-secao">
      <h4 className="fila-secao__titulo">
        Mídias{status && ` com situação “${ESTADOS[status].rotulo}”`}
      </h4>
      {erro && <p className="fila-erro" role="alert">{erro}</p>}
      {!dados && !erro && <div className="mf-skel" style={{ height: 76 }} />}
      <ul className="fila-midias">
        {itens.map(item => (
          <Midia key={item.id} item={item} unica={envio.midias === 1} onTentar={onTentar} onApagar={onApagar} />
        ))}
      </ul>
      {total > itens.length && (limite < 100
        ? <Button variant="ghost" size="sm" onClick={() => setLimite(100)}>Ver mais ({itens.length} de {total})</Button>
        : <p className="fila-nota">Mostrando as {itens.length} mais recentes de {total}.</p>)}
    </section>
  );
}

function Midia({ item, unica, onTentar, onApagar }) {
  const [escolha, setEscolha] = useState(null);
  const [reenviando, setReenviando] = useState(false);
  const idDasContas = useId();
  const aberta = escolha ?? unica;

  const contar = situacoes => item.resultados.filter(r => situacoes.includes(r.situacao)).length;
  const falhas = contar(['erro']);
  const saiu = contar(['publicado', 'aviso']);
  const total = item.resultados.length + item.removidas;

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
            <Situacao valor={item.status} />
            <span className="fila-midia__meta">
              <span>{nomeDoFormato(item.formato)}</span>
              <span>{horaDe(item.quando)}</span>
              {item.views !== null && <span><Eye size={12} aria-hidden="true" /> {item.views.toLocaleString('pt-BR')} views</span>}
            </span>
          </div>
          <p className="fila-midia__legenda mf-trunc">{item.legenda || 'Sem legenda'}</p>
        </div>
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
      </div>

      <button type="button" className="fila-midia__contas" aria-expanded={aberta}
        aria-controls={aberta ? idDasContas : undefined} onClick={() => setEscolha(!aberta)}>
        <ChevronDown size={14} aria-hidden="true" />
        {aberta ? 'Ocultar contas' : 'Ver por conta'}
        <span>
          {saiu} de {plural(total, 'conta', 'contas')}{falhas > 0 && ` · ${plural(falhas, 'falhou', 'falharam')}`}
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
