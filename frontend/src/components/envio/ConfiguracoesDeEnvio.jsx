import { ArrowDownUp, CalendarClock, Clock, Layers, Minus, Plus, Repeat, Shuffle, Users } from 'lucide-react';
import { Button, Switch } from '../../design/components';
import { DISTRIBUICOES, ORDENS, ORDENS_DO_UPLOAD, atalhosDeHorario, semearPersonalizada } from '../../services/planoDeEnvio';
import { momentoDe, paraCampoLocal } from '../../services/momento';
import EditorDeDistribuicao from './EditorDeDistribuicao';
import EscolhaDeTempo from './EscolhaDeTempo';
import Fichas from './Fichas';

const INICIOS = [
  { id: 'agora', rotulo: 'Agora' },
  { id: 'escolher', rotulo: 'Data e hora' },
  { id: 'sequencia', rotulo: 'Depois do último envio' },
  { id: 'emHoras', rotulo: 'Daqui a algumas horas' },
];
const INTERVALOS = [15, 30, 60, 120, 360, 1440];
const ENTRE_CONTAS = [1, 2, 5, 10, 30];

function Linha({ icone: Icone, titulo, sub, children }) {
  return (
    <div className="envio-linha">
      <div className="envio-linha__rotulo">
        <Icone size={15} aria-hidden="true" />
        <div>{titulo}{sub && <small>{sub}</small>}</div>
      </div>
      <div className="envio-linha__controle">{children}</div>
    </div>
  );
}

function Contador({ valor, minimo, maximo, onChange, rotulo }) {
  return (
    <div className="contador" role="group" aria-label={rotulo}>
      <Button variant="ghost" size="sm" icon aria-label="Menos" disabled={valor <= minimo} onClick={() => onChange(valor - 1)}><Minus size={14} /></Button>
      <output>{valor}</output>
      <Button variant="ghost" size="sm" icon aria-label="Mais" disabled={valor >= maximo} onClick={() => onChange(valor + 1)}><Plus size={14} /></Button>
    </div>
  );
}

function Quando({ modo, onModo, agendadoEm, onAgendadoEm, horas, onHoras, comeca, fimDaFila, temContas }) {
  return (
    <>
      <Fichas rotulo="Quando começar" opcoes={INICIOS} valor={modo} onChange={onModo} />
      {modo === 'escolher' && (
        <div className="envio-quando">
          <input className="inp" type="datetime-local" aria-label="Data e hora" value={agendadoEm} min={paraCampoLocal(new Date())} onChange={e => onAgendadoEm(e.target.value)} />
          <div className="atalhos" role="group" aria-label="Atalhos de horário">
            {atalhosDeHorario().map(([rotulo, d]) => {
              const v = paraCampoLocal(d);
              return <button key={rotulo} type="button" aria-pressed={agendadoEm === v} onClick={() => onAgendadoEm(v)}>{rotulo}</button>;
            })}
          </div>
        </div>
      )}
      {modo === 'emHoras' && (
        <div className="envio-quando">
          <Contador rotulo="Daqui a quantas horas" valor={horas} minimo={1} maximo={72} onChange={onHoras} />
          <span>{horas === 1 ? 'hora' : 'horas'}</span>
        </div>
      )}
      {modo === 'sequencia' && (
        <p className="envio-nota">
          {!temContas ? 'Escolha as contas para ver quando começa.'
            : fimDaFila.carregando ? 'Procurando o último envio dessas contas…'
              : fimDaFila.envio ? <>Começa {momentoDe(comeca)}, depois de <strong>{fimDaFila.envio.nome}</strong>.</>
                : 'Nada na fila dessas contas: começa agora.'}
        </p>
      )}
    </>
  );
}

/** Quando, de quanto em quanto tempo e para quem. Só aparece o que muda este envio. */
export default function ConfiguracoesDeEnvio({
  inicio, intervalo, onIntervalo, entreContas, onEntreContas, porRodada, onPorRodada,
  distribuicao, onDistribuicao, personalizadas, onPersonalizadas, ordem, onOrdem, doUpload, loop, onLoop,
  itens, contas, porConta,
}) {
  const ids = contas.map(c => String(c.id));
  const variasMidias = itens.length > 1;
  const variasContas = ids.length > 1;
  const modo = DISTRIBUICOES.find(d => d.id === distribuicao) || DISTRIBUICOES[0];

  const trocarDistribuicao = id => {
    if (id === 'personalizada' && !Object.keys(personalizadas).length) {
      onPersonalizadas(semearPersonalizada(itens, ids, distribuicao === 'deslocado' ? 'todas' : distribuicao));
    }
    onDistribuicao(id);
  };

  return (
    <div className="envio-linhas" data-testid="configuracoes-de-envio">
      <Linha icone={CalendarClock} titulo="Começar"><Quando {...inicio} temContas={ids.length > 0} /></Linha>

      <Linha icone={Clock} titulo="Intervalo" sub="entre os posts da conta">
        <EscolhaDeTempo rotulo="Intervalo entre posts" nenhum="Sem intervalo" opcoes={INTERVALOS} valor={intervalo} onChange={onIntervalo} />
      </Linha>

      {variasContas && (
        <Linha icone={Users} titulo="Entre contas" sub="de uma para a próxima">
          <EscolhaDeTempo rotulo="Intervalo entre contas" nenhum="Todas juntas" opcoes={ENTRE_CONTAS} valor={entreContas} onChange={onEntreContas} maximo={1440} />
        </Linha>
      )}

      {variasContas && itens.length > 0 && (
        <Linha icone={Shuffle} titulo="Divisão" sub="quem posta o quê">
          <Fichas rotulo="Divisão entre as contas" opcoes={DISTRIBUICOES} valor={modo.id} onChange={trocarDistribuicao} />
          <p className="envio-nota">
            {modo.dica}
            {['rodizio', 'blocos'].includes(modo.id) && contas.slice(0, 8).map(c => <span key={c.id}> @{c.username} <strong>{porConta.get(String(c.id)) || 0}</strong></span>)}
          </p>
          {modo.id === 'personalizada' && <EditorDeDistribuicao itens={itens} contas={contas} personalizadas={personalizadas} onChange={onPersonalizadas} />}
        </Linha>
      )}

      {variasMidias && (
        <Linha icone={ArrowDownUp} titulo="Ordem" sub="das mídias">
          <Fichas rotulo="Ordem das mídias" opcoes={doUpload ? ORDENS_DO_UPLOAD : ORDENS}
            valor={doUpload && ordem !== 'embaralhar' ? 'selecao' : ordem} onChange={onOrdem} />
        </Linha>
      )}

      {variasMidias && (
        <Linha icone={Layers} titulo="Posts por vez" sub="em cada conta">
          <Contador rotulo="Posts por vez" valor={porRodada} minimo={1} maximo={itens.length} onChange={onPorRodada} />
        </Linha>
      )}

      <Linha icone={Repeat} titulo="Repetir sempre" sub="recomeça quando acabar">
        <Switch checked={loop} onChange={onLoop} label="Repetir sempre" />
      </Linha>
    </div>
  );
}
