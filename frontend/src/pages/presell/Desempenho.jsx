/* Presell — desempenho de uma página: visitas, visitantes únicos e cliques por
   dia, de onde vieram (Instagram, TikTok, QR Code...), aparelhos, cada botão e
   o melhor horário. Tudo contado na página publicada (robôs de prévia fora). */

import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock3, Eye, Globe2, MousePointerClick, Percent, RefreshCw, Smartphone, TrendingDown, TrendingUp, UsersRound } from 'lucide-react';
import { useApi } from '../../nexora/useApi';
import { cn, formatCompact, formatNumber, formatPercent, formatShortDay } from '../../nexora/lib';
import { Button, Card, ErrorState, Segmented, Skeleton } from '../../nexora/ui';
import { ChartTooltipBox, Donut } from '../../nexora/charts';
import { ORIGENS, TIPOS_CARD, variacao } from '../../services/presell';

const COR = { visitas: 'var(--nx-chart-1)', unicos: '#f59e0b', cliques: '#22c55e' };
const APARELHO = { celular: { nome: 'Celular', cor: 'var(--nx-chart-1)' }, computador: { nome: 'Computador', cor: '#60a5fa' }, tablet: { nome: 'Tablet', cor: '#f59e0b' } };

function Delta({ agora, antes }) {
  const v = variacao(agora, antes);
  if (v === null) return <span className="text-[11px] font-semibold text-success">novo</span>;
  if (!v) return <span className="text-[11px] text-muted-foreground">= anterior</span>;
  const sobe = v > 0;
  const Icone = sobe ? TrendingUp : TrendingDown;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-semibold', sobe ? 'text-success' : 'text-destructive')}>
      <Icone className="size-3" aria-hidden /> {sobe ? '+' : ''}{formatPercent(v)}
    </span>
  );
}

function Kpi({ icon: Icon, label, value, children }) {
  return (
    <div className="min-w-0 rounded-2xl border bg-surface-2/50 px-4 py-3.5">
      <p className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
        <span className="grid size-6 place-items-center rounded-md bg-primary/15 text-primary">
          <Icon className="size-3.5" aria-hidden />
        </span>
        {label}
      </p>
      <p className="mt-2 truncate font-mono text-2xl leading-tight font-extrabold tracking-tight tabular">{value}</p>
      <div className="mt-0.5 h-4">{children}</div>
    </div>
  );
}

function GraficoPorDia({ serie }) {
  const ultimo = serie.length - 1;
  return (
    <div className="h-64" role="img" aria-label="Visitas, visitantes únicos e cliques por dia">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={serie} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <defs>
            {Object.entries(COR).map(([k, c]) => (
              <linearGradient key={k} id={`ps-${k}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={c} stopOpacity={k === 'visitas' ? 0.35 : 0.18} />
                <stop offset="100%" stopColor={c} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--nx-chart-grid)" />
          <XAxis dataKey="dia" tickFormatter={(v, i) => (i === ultimo ? 'Hoje' : formatShortDay(v))} tickLine={false} axisLine={false} interval={Math.max(0, Math.ceil(serie.length / 8) - 1)} tick={{ fill: 'var(--nx-muted-foreground)', fontSize: 10.5 }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={34} tickCount={4} tickFormatter={v => formatCompact(v)} tick={{ fill: 'var(--nx-muted-foreground)', fontSize: 10.5 }} />
          <Tooltip
            cursor={{ stroke: 'var(--nx-border-strong)' }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload;
              return (
                <ChartTooltipBox
                  title={label === serie[ultimo]?.dia ? `Hoje · ${formatShortDay(label)}` : formatShortDay(label)}
                  rows={[
                    { key: 'v', label: 'Visitas', swatch: COR.visitas, value: formatNumber(d.visitas) },
                    { key: 'u', label: 'Únicos', swatch: COR.unicos, value: formatNumber(d.unicos) },
                    { key: 'c', label: 'Cliques', swatch: COR.cliques, value: formatNumber(d.cliques) },
                    { key: 't', label: 'Taxa de clique', swatch: 'transparent', value: d.visitas ? formatPercent((d.cliques / d.visitas) * 100) : '—' },
                  ]}
                />
              );
            }}
          />
          <Area type="monotone" dataKey="visitas" stroke={COR.visitas} strokeWidth={2} fill="url(#ps-visitas)" isAnimationActive={false} />
          <Area type="monotone" dataKey="unicos" stroke={COR.unicos} strokeWidth={1.5} fill="url(#ps-unicos)" isAnimationActive={false} />
          <Area type="monotone" dataKey="cliques" stroke={COR.cliques} strokeWidth={2} fill="url(#ps-cliques)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Barra({ valor, max, cor }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${max ? Math.max(2, (valor / max) * 100) : 0}%`, background: cor }} />
    </span>
  );
}

function Vazio({ children }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

export default function Desempenho({ pagina }) {
  const [dias, setDias] = useState(30);
  const { data, error, isLoading, isFetching, refetch } = useApi(`/presell/${pagina.id}/estatisticas`, { params: { dias }, intervalo: 60_000 });
  const t = data?.totais;
  const maxOrigem = Math.max(1, ...(data?.origens || []).map(o => o.visitas));
  const maxBotao = Math.max(1, ...(data?.botoes || []).map(b => b.cliques));
  const totalAparelhos = (data?.aparelhos || []).reduce((s, a) => s + a.visitas, 0);
  const maxHora = Math.max(1, ...(data?.horas || [0]));
  const melhorHora = data?.horas?.some(Boolean) ? data.horas.indexOf(Math.max(...data.horas)) : null;

  return (
    <div className="space-y-4" data-testid="presell-desempenho">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={dias} onChange={setDias} options={[[7, '7 dias'], [30, '30 dias'], [90, '90 dias']]} label="Período" size="sm" />
        <Button size="sm" variant="ghost" onClick={refetch} aria-label="Atualizar">
          <RefreshCw className={cn(isFetching && 'animate-spin')} /> Atualizar
        </Button>
        {!pagina.publicada && <span className="text-xs text-warning">A página não está no ar: as visitas só contam com ela publicada.</span>}
      </div>

      {error && <ErrorState error={error} onRetry={refetch} />}
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          <Skeleton className="h-72 rounded-2xl sm:col-span-2 lg:col-span-4" />
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi icon={Eye} label="Visitas" value={formatNumber(t.visitas)}><Delta agora={t.visitas} antes={data.anterior.visitas} /></Kpi>
            <Kpi icon={UsersRound} label="Únicos" value={formatNumber(t.unicos)}>
              <span className="text-[11px] text-muted-foreground">pessoas diferentes por dia</span>
            </Kpi>
            <Kpi icon={MousePointerClick} label="Cliques" value={formatNumber(t.cliques)}><Delta agora={t.cliques} antes={data.anterior.cliques} /></Kpi>
            <Kpi icon={Percent} label="Taxa de clique" value={t.ctr == null ? '—' : formatPercent(t.ctr)}>
              <span className="text-[11px] text-muted-foreground">cliques ÷ visitas</span>
            </Kpi>
          </div>

          <Card className="p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="mr-auto font-semibold">Por dia</p>
              {[['visitas', 'Visitas'], ['unicos', 'Únicos'], ['cliques', 'Cliques']].map(([k, n]) => (
                <span key={k} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-2 rounded-[2px]" style={{ background: COR[k] }} aria-hidden /> {n}
                </span>
              ))}
            </div>
            <GraficoPorDia serie={data.serie} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4 sm:p-5">
              <p className="mb-1 flex items-center gap-2 font-semibold"><Globe2 className="size-4 text-primary" aria-hidden /> De onde vieram</p>
              <p className="mb-4 text-xs text-muted-foreground">Pelo app (Instagram, TikTok…), pelo site de origem ou pelo <code className="rounded bg-muted px-1">?utm_source=</code> do link.</p>
              {!data.origens.length ? <Vazio>Sem visitas no período.</Vazio> : (
                <ul className="space-y-3">
                  {data.origens.map(o => {
                    const info = ORIGENS[o.origem] || ORIGENS.outro;
                    return (
                      <li key={o.origem} className="space-y-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: info.cor }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate font-medium">{info.nome}</span>
                          <span className="font-mono text-xs text-muted-foreground tabular">{formatNumber(o.cliques)} {o.cliques === 1 ? 'clique' : 'cliques'}</span>
                          <span className="w-16 text-right font-mono font-bold tabular">{formatNumber(o.visitas)}</span>
                        </div>
                        <Barra valor={o.visitas} max={maxOrigem} cor={info.cor} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="p-4 sm:p-5">
              <p className="mb-4 flex items-center gap-2 font-semibold"><MousePointerClick className="size-4 text-primary" aria-hidden /> Cliques por botão</p>
              {!data.botoes.length ? <Vazio>A página não tem botões.</Vazio> : (
                <ul className="space-y-3">
                  {data.botoes.map((b, i) => {
                    const cor = TIPOS_CARD.find(k => k.id === b.kind)?.cor || 'var(--nx-primary)';
                    return (
                      <li key={b.cardId} className="space-y-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">#{i + 1}</span>
                          <span className={cn('min-w-0 flex-1 truncate font-medium', !b.existe && 'text-muted-foreground italic')}>{b.titulo}</span>
                          <span className="font-mono text-xs text-muted-foreground tabular">{t.visitas ? formatPercent((b.cliques / t.visitas) * 100) : '—'}</span>
                          <span className="w-12 text-right font-mono font-bold tabular">{formatNumber(b.cliques)}</span>
                        </div>
                        <Barra valor={b.cliques} max={maxBotao} cor={cor} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="p-4 sm:p-5">
              <p className="mb-4 flex items-center gap-2 font-semibold"><Smartphone className="size-4 text-primary" aria-hidden /> Aparelhos</p>
              {!totalAparelhos ? <Vazio>Sem visitas no período.</Vazio> : (
                <div className="flex flex-wrap items-center gap-6">
                  <Donut segments={data.aparelhos.map(a => ({ key: a.dispositivo, value: a.visitas, color: APARELHO[a.dispositivo]?.cor || '#888' }))} size={132} stroke={14} label="Visitas por aparelho">
                    <span>
                      <span className="block font-mono text-xl font-extrabold tabular">{formatCompact(totalAparelhos)}</span>
                      <span className="text-[10px] text-muted-foreground uppercase">visitas</span>
                    </span>
                  </Donut>
                  <ul className="min-w-40 flex-1 space-y-2 text-sm">
                    {data.aparelhos.map(a => (
                      <li key={a.dispositivo} className="flex items-center gap-2">
                        <span className="size-2.5 rounded-full" style={{ background: APARELHO[a.dispositivo]?.cor }} aria-hidden />
                        <span className="flex-1">{APARELHO[a.dispositivo]?.nome || a.dispositivo}</span>
                        <span className="font-mono font-bold tabular">{formatPercent((a.visitas / totalAparelhos) * 100)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <Card className="p-4 sm:p-5">
              <p className="mb-1 flex items-center gap-2 font-semibold"><Clock3 className="size-4 text-primary" aria-hidden /> Horários das visitas</p>
              <p className="mb-4 text-xs text-muted-foreground">
                {melhorHora == null ? 'Sem visitas no período.' : <>O pico é às <b className="text-foreground">{melhorHora}h</b> — bom horário para postar o link.</>}
              </p>
              <div className="flex h-28 items-end gap-[3px]" role="img" aria-label="Visitas por hora do dia">
                {data.horas.map((v, h) => (
                  <span key={h} className="group relative flex h-full flex-1 flex-col justify-end" title={`${h}h: ${formatNumber(v)} visitas`}>
                    <span className={cn('block w-full rounded-t-[3px] transition-[height] duration-500', h === melhorHora ? 'bg-primary shadow-[var(--nx-glow-primary)]' : 'bg-primary/35 group-hover:bg-primary/60')} style={{ height: `${Math.max(3, (v / maxHora) * 100)}%` }} />
                  </span>
                ))}
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                <span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>23h</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
