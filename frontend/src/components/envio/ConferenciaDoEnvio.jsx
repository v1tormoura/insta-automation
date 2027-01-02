import { AlertTriangle, Check, Circle, XCircle } from 'lucide-react';

const ICONES = { ok: Check, falta: Circle, erro: XCircle, aviso: AlertTriangle };
const PIOR = ['erro', 'falta', 'aviso'];

/**
 * Parte por parte, o que está pronto e o que ainda precisa de atenção.
 * @param {{onde: string, rotulo: string, pronto: string}[]} passos — `pronto` é o que se lê quando está tudo certo
 */
export default function ConferenciaDoEnvio({ passos, achados, aoIr }) {
  return (
    <ul className="conferencia" aria-label="Conferência do envio">
      {passos.map(({ onde, rotulo, pronto }) => {
        const daqui = achados.filter(a => a.onde === onde);
        const estado = PIOR.find(n => daqui.some(a => a.nivel === n)) || 'ok';
        const Icone = ICONES[estado];
        return (
          <li key={onde}>
            <button type="button" data-estado={estado} onClick={() => aoIr(onde)}>
              <span className="conferencia__ico"><Icone size={13} strokeWidth={estado === 'ok' ? 3 : 2.2} aria-hidden="true" /></span>
              <span className="conferencia__txt">
                <strong>{rotulo}</strong>
                {daqui.length ? daqui.map(a => <small key={a.texto}>{a.texto}</small>) : <small>{pronto}</small>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
