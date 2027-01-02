import { CalendarClock, Check, Send } from 'lucide-react';
import { Button } from '../../design/components';
import { momentoDe } from '../../services/momento';
import { rotuloDeMinutos } from '../../services/planoDeEnvio';
import { plural } from '../../utils/fila';

/** Quantas publicações saem, e de quando a quando. */
export default function ResumoDoEnvio({ resumo, midias, contas, loop, intervalo, comeca }) {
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
