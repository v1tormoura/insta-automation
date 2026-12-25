/**
 * Progress — barra de progresso (upload, fila, processamento). Sem `value`,
 * fica indeterminada (a tira desliza sem parar) — para quando se sabe que
 * algo está rodando mas não por quanto tempo, diferente de `loading` do
 * Button, que é pontual e some no fim da mesma ação.
 */
export default function Progress({ value, max = 100, label, className = '' }) {
  const indeterminada = value == null;
  const pct = indeterminada ? null : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      className={`mf-progress ${className}`.trim()}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={indeterminada ? undefined : value}
      data-indeterminada={indeterminada || undefined}
    >
      <div className="mf-progress__trilho">
        <div className="mf-progress__barra" style={indeterminada ? undefined : { width: `${pct}%` }} />
      </div>
    </div>
  );
}
