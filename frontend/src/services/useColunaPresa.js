import { useCallback, useEffect, useRef } from 'react';

const RESPIRO = 12;

/**
 * Para uma coluna com `position: sticky; top: var(--preso)`: presa pelo topo
 * quando cabe na janela e pela base quando é mais alta que ela. Assim a coluna
 * mais curta acompanha a rolagem em vez de deixar um vão embaixo.
 *
 * @returns {[React.RefObject, (alvo: Element|null) => void]} [coluna, rolarAte]
 */
export function useColunaPresa() {
  const coluna = useRef(null);
  useEffect(() => {
    const el = coluna.current;
    if (!el) return undefined;
    const medir = () => {
      const barra = parseFloat(getComputedStyle(el).getPropertyValue('--mf-topbar')) || 64;
      el.style.setProperty('--preso', `${Math.round(Math.min(barra + RESPIRO, window.innerHeight - el.offsetHeight - RESPIRO))}px`);
    };
    const olho = new ResizeObserver(medir);
    olho.observe(el);
    window.addEventListener('resize', medir);
    return () => { olho.disconnect(); window.removeEventListener('resize', medir); };
  }, []);

  const rolarAte = useCallback(alvo => {
    const el = coluna.current;
    // Presa, a coluna faz o navegador mirar onde ela está agora, não o lugar dela.
    if (el) el.style.position = 'static';
    alvo?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (el) el.style.position = '';
  }, []);

  return [coluna, rolarAte];
}
