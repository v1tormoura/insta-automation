/* Utilitários das telas portadas do Nexora antigo (lib/format.ts e lib/utils.ts de lá). */

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const LOCALE = 'pt-BR';
const numero = new Intl.NumberFormat(LOCALE);
const compacto = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 });

/** 1.284 / 12,9 mil / 4,2 mi — para números de destaque. */
export function formatCompact(n) {
  if (n === null || n === undefined) return '—';
  return Math.abs(n) >= 10_000 ? compacto.format(n) : numero.format(n);
}

export function formatNumber(n) {
  return n === null || n === undefined ? '—' : numero.format(n);
}

export function formatPercent(n) {
  return n === null || n === undefined ? '—' : `${Number(n).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}%`;
}

/** "2026-09-20" → "20/09" (meio-dia, para o fuso não virar o dia). */
export function formatShortDay(isoDate) {
  const d = new Date(`${isoDate}T12:00:00`);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const relativo = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
/** "há 5 minutos", "há 2 dias". */
export function formatRelative(iso) {
  if (!iso) return '—';
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return relativo.format(s, 'second');
  if (abs < 3600) return relativo.format(Math.round(s / 60), 'minute');
  if (abs < 86_400) return relativo.format(Math.round(s / 3600), 'hour');
  return relativo.format(Math.round(s / 86_400), 'day');
}

export const fmtBRL = v => Number(v || 0).toLocaleString(LOCALE, { style: 'currency', currency: 'BRL' });

/* Fotos (como utils/avatar.js): o CDN do Instagram recusa hotlink, então
   endereço externo passa pelo /image-proxy da API; caminho relativo
   (foto que o próprio insta guardou, ex. /uploads/avatars/...) é da API. */
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';
export function imageUrl(url) {
  if (!url) return null;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (url.startsWith('http')) return `${API_BASE}/image-proxy?url=${encodeURIComponent(url)}`;
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

/* ── Ranking de usuários (features/ranking/parts.tsx) ─────────────────── */

export const PERIOD_LABEL = {
  today: { tab: 'Hoje', unit: 'hoje', title: 'Top do dia', badge: 'Ranking diário' },
  week: { tab: 'Semana', unit: 'semana', title: 'Top da semana', badge: 'Ranking semanal' },
  month: { tab: 'Mês', unit: 'mês', title: 'Top do mês', badge: 'Ranking mensal' },
  total: { tab: 'Total', unit: 'total', title: 'Top de todos os tempos', badge: 'Ranking geral' },
};

export const PERIOD_OPTIONS = ['today', 'week', 'month', 'total'].map(p => [p, PERIOD_LABEL[p].tab]);

/** Usuários ordenados pelo período escolhido (desempate: total, depois nome). */
export function ranked(data, period) {
  return [...(data?.items ?? [])].sort((a, b) => b[period] - a[period] || b.total - a.total || a.name.localeCompare(b.name));
}

/** O nome que a pessoa escolheu em Minha conta. */
export const displayName = r => r?.name?.trim() || 'Usuário';
