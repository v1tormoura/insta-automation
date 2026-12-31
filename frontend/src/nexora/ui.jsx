/* Componentes de base do Nexora antigo (components/ui, Section, Segmented,
   avatares, States e as peças do ranking), com as mesmas classes de lá. */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Crown } from 'lucide-react';
import { cn, displayName, formatNumber, imageUrl, PERIOD_LABEL } from './lib';

/* ── Cartão, esqueleto e botão ─────────────────────────────────────────── */

export function Card({ className, ...props }) {
  return <div className={cn('nx-card-cyber relative min-w-0 rounded-2xl border bg-card/80 text-card-foreground backdrop-blur-md', className)} {...props} />;
}

export function Skeleton({ className, ...props }) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}

const BTN_BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0";
const BTN_VARIANT = {
  default: 'bg-gradient-to-r from-[var(--nx-brand-2)] to-primary font-bold text-primary-foreground shadow-[var(--nx-glow-primary)] hover:brightness-110 active:translate-y-px',
  outline: 'border bg-card/70 font-semibold text-foreground shadow-xs hover:border-primary/50 hover:bg-primary/10 active:translate-y-px',
  secondary: 'border border-primary/40 bg-primary/10 text-primary hover:bg-primary/16 active:translate-y-px',
  ghost: 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
};
const BTN_SIZE = { default: 'h-9 px-4', sm: 'h-8 rounded-lg px-3 text-[13px]', lg: 'h-10 px-6', icon: 'size-9', 'icon-sm': 'size-8' };
const btn = (variant = 'default', size = 'default', className) => cn(BTN_BASE, BTN_VARIANT[variant], BTN_SIZE[size], className);

export function Button({ variant, size, className, type = 'button', ...props }) {
  return <button type={type} className={btn(variant, size, className)} {...props} />;
}

/** O `<Button asChild><Link/></Button>` do Nexora: um link com cara de botão. */
export function ButtonLink({ variant, size, className, ...props }) {
  return <Link className={btn(variant, size, className)} {...props} />;
}

/* ── Seção, abas e estados ─────────────────────────────────────────────── */

/** Bloco de uma tela: título com ícone, uma linha curta e um atalho à direita, separados por um filete. */
export function Section({ id, title, hint, icon: Icon, action, children }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="nx-icon-tile size-7 rounded-lg">
          <Icon className="size-3.5" aria-hidden />
        </span>
        <h2 id={id} className="text-[13px] font-bold tracking-[0.1em] uppercase">
          {title}
        </h2>
        {hint && <span className="hidden text-xs text-muted-foreground sm:inline">{hint}</span>}
        <span className="h-px flex-1 bg-gradient-to-r from-border-strong to-transparent" aria-hidden />
        {action}
      </div>
      {children}
    </section>
  );
}

/** Botões de escolha única lado a lado (período, critério...). */
export function Segmented({ value, onChange, options, label, size = 'md', className }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex flex-wrap gap-1 rounded-xl border bg-surface-2/40 p-1', className)}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'rounded-lg font-medium transition-all',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === v ? 'bg-primary text-primary-foreground shadow-[var(--nx-glow-primary)]' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const mensagemDoErro = e => e?.response?.data?.error || e?.message || 'Não foi possível carregar.';

export function ErrorState({ error, onRetry, className }) {
  return (
    <div className={cn('flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center', className)}>
      <AlertTriangle className="size-5 text-destructive" aria-hidden />
      <p className="text-sm">{mensagemDoErro(error)}</p>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

/* ── Cabeçalho dos quadros de destaque ─────────────────────────────────── */

export function ShowcaseHeader({ icon: Icon, title, eyebrow, eyebrowIcon = Crown, to, cta, right }) {
  return (
    <div className="relative flex items-center gap-3 px-5 pt-5">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-brand-2 text-primary-foreground shadow-[var(--nx-glow-primary)]">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] leading-tight font-extrabold tracking-tight uppercase sm:truncate sm:text-[17px]">{title}</h2>
        <Eyebrow icon={eyebrowIcon} className="mt-0.5 whitespace-nowrap">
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

/* ── Avatares ──────────────────────────────────────────────────────────── */

export function initialsOf(name) {
  return (
    String(name || '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(p => p[0])
      .join('')
      .toUpperCase() || 'EU'
  );
}

/** Foto de perfil da pessoa (ou as iniciais num círculo vermelho). */
export function UserAvatar({ user, className }) {
  const [falhou, setFalhou] = useState(false);
  const src = imageUrl(user.avatarUrl);
  if (src && !falhou) {
    return <img src={src} alt="" onError={() => setFalhou(true)} className={cn('size-7 shrink-0 rounded-full object-cover', className)} draggable={false} />;
  }
  return (
    <span className={cn('grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-brand-2 text-[10px] font-extrabold text-primary-foreground', className)} aria-hidden>
      {initialsOf(user.name)}
    </span>
  );
}

/** Foto da conta do Instagram (ou as duas primeiras letras do @). */
export function AccountAvatar({ username, src, className }) {
  const [falhou, setFalhou] = useState(false);
  const url = imageUrl(src);
  return (
    <span className={cn('relative flex size-9 shrink-0 overflow-hidden rounded-full', className)}>
      {url && !falhou ? (
        <img src={url} alt={`@${username}`} referrerPolicy="no-referrer" onError={() => setFalhou(true)} className="aspect-square size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center rounded-full bg-gradient-to-br from-brand/30 to-brand-2/30 text-xs font-semibold uppercase">
          {String(username || '').slice(0, 2)}
        </span>
      )}
    </span>
  );
}

/* ── Peças do ranking (features/ranking/parts.tsx) ─────────────────────── */

const MEDAL = [
  'from-amber-200 via-amber-400 to-amber-600 text-amber-950 shadow-[0_0_14px_rgb(251_191_36/0.5)]',
  'from-zinc-50 via-zinc-300 to-zinc-500 text-zinc-800 shadow-[0_0_10px_rgb(212_212_216/0.35)]',
  'from-orange-200 via-orange-400 to-orange-700 text-orange-950 shadow-[0_0_10px_rgb(251_146_60/0.35)]',
];

/** Medalha da posição: ouro, prata e bronze; do 4º em diante, o vermelho da marca. */
export function Medal({ pos, className }) {
  return (
    <span
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-b font-mono text-[12px] font-extrabold ring-1 ring-white/25 ring-inset',
        MEDAL[pos - 1] ?? 'from-primary to-brand-2 text-primary-foreground shadow-[0_0_12px_color-mix(in_oklch,var(--nx-primary)_45%,transparent)]',
        className,
      )}
      aria-label={`${pos}º lugar`}
    >
      {pos}
    </span>
  );
}

/** Rótulo pequeno em caixa alta (como "RANKING MENSAL"). */
export function Eyebrow({ icon: Icon, children, className }) {
  return (
    <p className={cn('inline-flex items-center gap-1.5 text-[10.5px] font-bold tracking-[0.14em] text-primary uppercase', className)}>
      {Icon && <Icon className="size-3.5 text-amber-400" aria-hidden />}
      {children}
    </p>
  );
}

/** Um número do topo (Líder, Hoje, Mês, Total). */
export function StatBox({ icon: Icon, label, value, active, onClick, testId }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
        <span className={cn('grid size-6 place-items-center rounded-md', active ? 'bg-primary/20 text-primary' : 'bg-surface-3 text-muted-foreground')}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        {label}
      </span>
      <span className="mt-2.5 block truncate font-mono text-lg leading-tight font-extrabold tracking-tight tabular sm:text-2xl">{value}</span>
    </>
  );
  const cls = cn(
    'min-w-0 rounded-2xl border px-4 py-3.5 text-left transition-all',
    active ? 'border-primary/55 bg-gradient-to-b from-primary/[0.14] to-primary/[0.03] shadow-[var(--nx-glow-primary)]' : 'bg-surface-2/50',
    onClick && !active && 'hover:border-primary/30 hover:bg-primary/[0.04]',
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cls} aria-pressed={active} data-testid={testId}>
      {body}
    </button>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}

const STAT_ORDER = [
  { key: 'today', label: 'Hoje' },
  { key: 'week', label: 'Semana' },
  { key: 'month', label: 'Mês' },
  { key: 'total', label: 'Total' },
];

/**
 * Linha de um usuário: medalha, foto, nome (coroa no 1º) e o valor do período
 * à direita. Na versão detalhada (tela Ranking), a posição, as contas e os
 * quatro números; no celular os números descem para uma faixa própria.
 */
export function RankRow({ r, pos, period, meId, detailed = false }) {
  const first = pos === 1;
  const name = displayName(r);
  const contas = `${r.accounts} ${r.accounts === 1 ? 'conta' : 'contas'}`;
  const nameLine = (
    <span className="flex min-w-0 items-center gap-1.5">
      {first && <Crown className="size-3.5 shrink-0 fill-amber-400/30 text-amber-400" aria-hidden />}
      <span className="truncate text-[14px] font-bold group-hover:text-primary">{name}</span>
      {r.id === meId && <span className="shrink-0 rounded-md bg-primary/15 px-1.5 py-px text-[9.5px] font-bold tracking-wide text-primary uppercase">você</span>}
    </span>
  );
  const value = (
    <span className={cn('font-mono font-extrabold tabular', detailed ? 'text-[15px] sm:text-base' : 'text-[13.5px]', first ? 'text-primary' : 'text-foreground')}>{formatNumber(r[period])}</span>
  );
  const avatar = (
    <UserAvatar
      user={{ name, avatarUrl: r.avatarUrl }}
      className={cn('shrink-0 ring-2 ring-offset-2 ring-offset-card', detailed ? 'size-10 text-[11px] sm:size-11 sm:text-xs' : 'size-10 text-[11px]', first ? 'ring-amber-400/80' : 'ring-border')}
    />
  );
  const shell = cn(
    'group rounded-2xl border px-3 transition-all hover:-translate-y-px hover:border-primary/40',
    first ? 'border-primary/50 bg-gradient-to-r from-primary/[0.16] via-primary/[0.06] to-transparent shadow-[var(--nx-glow-primary)]' : 'bg-surface-2/40',
  );

  if (!detailed) {
    return (
      <li>
        <div className={cn(shell, 'flex items-center gap-3 py-2.5')} data-testid="ranking-linha">
          <Medal pos={pos} />
          {avatar}
          <span className="min-w-0 flex-1">
            {nameLine}
            <span className="block truncate text-[11.5px] text-muted-foreground">{contas}</span>
          </span>
          <span className="shrink-0 text-right">{value}</span>
        </div>
      </li>
    );
  }

  return (
    <li>
      <div className={cn(shell, 'grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 py-3 sm:gap-x-4 sm:px-4')} data-testid="ranking-linha">
        <Medal pos={pos} className="sm:row-span-2" />
        <span className="sm:row-span-2">{avatar}</span>
        <span className="min-w-0">
          {nameLine}
          <span className="mt-0.5 block truncate text-[10.5px] font-bold tracking-[0.1em] text-muted-foreground uppercase">
            Rank-{String(pos).padStart(2, '0')} · {contas}
          </span>
        </span>
        <span className="text-right sm:row-span-2">
          {value}
          <span className="ml-1 hidden text-[11.5px] font-medium text-muted-foreground sm:inline">{PERIOD_LABEL[period].unit}</span>
        </span>
        <span className="col-span-4 grid grid-cols-4 gap-1 rounded-xl bg-background/40 px-2 py-1.5 text-[11px] text-muted-foreground tabular sm:col-span-1 sm:col-start-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-3 sm:bg-transparent sm:p-0 sm:text-[11.5px]">
          {STAT_ORDER.map(st => (
            <span key={st.key} className="min-w-0 text-center sm:text-left">
              <span className="block sm:inline">{st.label} </span>
              <strong className={cn('font-mono', st.key === period ? 'text-primary' : 'text-foreground')}>{formatNumber(r[st.key])}</strong>
            </span>
          ))}
        </span>
      </div>
    </li>
  );
}
