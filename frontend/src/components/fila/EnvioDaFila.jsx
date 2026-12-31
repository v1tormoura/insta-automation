import { useEffect, useId, useState } from 'react';
import { AlertTriangle, ChevronDown, Clock, Pause, Play, RotateCcw, X, XCircle } from 'lucide-react';
import { Avatar, Button } from '../../design/components';
import { urlDoAvatar } from '../../utils/avatar';
import {
  CONTAS_VISIVEIS, ESTADOS, aSeguirNoEnvio, contagemDeMidias, frase, horaDe, plural, tituloDoEnvio,
} from '../../utils/fila';
import Midia, { Miniatura, Situacao, VerTodas } from './Midia';

const POR_VEZ = 10;

/**
 * Um envio na fila. Fechado, responde "quanto saiu, e o que deu errado?";
 * aberto, mostra os motivos com as contas de cada um e as mídias do envio.
 */
export default function EnvioDaFila({ envio, aberto, onAlternar, status, recarga, buscarMidias, onReenviar, onTentar, onApagar, onControlar, ocupado }) {
  const idDoDetalhe = useId();
  const { titulo, proprio } = tituloDoEnvio(envio);
  const contas = envio.totalDeContas;
  const midias = { envio, recarga, buscarMidias, onTentar, onApagar };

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
              proprio && !envio.emAndamento && horaDe(envio.quando),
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

      {envio.emAndamento && <Controle envio={envio} ocupado={ocupado} onControlar={onControlar} />}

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
          {envio.linhas > 1 && <Motivos motivos={envio.motivos} />}
          {status || !envio.emAndamento
            ? <Midias {...midias} status={status} titulo={`Mídias${status ? ` com situação “${ESTADOS[status].rotulo}”` : ''}`} />
            : (
              <>
                <Midias {...midias} status="andamento" titulo="A seguir" />
                {envio.comecou && <Midias {...midias} status="finalizado" titulo="Já passaram pela fila" />}
              </>
            )}
        </div>
      )}
    </article>
  );
}

/** O que vem a seguir, com pausar e cancelar sempre à mão. */
function Controle({ envio, ocupado, onControlar }) {
  const { controle, situacao } = envio;
  const Icone = situacao === 'pausado' ? Pause : Clock;
  return (
    <div className="fila-controle">
      <Icone size={14} aria-hidden="true" />
      <span className="fila-controle__texto">{aSeguirNoEnvio(envio)}</span>
      <span className="fila-controle__botoes">
        {controle === 'ativo' && (
          <Button variant="ghost" size="sm" loading={ocupado} onClick={() => onControlar(envio, 'pausar')}><Pause size={13} /> Pausar</Button>
        )}
        {controle === 'pausado' && (
          <Button variant="secondary" size="sm" loading={ocupado} onClick={() => onControlar(envio, 'retomar')}><Play size={13} /> Retomar</Button>
        )}
        {(controle || situacao === 'pendente') && (
          <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => onControlar(envio, 'cancelar')}>
            <X size={13} /> {controle ? 'Cancelar' : 'Tirar da fila'}
          </Button>
        )}
      </span>
    </div>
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

function Midias({ envio, status, titulo, recarga, buscarMidias, onTentar, onApagar }) {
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

  if (dados && !total && !erro) return null;
  return (
    <section className="fila-secao">
      <h4 className="fila-secao__titulo">{titulo}</h4>
      {erro && <p className="fila-erro" role="alert">{erro}</p>}
      {!dados && !erro && <div className="mf-skel" style={{ height: 76 }} />}
      <ul className="fila-midias">
        {itens.map(item => (
          <Midia key={item.id} item={item} unica={envio.linhas === 1} onTentar={onTentar} onApagar={onApagar} />
        ))}
      </ul>
      {total > itens.length && (limite < 100
        ? <Button variant="ghost" size="sm" onClick={() => setLimite(100)}>Ver mais ({itens.length} de {total})</Button>
        : <p className="fila-nota">Mostrando {itens.length} de {total}.</p>)}
    </section>
  );
}
