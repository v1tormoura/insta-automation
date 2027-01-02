import { AlertTriangle, CalendarClock, Check, Circle, Send, XCircle } from 'lucide-react';
import { Button } from '../../design/components';
import { momentoDe } from '../../services/momento';
import { rotuloDeMinutos } from '../../services/planoDeEnvio';
import { plural } from '../../utils/fila';

const ICONES = { falta: Circle, erro: XCircle, aviso: AlertTriangle };

/** Quantas publicações saem, de quando a quando, e o que ainda falta. */
export default function ResumoDoEnvio({ resumo, midias, contas, loop, intervalo, comeca, achados, aoIr }) {
  const pronto = midias > 0 && contas > 0;
  return (
    <div className="resumo">
      {pronto && (
        <>
          <div className="resumo__total" data-testid="total-do-envio">
            <strong>{loop ? '∞' : resumo.publicacoes.toLocaleString('pt-BR')}</strong>
            <span>{loop || resumo.publicacoes !== 1 ? 'publicações' : 'publicação'}<small>{plural(midias, 'mídia', 'mídias')} · {plural(contas, 'conta', 'contas')}</small></span>
          </div>
          <dl className="resumo__tempo">
            <div><dt>Começa</dt><dd>{momentoDe(comeca)}</dd></div>
            {loop ? <div><dt>Repete</dt><dd>a cada {rotuloDeMinutos(intervalo)}</dd></div>
              : resumo.duracaoMin > 0 && <div><dt>Termina</dt><dd title={`Dura ${rotuloDeMinutos(resumo.duracaoMin)}`}>{momentoDe(resumo.terminaEm)}</dd></div>}
          </dl>
        </>
      )}
      <ul className="pendencias" aria-label="Conferência do envio">
        {achados.map(a => {
          const Icone = ICONES[a.nivel];
          return <li key={a.texto}><button type="button" data-estado={a.nivel} onClick={() => aoIr(a.onde)}><Icone size={14} aria-hidden="true" />{a.texto}</button></li>;
        })}
        {!achados.length && <li data-estado="ok"><Check size={14} strokeWidth={3} aria-hidden="true" />Tudo pronto para publicar</li>}
      </ul>
    </div>
  );
}

/** `curto`: o do cabeçalho da página, sem a contagem. */
export function BotaoDePublicar({ tarefa, enviado, agendado, quantas, curto = false, ...resto }) {
  const enviando = tarefa?.fase === 'rodando';
  const Icone = enviado ? Check : agendado ? CalendarClock : Send;
  return (
    <Button type="submit" variant="primary" className={curto ? undefined : 'botao-publicar'} loading={enviando} data-enviado={enviado || undefined} {...resto}>
      {enviando ? `Enviando…${tarefa.pct != null ? ` ${tarefa.pct}%` : ''}` : <><Icone size={17} aria-hidden="true" />{enviado ? 'Enviado!' : agendado ? 'Agendar' : 'Publicar agora'}{!curto && quantas > 1 && !enviado && <span>{quantas.toLocaleString('pt-BR')}</span>}</>}
    </Button>
  );
}
