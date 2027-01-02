import { useState } from 'react';
import { CalendarClock, Clock, Layers, Minus, Plus, Shuffle, Users } from 'lucide-react';
import { Button, Dialog, Select } from '../../design/components';
import { DISTRIBUICOES, atalhosDeHorario, semearPersonalizada } from '../../services/planoDeEnvio';
import { momentoDe, paraCampoLocal } from '../../services/momento';
import EditorDeDistribuicao from './EditorDeDistribuicao';
import EscolhaDeTempo from './EscolhaDeTempo';
import Linha from './Linha';

const INICIOS = [
  { value: 'agora', label: 'Agora' },
  { value: 'escolher', label: 'Data e hora' },
  { value: 'sequencia', label: 'Após o último envio' },
  { value: 'emHoras', label: 'Daqui a X horas' },
];
const INTERVALOS = [15, 30, 60, 120, 360, 1440];
const ENTRE_CONTAS = [1, 2, 5, 10, 30];

function Contador({ valor, minimo, maximo, onChange, rotulo }) {
  return (
    <div className="contador" role="group" aria-label={rotulo}>
      <Button variant="ghost" size="sm" icon aria-label="Menos" disabled={valor <= minimo} onClick={() => onChange(valor - 1)}><Minus size={14} /></Button>
      <output>{valor}</output>
      <Button variant="ghost" size="sm" icon aria-label="Mais" disabled={valor >= maximo} onClick={() => onChange(valor + 1)}><Plus size={14} /></Button>
    </div>
  );
}

/** O que cada jeito de começar ainda precisa saber (ou contar). */
function DetalheDoInicio({ modo, agendadoEm, onAgendadoEm, horas, onHoras, comeca, fimDaFila, temContas }) {
  if (modo === 'escolher') {
    return (
      <>
        <input className="inp" type="datetime-local" aria-label="Data e hora" value={agendadoEm} min={paraCampoLocal(new Date())} onChange={e => onAgendadoEm(e.target.value)} />
        <div className="atalhos" role="group" aria-label="Atalhos de horário">
          {atalhosDeHorario().map(([rotulo, d]) => {
            const v = paraCampoLocal(d);
            return <button key={rotulo} type="button" aria-pressed={agendadoEm === v} onClick={() => onAgendadoEm(v)}>{rotulo}</button>;
          })}
        </div>
      </>
    );
  }
  if (modo === 'emHoras') {
    return <div className="ajuste__horas"><Contador rotulo="Daqui a quantas horas" valor={horas} minimo={1} maximo={72} onChange={onHoras} />{horas === 1 ? 'hora' : 'horas'}</div>;
  }
  return (
    <p className="envio-nota">
      {!temContas ? 'Escolha as contas para ver quando começa.'
        : fimDaFila.carregando ? 'Procurando o último envio dessas contas…'
          : fimDaFila.envio ? <>Começa {momentoDe(comeca)}, depois de <strong>{fimDaFila.envio.nome}</strong>.</>
            : 'Nada na fila dessas contas: começa agora.'}
    </p>
  );
}

/** Quando, de quanto em quanto tempo e para quem. Só aparece o que muda este envio. */
export default function ConfiguracoesDeEnvio({
  inicio, intervalo, onIntervalo, entreContas, onEntreContas, porRodada, onPorRodada,
  distribuicao, onDistribuicao, personalizadas, onPersonalizadas, itens, contas, porConta,
}) {
  const [editando, setEditando] = useState(false);
  const ids = contas.map(c => String(c.id));
  const variasContas = ids.length > 1;
  const modo = DISTRIBUICOES.find(d => d.id === distribuicao) || DISTRIBUICOES[0];

  const trocarDistribuicao = id => {
    if (id === 'personalizada' && !Object.keys(personalizadas).length) {
      onPersonalizadas(semearPersonalizada(itens, ids, distribuicao === 'deslocado' ? 'todas' : distribuicao));
    }
    onDistribuicao(id);
    // O menu, ao fechar, devolve o foco ao botão dele; a janela abre depois disso para ficar com o foco.
    if (id === 'personalizada') setTimeout(() => setEditando(true), 50);
  };

  return (
    <div className="ajustes" data-testid="configuracoes-de-envio">
      <Linha icone={CalendarClock} titulo="Começar" detalhe={inicio.modo !== 'agora' && <DetalheDoInicio {...inicio} temContas={ids.length > 0} />}>
        <Select aria-label="Quando começar" options={INICIOS} value={inicio.modo} onValueChange={inicio.onModo} />
      </Linha>

      <Linha icone={Clock} titulo="Intervalo" sub="entre os posts">
        <EscolhaDeTempo rotulo="Intervalo entre posts" nenhum="Sem intervalo" opcoes={INTERVALOS} valor={intervalo} onChange={onIntervalo} />
      </Linha>

      {variasContas && (
        <Linha icone={Users} titulo="Entre contas" sub="de uma para a outra">
          <EscolhaDeTempo rotulo="Intervalo entre contas" nenhum="Todas juntas" opcoes={ENTRE_CONTAS} valor={entreContas} onChange={onEntreContas} maximo={1440} />
        </Linha>
      )}

      {variasContas && itens.length > 0 && (
        <Linha icone={Shuffle} titulo="Divisão" sub="quem posta o quê" detalhe={modo.id !== 'todas' && (
          <>
            <p className="envio-nota">
              {modo.id !== 'personalizada' && modo.dica}
              {['rodizio', 'blocos', 'personalizada'].includes(modo.id) && contas.slice(0, 8).map(c => <span key={c.id}> @{c.username} <strong>{porConta.get(String(c.id)) || 0}</strong></span>)}
            </p>
            {modo.id === 'personalizada' && <Button size="sm" onClick={() => setEditando(true)}>Mudar as contas de cada mídia</Button>}
          </>
        )}>
          <Select aria-label="Divisão entre as contas" options={DISTRIBUICOES.map(d => ({ value: d.id, label: d.rotulo }))} value={modo.id} onValueChange={trocarDistribuicao} />
        </Linha>
      )}

      {itens.length > 1 && (
        <Linha icone={Layers} titulo="Posts por vez" sub="em cada conta">
          <Contador rotulo="Posts por vez" valor={porRodada} minimo={1} maximo={itens.length} onChange={onPorRodada} />
        </Linha>
      )}

      <Dialog open={editando} onClose={() => setEditando(false)} title="Quem posta cada mídia" width={640}
        footer={<Button variant="primary" onClick={() => setEditando(false)}>Pronto</Button>}>
        <EditorDeDistribuicao itens={itens} contas={contas} personalizadas={personalizadas} onChange={onPersonalizadas} />
      </Dialog>
    </div>
  );
}
