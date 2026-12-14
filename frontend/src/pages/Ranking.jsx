/**
 * Sistema → Ranking (só o administrador): o "top players" do Nexora antigo
 * (publicador: features/ranking/LeaderboardPage). Os usuários ordenados pelas
 * visualizações das contas deles hoje, na semana, no mês ou no total, com o
 * líder e os números do sistema no topo.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ChevronDown, Crown, Infinity as InfinityIcon, TrendingUp, Trophy } from 'lucide-react';
import { getUsuario } from '../services/auth';
import { useApi } from '../nexora/useApi';
import { cn, displayName, formatNumber, PERIOD_LABEL, PERIOD_OPTIONS, ranked } from '../nexora/lib';
import { Card, ErrorState, Eyebrow, RankRow, Skeleton, StatBox } from '../nexora/ui';

const SHOWN = 10;

const JANELA = {
  today: 'hoje',
  week: 'nos últimos 7 dias',
  month: 'nos últimos 30 dias',
  total: 'desde que cada post começou a ser lido',
};

export default function Ranking() {
  const me = getUsuario();
  const [period, setPeriod] = useState('month');
  const [all, setAll] = useState(false);
  const { data, isLoading, error, refetch } = useApi('/dashboard/ranking-usuarios', { intervalo: 60_000, ativo: me?.papel === 'admin' });
  const rows = ranked(data, period);
  const leader = rows[0];
  const shown = all ? rows : rows.slice(0, SHOWN);
  const label = PERIOD_LABEL[period];

  return (
    <div className="nx mx-auto max-w-5xl space-y-5 pb-10" data-testid="pagina-ranking">
      <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary">
        <ArrowLeft className="size-3.5" aria-hidden /> Dashboard
      </Link>

      <Card className="relative gap-0 overflow-hidden p-0">
        {/* Brilho e troféu de fundo */}
        <span className="pointer-events-none absolute -top-32 right-10 size-96 rounded-full bg-primary/20 blur-3xl" aria-hidden />
        <span className="pointer-events-none absolute -bottom-40 -left-24 size-80 rounded-full bg-brand-2/15 blur-3xl" aria-hidden />
        <Trophy
          className="pointer-events-none absolute top-4 right-6 hidden size-40 rotate-12 text-primary/15 drop-shadow-[0_0_40px_color-mix(in_oklch,var(--nx-primary)_45%,transparent)] sm:block"
          strokeWidth={1.25}
          aria-hidden
        />

        <div className="relative space-y-6 p-5 sm:p-7">
          {/* Título */}
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-brand-2 text-primary-foreground shadow-[var(--nx-glow-primary)]">
              <Trophy className="size-7" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="bg-gradient-to-r from-foreground via-foreground to-primary bg-clip-text text-3xl leading-none font-extrabold tracking-tight text-transparent uppercase sm:text-[40px]">Top usuários</h1>
              <p className="mt-1.5 text-[13.5px] text-muted-foreground">Ranking oficial dos usuários do GhostReels, pelas visualizações das contas conectadas</p>
              <Eyebrow icon={Crown} className="mt-1.5">
                {label.badge}
              </Eyebrow>
            </div>
          </div>

          {/* Números do topo */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatBox icon={Crown} label="Líder" value={<span className="font-sans" data-sem-traducao>{leader ? displayName(leader) : '—'}</span>} testId="ranking-lider" />
            <StatBox icon={TrendingUp} label="Hoje" value={formatNumber(data?.totals.today ?? 0)} active={period === 'today'} onClick={() => setPeriod('today')} />
            <StatBox icon={CalendarDays} label="Mês" value={formatNumber(data?.totals.month ?? 0)} active={period === 'month'} onClick={() => setPeriod('month')} />
            <StatBox icon={InfinityIcon} label="Total" value={formatNumber(data?.totals.total ?? 0)} active={period === 'total'} onClick={() => setPeriod('total')} />
          </div>

          {/* Abas */}
          <div role="tablist" aria-label="Período do ranking" className="grid grid-cols-4 gap-1 rounded-2xl border bg-surface-2/50 p-1.5">
            {PERIOD_OPTIONS.map(([p, text]) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={period === p}
                onClick={() => setPeriod(p)}
                className={cn(
                  'rounded-xl py-2.5 text-[12px] font-bold tracking-[0.12em] uppercase transition-all',
                  period === p ? 'bg-gradient-to-r from-primary to-brand-2 text-primary-foreground shadow-[var(--nx-glow-primary)]' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {text}
              </button>
            ))}
          </div>

          {/* Lista */}
          <div className="rounded-3xl border bg-card/60 p-4 sm:p-5">
            <Eyebrow>{label.badge}</Eyebrow>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight uppercase">
              <span className="grid size-8 place-items-center rounded-lg bg-primary/15 text-primary">
                <Trophy className="size-4" aria-hidden />
              </span>
              {label.title}
            </h2>

            <div className="mt-4">
              {error ? (
                <ErrorState error={error} onRetry={() => void refetch()} />
              ) : isLoading || !data ? (
                <div className="space-y-2.5">
                  {[0, 1, 2, 3, 4].map(i => (
                    <Skeleton key={i} className="h-[86px] rounded-2xl" />
                  ))}
                </div>
              ) : rows.length ? (
                <>
                  <ol className="space-y-2.5">
                    {shown.map((r, i) => (
                      <RankRow key={r.id} r={r} pos={i + 1} period={period} meId={me?.id} detailed />
                    ))}
                  </ol>
                  {rows.length > SHOWN && (
                    <button
                      type="button"
                      onClick={() => setAll(v => !v)}
                      className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl border border-dashed py-2.5 text-[12.5px] font-semibold text-primary hover:bg-primary/5"
                    >
                      {all ? `Mostrar só o top ${SHOWN}` : `Ver todos os ${rows.length} usuários`}
                      <ChevronDown className={cn('size-3.5 transition-transform', all && 'rotate-180')} aria-hidden />
                    </button>
                  )}
                </>
              ) : (
                <p className="grid min-h-40 place-items-center rounded-2xl border border-dashed text-center text-[13px] text-muted-foreground">Nenhum usuário com contas conectadas ainda.</p>
              )}
            </div>
            {data && (
              <p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">
                Visualizações de posts, Reels e Stories ganhas {JANELA[period]}, lidas na Meta e somadas por usuário. Só o administrador vê este ranking.
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
