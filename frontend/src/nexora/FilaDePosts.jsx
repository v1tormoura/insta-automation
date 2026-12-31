/**
 * Dashboard → Fila de posts: os próximos envios a sair, com pausar, retomar e
 * cancelar sem sair do painel. Lê a mesma rota da tela Fila, então os números
 * são os mesmos nas duas.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Film, ListVideo, Loader2, Pause, Play, Plus, X } from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { controlarEnvio, perguntaDeCancelar } from '../components/fila/controlarEnvio';
import { avisar } from '../services/avisos';
import { aSeguirNoEnvio, contagemDeMidias, plural, tituloDoEnvio } from '../utils/fila';
import { useDashboardQuery } from './useDashboardQuery';
import { cn, formatNumber, imageUrl } from './lib';
import { AccountAvatar, Button, ButtonLink, Card, ErrorState, ShowcaseHeader, Skeleton } from './ui';

const QUANTOS = 5;

export default function FilaDePosts() {
  const { data, error, refetch } = useDashboardQuery('/posts/fila/envios', {
    params: { status: 'andamento', limit: QUANTOS }, intervalo: 30_000, eventos: ['posts', 'jobs'],
  });
  const [ocupado, setOcupado] = useState('');
  const [cancelar, setCancelar] = useState(null);

  async function controlar(envio, acao) {
    setOcupado(envio.id);
    try { await controlarEnvio(envio, acao); }
    catch (e) { avisar('error', `Não foi possível ${acao}`, e?.response?.data?.error || e.message); }
    await refetch();
    setOcupado('');
    setCancelar(null);
  }

  const envios = data?.envios ?? [];
  const saindo = data?.contagens.processando ?? 0;
  const esperando = data?.contagens.pendente ?? 0;
  const restantes = (data?.paginacao.total ?? 0) - envios.length;

  return (
    <Card className="flex flex-col overflow-hidden p-0" data-testid="fila-de-posts">
      <ShowcaseHeader icon={ListVideo} title="Fila de posts" to="/fila" cta="Ver fila" eyebrowIcon={Clock}
        eyebrow={data ? [`${formatNumber(esperando)} na fila`, saindo && `${formatNumber(saindo)} saindo`].filter(Boolean).join(' · ') : 'O que vai sair'} />

      {error && !data ? <div className="p-5"><ErrorState error={error} onRetry={() => void refetch()} /></div>
        : !data ? <div className="space-y-2 p-5">{[0, 1, 2].map(i => <Skeleton key={i} className="h-[74px] rounded-xl" />)}</div>
          : !envios.length ? (
            <div className="flex flex-col items-center gap-3 px-5 pt-6 pb-7 text-center">
              <CheckCircle2 className="size-6 text-success" aria-hidden />
              <p className="text-sm text-muted-foreground">Nada na fila. O que você postar ou agendar aparece aqui até sair.</p>
              <ButtonLink to="/posts" size="sm" variant="secondary"><Plus /> Novo envio</ButtonLink>
            </div>
          ) : (
            <ul className="space-y-2 px-5 pt-4 pb-5">
              {envios.map(envio => (
                <Envio key={envio.id} envio={envio} ocupado={ocupado === envio.id}
                  onControlar={acao => (acao === 'cancelar' ? setCancelar(envio) : controlar(envio, acao))} />
              ))}
              {restantes > 0 && (
                <li>
                  <Link to="/fila" className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-primary hover:underline">
                    Mais {plural(restantes, 'envio', 'envios')} na fila <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
              )}
            </ul>
          )}

      <ConfirmModal open={!!cancelar} carregando={!!cancelar && ocupado === cancelar.id} onCancel={() => setCancelar(null)}
        onConfirm={() => controlar(cancelar, 'cancelar')} {...(cancelar ? perguntaDeCancelar(cancelar) : { title: '', message: '' })} />
    </Card>
  );
}

function Envio({ envio, ocupado, onControlar }) {
  const { situacao, controle, total, publicadas, falhas } = envio;
  const { titulo, proprio } = tituloDoEnvio(envio);
  const Icone = situacao === 'processando' ? Loader2 : situacao === 'pausado' ? Pause : Clock;
  const pct = n => `${total ? (n / total) * 100 : 0}%`;

  return (
    <li className="grid grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 rounded-xl border bg-surface-2/40 p-3 md:grid-cols-[42px_minmax(0,1fr)_minmax(0,210px)_auto] md:gap-x-5">
      <Capa src={envio.imagens[0]} />

      <div className="min-w-0">
        <p className="truncate text-sm font-bold" title={titulo}>{titulo}</p>
        <p className={cn('mt-0.5 flex items-center gap-1.5 text-xs font-semibold', situacao === 'processando' ? 'text-primary' : situacao === 'pausado' ? 'text-warning' : 'text-foreground/80')}>
          <Icone className={cn('size-3.5 shrink-0', situacao === 'processando' && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          <span className="min-w-0 tabular">{aSeguirNoEnvio(envio)}</span>
        </p>
        <div className="mt-1.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="flex shrink-0 -space-x-1" aria-hidden>
            {envio.contas.slice(0, 3).map(c => <AccountAvatar key={c.id} username={c.username} src={c.avatar} className="size-5 bg-card ring-2 ring-card [&_span]:text-[8px]" />)}
          </span>
          <span className="truncate" data-sem-traducao={envio.totalDeContas === 1 || undefined}>
            {envio.totalDeContas === 1 && envio.contas.length ? `@${envio.contas[0].username}` : plural(envio.totalDeContas, 'conta', 'contas')}
            {proprio && ` · ${contagemDeMidias(envio)}`}{envio.loop && ' · Loop'}
          </span>
        </div>
      </div>

      <div className="order-last col-span-3 min-w-0 md:order-none md:col-span-1">
        <p className="mb-1.5 text-xs text-muted-foreground tabular">
          <strong className="text-foreground">{formatNumber(publicadas)}</strong>
          {envio.loop ? (publicadas === 1 ? ' publicada' : ' publicadas') : ` de ${plural(total, 'publicação', 'publicações')}`}
          {falhas > 0 && <span className="text-destructive"> · {plural(falhas, 'falhou', 'falharam')}</span>}
        </p>
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted" role="img"
          aria-label={`${plural(publicadas, 'publicada', 'publicadas')}, ${plural(falhas, 'falhou', 'falharam')}, ${formatNumber(envio.restantes)} na fila`}>
          {publicadas > 0 && <span className="h-full rounded-full bg-success" style={{ width: pct(publicadas) }} />}
          {falhas > 0 && <span className="h-full rounded-full bg-destructive" style={{ width: pct(falhas) }} />}
        </div>
      </div>

      <div className="flex justify-end gap-1 md:min-w-[68px]">
        {controle && (
          <Button size="icon-sm" variant={controle === 'pausado' ? 'secondary' : 'ghost'} disabled={ocupado}
            onClick={() => onControlar(controle === 'pausado' ? 'retomar' : 'pausar')}
            aria-label={`${controle === 'pausado' ? 'Retomar' : 'Pausar'}: ${titulo}`} title={controle === 'pausado' ? 'Retomar' : 'Pausar'}>
            {controle === 'pausado' ? <Play /> : <Pause />}
          </Button>
        )}
        {(controle || situacao === 'pendente') && (
          <Button size="icon-sm" variant="ghost" disabled={ocupado} onClick={() => onControlar('cancelar')}
            aria-label={`${controle ? 'Cancelar envio' : 'Tirar da fila'}: ${titulo}`} title={controle ? 'Cancelar envio' : 'Tirar da fila'}>
            <X />
          </Button>
        )}
      </div>
    </li>
  );
}

function Capa({ src }) {
  const [falhou, setFalhou] = useState(false);
  const url = imageUrl(src);
  return (
    <span className="grid h-14 w-[42px] place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground" aria-hidden>
      {url && !falhou ? <img src={url} alt="" loading="lazy" onError={() => setFalhou(true)} className="size-full object-cover" /> : <Film className="size-4" />}
    </span>
  );
}
