/**
 * Rosca em SVG: um arco por segmento, com folga entre eles. O centro recebe
 * `children`. Portado do publicador (components/charts/Donut), tokens --mf.
 * segments: [{ key, value, color }]
 */
export default function Donut({ segments = [], size = 132, stroke = 12, label, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + x.value, 0);
  const gap = total > 0 && segments.filter(s => s.value > 0).length > 1 ? 4 : 0;
  let offset = 0;
  return (
    <div style={{ position: 'relative', display: 'grid', placeItems: 'center', flexShrink: 0, width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--mf-border)" strokeWidth={stroke} />
        {total > 0 && segments.filter(s => s.value > 0).map(s => {
          const len = (s.value / total) * c;
          const dash = Math.max(0, len - gap);
          const el = (
            <circle key={s.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={stroke}
              strokeDasharray={`${dash} ${c - dash}`} strokeDashoffset={-offset} strokeLinecap="butt" />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{children}</div>
    </div>
  );
}
