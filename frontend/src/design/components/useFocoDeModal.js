import { useEffect, useRef } from 'react';

/**
 * Mecânica de foco compartilhada por Dialog e Drawer: prender o Tab dentro
 * da caixa, Esc fecha, devolver o foco a quem abriu. Extraída do Dialog
 * original quando o Drawer precisou do mesmo comportamento — duplicar essa
 * lógica é exatamente onde um foco mal preso passa despercebido numa cópia
 * e não na outra.
 */
export default function useFocoDeModal(open, onClose, caixaRef) {
  const focoAnterior = useRef(null);
  /* `onClose` quase sempre chega como uma função nova a cada render de quem
     abriu o Dialog (uma declaração comum dentro do componente, sem
     useCallback) — e digitar num campo controlado do formulário dispara
     esse re-render a cada tecla. Se `onClose` estivesse nas dependências do
     efeito abaixo, ele recriava o CLEANUP e o efeito a cada letra — e o
     cleanup devolve o foco a quem tinha antes de abrir, tirando o foco do
     campo no meio da digitação. Por isso a versão mais recente mora numa
     ref: o efeito só reage a `open` de verdade abrir/fechar. */
  const aoFechar = useRef(onClose);
  aoFechar.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    focoAnterior.current = document.activeElement;
    /* Foco vai pro CONTAINER (tabIndex=-1 na caixa), não pro primeiro
       elemento focável — esse primeiro quase sempre é o X de fechar, por
       ser o primeiro botão no DOM. Pousar o foco nele faz o leitor de tela
       anunciar "Fechar" antes de qualquer coisa sobre o que abriu. Um
       elemento com `data-autofoco` continua tendo prioridade quando a tela
       pede isso de propósito. */
    const t = setTimeout(() => {
      const pedido = caixaRef.current?.querySelector('[data-autofoco]');
      (pedido || caixaRef.current)?.focus();
    }, 0);

    const aoTeclar = e => {
      if (e.key === 'Escape') { e.preventDefault(); aoFechar.current?.(); return; }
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
  }, [open, caixaRef]);
}
