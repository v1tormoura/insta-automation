import { FolderPlus, Pencil, Send } from 'lucide-react';
import { Button } from '../../design/components';
import { SEM_GRUPO, TODAS, contasDoGrupo, resumoDoDia } from '../../services/gruposDeContas';
import { plural } from '../../utils/fila';
import { MarcaDoGrupo } from './SinaisDaConta';
import './contas.css';

/** As abas dos grupos. `aoCriar` só existe em Contas: nos seletores é só filtro. */
export function AbasDeGrupos({ contas, grupos, ativo, aoTrocar, aoCriar }) {
  const semGrupo = contasDoGrupo(contas, SEM_GRUPO).length;
  const abas = [
    { id: TODAS, rotulo: 'Todas', n: contas.length },
    ...grupos.map(g => ({ id: g.id, rotulo: <MarcaDoGrupo grupo={g} />, n: contasDoGrupo(contas, g.id).length })),
    ...(semGrupo ? [{ id: SEM_GRUPO, rotulo: 'Sem grupo', n: semGrupo }] : []),
  ];
  return (
    <div className="grupos-abas" role="group" aria-label="Grupos de contas">
      {abas.map(a => (
        <button key={a.id} type="button" aria-pressed={ativo === a.id} onClick={() => aoTrocar(a.id)}>
          {a.rotulo}<b>{a.n}</b>
        </button>
      ))}
      {aoCriar && <button type="button" className="grupos-abas__novo" onClick={aoCriar}><FolderPlus size={13} aria-hidden="true" /> Novo grupo</button>}
    </div>
  );
}

/** Contas: as abas e, embaixo, como está o dia do grupo aberto. */
export default function BarraDeGrupos({ contas, grupos, ativo, aoTrocar, aoCriar, aoEditar, aoPostar }) {
  if (!contas.length) return null;
  const grupo = grupos.find(g => g.id === ativo);
  const dia = resumoDoDia(contasDoGrupo(contas, ativo));
  const semNada = dia.faltam - dia.naFila;
  const semConexao = semNada - dia.paraPostar.length;
  return (
    <section className="grupos" aria-label="Grupos e publicações de hoje">
      {grupos.length
        ? <AbasDeGrupos contas={contas} grupos={grupos} ativo={ativo} aoTrocar={aoTrocar} aoCriar={aoCriar} />
        : (
          <div className="grupos__convite">
            <p><strong>Separe suas contas em grupos</strong> Por cliente, nicho ou loja. Na hora de postar você escolhe o grupo e não mistura as contas.</p>
            <Button variant="primary" size="sm" onClick={aoCriar}><FolderPlus size={14} /> Criar grupo</Button>
          </div>
        )}
      <div className="grupos__dia">
        <div className="grupos__placar">
          <span><strong>{dia.publicaram}</strong> de {plural(dia.total, 'conta já publicou', 'contas já publicaram')} hoje</span>
          <div className="grupos__trilho" role="img" aria-label={`${dia.publicaram} publicaram, ${dia.naFila} na fila, ${semNada} sem nada hoje`}>
            <i data-estado="publicou" style={{ flexGrow: dia.publicaram }} />
            <i data-estado="fila" style={{ flexGrow: dia.naFila }} />
            <i style={{ flexGrow: semNada }} />
          </div>
          <span className="grupos__legenda">
            {dia.naFila > 0 && <em data-estado="fila">{dia.naFila} na fila para hoje</em>}
            {semNada > 0 && <em>{semNada} sem nada hoje{semConexao > 0 && ` (${semConexao} para reconectar)`}</em>}
          </span>
        </div>
        <div className="grupos__acoes">
          {grupo && <Button variant="ghost" size="sm" onClick={() => aoEditar(grupo)}><Pencil size={13} /> Editar grupo</Button>}
          {dia.paraPostar.length > 0 && (
            <Button size="sm" onClick={() => aoPostar(dia.paraPostar)}>
              <Send size={13} /> {dia.paraPostar.length === 1 ? 'Postar na que falta' : `Postar nas ${dia.paraPostar.length} que faltam`}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
