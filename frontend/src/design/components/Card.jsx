/**
 * Card — o cartão do design system, sobre `.mf-card` (já usado à mão em 15
 * páginas) e `.mf-card__body` (o respiro interno padrão).
 *
 * `hover` liga `.mf-card--hover` (sobe 2px e troca a sombra no `:hover`) —
 * só faz sentido quando o cartão inteiro é clicável; um cartão que só exibe
 * dado não deveria reagir ao mouse passar por cima.
 *
 * Sem `Card.Header` de propósito: o cabeçalho de cartão do produto já é
 * `TituloDeCartao` (components/TituloDeCartao.jsx), usado em todas as
 * páginas — duplicar aqui criaria dois jeitos de fazer a mesma coisa.
 */
export default function Card({ children, hover = false, as: As = 'div', className = '', ...props }) {
  const classes = ['mf-card', hover && 'mf-card--hover', className].filter(Boolean).join(' ');
  return <As className={classes} {...props}>{children}</As>;
}

Card.Body = function CardBody({ children, className = '', ...props }) {
  return <div className={`mf-card__body ${className}`.trim()} {...props}>{children}</div>;
};
