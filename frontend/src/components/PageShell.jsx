import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { usePaginaAtual } from './paginaAtual';

/**
 * PageShell — cabeçalho comum às páginas.
 *
 * Props (as antigas continuam iguais — as páginas dependem desta assinatura):
 *  icon      — elemento React
 *  title     — string
 *  subtitle  — string
 *  accent    — 'cyan' | 'purple' | 'gold' | 'green' | 'pink' | 'orange'
 *  actions   — ReactNode, botões à direita
 *  children  — conteúdo abaixo do cabeçalho
 * Novas, opcionais:
 *  eyebrow   — texto acima do título no lugar da trilha do menu
 *  meta      — linha extra abaixo do subtítulo (ex.: a versão no ar)
 */

/* O `accent` do tema antigo era uma cor solta por página, escolhida no olho.
   Aqui cada valor passa a apontar para o módulo correspondente do sistema, o
   que faz a cor do cabeçalho bater com a do item aceso na barra lateral. As
   chaves antigas continuam válidas para não obrigar as páginas a mudar. */
const MODULO = {
  cyan:   'contas',
  purple: 'publicar',
  pink:   'campanhas',
  gold:   'jobs',
  orange: 'jobs',
  green:  'metricas',
};

const Seta = () => (
  <svg className="mf-page-head__sep" width="12" height="12" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/**
 * Só o cabeçalho, para as páginas que montam o próprio contêiner (Diagnóstico,
 * Minha conta, Presell, Dashboard). Mesmo visual do PageShell, sem o envelope.
 */
export function CabecalhoDePagina({ icon, title, subtitle, actions, eyebrow, meta, accent = 'cyan', className = '', testId }) {
  const mod = MODULO[accent] || 'contas';
  const pagina = usePaginaAtual();
  const ref = useRef(null);
  const quadro = useRef(0);

  /* A luz que segue o ponteiro. Escreve duas variáveis CSS direto no
     elemento, uma vez por quadro, sem estado do React: mexer o mouse por
     cima do cabeçalho não renderiza nada de novo. */
  const mover = e => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const el = ref.current, x = e.clientX, y = e.clientY;
    cancelAnimationFrame(quadro.current);
    quadro.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--luz-x', `${x - r.left}px`);
      el.style.setProperty('--luz-y', `${y - r.top}px`);
    });
  };

  /* A trilha: Início › grupo do menu › item aceso. Numa rota fora do menu
     sobra Início › título. `eyebrow` substitui a trilha quando a página tem
     algo mais útil a dizer ali. */
  const atual = pagina?.label || title;
  const trilha = pagina?.grupo && pagina.grupo.toLocaleLowerCase('pt-BR') !== String(atual).toLocaleLowerCase('pt-BR')
    ? [pagina.grupo] : [];

  return (
    <motion.header
      ref={ref}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: .35, ease: [.22, 1, .36, 1] }}
      className={`mf-page-head ${className}`.trim()}
      style={{ '--mf-mod': `var(--mf-mod-${mod})` }}
      onPointerMove={mover}
      data-testid={testId}
    >
      {/* Efeitos de fundo: grade, feixe que corre pela borda de cima, luz do
          ponteiro e o ícone da página grande e apagado no canto. Tudo
          decorativo — fora da árvore de acessibilidade. */}
      <span className="mf-page-head__fx" aria-hidden>
        <span className="mf-page-head__grade" />
        <span className="mf-page-head__luz" />
        <span className="mf-page-head__feixe" />
        {icon && <span className="mf-page-head__marca">{icon}</span>}
      </span>

      <div className="mf-page-head__corpo">
        {icon && <span className="mf-page-head__ico">{icon}</span>}

        <div className="mf-page-head__txt">
          {eyebrow ? (
            <p className="mf-page-head__trilha mf-page-head__trilha--rotulo">{eyebrow}</p>
          ) : (
            <nav className="mf-page-head__trilha" aria-label="Você está em">
              <Link to="/" className="mf-page-head__inicio">
                <img src="/ghostreels.svg" alt="" width="14" height="14" />
                Início
              </Link>
              {trilha.map(t => (
                <span key={t} className="mf-page-head__passo"><Seta />{t}</span>
              ))}
              {atual && (
                <span className="mf-page-head__passo" aria-current="page"><Seta />{atual}</span>
              )}
            </nav>
          )}
          {/* `text-wrap: balance` reparte um título de duas linhas em partes
              parecidas, em vez de deixar uma palavra órfã na segunda. */}
          <h1 className="mf-page-head__t">{title}</h1>
          {subtitle && <p className="mf-page-head__s">{subtitle}</p>}
          {meta && <div className="mf-page-head__meta">{meta}</div>}
        </div>

        {actions && <div className="mf-page-head__acts">{actions}</div>}
      </div>
    </motion.header>
  );
}

export default function PageShell({ icon, title, subtitle, accent = 'cyan', actions, eyebrow, meta, children }) {
  const mod = MODULO[accent] || 'contas';

  return (
    /* Sem `height:100%` e sem contêiner de rolagem próprio: quem rola é a
       janela, que é o comportamento que o usuário espera do gesto — e a
       barra lateral acompanha. O cabeçalho também ROLA com a página (o que
       fica fixo é a barra superior, com o menu, a busca e a sineta). */
    <div style={{ '--mf-mod': `var(--mf-mod-${mod})`, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <CabecalhoDePagina icon={icon} title={title} subtitle={subtitle} accent={accent}
        actions={actions} eyebrow={eyebrow} meta={meta} />

      <div className="ps-content" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--mf-5)', minWidth: 0 }}>
        {children}
      </div>
    </div>
  );
}
