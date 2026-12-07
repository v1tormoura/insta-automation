/**
 * Presell — páginas de link na bio / pré-venda, no visual do Nexora antigo
 * (publicador: features/presell/PresellPage.tsx), com extras: resumo de todas
 * as páginas, mini gráfico de visitas, desempenho completo por página, QR
 * Code, duplicar no servidor e mais modelos.
 *
 * A prévia é o mesmo HTML da página publicada (montado no servidor).
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  BarChart3, Check, Copy, Download, ExternalLink, Eye, LayoutTemplate, Link2, Loader2, MousePointerClick, Pencil, Percent, Plus,
  Search, Sparkles, Trash2, UsersRound,
} from 'lucide-react';
import api from '../services/api';
import { avisar } from '../services/avisos';
import ConfirmModal from '../components/ConfirmModal';
import { useApi } from '../nexora/useApi';
import { cn, formatNumber, formatPercent, formatRelative } from '../nexora/lib';
import { Button, Card, ErrorState, Section, Skeleton } from '../nexora/ui';
import { Sparkline } from '../nexora/charts';
import Editor, { baixarHtml } from './presell/Editor';
import { Telefone, usePrevia, useVisivel } from './presell/partes';

const erroDe = e => e?.response?.data?.error || e?.message || 'Tente de novo.';

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    avisar('success', 'Link copiado.');
  } catch {
    avisar('error', 'Não consegui copiar. Selecione e copie o link.');
  }
}

function Resumo({ paginas }) {
  const soma = paginas.reduce(
    (s, p) => ({ noAr: s.noAr + (p.publicada && p.slug ? 1 : 0), v: s.v + p.stats.views7d, c: s.c + p.stats.clicks7d, u: s.u + (p.stats.uniques7d || 0) }),
    { noAr: 0, v: 0, c: 0, u: 0 },
  );
  const itens = [
    { icon: LayoutTemplate, rotulo: 'No ar', valor: `${soma.noAr}/${paginas.length}` },
    { icon: Eye, rotulo: 'Visitas · 7 dias', valor: formatNumber(soma.v) },
    { icon: UsersRound, rotulo: 'Únicos · 7 dias', valor: formatNumber(soma.u) },
    { icon: MousePointerClick, rotulo: 'Cliques · 7 dias', valor: formatNumber(soma.c) },
    { icon: Percent, rotulo: 'Taxa de clique', valor: soma.v ? formatPercent((soma.c / soma.v) * 100) : '—' },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5" data-testid="presell-resumo">
      {itens.map(({ icon: Icon, rotulo, valor }, i) => (
        <div key={rotulo} className={cn('min-w-0 rounded-2xl border bg-surface-2/50 px-3.5 py-2.5 sm:px-4 sm:py-3', i === itens.length - 1 && 'max-sm:col-span-2')}>
          <p className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
            <span className="grid size-6 place-items-center rounded-md bg-primary/15 text-primary"><Icon className="size-3.5" aria-hidden /></span>
            <span className="truncate">{rotulo}</span>
          </p>
          <p className="mt-1.5 truncate font-mono text-lg font-extrabold tracking-tight tabular sm:mt-2 sm:text-xl">{valor}</p>
        </div>
      ))}
    </div>
  );
}

function Miniatura({ config, scale }) {
  const [ref, visivel] = useVisivel();
  const { html } = usePrevia(config, { atraso: 0, ativo: visivel });
  return (
    <div ref={ref}>
      <Telefone html={html} scale={scale} interativo={false} className="rounded-[1.1rem] border-4" />
    </div>
  );
}

function CardDaPagina({ pagina, rotuloDoModelo, onEditar, onDesempenho, onMudou }) {
  const [apagar, setApagar] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const noAr = pagina.publicada && pagina.url;
  const s = pagina.stats;
  const ctr = s.views7d ? (s.clicks7d / s.views7d) * 100 : null;

  const duplicar = async () => {
    setOcupado('duplicar');
    try {
      await api.post(`/presell/${pagina.id}/duplicar`);
      avisar('success', 'Página duplicada.', 'A cópia fica fora do ar até você publicar.');
      onMudou();
    } catch (e) {
      avisar('error', 'Não deu para duplicar', erroDe(e));
    } finally {
      setOcupado('');
    }
  };

  const excluir = async () => {
    setOcupado('apagar');
    try {
      await api.delete(`/presell/${pagina.id}`);
      setApagar(false);
      avisar('success', 'Página excluída.');
      onMudou();
    } catch (e) {
      avisar('error', 'Não deu para excluir', erroDe(e));
    } finally {
      setOcupado('');
    }
  };

  return (
    <Card className="nx-rise-in flex gap-4 overflow-hidden p-4" data-testid="presell-pagina">
      <button type="button" onClick={onEditar} className="shrink-0 transition hover:-translate-y-0.5" aria-label={`Editar ${pagina.nome}`}>
        <Miniatura config={pagina.config} scale={0.3} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{pagina.nome}</p>
          <p className="truncate text-xs text-muted-foreground">
            {pagina.config.name || 'Sem nome'} · {pagina.config.cards.length} {pagina.config.cards.length === 1 ? 'botão' : 'botões'}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <span className="inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{rotuloDoModelo}</span>
            {noAr ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-success uppercase">
                <span className="size-1.5 rounded-full bg-success" /> No ar
              </span>
            ) : (
              <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Só no painel</span>
            )}
          </div>
        </div>

        {noAr && (
          <button type="button" onClick={() => copiar(pagina.url)} className="flex min-w-0 items-center gap-1.5 text-left font-mono text-[11px] text-primary hover:underline" title="Copiar link">
            <Copy className="size-3 shrink-0" /> <span className="truncate">{pagina.url.replace(/^https?:\/\//, '')}</span>
          </button>
        )}

        {(noAr || s.views30d > 0) && (
          <div className="flex items-end gap-3">
            <p className="font-mono text-[11px] text-muted-foreground tabular">
              7 dias: <b className="text-foreground">{formatNumber(s.views7d)}</b> {s.views7d === 1 ? 'visita' : 'visitas'} · <b className="text-foreground">{formatNumber(s.clicks7d)}</b> {s.clicks7d === 1 ? 'clique' : 'cliques'}
              {ctr != null ? ` · ${formatPercent(ctr)}` : ''}
            </p>
            {s.spark?.some(Boolean) && <Sparkline data={s.spark} className="ml-auto h-7 w-20 shrink-0" />}
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">Editada {formatRelative(pagina.atualizadoEm)}</p>

        <div className="mt-auto flex flex-wrap gap-1.5">
          <Button size="sm" onClick={onEditar}><Pencil /> Editar</Button>
          {noAr ? (
            <a href={pagina.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-2 rounded-lg border bg-card/70 px-3 text-[13px] font-semibold transition hover:border-primary/50 hover:bg-primary/10">
              <ExternalLink className="size-4" /> Abrir
            </a>
          ) : (
            <Button size="sm" variant="outline" onClick={() => baixarHtml(pagina.nome, pagina.config)}><Download /> Baixar HTML</Button>
          )}
          <Button size="icon-sm" variant="ghost" aria-label="Desempenho" title="Desempenho" onClick={onDesempenho}><BarChart3 /></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Duplicar" title="Duplicar" disabled={!!ocupado} onClick={duplicar}>
            {ocupado === 'duplicar' ? <Loader2 className="animate-spin" /> : <Copy />}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Excluir" title="Excluir" onClick={() => setApagar(true)}><Trash2 /></Button>
        </div>
      </div>
      <ConfirmModal
        open={apagar}
        title={`Excluir "${pagina.nome}"?`}
        message={noAr ? 'A página sai do ar na hora e o endereço fica livre.' : 'A página sai do painel. O HTML que você já baixou continua funcionando onde estiver.'}
        confirmLabel="Excluir"
        carregando={ocupado === 'apagar'}
        onConfirm={excluir}
        onCancel={() => setApagar(false)}
      />
    </Card>
  );
}

function CardDoModelo({ modelo, onUsar }) {
  return (
    <button
      type="button"
      onClick={onUsar}
      className="group nx-card-cyber relative flex min-w-0 flex-col items-center gap-3 overflow-hidden rounded-2xl border bg-card/80 p-4 text-center transition hover:-translate-y-0.5 hover:border-primary/50"
      data-testid="presell-modelo"
    >
      <Telefone html={modelo.html} scale={0.4} interativo={false} className="rounded-[1.2rem] border-4" />
      <div>
        <p className="font-semibold tracking-wide uppercase">{modelo.label}</p>
        <p className="text-xs text-muted-foreground">{modelo.description}</p>
      </div>
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary opacity-70 transition group-hover:opacity-100">
        <Check className="size-3.5" /> Usar este modelo
      </span>
    </button>
  );
}

export default function Presell() {
  const lista = useApi('/presell', { intervalo: 60_000 });
  const modelos = useApi('/presell/modelos');
  const [editando, setEditando] = useState(null); // { pagina, aba }
  const [busca, setBusca] = useState('');
  const modelosRef = useRef(null);

  const paginas = useMemo(() => lista.data?.itens || [], [lista.data]);
  const raiz = lista.data?.raiz || `${window.location.origin}/p/`;
  const rotulo = useCallback(id => modelos.data?.modelos?.find(m => m.id === id)?.label || 'Personalizada', [modelos.data]);
  const filtradas = busca.trim()
    ? paginas.filter(p => `${p.nome} ${p.config.name} ${p.slug || ''}`.toLowerCase().includes(busca.trim().toLowerCase()))
    : paginas;
  const cheio = paginas.length >= (lista.data?.max || 50);

  const novaDoModelo = m => {
    if (cheio) { avisar('error', 'Limite de páginas', `Você já tem ${lista.data?.max || 50} páginas. Apague uma para criar outra.`); return; }
    // Uma cópia nova a cada uso (ids dos botões únicos).
    api.get(`/presell/modelo/${m.id}`)
      .then(r => setEditando({ pagina: { id: null, nome: m.label, template: m.id, config: r.data.config, slug: '', publicada: false, stats: null } }))
      .catch(e => avisar('error', 'Não deu para abrir o modelo', erroDe(e)));
  };

  if (editando) {
    return (
      <div className="nx mx-auto max-w-[1400px] space-y-6 pb-24" data-testid="pagina-presell">
        <Cabecalho />
        <Editor
          key={editando.pagina.id || editando.pagina.template}
          inicial={editando.pagina}
          abaInicial={editando.aba}
          raiz={raiz}
          rotuloDoModelo={rotulo(editando.pagina.template)}
          onFechar={() => { setEditando(null); lista.refetch(); }}
          onSalvou={() => lista.refetch()}
        />
      </div>
    );
  }

  return (
    <div className="nx mx-auto max-w-[1400px] space-y-8 pb-10" data-testid="pagina-presell">
      <div className="flex flex-wrap items-end gap-4">
        <Cabecalho />
        <Button className="ml-auto" onClick={() => modelosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
          <Plus /> Nova página
        </Button>
      </div>

      {paginas.length > 0 && <Resumo paginas={paginas} />}

      <Section
        id="presell-paginas"
        title="Suas páginas"
        hint={paginas.length ? `${paginas.length} ${paginas.length === 1 ? 'página' : 'páginas'} · edite, publique ou baixe` : 'Comece por um modelo abaixo'}
        icon={LayoutTemplate}
        action={paginas.length > 4 && (
          <label className="relative hidden sm:block">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar página" aria-label="Buscar página" className="h-8 w-44 rounded-lg border border-input bg-surface-2/40 pr-2 pl-8 text-xs outline-none focus:border-primary/60" />
          </label>
        )}
      >
        {lista.error && <ErrorState error={lista.error} onRetry={lista.refetch} />}
        {lista.isLoading ? (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {[0, 1].map(i => <Skeleton key={i} className="h-64 rounded-2xl" />)}
          </div>
        ) : !paginas.length ? (
          !lista.error && (
            <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center">
              <span className="nx-icon-tile size-12 rounded-2xl"><Link2 className="size-5" aria-hidden /></span>
              <p className="font-semibold">Nenhuma página ainda</p>
              <p className="max-w-md text-sm text-muted-foreground">Escolha um modelo abaixo para começar. Você edita tudo, vê a prévia ao vivo e publica com um link pronto para a bio — com visitas e cliques contados.</p>
            </Card>
          )
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {filtradas.map(p => (
              <CardDaPagina
                key={p.id}
                pagina={p}
                rotuloDoModelo={rotulo(p.template)}
                onEditar={() => setEditando({ pagina: p })}
                onDesempenho={() => setEditando({ pagina: p, aba: 'desempenho' })}
                onMudou={lista.refetch}
              />
            ))}
            {!filtradas.length && <p className="text-sm text-muted-foreground">Nenhuma página com “{busca}”.</p>}
          </div>
        )}
      </Section>

      <div ref={modelosRef} className="scroll-mt-6">
        <Section id="presell-modelos" title="Começar de um modelo" hint="Escolha um visual: você troca textos, botões e cores depois" icon={Sparkles}>
          {modelos.error && <ErrorState error={modelos.error} onRetry={modelos.refetch} />}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {modelos.isLoading
              ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[400px] rounded-2xl" />)
              : (modelos.data?.modelos || []).map(m => <CardDoModelo key={m.id} modelo={m} onUsar={() => novaDoModelo(m)} />)}
          </div>
        </Section>
      </div>
    </div>
  );
}

function Cabecalho() {
  return (
    <div className="min-w-0">
      <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold tracking-[0.14em] text-primary uppercase">
        <Link2 className="size-3.5" aria-hidden /> Link na bio · pré-venda
      </p>
      <h1 className="mt-1 text-3xl leading-none font-extrabold tracking-tight">Presell</h1>
      <p className="mt-2 max-w-2xl text-[13.5px] text-muted-foreground">
        Páginas de link na bio feitas para converter: publique no seu domínio com um clique (visitas, cliques e origens contados) ou baixe o HTML para hospedar onde quiser.
      </p>
    </div>
  );
}
