/* Gráficos do Nexora antigo (components/charts): Sparkline, ProgressRing e
   Donut em SVG puro; PerformanceChart em recharts. Mesmas medidas e cores. */

import { useId } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn, formatCompact, formatNumber, formatShortDay } from './lib';

/* `useId` pode trazer caracteres que não valem dentro de url(#...). */
const useSvgId = () => `nx${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

/** Linha de tendência pequena, com área em degradê. */
export function Sparkline({ data, className, color = 'var(--nx-chart-1)' }) {
  const id = useSvgId();
  const w = 120;
  const h = 36;
  if (!data || data.length < 2) return <div className={cn('h-9', className)} />;
  const max = Math.max(...data, 1);
  const step = w / (data.length - 1);
  const pts = data.map((v, i) => [i * step, h - 3 - (v / max) * (h - 8)]);
  // Curva suave (Catmull-Rom → Bézier).
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn('h-9 w-full overflow-visible', className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.32} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r={2.6} fill={color} />
    </svg>
  );
}

/** Anel de progresso (0 a 1). O centro recebe o que vier em `children`. */
export function ProgressRing({ value, size = 64, stroke = 7, color = 'var(--nx-primary)', className, children, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className={cn('relative grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
          style={{ filter: `drop-shadow(0 0 6px color-mix(in oklch, ${color} 55%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

/** Rosca: um arco por segmento, com folga entre eles. */
export function Donut({ segments, size = 148, stroke = 16, children, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((s, x) => s + x.value, 0);
  const gap = total > 0 && segments.filter(s => s.value > 0).length > 1 ? 4 : 0;
  let offset = 0;
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-muted" />
        {total > 0 &&
          segments
            .filter(s => s.value > 0)
            .map(s => {
              const len = (s.value / total) * c;
              const dash = Math.max(0, len - gap);
              const el = (
                <circle
                  key={s.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                />
              );
              offset += len;
              return el;
            })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** Tooltip dos gráficos: texto em tokens de texto, a cor só no marcador. */
export function ChartTooltipBox({ title, rows }) {
  return (
    <div className="min-w-36 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-medium text-foreground">{title}</p>
      <div className="space-y-1">
        {rows.map(r => (
          <div key={r.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-[2px]" style={{ background: r.swatch }} aria-hidden />
              {r.label}
            </span>
            <span className="tabular font-medium text-foreground">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Publicações por dia em barras: publicadas embaixo (vermelho da marca) e as
 * falhas empilhadas em cima (cor de alerta). Cada dia tem um trilho ao fundo;
 * o melhor dia leva o número em cima.
 */
export function PerformanceChart({ data, height = 260 }) {
  const id = useSvgId();
  const total = data.reduce((s, d) => s + d.published, 0);
  const failed = data.reduce((s, d) => s + d.failed, 0);
  const max = Math.max(1, ...data.map(d => d.published + d.failed));
  const best = data.reduce((b, d, i) => (d.published > (data[b]?.published ?? 0) ? i : b), -1);
  const last = data.length - 1;
  const yWidth = 12 + formatCompact(max).length * 7;
  const rows = data.map((d, i) => ({ ...d, bestLabel: i === best && d.published > 0 ? formatCompact(d.published) : null }));
  return (
    <div style={{ height }} role="img" aria-label={`Publicações por dia nos últimos ${data.length} dias: ${total} publicadas e ${failed} falhas`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 22, right: 2, bottom: 0, left: 0 }} barCategoryGap="24%">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--nx-chart-1)" stopOpacity={1} />
              <stop offset="100%" stopColor="var(--nx-chart-1)" stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--nx-chart-grid)" />
          <XAxis
            dataKey="date"
            tickFormatter={(v, i) => (i === last ? 'Hoje' : formatShortDay(v))}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={14}
            tick={{ fill: 'var(--nx-muted-foreground)', fontSize: 10.5 }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={yWidth}
            tickCount={4}
            tickFormatter={v => formatCompact(v)}
            tick={{ fill: 'var(--nx-muted-foreground)', fontSize: 10.5 }}
          />
          <Tooltip
            cursor={{ fill: 'var(--nx-chart-grid)', radius: 6 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload;
              const tries = d.published + d.failed;
              return (
                <ChartTooltipBox
                  title={String(label) === data[last]?.date ? `Hoje · ${formatShortDay(String(label))}` : formatShortDay(String(label))}
                  rows={[
                    { key: 'p', label: 'Publicadas', swatch: 'var(--nx-chart-1)', value: formatNumber(d.published) },
                    { key: 'f', label: 'Falhas', swatch: 'var(--nx-chart-critical)', value: formatNumber(d.failed) },
                    { key: 's', label: 'Sucesso', swatch: 'transparent', value: tries ? `${Math.round((d.published / tries) * 1000) / 10}%`.replace('.', ',') : '—' },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="published" stackId="dia" fill={`url(#${id})`} radius={[5, 5, 0, 0]} maxBarSize={30} isAnimationActive={false} background={{ fill: 'var(--nx-chart-grid)', radius: 5 }}>
            <LabelList
              dataKey="bestLabel"
              content={p => {
                const { x, y, width, height: alt, value } = p;
                if (!value || alt < 18) return null;
                return (
                  <text x={x + width / 2} y={y + 14} textAnchor="middle" className="fill-white font-mono text-[10.5px] font-bold">
                    {value}
                  </text>
                );
              }}
            />
          </Bar>
          <Bar dataKey="failed" stackId="dia" fill="var(--nx-chart-critical)" radius={[5, 5, 0, 0]} maxBarSize={30} stroke="var(--nx-chart-surface)" strokeWidth={2} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
