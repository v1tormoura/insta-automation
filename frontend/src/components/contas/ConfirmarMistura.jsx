import ConfirmModal from '../ConfirmModal';
import { MarcaDoGrupo } from './SinaisDaConta';
import './contas.css';

/** A última pergunta antes de publicar em contas de grupos diferentes. */
export default function ConfirmarMistura({ grupos, aoConfirmar, aoCancelar }) {
  return (
    <ConfirmModal open={!!grupos} tone="primary" title={`Publicar em ${grupos?.length} grupos?`}
      message="As contas escolhidas são de grupos diferentes. Confira antes de enviar."
      detalhe={(
        <ul className="mistura">
          {(grupos || []).map(g => (
            <li key={g.id}><MarcaDoGrupo grupo={g} /><span>{g.contas.slice(0, 4).map(c => `@${c.username}`).join(', ')}{g.contas.length > 4 && ` e mais ${g.contas.length - 4}`}</span></li>
          ))}
        </ul>
      )}
      confirmLabel="Publicar em todas" cancelLabel="Voltar e conferir" onConfirm={aoConfirmar} onCancel={aoCancelar} />
  );
}
