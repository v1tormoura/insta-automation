/**
 * TextField — rótulo + campo (`.inp`) + dica/erro, sobre a mesma classe que
 * 66 campos no código já usam.
 *
 * Existia copiado como `FormField` (ou parecido) dentro de páginas
 * individuais — cada cópia com o próprio rótulo em maiúsculas, a própria
 * dica cinza embaixo. Aqui é um componente só, para a próxima tela não
 * reescrever o mesmo bloco pela quarta vez.
 *
 * `error` troca a borda para a cor de perigo do sistema e substitui a dica
 * pela mensagem de erro — nunca os dois ao mesmo tempo, porque mostrar as
 * duas juntas deixa a pessoa sem saber qual delas importa agora.
 */
export default function TextField({
  label, hint, error, required, multiline = false, id, className = '', style, ...props
}) {
  const gerado = `campo-${label || 'x'}`.replace(/\s+/g, '-').toLowerCase();
  const campoId = id || gerado;
  const Tag = multiline ? 'textarea' : 'input';

  return (
    <div style={{ display: 'grid', gap: 5 }}>
      {label && (
        <label htmlFor={campoId} style={{
          fontSize: 'var(--mf-t-micro)', fontWeight: 700, color: 'var(--mf-text-3)',
          letterSpacing: .5, textTransform: 'uppercase',
        }}>
          {label}{required && <span style={{ color: 'var(--mf-danger-500)', marginLeft: 3 }}>*</span>}
        </label>
      )}
      <Tag
        id={campoId}
        className={`inp ${className}`.trim()}
        aria-invalid={!!error || undefined}
        aria-describedby={error || hint ? `${campoId}-dica` : undefined}
        style={{ ...(error ? { borderColor: 'var(--mf-danger-500)' } : null), ...style }}
        {...props}
      />
      {(error || hint) && (
        <div id={`${campoId}-dica`} role={error ? 'alert' : undefined}
          style={{ fontSize: 'var(--mf-t-micro)', color: error ? 'var(--mf-danger-500)' : 'var(--mf-text-3)', lineHeight: 1.5 }}>
          {error || hint}
        </div>
      )}
    </div>
  );
}
