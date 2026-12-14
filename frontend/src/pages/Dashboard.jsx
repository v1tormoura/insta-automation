/**
 * Dashboard — o mesmo do Nexora antigo (publicador: DashboardPage,
 * DashboardPanels, LiveMetrics e TopUsersCard), com os dados do insta.
 *
 *   Topo (saudação ao vivo e atalhos) · Visão geral (4 indicadores + contas
 *   adicionadas e com problema) · Vendas do bot · Instagram (contas
 *   conectadas, top contas e top posts) · Publicações (desempenho de 14 dias
 *   e saúde das contas) · Ranking de usuários (só o administrador).
 *
 * Dados: /dashboard/nexora, /dashboard/vendas, /dashboard/ranking-usuarios
 * e /dashboard/metricas-globais (backend/src/controllers/nexoraController.js).
 */

import { useState } from 'react';
import { QueryClient, QueryClientProvider, useMutation, useQueryClient } from '@tanstack/react-query';
import * as Select from '@radix-ui/react-select';
import * as Tabs from '@radix-ui/react-tabs';
import { Link } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, CalendarClock, CalendarDays, CalendarRange, Camera as Instagram,
  CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Crown, ExternalLink, Eye, Flame, Globe, HeartPulse,
  Infinity as InfinityIcon, LayoutDashboard, Map as MapIcon, PenSquare, Play, Plus, RefreshCw, Send, Sparkles,
  TrendingUp, Trophy, UserPlus, Users, Wallet, Webhook, XCircle,
} from 'lucide-react';
import api from '../services/api';
import { avisar } from '../services/avisos';
import { getUsuario } from '../services/auth';
import { useServerEvents } from '../services/useServerEvents';
import MapaDeAudiencia from '../components/MapaDeAudiencia';
import { useDashboardQuery } from '../nexora/useDashboardQuery';
import { useApi, useNow } from '../nexora/useApi';
import {
  cn, displayName, fmtBRL, formatCompact, formatNumber, formatPercent, formatRelative, formatShortDay, imageUrl,
  PERIOD_LABEL, PERIOD_OPTIONS, ranked,
} from '../nexora/lib';
import { AccountAvatar, ButtonLink, Card, ErrorState, Eyebrow, Medal, RankRow, Section, Segmented, Skeleton, StatBox, UserAvatar } from '../nexora/ui';
import { Donut, PerformanceChart, ProgressRing, Sparkline } from '../nexora/charts';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

const today = () => new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

/* ── Peças ─────────────────────────────────────────────────────────────── */

function PanelLink({ to, children }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary">
      {children} <ArrowRight className="size-3.5" />
    </Link>
  );
}

function Kpi({ label, value, icon: Icon, foot, trend, loading, children, visual }) {
  return (
    <Card className="group relative flex h-full flex-col overflow-hidden p-5 transition-colors hover:border-border-strong">
      <div
        className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100"
        style={{ background: 'color-mix(in oklch, var(--nx-primary) 22%, transparent)' }}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-3">
        <p className="nx-eyebrow">{label}</p>
        <span className="nx-icon-tile size-8 rounded-lg">
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        {loading ? <Skeleton className="h-9 w-24" /> : <p className="font-mono text-[34px] leading-none font-semibold tracking-tight tabular">{value}</p>}
        {children}
      </div>
      {trend && <Sparkline data={trend} className="mt-3" />}
      {visual && <div className="mt-3 flex h-9 items-center">{visual}</div>}
      {foot && <div className="mt-auto pt-2 text-[13px] text-muted-foreground">{foot}</div>}
    </Card>
  );
}

function Onboarding() {
  const steps = [
    { icon: Instagram, title: 'Conecte suas contas', text: 'Autorização oficial da Meta. Nunca pedimos senha.' },
    { icon: Sparkles, title: 'Suba fotos e vídeos', text: 'A Biblioteca guarda tudo para reutilizar.' },
    { icon: CalendarRange, title: 'Publique ou agende', text: 'Agora, num horário ou em sequência com intervalo.' },
  ];
  return (
    <Card className="relative overflow-hidden p-6 sm:p-8">
      <div className="nx-hero-glow pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div className="space-y-4">
          <p className="nx-eyebrow text-primary">Primeiros passos</p>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Vamos colocar suas contas para publicar.</h2>
          <p className="max-w-lg text-muted-foreground">Comece conectando uma conta profissional do Instagram (Empresa ou Criador de conteúdo).</p>
          <ButtonLink to="/accounts" size="lg">
            <Instagram /> Conectar Instagram
          </ButtonLink>
        </div>
        <ol className="space-y-3">
          {steps.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="flex items-center gap-4 rounded-xl border bg-surface-2/50 p-3.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary font-mono text-sm font-bold text-primary-foreground shadow-[var(--nx-glow-primary)]">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-xs text-muted-foreground">{text}</p>
              </div>
              <Icon className="size-4 text-primary" aria-hidden />
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

function Hero({ data, loading }) {
  const first = (getUsuario()?.nome || '').trim().split(' ')[0] || '';
  const queue = (data?.jobs.scheduled ?? 0) + (data?.jobs.active ?? 0);
  return (
    <section className="relative border-b border-border/60 pb-7">
      <span className="pointer-events-none absolute -bottom-px left-0 h-px w-56 bg-gradient-to-r from-primary to-transparent" aria-hidden />
      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-4">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11.5px] font-bold text-primary">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-success" />
            </span>
            Ao vivo · {today()}
          </p>
          <h1 className="text-[34px] leading-[1.04] font-extrabold tracking-tight sm:text-[48px]">
            {greeting()}
            {first && (
              <>
                , <span className="nx-text-gradient" data-sem-traducao>{first}</span>
              </>
            )}
          </h1>
          {loading ? (
            <Skeleton className="h-5 w-72" />
          ) : (
            <p className="text-muted-foreground">
              <strong className="font-semibold text-foreground">{formatNumber(data?.accounts.total)}</strong> {data?.accounts.total === 1 ? 'conta' : 'contas'} ·{' '}
              <strong className="font-semibold text-foreground">{formatNumber(queue)}</strong> na fila ·{' '}
              <strong className="font-semibold text-foreground">{formatNumber(data?.jobs.publishedToday)}</strong> publicadas hoje
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/posts" size="lg">
            <PenSquare /> Nova publicação
          </ButtonLink>
          <ButtonLink to="/accounts" size="lg" variant="outline">
            <Plus /> Conta
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

/* ── Cabeçalho dos quadros de destaque ─────────────────────────────────── */

function ShowcaseHeader({ icon: Icon, title, eyebrow, to, cta, right }) {
  return (
    <div className="relative flex items-center gap-3 px-5 pt-5">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-brand-2 text-primary-foreground shadow-[var(--nx-glow-primary)]">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] leading-tight font-extrabold tracking-tight uppercase sm:truncate sm:text-[17px]">{title}</h2>
        <Eyebrow icon={Crown} className="mt-0.5 whitespace-nowrap">
          {eyebrow}
        </Eyebrow>
      </div>
      {right}
      {to && cta && (
        <Link
          to={to}
          aria-label={cta}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-1.5 text-[11px] font-bold tracking-wide text-primary uppercase transition-colors hover:bg-primary/20 sm:px-3"
        >
          <span className="hidden sm:inline">{cta}</span> <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}

/* ── Contas adicionadas / com problema (hoje · 7 dias · 30 dias) ───────── */

function WideMetric({ label, icon: Icon, values, tone, loading, to }) {
  return (
    <Link to={to} className="block">
      <Card className="flex items-center gap-4 p-4 transition hover:border-border-strong">
        <span className={cn('nx-icon-tile size-11 rounded-xl', tone === 'warning' && values?.d30 ? 'border-warning/40 bg-warning/10 text-warning' : '')}>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="nx-eyebrow">{label}</p>
          {loading || !values ? (
            <Skeleton className="mt-2 h-7 w-40" />
          ) : (
            <div className="mt-1 grid grid-cols-3 gap-3">
              {[
                ['Hoje', values.today],
                ['7 dias', values.d7],
                [tone === 'warning' ? 'Agora' : '30 dias', values.d30],
              ].map(([k, v]) => (
                <div key={k}>
                  <p className={cn('font-mono text-2xl leading-none font-semibold tabular', tone === 'warning' && v ? 'text-warning' : '')}>{formatNumber(v)}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{k}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </Link>
  );
}

/* ── Vendas do bot · hoje (Webhook) ────────────────────────────────────── */

const weekday = date => new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' });

function BotSalesCard() {
  const { data: s, isLoading, refetch } = useApi('/dashboard/vendas', { intervalo: 30_000 });
  useNow(30_000); // "último evento há…" anda sozinho
  // Cada evento do webhook chega pelo tempo real e o card relê na hora.
  useServerEvents(['funil'], refetch);
  const today = s?.today;
  const st = s?.stages;
  const series = s?.series ?? [];
  const max = Math.max(1, ...series.map(d => d.revenue));
  const conv = st?.joined ? (st.purchased / st.joined) * 100 : 0;
  const items = [
    ['Leads', formatNumber(today?.joined ?? 0), `${formatNumber(st?.joined ?? 0)} em 7 dias`],
    ['Clicaram em comprar', formatNumber(today?.checkout ?? 0), `${formatNumber(st?.checkout ?? 0)} em 7 dias`],
    ['Vendas', formatNumber(today?.purchased ?? 0), `${formatNumber(st?.purchased ?? 0)} em 7 dias · ${formatPercent(Math.round(conv * 10) / 10)} conv.`],
    ['Receita', fmtBRL(today?.revenue ?? 0), `${fmtBRL(s?.revenue ?? 0)} em 7 dias`],
  ];

  return (
    <Card className="p-5" data-bot-sales>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="nx-icon-tile size-9 rounded-xl">
          <Webhook className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight">Vendas do bot · hoje</h2>
          <p className="text-xs text-muted-foreground">
            {isLoading ? 'carregando…' : s?.lastEventAt ? `último evento ${formatRelative(s.lastEventAt)}` : 'nenhum evento nos últimos 7 dias'}
          </p>
        </div>
        <Link to="/webhook" className="ml-auto inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline">
          Abrir Webhook <ChevronRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-2 items-end gap-x-4 gap-y-5 md:grid-cols-4 xl:grid-cols-[repeat(4,minmax(0,1fr))_minmax(180px,1.3fr)]">
        {items.map(([label, value, sub]) => (
          <div key={label} className="min-w-0">
            <p className="nx-eyebrow leading-snug">{label}</p>
            {isLoading ? <Skeleton className="mt-1.5 h-8 w-20" /> : <p className="mt-1 truncate font-mono text-[28px] leading-tight font-semibold tracking-tight tabular">{value}</p>}
            <p className="truncate text-xs text-muted-foreground">{sub}</p>
          </div>
        ))}
        <div className="col-span-2 flex h-14 items-end gap-1 md:col-span-4 xl:col-span-1" role="img" aria-label="Receita dos últimos 7 dias">
          {series.map((d, i) => (
            <div
              key={d.date}
              title={`${weekday(d.date)}: ${fmtBRL(d.revenue)} · ${d.purchased} venda(s)`}
              className={cn('flex-1 rounded-t-[3px] transition-[height] duration-500', d.revenue ? (i === series.length - 1 ? 'bg-primary shadow-[var(--nx-glow-primary)]' : 'bg-primary/75') : 'bg-border')}
              style={{ height: d.revenue ? `${Math.max(6, (d.revenue / max) * 100)}%` : 3 }}
            />
          ))}
        </div>
      </div>
      {!isLoading && !s?.lastEventAt && (
        <p className="mt-4 rounded-xl border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
          Cole o endereço do Webhook no seu bot (ou checkout) para ver aqui, na hora, cada lead, clique em comprar e venda.{' '}
          <Link to="/webhook" className="font-semibold text-primary hover:underline">
            Configurar
          </Link>
        </p>
      )}
    </Card>
  );
}

/* ── Métricas globais · contas conectadas ──────────────────────────────── */

const PERIODS = [
  ['hoje', 'Hoje'],
  ['7d', '7 dias'],
  ['30d', '30 dias'],
  ['90d', '90 dias'],
];

function Disc({ icon: Icon, tone }) {
  return (
    <span
      className="grid size-8 shrink-0 place-items-center rounded-full border"
      style={{ color: tone, borderColor: `color-mix(in oklch, ${tone} 35%, transparent)`, background: `color-mix(in oklch, ${tone} 12%, transparent)`, boxShadow: `0 0 14px color-mix(in oklch, ${tone} 28%, transparent)` }}
    >
      <Icon className="size-4" aria-hidden />
    </span>
  );
}

function Tile({ label, icon, tone, extra, children, foot }) {
  return (
    <Card className="flex min-h-[132px] flex-col p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="nx-eyebrow truncate">{label}</p>
        <div className="flex items-center gap-2">
          {extra}
          <Disc icon={icon} tone={tone} />
        </div>
      </div>
      <div className="mt-2 flex-1">{children}</div>
      {foot && <div className="mt-2 text-xs text-muted-foreground">{foot}</div>}
    </Card>
  );
}

function PostThumb({ post, className }) {
  const [falhou, setFalhou] = useState(false);
  const src = imageUrl(post?.thumbnailUrl);
  return (
    <span className={cn('grid shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground', className)}>
      {src && !falhou ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFalhou(true)} className="size-full object-cover" /> : <Play className="size-3.5" />}
    </span>
  );
}

const big = 'font-mono text-[30px] leading-none font-semibold tracking-tight tabular';

function GlobalMetrics() {
  const [period, setPeriod] = useState('hoje');
  const [detail, setDetail] = useState(false);
  const client = useQueryClient();
  const { data: d, isFetching, error, refetch } = useDashboardQuery('/dashboard/metricas-globais', {
    params: { period }, intervalo: 30_000, eventos: ['insights', 'accounts', 'stories'],
  });
  const growth = d?.followersGrowth;
  const sign = growth == null ? '' : growth > 0 ? '+' : growth < 0 ? '−' : '';
  const inPeriod = period === 'hoje' ? 'hoje' : `nos últimos ${period.replace('d', '')} dias`;
  const since = d?.measuredSince ? d.measuredSince.split('-').reverse().slice(0, 2).join('/') : null;
  const recarregar = () => client.invalidateQueries({ queryKey: ['/dashboard/metricas-globais'] });
  const atualizar = useMutation({
    mutationFn: () => api.post('/insights/sync').then(r => r.data),
    onSuccess: r => {
      avisar('info', r.status === 'already_running' ? 'Coleta já em andamento' : 'Coleta solicitada à Meta',
        'O painel atualiza quando os dados forem gravados.');
      return recarregar();
    },
    onError: e => avisar('error', 'Não foi possível iniciar a coleta', e?.response?.data?.error || e.message),
  });
  const stories = useMutation({
    mutationFn: () => api.post('/analytics/story-insights/sync').then(r => r.data),
    onSuccess: async resultado => {
      await recarregar();
      if (resultado.skipped || (resultado.emAndamento && !resultado.ativos)) avisar('info', 'Coleta de stories já em andamento');
      else if (resultado.erros) avisar('warning', 'Coleta parcial de stories', `${resultado.erros} conta(s) com erro de leitura.`);
      else if (!resultado.ativos) avisar('info', 'Nenhum story ativo retornado pela Meta');
      else if (!resultado.medidos) avisar('warning', 'A Meta ainda não retornou views para os stories ativos');
      else avisar('success', 'Coleta de stories concluída', `${resultado.medidos} story(s) com visualizações medidas.`);
    },
    onError: e => avisar('error', 'Não foi possível coletar stories', e?.response?.data?.error || e.message),
  });
  const coletando = stories.isPending;

  return (
    <section aria-labelledby="global-metrics-title" className="space-y-3" data-global-metrics>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="size-2 rounded-full bg-primary shadow-[0_0_10px_var(--nx-primary)]" aria-hidden />
          <h2 id="global-metrics-title" className="text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
            Contas conectadas
          </h2>
          <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary">{d?.label ?? PERIODS.find(([v]) => v === period)?.[1]}</span>
          {d?.syncedAt && (
            <span className="text-[11px] text-muted-foreground">
              Última coleta da Meta: {new Date(d.syncedAt).toLocaleString('pt-BR')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Select.Root value={period} onValueChange={setPeriod}>
            <Select.Trigger aria-label="Período das métricas globais"
              className="flex h-8 items-center gap-2 rounded-lg border bg-background px-2 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring">
              <Select.Value /><Select.Icon><ChevronDown className="size-3" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal>
              <Select.Content position="popper" sideOffset={4} className="z-[100] min-w-[var(--radix-select-trigger-width)] rounded-lg border bg-popover p-1 text-xs text-popover-foreground shadow-lg">
                <Select.Viewport>
                  {PERIODS.map(([v, l]) => (
                    <Select.Item key={v} value={v} className="cursor-pointer rounded px-2 py-1.5 outline-none data-[highlighted]:bg-muted data-[state=checked]:font-bold">
                      <Select.ItemText>{l}</Select.ItemText>
                    </Select.Item>
                  ))}
                </Select.Viewport>
              </Select.Content>
            </Select.Portal>
          </Select.Root>
          <button
            type="button"
            onClick={() => atualizar.mutate()}
            disabled={atualizar.isPending || d?.connectedAccounts === 0}
            title="Solicitar atualização dos insights à Meta"
            aria-label="Atualizar insights da Meta"
            className="grid size-8 place-items-center rounded-lg border bg-background text-muted-foreground transition-colors hover:text-foreground"
          >
            <RefreshCw className={cn('size-3.5', (isFetching || atualizar.isPending) && 'animate-spin')} />
          </button>
        </div>
      </div>

      {error && !d ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/8 px-4 py-3 text-xs text-destructive">
          <span>Não foi possível carregar as métricas das contas conectadas.</span>
          <button type="button" className="font-semibold hover:underline" onClick={() => void refetch()}>
            Tentar novamente
          </button>
        </div>
      ) : !d ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {[0, 1, 2, 3, 4].map(i => (
            <Skeleton key={i} className="h-[132px] rounded-2xl" />
          ))}
        </div>
      ) : d.connectedAccounts === 0 ? (
        <div className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Nenhuma conta conectada no momento. Conecte uma conta para ver alcance, seguidores e o melhor post.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <Tile label="Visualizações" icon={Eye} tone="var(--nx-primary)" foot={`Ganhas ${inPeriod}, somando todos os posts de todas as contas`}>
              <p className={cn(big, 'text-primary')}>{d.views == null ? '—' : formatNumber(d.views)}</p>
            </Tile>
            <Tile
              label="Alcance somado"
              icon={Globe}
              tone="var(--nx-info)"
              foot={`Contas alcançadas ${inPeriod} (soma dos posts) · ${d.connectedAccounts} ${d.connectedAccounts === 1 ? 'conta conectada' : 'contas conectadas'}`}
            >
              <p className={big}>{d.reach == null ? '—' : formatNumber(d.reach)}</p>
            </Tile>
            <Tile
              label={growth != null ? 'Novos seguidores' : 'Seguidores'}
              icon={Users}
              tone="var(--nx-success)"
              foot={
                growth != null ? (
                  <>
                    {period === 'hoje' ? 'ganhos hoje' : inPeriod} · <strong className="font-semibold text-foreground">{formatNumber(d.followers)}</strong> no total
                  </>
                ) : (
                  'no total · o ganho aparece a partir do 2º dia de registro'
                )
              }
            >
              <p className={cn(big, growth != null && growth < 0 ? 'text-destructive' : 'text-success')} data-followers-growth>
                {growth != null ? `${sign}${formatNumber(Math.abs(growth))}` : formatNumber(d.followers)}
                {growth != null && d.followersMeasuredAccounts < d.connectedAccounts && (
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    Histórico de {d.followersMeasuredAccounts} de {d.connectedAccounts} contas
                  </span>
                )}
              </p>
            </Tile>
            <Tile label="Melhor post" icon={Flame} tone="var(--nx-warning)">
              <div className="flex h-full flex-col justify-between gap-2">
                {d.bestPost ? (
                  <a href={d.bestPost.permalink ?? undefined} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-2.5" title="Abrir no Instagram">
                    <PostThumb post={d.bestPost} className="h-12 w-[38px]" />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-primary group-hover:underline">@{d.bestPost.username}</span>
                      <span className="block font-mono text-lg leading-tight font-semibold tabular">
                        +{formatNumber(d.bestPost.gained ?? d.bestPost.views)} <span className="text-[11px] font-normal text-muted-foreground">views {inPeriod}</span>
                      </span>
                      <span className="block text-[11px] text-muted-foreground tabular">{formatNumber(d.bestPost.views)} no total</span>
                    </span>
                  </a>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhum post ganhou visualizações {inPeriod}</p>
                )}
                <button type="button" onClick={() => setDetail(v => !v)} aria-expanded={detail} aria-controls="dashboard-melhor-por-conta" className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {detail ? 'Ocultar detalhes' : 'Ver por conta'} {detail ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                </button>
              </div>
            </Tile>
            <Tile
              label="Stories"
              icon={Eye}
              tone="oklch(0.72 0.15 300)"
              extra={
                <button
                  type="button"
                  onClick={() => stories.mutate()}
                  disabled={coletando}
                  title="Coletar as visualizações dos stories ativos agora"
                  aria-label="Coletar as visualizações dos stories agora"
                  className="text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  <RefreshCw className={cn('size-3.5', coletando && 'animate-spin')} />
                </button>
              }
              foot={coletando ? 'Coletando…' : d.storyViews == null ? 'A Meta ainda não retornou visualizações neste período' : `Visualizações nos stories ${inPeriod}`}
            >
              <p className={big} style={{ color: 'oklch(0.72 0.15 300)' }}>
                {d.storyViews == null ? '—' : formatNumber(d.storyViews)}
              </p>
              {d.storyViewsObservadas != null && d.storyViewsObservadas !== d.storyViews && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatNumber(d.storyViewsObservadas)} acumuladas nos stories medidos
                </p>
              )}
            </Tile>
          </div>

          {since && (
            <p className="text-[11px] text-muted-foreground">O GhostReels mede o ganho de cada post dia a dia desde {since}: antes disso, o período conta a partir dessa data.</p>
          )}

          {detail && (
            <Card id="dashboard-melhor-por-conta" className="nx-rise-in p-4">
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="font-semibold">Melhor post de cada conta conectada</span>
                <span className="text-muted-foreground">{d.bestByAccount.length} contas</span>
              </div>
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {d.bestByAccount.map(a => (
                  <li key={a.accountId} className="flex items-center gap-2.5 rounded-xl border bg-surface-2/40 px-2.5 py-2">
                    {a.post ? <PostThumb post={a.post} className="h-10 w-8" /> : <AccountAvatar username={a.username} src={a.profilePictureUrl} className="size-8" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">@{a.username}</p>
                      <p className={cn('font-mono text-xs tabular', a.post ? 'text-primary' : 'text-muted-foreground')}>
                        {a.post ? `+${formatNumber(a.post.gained ?? a.post.views)} views ${inPeriod} · ${formatNumber(a.post.views)} no total` : `Nenhum post ganhou views ${inPeriod}`}
                      </p>
                    </div>
                    {a.post?.permalink && (
                      <a href={a.post.permalink} target="_blank" rel="noopener noreferrer" title="Abrir no Instagram" className="p-1 text-muted-foreground hover:text-foreground">
                        <ExternalLink className="size-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </section>
  );
}

/* ── Ranking das contas (30 dias) ──────────────────────────────────────── */

const SORTS = {
  views: { tab: 'Views', unit: 'views por post', short: 'views/post', value: r => r.avgViews, fmt: r => formatCompact(Math.round(r.avgViews)) },
  likes: { tab: 'Curtidas', unit: 'curtidas por post', short: 'curtidas/post', value: r => r.avgLikes, fmt: r => formatCompact(Math.round(r.avgLikes)) },
  engagement: { tab: 'Engajamento', unit: 'engajamento', short: 'engaj.', value: r => r.engagementRate, fmt: r => formatPercent(r.engagementRate) },
  posts: { tab: 'Posts', unit: 'posts em 30 dias', short: 'posts', value: r => r.posts, fmt: r => formatNumber(r.posts) },
};
const SORT_OPTIONS = Object.keys(SORTS).map(k => [k, SORTS[k].tab]);

/** O nome da conta no Instagram (sem nome, o @). */
const accountName = r => r.name?.trim() || r.username;

/** Os outros números da conta (o do critério escolhido já aparece em destaque). */
function otherStats(r, sort) {
  const parts = [];
  if (sort !== 'views') parts.push(`${formatCompact(Math.round(r.avgViews))} views`);
  if (sort !== 'likes') parts.push(`${formatCompact(Math.round(r.avgLikes))} curtidas`);
  if (sort !== 'engagement' && r.engagementRate != null) parts.push(`${formatPercent(r.engagementRate)} eng.`);
  if (sort !== 'posts') parts.push(`${r.posts} ${r.posts === 1 ? 'post' : 'posts'}`);
  return parts.join(' · ');
}

const CONTA_HREF = '/metricas-perfis';

/** Um lugar do pódio: o 1º no meio, maior, com coroa; o 2º e o 3º um degrau abaixo. */
function PodiumSpot({ r, pos, sort }) {
  const first = pos === 1;
  return (
    <Link
      to={`${CONTA_HREF}?conta=${encodeURIComponent(r.accountId)}&periodo=30d`}
      className={cn(
        'group relative flex min-w-0 flex-col items-center rounded-2xl border px-2 pb-3 text-center transition-all hover:-translate-y-0.5 hover:border-primary/45',
        first ? 'order-2 border-primary/50 bg-gradient-to-b from-primary/[0.2] via-primary/[0.07] to-transparent pt-5 shadow-[var(--nx-glow-primary)]' : 'mt-5 bg-surface-2/45 pt-4',
        pos === 2 && 'order-1',
        pos === 3 && 'order-3',
      )}
      data-testid="ranking-podio"
    >
      {first && <Crown className="absolute -top-3 size-6 fill-amber-400/30 text-amber-400 drop-shadow-[0_0_8px_rgb(251_191_36/0.6)]" aria-hidden />}
      <span className="relative">
        <AccountAvatar
          username={r.username}
          src={r.profilePictureUrl}
          className={cn('ring-2 ring-offset-2 ring-offset-card', first ? 'size-14 text-sm ring-amber-400/80 sm:size-16' : 'size-11 text-xs ring-border sm:size-12')}
        />
        <Medal pos={pos} className="absolute -right-2 -bottom-1.5 size-6 text-[10px]" />
      </span>
      <span className="mt-3 w-full truncate px-1 text-[13px] leading-tight font-bold group-hover:text-primary" title={accountName(r)} data-sem-traducao>
        {accountName(r)}
      </span>
      <span className="w-full truncate px-1 text-[11px] leading-tight text-muted-foreground" title={`@${r.username}`} data-sem-traducao>
        @{r.username}
      </span>
      <span className={cn('mt-1.5 font-mono leading-none font-extrabold tracking-tight tabular', first ? 'text-xl text-primary sm:text-2xl' : 'text-lg')}>{SORTS[sort].fmt(r)}</span>
      <span className="mt-1 text-[9.5px] font-bold tracking-[0.1em] whitespace-nowrap text-muted-foreground uppercase">
        <span className="sm:hidden">{SORTS[sort].short}</span>
        <span className="hidden sm:inline">{SORTS[sort].unit}</span>
      </span>
      <span className="mt-2.5 hidden w-full border-t pt-2 text-[10.5px] leading-snug text-muted-foreground tabular sm:block">{otherStats(r, sort)}</span>
    </Link>
  );
}

/** Do 4º em diante: posição, conta, os outros números e o valor com a barra comparada ao líder. */
function ListRow({ r, pos, sort, best }) {
  const v = SORTS[sort].value(r) ?? 0;
  return (
    <li>
      <Link to={`${CONTA_HREF}?conta=${encodeURIComponent(r.accountId)}&periodo=30d`} className="group flex items-center gap-3 rounded-xl border bg-surface-2/30 px-3 py-2 transition-colors hover:border-primary/35 hover:bg-primary/[0.04]" data-testid="ranking-linha-conta">
        <span className="w-5 shrink-0 text-center font-mono text-[12px] font-bold text-muted-foreground">{pos}</span>
        <AccountAvatar username={r.username} src={r.profilePictureUrl} className="size-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] leading-tight font-semibold group-hover:text-primary" title={accountName(r)} data-sem-traducao>
            {accountName(r)}
          </span>
          <span className="mt-0.5 block truncate text-[11px] leading-tight text-muted-foreground tabular">
            @{r.username}
            <span className="text-muted-foreground/70"> · {otherStats(r, sort)}</span>
          </span>
        </span>
        <span className="w-[5.5rem] shrink-0 text-right">
          <span className="block font-mono text-[13.5px] font-bold tabular">{SORTS[sort].fmt(r)}</span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-gradient-to-r from-primary to-brand-2" style={{ width: `${Math.max(3, best > 0 ? (v / best) * 100 : 0)}%` }} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Quantas contas o quadro mostra (pódio + lista); o resto fica em Perfis. */
const SHOWN = 8;

function RankingPanel({ data }) {
  const [sort, setSort] = useState('views');
  const rows = data?.ranking ?? [];
  const value = SORTS[sort].value;
  // Sem o número (engajamento de conta sem seguidores lidos) vai para o fim; empate: mais views.
  const sorted = [...rows].sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1) || b.avgViews - a.avgViews || a.username.localeCompare(b.username));
  const podium = sorted.slice(0, 3);
  const rest = sorted.slice(3, SHOWN);
  const lead = sorted[0];
  const best = lead ? Math.max(1, value(lead) ?? 0) : 1;

  return (
    <Card className="relative flex flex-col gap-0 overflow-hidden p-0" data-testid="ranking">
      <span className="pointer-events-none absolute -top-24 -left-16 size-64 rounded-full bg-primary/15 blur-3xl" aria-hidden />
      <ShowcaseHeader icon={Trophy} title="Top contas" eyebrow="Ranking · 30 dias" to="/performance" cta="Analytics" />
      {!rows.length ? (
        <div className="relative grid min-h-48 place-items-center px-5 pb-5 text-sm text-muted-foreground">Sem métricas nos últimos 30 dias.</div>
      ) : (
        <Tabs.Root value={sort} onValueChange={setSort} className="relative flex flex-1 flex-col gap-4 px-5 pt-4 pb-5">
          <Tabs.List aria-label="Ordenar o ranking por" className="grid grid-cols-2 gap-1 rounded-2xl border p-1 sm:grid-cols-4">
            {SORT_OPTIONS.map(([value, label]) => (
              <Tabs.Trigger key={value} value={value}
                className="rounded-xl px-2 py-1 text-xs font-semibold text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <Tabs.Content value={sort} className="flex flex-1 flex-col gap-4 outline-none">
          <div className={cn('grid gap-2 pt-2', podium.length === 1 ? 'grid-cols-1' : podium.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
            {podium.map((r, i) => (
              <PodiumSpot key={r.accountId} r={r} pos={i + 1} sort={sort} />
            ))}
          </div>
          {rest.length > 0 && (
            <ol className="space-y-1.5" aria-label="Do 4º lugar em diante">
              {rest.map((r, i) => (
                <ListRow key={r.accountId} r={r} pos={i + 4} sort={sort} best={best} />
              ))}
            </ol>
          )}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-surface-2/40 px-3.5 py-2.5 text-[11.5px] text-muted-foreground">
            <span>Média por post · Reels e feed · engajamento = interações ÷ seguidores</span>
            {rows.length > SHOWN && (
              <Link to={CONTA_HREF} className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline">
                +{rows.length - SHOWN} contas <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            )}
          </div>
          </Tabs.Content>
        </Tabs.Root>
      )}
    </Card>
  );
}

/* ── Top posts (30 dias) ───────────────────────────────────────────────── */

function TopPostThumb({ src }) {
  const [falhou, setFalhou] = useState(false);
  const url = imageUrl(src);
  if (!url || falhou) return null;
  return <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFalhou(true)} className="size-full object-cover transition group-hover:scale-105" />;
}

function TopPostsPanel({ data }) {
  const posts = data?.topPosts ?? [];
  return (
    <Card className="relative flex flex-col gap-0 overflow-hidden p-0">
      <span className="pointer-events-none absolute -right-20 -bottom-24 size-72 rounded-full bg-brand-2/15 blur-3xl" aria-hidden />
      <ShowcaseHeader icon={Eye} title="Top posts" eyebrow="Mais vistos · 30 dias" to="/top-posts" cta="Top posts" />
      {!posts.length ? (
        <div className="relative grid min-h-48 flex-1 place-items-center px-5 pb-5 text-sm text-muted-foreground">As métricas dos posts aparecem aqui depois da sincronização.</div>
      ) : (
        <div className="relative grid flex-1 grid-cols-3 gap-2 px-5 pt-4 pb-5 sm:grid-cols-6 lg:auto-rows-fr lg:grid-cols-3">
          {posts.map((p, i) => (
            <a key={p.igMediaId} href={p.permalink ?? undefined} target="_blank" rel="noreferrer" className="group relative aspect-[4/5] overflow-hidden rounded-xl border bg-muted lg:aspect-auto lg:min-h-32">
              <TopPostThumb src={p.thumbnailUrl} />
              <span className={cn('absolute top-1.5 left-1.5 grid size-5 place-items-center rounded-full font-mono text-[10px] font-bold', i < 3 ? 'bg-primary text-primary-foreground' : 'bg-black/70 text-white')}>{i + 1}</span>
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-1.5 pt-5 text-[11px] text-white">
                <span className="flex items-center gap-1 font-mono font-semibold">
                  <Eye className="size-3" /> {formatCompact(p.views)}
                </span>
                <span className="block truncate opacity-80" data-sem-traducao>
                  @{p.username}
                </span>
              </span>
            </a>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ── Saúde das contas ──────────────────────────────────────────────────── */

const HEALTH_GROUP = {
  access: { title: 'Sem acesso', hint: 'Reconecte para voltar a publicar' },
  error: { title: 'Conta com erro', hint: 'Veja o motivo na conta' },
  token: { title: 'Acesso vencendo', hint: 'Reconecte antes de expirar' },
  quota: { title: 'Cota do dia cheia', hint: 'O que vier espera a cota liberar' },
  failures: { title: 'Falhas seguidas', hint: '3 ou mais falhas nas últimas 24 h' },
  failRate: { title: 'Muitas falhas', hint: '20% ou mais das publicações em 7 dias' },
  viewsDrop: { title: 'Queda de visualizações', hint: '40% ou mais contra a semana anterior' },
  followersDown: { title: 'Perdendo seguidores', hint: 'Saldo negativo em 7 dias' },
  paused: { title: 'Publicações pausadas', hint: 'Retome pela tela Contas' },
  idle: { title: 'Sem publicações', hint: 'Nada publicado nem agendado em 7 dias' },
  viewsUp: { title: 'Visualizações em alta', hint: 'Subiram na semana' },
};

const HEALTH_TONE = {
  good: { text: 'text-success', bg: 'bg-success/10' },
  info: { text: 'text-sky-400', bg: 'bg-sky-400/10' },
  warning: { text: 'text-warning', bg: 'bg-warning/10' },
  critical: { text: 'text-destructive', bg: 'bg-destructive/10' },
};

function AvatarStack({ items, max = 3 }) {
  return (
    <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden>
      {items.slice(0, max).map(a => (
        <AccountAvatar key={a.accountId} username={a.username} src={a.profilePictureUrl} className="size-6 text-[9px] ring-2 ring-card" />
      ))}
      {items.length > max && <span className="grid size-6 place-items-center rounded-full bg-surface-3 font-mono text-[9.5px] font-bold text-muted-foreground ring-2 ring-card">+{items.length - max}</span>}
    </span>
  );
}

function AccountsHealth({ items, loading }) {
  const list = items ?? [];
  const total = list.length;
  const count = levels => list.filter(h => levels.includes(h.level)).length;
  const pct = n => (total ? Math.round((n / total) * 100) : 0);
  const rows = [
    { key: 'ok', label: 'Saudáveis', value: count(['good', 'info']), color: 'var(--nx-success)' },
    { key: 'warning', label: 'Atenção', value: count(['warning']), color: 'var(--nx-warning)' },
    { key: 'critical', label: 'Críticas', value: count(['critical']), color: 'var(--nx-destructive)' },
  ];
  const index = total ? Math.round(list.reduce((n, h) => n + h.score, 0) / total) : 0;

  // Contas com atenção agrupadas pelo pior motivo: críticas primeiro, depois as maiores.
  const groups = new Map();
  for (const h of list) {
    if (h.level !== 'warning' && h.level !== 'critical') continue;
    const code = h.reasons[0]?.code ?? 'error';
    const g = groups.get(code) ?? { code, level: h.level, items: [] };
    if (h.level === 'critical') g.level = 'critical';
    g.items.push(h);
    groups.set(code, g);
  }
  const actions = [...groups.values()].sort((a, b) => Number(b.level === 'critical') - Number(a.level === 'critical') || b.items.length - a.items.length);
  const needAction = actions.reduce((n, g) => n + g.items.length, 0);

  return (
    <Card className="relative flex flex-col gap-0 overflow-hidden p-0" data-testid="saude-card">
      <span className="pointer-events-none absolute -right-20 -bottom-24 size-64 rounded-full bg-brand-2/12 blur-3xl" aria-hidden />
      <ShowcaseHeader icon={HeartPulse} title="Saúde das contas" eyebrow={`${formatNumber(total)} ${total === 1 ? 'conta' : 'contas'}`} to="/accounts" cta="Contas" />
      {loading ? (
        <div className="px-5 pt-4 pb-5">
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col gap-4 px-5 pt-4 pb-5">
          <div className="flex items-center gap-4" data-testid="saude-contas">
            <Donut size={132} stroke={12} segments={rows} label={rows.map(r => `${r.value} ${r.label.toLowerCase()}`).join(', ')}>
              <div>
                <p className="font-mono text-[28px] leading-none font-extrabold tracking-tight tabular">
                  {pct(rows[0].value)}
                  <span className="text-base text-muted-foreground">%</span>
                </p>
                <p className="mt-1 text-[9.5px] font-bold tracking-[0.12em] text-muted-foreground uppercase">saudáveis</p>
              </div>
            </Donut>
            <ul className="min-w-0 flex-1 space-y-1.5">
              {rows.map(r => (
                <li key={r.key} className="rounded-lg border bg-surface-2/35 px-2.5 py-1.5">
                  <div className="flex items-center gap-2 text-[12.5px]">
                    <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: r.color }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.label}</span>
                    <span className="font-mono font-bold tabular">{r.value}</span>
                    <span className="w-8 text-right font-mono text-[10.5px] text-muted-foreground tabular">{pct(r.value)}%</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full" style={{ width: `${pct(r.value)}%`, background: r.color }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border bg-surface-2/35 px-3.5 py-2.5" data-testid="saude-indice">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10.5px] font-bold tracking-[0.1em] text-muted-foreground uppercase">Índice de saúde</span>
              <span className="font-mono text-[15px] font-extrabold tabular">
                {index}
                <span className="text-[11px] font-medium text-muted-foreground">/100</span>
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Índice de saúde ${index} de 100`}>
              <span className={cn('block h-full rounded-full', index >= 80 ? 'bg-success' : index >= 50 ? 'bg-warning' : 'bg-destructive')} style={{ width: `${Math.max(2, index)}%` }} />
            </div>
          </div>

          {actions.length ? (
            <div>
              <p className="mb-2 flex items-center justify-between text-[10.5px] font-bold tracking-[0.1em] text-muted-foreground uppercase">
                Precisam de ação
                <span className="rounded-full bg-destructive/12 px-2 py-0.5 font-mono text-[10.5px] text-destructive tabular">{needAction}</span>
              </p>
              <ul className="space-y-1.5" data-testid="saude-acoes">
                {actions.slice(0, 3).map(g => {
                  const { title, hint } = HEALTH_GROUP[g.code] ?? HEALTH_GROUP.error;
                  const one = g.items.length === 1 ? g.items[0] : null;
                  const Icon = g.level === 'critical' ? XCircle : AlertTriangle;
                  return (
                    <li key={g.code}>
                      <Link to="/accounts" className="group flex items-center gap-3 rounded-xl border bg-surface-2/30 px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary/5">
                        <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', HEALTH_TONE[g.level].bg, HEALTH_TONE[g.level].text)}>
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold">{title}</span>
                          <span className="block text-[11px] leading-snug text-muted-foreground">{one ? `@${one.username} · ${hint}` : hint}</span>
                        </span>
                        <AvatarStack items={g.items} />
                        <span className="w-5 text-right font-mono text-sm font-bold tabular">{g.items.length}</span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {actions.length > 3 && (
                <Link to="/accounts" className="mt-2 block text-center text-[11px] font-semibold text-primary hover:underline">
                  {actions.length - 3 === 1 ? 'Ver o outro motivo' : `Ver os outros ${actions.length - 3} motivos`}
                </Link>
              )}
            </div>
          ) : total ? (
            <p className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/8 px-3 py-2.5 text-[13px] text-success">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden /> Todas as contas estão saudáveis.
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}

/* ── Desempenho de publicação (14 dias) ─────────────────────────────────── */

function MiniStat({ icon: Icon, label, value, sub, tone, meter }) {
  return (
    <div className="min-w-0 rounded-xl border bg-surface-2/40 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.1em] text-muted-foreground uppercase">
        <Icon className={cn('size-3.5 shrink-0', tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-primary')} aria-hidden />
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-1.5 font-mono text-[20px] leading-none font-extrabold tracking-tight tabular">{value}</p>
      {meter != null ? (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-success" style={{ width: `${Math.max(2, Math.min(100, meter))}%` }} />
        </div>
      ) : (
        <p className="mt-1.5 truncate text-[11px] text-muted-foreground">{sub}</p>
      )}
    </div>
  );
}

function PublishingPanel({ daily, loading }) {
  const published = daily.reduce((s, d) => s + d.published, 0);
  const failed = daily.reduce((s, d) => s + d.failed, 0);
  const tries = published + failed;
  const rate = tries ? (published / tries) * 100 : null;
  const best = daily.reduce((b, d) => (d.published > (b?.published ?? 0) ? d : b), undefined);
  const avg = daily.length ? published / daily.length : 0;
  return (
    <Card className="relative flex flex-col gap-0 overflow-hidden p-0 xl:col-span-2" data-testid="desempenho-publicacao">
      <span className="pointer-events-none absolute -top-24 -left-16 size-64 rounded-full bg-primary/12 blur-3xl" aria-hidden />
      <ShowcaseHeader icon={Activity} title="Desempenho de publicação" eyebrow="14 dias · todas as contas" to="/scheduler" cta="Agendamentos" />
      <div className="relative grid grid-cols-2 gap-2 px-5 pt-4 lg:grid-cols-4">
        <MiniStat icon={Send} label="Publicadas" value={formatNumber(published)} sub={`${formatNumber(Math.round(avg))} por dia em média`} />
        <MiniStat icon={AlertTriangle} tone="warning" label="Falhas" value={formatNumber(failed)} sub={tries ? `${formatPercent(Math.round((failed / tries) * 1000) / 10)} das tentativas` : 'Nenhuma tentativa'} />
        <MiniStat icon={CheckCircle2} tone="success" label="Taxa de sucesso" value={rate == null ? '—' : formatPercent(Math.round(rate * 10) / 10)} meter={rate} />
        <MiniStat icon={Trophy} label="Melhor dia" value={best ? formatNumber(best.published) : '—'} sub={best ? `publicadas em ${formatShortDay(best.date)}` : 'Sem publicações ainda'} />
      </div>
      <div className="relative flex flex-1 flex-col px-5 pt-4 pb-5">
        {loading ? <Skeleton className="h-[260px] w-full rounded-2xl" /> : <PerformanceChart data={daily} height={260} />}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11.5px] text-muted-foreground">
          <span className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--nx-chart-1)]" aria-hidden /> Publicadas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--nx-chart-critical)]" aria-hidden /> Falhas
            </span>
          </span>
          <span>Passe o mouse num dia para ver os números</span>
        </div>
      </div>
    </Card>
  );
}

/* ── Ranking de usuários (só o administrador) ──────────────────────────── */

function TopUsersSection() {
  const me = getUsuario();
  const admin = me?.papel === 'admin';
  const [period, setPeriod] = useState('month');
  const { data, isLoading, error, refetch } = useApi('/dashboard/ranking-usuarios', { intervalo: 60_000, ativo: admin });
  if (!admin) return null;

  const rows = ranked(data, period);
  const top = rows.slice(0, 5);
  const leader = rows[0];
  const systemTotal = data?.totals[period] ?? 0;
  const share = leader && systemTotal > 0 ? Math.round((leader[period] / systemTotal) * 100) : 0;

  return (
    <Section id="dash-ranking-usuarios" title="Ranking de usuários" hint="Quem mais teve visualizações no sistema" icon={Trophy}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* Top 5 */}
        <Card className="relative gap-0 overflow-hidden p-0" data-testid="ranking-usuarios">
          <span className="pointer-events-none absolute -top-24 -left-16 size-64 rounded-full bg-primary/15 blur-3xl" aria-hidden />
          <div className="relative flex items-center gap-3 px-5 pt-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-brand-2 text-primary-foreground shadow-[var(--nx-glow-primary)]">
              <Trophy className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[17px] leading-tight font-extrabold tracking-tight uppercase">Top usuários</h3>
              <Eyebrow icon={Crown} className="mt-0.5">
                Ranking
              </Eyebrow>
            </div>
            <Link
              to="/admin/ranking"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-primary to-brand-2 px-3.5 py-2 text-[11.5px] font-bold tracking-wide text-primary-foreground uppercase shadow-[var(--nx-glow-primary)] transition-transform hover:-translate-y-px"
              data-testid="ver-ranking"
            >
              Ver ranking <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
          <div className="relative px-5 pt-4">
            <Segmented value={period} onChange={setPeriod} options={PERIOD_OPTIONS} label="Período do ranking" size="sm" className="w-full [&>button]:flex-1" />
          </div>
          <div className="relative px-5 pt-3 pb-5">
            {error ? (
              <ErrorState error={error} onRetry={() => void refetch()} />
            ) : isLoading || !data ? (
              <div className="space-y-2">
                {[0, 1, 2, 3, 4].map(i => (
                  <Skeleton key={i} className="h-[62px] rounded-2xl" />
                ))}
              </div>
            ) : top.length ? (
              <ol className="space-y-2">
                {top.map((r, i) => (
                  <RankRow key={r.id} r={r} pos={i + 1} period={period} meId={me?.id} />
                ))}
              </ol>
            ) : (
              <p className="grid min-h-40 place-items-center rounded-2xl border border-dashed text-center text-[13px] text-muted-foreground">Nenhum usuário com contas conectadas ainda.</p>
            )}
          </div>
        </Card>

        {/* Números do sistema */}
        <Card className="relative gap-0 overflow-hidden p-0">
          <span className="pointer-events-none absolute -right-20 -bottom-24 size-72 rounded-full bg-brand-2/15 blur-3xl" aria-hidden />
          <div className="relative flex h-full flex-col gap-4 p-5">
            <div>
              <Eyebrow>Visualizações no sistema</Eyebrow>
              <p className="mt-1 text-[13px] text-muted-foreground">Posts, Reels e Stories de todas as contas conectadas dos usuários.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <StatBox icon={TrendingUp} label="Hoje" value={formatNumber(data?.totals.today ?? 0)} active={period === 'today'} onClick={() => setPeriod('today')} />
              <StatBox icon={CalendarRange} label="Semana" value={formatNumber(data?.totals.week ?? 0)} active={period === 'week'} onClick={() => setPeriod('week')} />
              <StatBox icon={CalendarDays} label="Mês" value={formatNumber(data?.totals.month ?? 0)} active={period === 'month'} onClick={() => setPeriod('month')} />
              <StatBox icon={InfinityIcon} label="Total" value={formatNumber(data?.totals.total ?? 0)} active={period === 'total'} onClick={() => setPeriod('total')} />
            </div>
            {leader && leader[period] > 0 && (
              <div className="rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/[0.12] via-primary/[0.04] to-transparent p-4" data-testid="ranking-destaque">
                <Eyebrow icon={Crown}>Líder · {PERIOD_LABEL[period].tab}</Eyebrow>
                <div className="mt-2.5 flex items-center gap-3">
                  <UserAvatar user={{ name: displayName(leader), avatarUrl: leader.avatarUrl }} className="size-11 text-xs ring-2 ring-amber-400/80 ring-offset-2 ring-offset-card" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold" data-sem-traducao>
                      {displayName(leader)}
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      <strong className="text-foreground">{share}%</strong> das visualizações do sistema
                    </p>
                  </div>
                  <p className="font-mono text-lg font-extrabold text-primary tabular">{formatNumber(leader[period])}</p>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${share}% das visualizações do sistema`}>
                  <span className="block h-full rounded-full bg-gradient-to-r from-primary to-brand-2 transition-[width] duration-500" style={{ width: `${Math.max(2, share)}%` }} />
                </div>
              </div>
            )}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-surface-2/40 px-4 py-3">
              <p className="text-[12.5px] text-muted-foreground">
                <strong className="text-foreground">{data?.items.length ?? 0}</strong> usuários com contas conectadas · {PERIOD_LABEL[period].badge.toLowerCase()}
              </p>
              <Link to="/admin/ranking" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
                Ranking completo <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </Section>
  );
}

/* ── Página ────────────────────────────────────────────────────────────── */

/**
 * Contas que o Instagram bloqueou até a pessoa confirmar que é humana
 * (checkpoint). Enquanto isso a Meta recusa tudo delas — publicar, stories,
 * views, público — e só quem tem a senha resolve, em instagram.com.
 */
function VerificacaoPendente({ contas }) {
  if (!contas?.length) return null;
  const n = contas.length;
  return (
    <section role="alert" data-testid="verificacao-pendente"
      className="relative overflow-hidden rounded-2xl border border-warning/40 bg-[linear-gradient(135deg,color-mix(in_oklch,var(--nx-warning)_12%,transparent),transparent_60%)] p-5 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning ring-1 ring-warning/30">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-base font-bold">
              {n === 1 ? '1 conta está bloqueada pelo Instagram' : `${n} contas estão bloqueadas pelo Instagram`} até você confirmar que é humano
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              Enquanto isso a Meta recusa <strong className="text-foreground">tudo</strong> {n === 1 ? 'dessa conta' : 'dessas contas'}: publicar, ler views,
              stories e o público. Entre em <strong className="text-foreground">instagram.com</strong> com {n === 1 ? 'ela' : 'cada uma'}, siga o que o Instagram
              pedir e pronto — o painel volta a funcionar {n === 1 ? 'nela' : 'nelas'} sozinho em até 5 minutos.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {contas.map(c => (
                <span key={c.accountId} className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-background/60 py-0.5 pr-2.5 pl-0.5 text-[12px] font-semibold">
                  <AccountAvatar src={c.profilePictureUrl} username={c.username} className="size-5" />@{c.username}
                </span>
              ))}
            </div>
          </div>
        </div>
        <a href="https://www.instagram.com/accounts/login/" target="_blank" rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-warning px-4 py-2.5 text-sm font-bold text-[oklch(0.2_0.03_80)] shadow-[0_8px_24px_-10px_var(--nx-warning)] transition hover:brightness-110">
          Abrir instagram.com <ExternalLink className="size-4" aria-hidden />
        </a>
      </div>
    </section>
  );
}

export default function Dashboard() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}><DashboardContent /></QueryClientProvider>;
}

function DashboardContent() {
  const { data, isLoading, error, refetch } = useDashboardQuery('/dashboard/nexora', {
    intervalo: 15_000, eventos: ['posts', 'accounts', 'stories', 'insights', 'jobs'],
  });
  const daily = data?.daily ?? [];
  const published = daily.map(d => d.published);
  const yesterday = daily.at(-2)?.published ?? 0;
  const todayCount = data?.jobs.publishedToday ?? 0;
  const delta = todayCount - yesterday;
  const noAccounts = !isLoading && data && data.accounts.total === 0;

  return (
    <div className="nx space-y-8 pb-10">
      <div className="space-y-4">
        <Hero data={data} loading={isLoading} />
        {error && !data && <ErrorState error={error} onRetry={() => void refetch()} />}
        {noAccounts && <Onboarding />}
        <VerificacaoPendente contas={data?.verificationNeeded} />
      </div>

      <Section id="dash-geral" title="Visão geral" hint="Contas, publicações e fila de hoje" icon={LayoutDashboard}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            label="Contas ativas"
            icon={Instagram}
            loading={isLoading}
            value={
              <>
                {formatNumber(data?.accounts.active)}
                <span className="text-lg text-muted-foreground">/{formatNumber(data?.accounts.total)}</span>
              </>
            }
            visual={
              data ? (
                <div className="flex h-2 w-full gap-1" role="img" aria-label={`${data.accounts.active} ativas, ${data.accounts.problem} com problema`}>
                  {data.accounts.active - data.accounts.problem > 0 && <span className="h-full rounded-full bg-[var(--nx-chart-1)]" style={{ flexGrow: data.accounts.active - data.accounts.problem }} />}
                  {data.accounts.problem > 0 && <span className="h-full rounded-full bg-warning" style={{ flexGrow: data.accounts.problem }} />}
                  {data.accounts.total - data.accounts.active > 0 && <span className="h-full rounded-full bg-muted" style={{ flexGrow: data.accounts.total - data.accounts.active }} />}
                </div>
              ) : undefined
            }
            foot={
              data?.accounts.problem ? (
                <Link to="/accounts" className="text-warning hover:underline">
                  {data.accounts.problem} precisam de atenção
                </Link>
              ) : (
                `${formatCompact(data?.accounts.followers)} seguidores somados`
              )
            }
          />
          <Kpi
            label="Postagens hoje"
            icon={Send}
            loading={isLoading}
            value={formatNumber(todayCount)}
            trend={published}
            foot={
              <span className={cn('inline-flex items-center gap-1', delta > 0 ? 'text-success' : delta < 0 ? 'text-warning' : '')}>
                {delta === 0 ? 'Igual a ontem' : `${delta > 0 ? '+' : ''}${delta} em relação a ontem`}
              </span>
            }
          />
          <Kpi
            label="Erros hoje"
            icon={XCircle}
            loading={isLoading}
            value={<span className={cn(data?.jobs.errorsToday ? 'text-warning' : '')}>{formatNumber(data?.jobs.errorsToday)}</span>}
            trend={daily.map(d => d.failed)}
            foot={`Sucesso em 7 dias: ${formatPercent(data?.jobs.successRate7d ?? null)}`}
          >
            <ProgressRing value={data?.jobs.successRate7d == null ? null : data.jobs.successRate7d / 100} size={52} stroke={6} label="Taxa de sucesso dos últimos 7 dias">
              <CheckCircle2 className="size-4 text-primary" />
            </ProgressRing>
          </Kpi>
          <Kpi
            label="Fila"
            icon={CalendarClock}
            loading={isLoading}
            value={formatNumber((data?.jobs.scheduled ?? 0) + (data?.jobs.active ?? 0))}
            trend={data?.forecast.daily.map(d => d.count)}
            foot={data?.jobs.processing ? <span className="text-primary">{data.jobs.processing} publicando agora</span> : `${formatNumber(data?.jobs.next24h)} nas próximas 24h`}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <WideMetric label="Contas adicionadas" icon={UserPlus} values={data?.accounts.added} loading={isLoading} to="/accounts" />
          <WideMetric label="Contas com problema" icon={AlertTriangle} values={data?.accounts.problems} tone="warning" loading={isLoading} to="/accounts" />
        </div>
      </Section>

      <Section id="dash-vendas" title="Vendas do bot" hint="Leads, cliques em comprar e vendas pelo Webhook" icon={Wallet} action={<PanelLink to="/webhook">Webhook</PanelLink>}>
        <BotSalesCard />
      </Section>

      {/* Sempre na tela (o antigo escondia sem contas): sem dados, cada quadro diz o que falta. */}
      <Section id="dash-instagram" title="Instagram" hint="O que as contas conectadas ganharam, lido na Meta" icon={Instagram} action={<span className="flex items-center gap-3"><PanelLink to="/diagnostico">Diagnóstico</PanelLink><PanelLink to="/performance">Analytics</PanelLink></span>}>
        <GlobalMetrics />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <RankingPanel data={data} />
          <TopPostsPanel data={data} />
        </div>
      </Section>

      <Section id="dash-publicacoes" title="Publicações" hint="Desempenho dos últimos 14 dias e saúde das contas" icon={Send} action={<PanelLink to="/scheduler">Em andamento</PanelLink>}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <PublishingPanel daily={daily} loading={isLoading || !data} />
          <AccountsHealth items={data?.health} loading={isLoading || !data} />
        </div>
      </Section>

      {/* Ranking de usuários (só o administrador vê). */}
      <TopUsersSection />

      {/* Do insta (não existia no antigo): de onde vem a audiência, pela demografia da Meta. */}
      <Section id="dash-audiencia" title="Audiência" hint="De onde vem o público das contas" icon={MapIcon}>
        <MapaDeAudiencia />
      </Section>
    </div>
  );
}
