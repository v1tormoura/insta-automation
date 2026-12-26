/**
 * Checkbox — `<input type="checkbox">` de verdade (teclado, leitor de tela
 * e formulário nativo, de graça), só com `accent-color` na cor do sistema.
 * Existia sem nenhum estilo em pelo menos um seletor múltiplo (a caixa
 * cinza do sistema operacional, nem sempre na cor do produto) — e a
 * alternativa de desenhar um substituto em SVG custaria reimplementar o
 * que o elemento nativo já faz certo.
 *
 * Com `label`, a área de clique é a linha inteira (o `<label>` em volta),
 * não só a caixinha de poucos pixels.
 */
export default function Checkbox({ checked, onChange, label, disabled = false, mod = 'publicar', className = '', ...props }) {
  const input = (
    <input
      type="checkbox"
      checked={!!checked}
      disabled={disabled}
      onChange={e => onChange(e.target.checked)}
      className={`mf-checkbox ${className}`.trim()}
      style={{ '--mf-mod': `var(--mf-mod-${mod})` }}
      {...props}
    />
  );
  if (!label) return input;
  return (
    <label className="mf-checkbox-rotulo" data-disabled={disabled || undefined}>
      {input}
      {label}
    </label>
  );
}
