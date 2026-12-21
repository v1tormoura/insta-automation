import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import PortalModal from '../../components/PortalModal';
import './Dialog.css';

/**
 * Dialog — o diálogo genérico do design system (formulário, seletor, painel
 * de configuração), para conteúdo arbitrário. `ConfirmModal` continua à
 * parte: ele resolve uma pergunta de sim/não com hierarquia própria entre os
 * botões, e esse não é o trabalho deste componente.
 *
 * O que os dois têm em comum — prender o Tab dentro da caixa, Esc fecha,
 * devolver o foco a quem abriu, nascer num portal para escapar do bug de
 * `container-type`/`transform` ancestral — está aqui uma vez só; antes de
 * existir, cada modal da tela que reimplementasse diálogo (seletor de
 * biblioteca, legenda por IA, dois fatores…) precisava escrever de novo essa
 * mecânica, e é exatamente onde um foco mal preso passa despercebido.
 */
export default function Dialog({
  open, onClose, title, children, footer, width = 520, labelledBy, describedBy,
}) {
  const caixaRef = useRef(null);
  const focoAnterior = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    focoAnterior.current = document.activeElement;
    /* Foco vai pro CONTAINER (tabIndex=-1 abaixo), não pro primeiro elemento
       focável — esse primeiro quase sempre é o X de fechar, por ser o
       primeiro botão no DOM. Pousar o foco nele faz o leitor de tela
       anunciar "Fechar" antes de qualquer coisa sobre o que abriu, e quem
       usa teclado começa a tabular a partir de uma ação que não pediu. Um
       elemento com `data-autofoco` (ex.: o campo de busca de um seletor)
       continua tendo prioridade quando a tela pede isso de propósito. */
    const t = setTimeout(() => {
      const pedido = caixaRef.current?.querySelector('[data-autofoco]');
      (pedido || caixaRef.current)?.focus();
    }, 0);

    const aoTeclar = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose?.(); return; }
      if (e.key !== 'Tab') return;
      const focaveis = caixaRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focaveis?.length) return;
      const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener('keydown', aoTeclar);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', aoTeclar);
      focoAnterior.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <PortalModal>
      <div className="mf-dialog__fundo" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
        <div className="mf-dialog" style={{ '--mf-dialog-w': `${width}px`, outline: 'none' }} role="dialog" aria-modal="true" tabIndex={-1}
          aria-labelledby={labelledBy || (title ? 'mf-dialog-titulo' : undefined)} aria-describedby={describedBy} ref={caixaRef}>
          {title && (
            <div className="mf-dialog__topo">
              <h2 id="mf-dialog-titulo" className="mf-dialog__titulo">{title}</h2>
              <button type="button" className="mf-dialog__fechar" aria-label="Fechar" onClick={onClose}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="mf-dialog__corpo">{children}</div>
          {footer && <div className="mf-dialog__rodape">{footer}</div>}
        </div>
      </div>
    </PortalModal>
  );
}
