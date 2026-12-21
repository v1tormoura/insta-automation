/**
 * Button — o botão do design system, sobre as classes `.mf-btn*` que já
 * existiam em ponte.css (usadas à mão em 3 páginas) mas nunca tiveram um
 * componente por trás. Sem ele, cada tela escrevia a própria combinação de
 * classes e o próprio spinner de carregamento — e a mesma tela às vezes
 * escrevia dois jeitos diferentes de desabilitar durante o carregamento.
 *
 * `loading` desabilita o botão e troca o conteúdo pelo spinner: o rótulo
 * continua no DOM (via `aria-busy`, não removido), para o texto não pular de
 * tamanho nem o leitor de tela perder o nome do botão no meio da ação.
 */
const VARIANTES = ['primary', 'secondary', 'ghost', 'danger'];

export default function Button({
  children, variant = 'secondary', size, icon = false, loading = false,
  disabled = false, type = 'button', className = '', ...props
}) {
  const v = VARIANTES.includes(variant) ? variant : 'secondary';
  const classes = [
    'mf-btn', `mf-btn--${v}`,
    size === 'sm' && 'mf-btn--sm',
    icon && 'mf-btn--icon',
    className,
  ].filter(Boolean).join(' ');

  return (
    <button type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {loading && <span className="mf-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
