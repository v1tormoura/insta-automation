import { useEffect, useRef } from 'react';

/**
 * Para uma lateral presa no topo: `--altura` é o que sobra da janela abaixo
 * dela. Começa menor, sob o cabeçalho da página, e cresce quando ele rola para
 * fora; com altura fixa, ou o botão nascia fora da tela ou sobrava vazio.
 *
 * @returns {[React.RefObject, React.RefObject]} [contêiner, lateral]
 */
export function useAlturaVisivel() {
  const conteiner = useRef(null);
  const lateral = useRef(null);
  useEffect(() => {
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      if (!conteiner.current || !lateral.current) return;
      const preso = parseFloat(getComputedStyle(lateral.current).top) || 0;
      const topo = Math.max(conteiner.current.getBoundingClientRect().top, preso);
      lateral.current.style.setProperty('--altura', `${Math.round(window.innerHeight - topo)}px`);
    };
    const agendar = () => { quadro ||= requestAnimationFrame(medir); };
    const olho = new ResizeObserver(agendar);
    olho.observe(document.body);
    // `capture`: quem rola pode ser um contêiner, e o evento de rolagem não borbulha.
    document.addEventListener('scroll', agendar, { capture: true, passive: true });
    window.addEventListener('resize', agendar);
    agendar();
    return () => {
      cancelAnimationFrame(quadro);
      olho.disconnect();
      document.removeEventListener('scroll', agendar, { capture: true });
      window.removeEventListener('resize', agendar);
    };
  }, []);
  return [conteiner, lateral];
}
