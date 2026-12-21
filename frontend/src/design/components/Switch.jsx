/**
 * Switch — o liga/desliga deslizante do design system.
 *
 * Existia copiado à mão em pelo menos duas telas (cada uma com o próprio
 * `width`/`height`/`transition` em `style={{}}`), e a primeira vez que a
 * marca mudou de cor uma das cópias ficou para trás. Aqui há um só, com uma
 * classe (`.mf-switch` em sistema.css) em vez de estilo inline — mudar a cor
 * do sistema muda todo switch do produto, não um de cada vez.
 *
 * `role="switch"` + `aria-checked` (não `type="checkbox"` escondido): o
 * estado "ligado/desligado" é binário e imediato, sem precisar de um rótulo
 * de formulário — exatamente o que a função ARIA `switch` descreve. Por ser
 * um `<button>` de verdade, Enter e Espaço já funcionam sem código extra, e
 * o anel de foco do sistema (`:focus-visible` em ponte.css) já se aplica.
 */
export default function Switch({ checked, onChange, label, disabled = false, size = 'md' }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      data-size={size}
      className="mf-switch"
      data-on={checked ? '' : undefined}
      onClick={() => onChange(!checked)}
    >
      <span className="mf-switch-thumb" />
    </button>
  );
}
