import { useRef } from 'react';
import { X } from 'lucide-react';
import PortalModal from '../../components/PortalModal';
import useFocoDeModal from './useFocoDeModal';
import './Drawer.css';

/**
 * Drawer — painel que desliza da borda da tela, para conteúdo que a pessoa
 * consulta ao lado do que estava vendo (filtros, detalhes de uma conta,
 * configuração rápida), diferente de Dialog: o Dialog INTERROMPE (ocupa o
 * centro, pede atenção total); o Drawer ACOMPANHA (a lista ou o painel por
 * trás continua visível e no lugar).
 *
 * Mesma mecânica de foco do Dialog (função extraída pra `useFocoDeModal`,
 * usada pelos dois) — só a entrada/saída visual muda.
 */
export default function Drawer({
  open, onClose, title, children, footer, side = 'right', width = 400, labelledBy, describedBy,
}) {
  const caixaRef = useRef(null);
  useFocoDeModal(open, onClose, caixaRef);

  if (!open) return null;

  return (
    <PortalModal>
      <div className="mf-drawer__fundo" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
        <div className="mf-drawer" data-lado={side} style={{ '--mf-drawer-w': `${width}px`, outline: 'none' }}
          role="dialog" aria-modal="true" tabIndex={-1}
          aria-labelledby={labelledBy || (title ? 'mf-drawer-titulo' : undefined)} aria-describedby={describedBy} ref={caixaRef}>
          {title && (
            <div className="mf-drawer__topo">
              <h2 id="mf-drawer-titulo" className="mf-drawer__titulo">{title}</h2>
              <button type="button" className="mf-drawer__fechar" aria-label="Fechar" onClick={onClose}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="mf-drawer__corpo">{children}</div>
          {footer && <div className="mf-drawer__rodape">{footer}</div>}
        </div>
      </div>
    </PortalModal>
  );
}
