import { Check, Clock } from 'lucide-react';
import { corDoGrupo, publicouHoje } from '../../services/gruposDeContas';
import { horaDe, plural } from '../../utils/fila';
import './contas.css';

/** O quadrado da cor e o nome do grupo: a cor nunca vai sozinha. */
export function MarcaDoGrupo({ grupo, children }) {
  return (
    <span className="grupo-marca" style={{ '--grupo': corDoGrupo(grupo) }}>
      <i aria-hidden="true" /><span className="mf-trunc">{children ?? grupo.nome}</span>
    </span>
  );
}

/** Já publicou hoje? A hora da última, ou o que ainda está na fila para hoje. */
export function SeloDeHoje({ conta, curto = false }) {
  const { publicadas = 0, ultima, naFila = 0 } = conta.hoje || {};
  const fila = naFila ? `${naFila} na fila` : '';
  if (publicouHoje(conta)) {
    const hora = horaDe(ultima);
    return (
      <span className="selo-hoje" data-estado="publicou" title={`${plural(publicadas, 'publicação', 'publicações')} hoje${hora ? `, a última às ${hora}` : ''}${fila ? ` · ${fila} para hoje` : ''}`}>
        <Check size={11} strokeWidth={3} aria-hidden="true" />
        {curto ? `hoje ${hora}` : [`Publicou hoje${publicadas > 1 ? ` ${publicadas}×` : ''}`, hora, fila].filter(Boolean).join(' · ')}
      </span>
    );
  }
  if (naFila) {
    return (
      <span className="selo-hoje" data-estado="fila" title={`Ainda não publicou hoje · ${fila} para hoje`}>
        <Clock size={11} aria-hidden="true" />{curto ? fila : `Na fila hoje · ${naFila}`}
      </span>
    );
  }
  return curto ? null : <span className="selo-hoje">Não publicou hoje</span>;
}
