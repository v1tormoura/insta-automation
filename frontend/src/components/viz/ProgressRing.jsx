/**
 * Anel de progresso (0 a 1). O centro recebe `children`.
 * Portado do publicador (components/charts/ProgressRing), tokens --mf.
 */
export default function ProgressRing({ value, size = 56, stroke = 6, color = 'var(--mf-mod, var(--mf-primary-500))', label, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div style={{ position: 'relative', display: 'grid', placeItems: 'center', flexShrink: 0, width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--mf-border)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset .7s ease-out', filter: `drop-shadow(0 0 6px color-mix(in oklch, ${color} 55%, transparent))` }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>{children}</div>
    </div>
  );
}
