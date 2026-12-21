/**
 * Badge — indicador de status (não clicável; para isso existe o Chip),
 * sobre `.mf-badge`, que já tinha as quatro cores semânticas prontas em
 * ponte.css mas nenhum componente usando — só um arquivo (FilaDePostagens)
 * tinha descoberto a classe.
 *
 * `dot` pulsa sozinho quando `tone="info"` — é o aviso de "isto está
 * processando agora", já resolvido no CSS; o componente só precisa decidir
 * se mostra a bolinha.
 */
const TONS = ['neutral', 'success', 'warning', 'danger', 'info'];

export default function Badge({ children, tone = 'neutral', dot = false, className = '' }) {
  const t = TONS.includes(tone) ? tone : 'neutral';
  return (
    <span className={`mf-badge ${className}`.trim()} data-tone={t === 'neutral' ? undefined : t}>
      {dot && <span className="mf-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
