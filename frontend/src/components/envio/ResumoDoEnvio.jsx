import { AlertTriangle, CalendarClock, Check, Circle, Send, XCircle } from 'lucide-react';
import { Button } from '../../design/components';
import { momentoDe } from '../../services/momento';
import { rotuloDeMinutos } from '../../services/planoDeEnvio';
import { plural } from '../../utils/fila';

const ICONES = { ok: Check, falta: Circle, erro: XCircle, aviso: AlertTriangle };
const PIOR = ['erro', 'falta', 'aviso'];

/** Quantas publicações, de quando a quando, e o que ainda falta. */
export default function ResumoDoEnvio({ resumo, midias, contas, loop, intervalo, comeca, achados, comLegenda, aoIr }) {
  const passos = [['midia', 'Mídia'], ...(comLegenda ? [['legenda', 'Legenda']] : []), ['contas', 'Contas'], ['envio', 'Horário']]
    .map(([onde, rotulo]) => ({ onde, rotulo, estado: PIOR.find(n => achados.some(a => a.onde === onde && a.nivel === n)) || 'ok' }));
  const recados = achados.filter(a => a.nivel !== 'falta');
  const pronto = midias > 0 && contas > 0;

  return (
    <div className="resumo">
      <div className="resumo__total" data-testid="total-do-envio">
        {pronto
          ? <><strong>{loop ? '∞' : resumo.publicacoes.toLocaleString('pt-BR')}</strong><span>{loop || resumo.publicacoes !== 1 ? 'publicações' : 'publicação'}<small>{plural(midias, 'mídia', 'mídias')} · {plural(contas, 'conta', 'contas')}</small></span></>
          : <span className="resumo__vazio">Escolha {[!midias && 'a mídia', !contas && 'as contas'].filter(Boolean).join(' e ')} para ver o plano.</span>}
      </div>

      {pronto && (
        <dl className="resumo__tempo">
          <div><dt>Começa</dt><dd>{momentoDe(comeca)}</dd></div>
          {loop ? <div><dt>Repete</dt><dd>a cada {rotuloDeMinutos(intervalo)}</dd></div>
            : resumo.duracaoMin > 0 && <div><dt>Termina</dt><dd>{momentoDe(resumo.terminaEm)}<small> · {rotuloDeMinutos(resumo.duracaoMin)}</small></dd></div>}
        </dl>
      )}

      <ul className="resumo__passos" aria-label="O que já está pronto">
        {passos.map(({ onde, rotulo, estado }) => {
          const Icone = ICONES[estado];
          return <li key={onde}><button type="button" data-estado={estado} onClick={() => aoIr(onde)}><Icone size={13} strokeWidth={estado === 'ok' ? 3 : 2} aria-hidden="true" />{rotulo}</button></li>;
        })}
      </ul>

      {recados.length > 0 && (
        <ul className="resumo__recados">
          {recados.map(a => <li key={a.texto} data-nivel={a.nivel}><button type="button" onClick={() => aoIr(a.onde)}>{a.texto}</button></li>)}
        </ul>
      )}
    </div>
  );
}

export function BotaoDePublicar({ tarefa, enviado, agendado, quantas }) {
  const enviando = tarefa?.fase === 'rodando';
  const Icone = enviado ? Check : agendado ? CalendarClock : Send;
  return (
    <Button type="submit" variant="primary" className="botao-publicar" loading={enviando} data-enviado={enviado || undefined}>
      {enviando ? `Enviando…${tarefa.pct != null ? ` ${tarefa.pct}%` : ''}` : <><Icone size={17} aria-hidden="true" />{enviado ? 'Enviado!' : agendado ? 'Agendar' : 'Publicar agora'}{quantas > 1 && !enviado && <span>{quantas.toLocaleString('pt-BR')}</span>}</>}
    </Button>
  );
}
