/* Presell — editor de uma página (porte do features/presell/PresellPage.tsx do
   Nexora antigo, com extras: paletas prontas, efeito do botão principal,
   desfazer/refazer, endereço conferido na hora, QR Code, links por origem,
   aviso "abrir no navegador", prévia grande em vários aparelhos e a aba de
   desempenho). */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BadgeCheck, BarChart3, Check, ChevronRight, Compass, Copy, Download, ExternalLink, Eye, Globe, HelpCircle,
  Images, LayoutTemplate, Link2, Loader2, Maximize2, MessageSquareQuote, MousePointerClick, Palette, Pencil, Plus, QrCode,
  Redo2, Save, Share2, ShieldCheck, Sparkles, Star, Timer, Undo2, UserRound, X,
} from 'lucide-react';
import api from '../../services/api';
import { avisar } from '../../services/avisos';
import ConfirmModal from '../../components/ConfirmModal';
import {
  EFEITOS, FONTES, LAYOUTS_BOTAO, LIMITES, MAX_BYTES, ORIGENS, PALETAS, REDES, TIPOS_CARD,
  doCampoDeData, limparSlug, mover, nomeDoArquivo, novoCard, paraCampoDeData, problemaSlug, tamanhoDaConfig, urlSegura,
} from '../../services/presell';
import { cn, formatNumber, formatPercent } from '../../nexora/lib';
import { Button, Card, Segmented } from '../../nexora/ui';
import Desempenho from './Desempenho';
import {
  Bloco, ColorField, Escolha, Field, GalleryPick, ImagePick, Input, RowTools, Select, Switch, Telefone, Textarea, Toggle, usePrevia,
} from './partes';

/** O que conta para "alterações não salvas" (o endereço só importa com a página publicada). */
const retrato = (nome, config, slug, publicada) => JSON.stringify({ nome, config, slug: publicada ? slug : '', publicada });

const erroDe = e => e?.response?.data?.error || e?.message || 'Tente de novo.';

async function copiar(texto, aviso = 'Link copiado.') {
  try {
    await navigator.clipboard.writeText(texto);
    avisar('success', aviso);
  } catch {
    avisar('error', 'Não consegui copiar. Selecione e copie o link.');
  }
}

/** Baixa o HTML da página (com as imagens embutidas) para hospedar onde quiser. */
export async function baixarHtml(nome, config) {
  try {
    const { data } = await api.post('/presell/preview', { config, modo: 'arquivo' }, { responseType: 'text' });
    const url = URL.createObjectURL(new Blob([data], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nomeDoArquivo(nome);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (e) {
    avisar('error', 'Não deu para baixar', erroDe(e));
  }
}

/* ── Desfazer / refazer ────────────────────────────────────────────────── */

/** Estado com histórico: mudanças seguidas (digitação) viram um passo só. */
function useHistorico(inicial) {
  const [h, setH] = useState({ passado: [], atual: inicial, futuro: [] });
  const ultimo = useRef(0);
  const set = useCallback(fn => {
    setH(s => {
      const novo = typeof fn === 'function' ? fn(s.atual) : fn;
      if (novo === s.atual) return s;
      const agora = Date.now();
      const juntar = agora - ultimo.current < 700;
      ultimo.current = agora;
      return { passado: juntar ? s.passado : [...s.passado, s.atual].slice(-80), atual: novo, futuro: [] };
    });
  }, []);
  const desfazer = useCallback(() => setH(s => (s.passado.length ? { passado: s.passado.slice(0, -1), atual: s.passado[s.passado.length - 1], futuro: [s.atual, ...s.futuro] } : s)), []);
  const refazer = useCallback(() => setH(s => (s.futuro.length ? { passado: [...s.passado, s.atual], atual: s.futuro[0], futuro: s.futuro.slice(1) } : s)), []);
  return { valor: h.atual, set, desfazer, refazer, podeDesfazer: h.passado.length > 0, podeRefazer: h.futuro.length > 0 };
}

/* ── Peças ─────────────────────────────────────────────────────────────── */

function EscolhaDeLayout({ value, onChange }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-[13px] font-semibold">Formato padrão dos botões</legend>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {LAYOUTS_BOTAO.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => onChange(id)}
            className={cn(
              'flex h-full min-w-0 flex-col gap-1.5 rounded-xl border p-2.5 text-left text-xs text-muted-foreground transition hover:bg-accent',
              value === id && 'border-primary bg-primary/10 text-foreground',
            )}
          >
            <span aria-hidden className="flex h-8 items-center justify-center">
              <span
                className={cn(
                  'relative flex w-full max-w-24 items-center justify-between gap-1 overflow-hidden border px-1.5',
                  id === 'card' && 'h-7 rounded-md border-border bg-surface-3 pt-2.5',
                  id === 'classic' && 'h-5 rounded-sm border-zinc-200 bg-white text-zinc-900',
                  id === 'pill' && 'h-5 rounded-full border-transparent bg-primary/25',
                  id === 'outline' && 'h-5 rounded-md border-current bg-transparent',
                )}
              >
                {id === 'card' && <span className="absolute inset-x-0 top-0 h-2.5 bg-primary/35" />}
                <span className={cn('size-2 rounded-full bg-current', id === 'classic' && 'bg-sky-500')} />
                <span className="h-0.5 w-6 rounded-full bg-current" />
                <ChevronRight className="size-2.5 shrink-0" />
              </span>
            </span>
            <span className="flex items-center justify-between gap-1 font-medium">
              {label}
              {value === id && <Check className="size-3 shrink-0 text-primary" aria-hidden />}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function CardEditor({ c, layoutPadrao, index, total, onChange, onMove, onRemove, links, cliques }) {
  const urlOk = !c.url || !!urlSegura(c.url);
  const layout = c.buttonLayout || layoutPadrao;
  return (
    <div className={cn('space-y-3 rounded-2xl border bg-surface-2/40 p-3', c.highlight && 'border-primary/50 bg-primary/[0.04]')} data-testid="presell-botao">
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">#{index + 1}</span>
        <span className={cn('min-w-0 flex-1 truncate text-sm font-semibold', !c.title && 'text-muted-foreground italic')}>{c.title || 'Botão sem título'}</span>
        {cliques != null && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[11px] text-primary" title="Cliques nos últimos 30 dias">
            <MousePointerClick className="size-3" /> {formatNumber(cliques)}
          </span>
        )}
        <RowTools index={index} total={total} onMove={onMove} onRemove={onRemove} />
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Tipo do botão">
          {TIPOS_CARD.map(k => (
            <button
              key={k.id}
              type="button"
              aria-pressed={c.kind === k.id}
              onClick={() => onChange({ kind: k.id })}
              className={cn('rounded-full border px-2 py-0.5 text-[11px] font-medium transition', c.kind === k.id ? 'text-white' : 'text-muted-foreground hover:bg-accent')}
              style={c.kind === k.id ? { background: k.cor, borderColor: k.cor } : undefined}
            >
              {k.label}
            </button>
          ))}
      </div>
      <label className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold">
        Formato deste botão
        <Select className="h-9 w-full sm:w-auto" value={c.buttonLayout || ''} onChange={e => onChange({ buttonLayout: e.target.value || null })}>
          <option value="">Padrão da página · {LAYOUTS_BOTAO.find(l => l.id === layoutPadrao)?.label}</option>
          {LAYOUTS_BOTAO.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
        </Select>
      </label>
      {layout === 'classic' && <p className="text-xs text-muted-foreground">Na lista branca, a imagem vira um ícone ao lado do título. O texto menor e o selo ficam guardados para os outros formatos.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={c.title} onChange={e => onChange({ title: e.target.value })} placeholder="Título do botão" maxLength={60} aria-label="Título do botão" />
        <Input value={c.subtitle} onChange={e => onChange({ subtitle: e.target.value })} placeholder="Texto menor (opcional)" maxLength={80} aria-label="Texto menor" />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={c.url} onChange={e => onChange({ url: e.target.value })} placeholder="https://t.me/seubot" aria-invalid={!urlOk} aria-label="Link do botão" className="flex-1" />
        {links.length > 0 && (
          <Select
            value=""
            onChange={e => e.target.value && onChange({ url: e.target.value })}
            className="text-xs sm:w-48"
            aria-label="Usar link rastreado"
            title="Use um link rastreado do Webhook para saber quantos cliques e vendas vieram desta página"
          >
            <option value="">Link rastreado…</option>
            {links.map(l => <option key={l.url} value={l.url}>{l.label}</option>)}
          </Select>
        )}
      </div>
      {!urlOk && <p className="text-xs text-destructive">Use um link que comece com https:// (ex.: https://t.me/seubot).</p>}
      {!c.url && <p className="text-xs text-warning">Sem link, o botão aparece mas não leva a lugar nenhum.</p>}
      <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto]">
        <Input value={c.badge} onChange={e => onChange({ badge: e.target.value })} placeholder="Selo (ex.: -50%, GRÁTIS, VIP)" maxLength={14} aria-label="Selo" />
        <ImagePick value={c.image} onChange={v => onChange({ image: v })} max={720} label="Imagem do botão" wide />
      </div>
      <Toggle label="Botão principal" hint="Maior, com o efeito escolhido em Aparência" icon={Sparkles} checked={c.highlight} onChange={v => onChange({ highlight: v })} />
    </div>
  );
}

/** QR Code do link publicado (para imprimir, postar no story ou no feed). */
function JanelaQr({ paginaId, onFechar }) {
  const [qr, setQr] = useState(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api.get(`/presell/${paginaId}/qrcode`).then(r => setQr(r.data)).catch(e => setErro(erroDe(e)));
  }, [paginaId]);
  return (
    <div role="dialog" aria-modal="true" aria-label="QR Code da página" className="nx fixed inset-0 z-[90] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={e => e.target === e.currentTarget && onFechar()}>
      <Card className="w-full max-w-sm space-y-4 p-5 text-center">
        <div className="flex items-center justify-between">
          <p className="font-semibold">QR Code da página</p>
          <Button size="icon-sm" variant="ghost" onClick={onFechar} aria-label="Fechar"><X /></Button>
        </div>
        {erro ? <p className="text-sm text-destructive">{erro}</p> : !qr ? (
          <div className="grid h-64 place-items-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            <img src={qr.png} alt="QR Code" className="mx-auto w-64 rounded-xl bg-white p-2" />
            <p className="text-xs text-muted-foreground">Quem escanear cai na página — e as visitas aparecem como <b>QR Code</b> no desempenho.</p>
            <a href={qr.png} download="qrcode-pagina.png" className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[var(--nx-brand-2)] to-primary text-sm font-bold text-primary-foreground shadow-[var(--nx-glow-primary)]">
              <Download className="size-4" /> Baixar PNG
            </a>
          </>
        )}
      </Card>
    </div>
  );
}

const APARELHOS = { celular: 390, tablet: 768, computador: 0 };

/** A prévia em tamanho grande, no celular, no tablet ou no computador. */
function PreviaGrande({ html, onFechar }) {
  const [aparelho, setAparelho] = useState('celular');
  useEffect(() => {
    const esc = e => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);
  const largura = APARELHOS[aparelho];
  return (
    <div role="dialog" aria-modal="true" aria-label="Prévia da página" className="nx fixed inset-0 z-[90] flex flex-col bg-black/85 p-3 backdrop-blur-sm sm:p-5" data-testid="presell-previa-grande">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={aparelho} onChange={setAparelho} options={[['celular', 'Celular'], ['tablet', 'Tablet'], ['computador', 'Computador']]} label="Aparelho" size="sm" />
        <Button variant="outline" size="sm" className="ml-auto" onClick={onFechar}><X /> Fechar</Button>
      </div>
      <div className="flex min-h-0 flex-1 justify-center overflow-auto">
        {html ? (
          <iframe
            title="Prévia grande da página"
            srcDoc={html}
            sandbox="allow-scripts"
            className={cn('h-full shrink-0 rounded-2xl border-0 bg-white shadow-2xl', aparelho === 'celular' && 'max-h-[860px]')}
            style={{ width: largura ? `min(${largura}px, 100%)` : '100%' }}
          />
        ) : <Loader2 className="m-auto size-6 animate-spin text-zinc-500" />}
      </div>
    </div>
  );
}

function PainelPublicar({ slug, publicada, slugSalvo, publicadaSalva, onSlug, onPublicada, stats, raiz, paginaId, onDesempenho, onQr }) {
  const problema = publicada ? problemaSlug(slug) : '';
  const [livre, setLivre] = useState(null); // null: conferindo / não conferido
  const noAr = publicadaSalva && slugSalvo;
  const link = noAr ? `${raiz}${slugSalvo}` : '';
  const ctr = stats?.views7d ? (stats.clicks7d / stats.views7d) * 100 : null;

  useEffect(() => {
    setLivre(null);
    if (!publicada || problema || slug === slugSalvo) return undefined;
    const t = setTimeout(() => {
      api.get('/presell/endereco', { params: { slug, id: paginaId } }).then(r => setLivre(r.data.livre)).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [slug, publicada, problema, slugSalvo, paginaId]);

  return (
    <Card id="ps-publicar" className={cn('scroll-mt-24 space-y-4 p-4 sm:p-5', publicada && 'border-primary/40')}>
      <div className="flex items-center gap-3">
        <span className="nx-icon-tile size-8 rounded-lg"><Globe className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="leading-tight font-semibold">Publicar no meu domínio</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Um link pronto para a bio — sem hospedar nada. As visitas e os cliques são contados aqui.</p>
        </div>
        <Switch checked={publicada} onChange={onPublicada} label="Publicar no meu domínio" />
      </div>

      {publicada && (
        <Field label="Endereço" htmlFor="ps-slug">
          <div className="flex min-w-0 items-center overflow-hidden rounded-xl border border-input focus-within:border-primary/60 focus-within:ring-[3px] focus-within:ring-ring/20">
            <span className="max-w-[55%] shrink-0 truncate bg-surface-3 px-2.5 py-2.5 font-mono text-xs text-muted-foreground">{raiz.replace(/^https?:\/\//, '')}</span>
            <input
              id="ps-slug"
              value={slug}
              onChange={e => onSlug(limparSlug(e.target.value))}
              placeholder="minha-pagina"
              className="h-10 min-w-0 flex-1 bg-transparent px-2 font-mono text-sm outline-none"
              aria-invalid={!!slug && !!problema}
            />
            {!problema && slug !== slugSalvo && livre !== null && (
              <span className={cn('mr-2 shrink-0 text-xs font-semibold', livre ? 'text-success' : 'text-destructive')}>{livre ? '✓ livre' : 'em uso'}</span>
            )}
          </div>
          {slug && problema && <p className="text-xs text-destructive">{problema}</p>}
          {livre === false && !problema && <p className="text-xs text-destructive">Esse endereço já é de outra página. Escolha outro.</p>}
        </Field>
      )}

      {noAr && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-surface-2/50 p-2.5">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          <a href={link} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-mono text-xs text-primary hover:underline">{link}</a>
          <Button size="sm" variant="outline" onClick={() => copiar(link)}><Copy /> Copiar</Button>
          <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
            <ExternalLink className="size-4" /> Abrir
          </a>
          <Button size="sm" variant="ghost" onClick={onQr}><QrCode /> QR Code</Button>
        </div>
      )}

      {noAr && (
        <details className="group rounded-xl border bg-surface-2/30 px-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-sm font-medium">
            <Share2 className="size-4 shrink-0 text-primary" aria-hidden /> Links por origem
            <span className="truncate text-xs font-normal text-muted-foreground max-sm:hidden">— saiba qual rede traz mais gente</span>
            <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground transition group-open:rotate-90" />
          </summary>
          <p className="pb-2 text-xs text-muted-foreground sm:hidden">Use um link diferente em cada rede e veja qual traz mais gente.</p>
          <div className="grid gap-1.5 pb-3 sm:grid-cols-2">
            {['instagram', 'tiktok', 'whatsapp', 'telegram', 'youtube', 'x'].map(o => (
              <button
                key={o}
                type="button"
                onClick={() => copiar(`${link}?utm_source=${o}`, `Link para ${ORIGENS[o].nome} copiado.`)}
                className="flex items-center gap-2 rounded-lg border bg-card/60 px-2.5 py-2 text-left text-xs transition hover:border-primary/40"
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: ORIGENS[o].cor }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{ORIGENS[o].nome}</span>
                <Copy className="size-3.5 text-muted-foreground" aria-hidden />
              </button>
            ))}
          </div>
        </details>
      )}

      {publicada && (!noAr || slugSalvo !== slug) && <p className="text-xs text-warning">Salve para {noAr ? 'mudar o endereço' : 'colocar a página no ar'}.</p>}
      {!publicada && publicadaSalva && <p className="text-xs text-warning">Salve para tirar a página do ar.</p>}

      {stats && (noAr || stats.views30d > 0) && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Visitas · 7 dias', formatNumber(stats.views7d)],
            ['Cliques · 7 dias', formatNumber(stats.clicks7d)],
            ['Taxa de clique', ctr == null ? '—' : formatPercent(ctr)],
          ].map(([rotulo, valor]) => (
            <div key={rotulo} className="rounded-xl border bg-surface-2/40 p-2.5">
              <p className="font-mono text-lg font-semibold tabular">{valor}</p>
              <p className="text-[11px] text-muted-foreground">{rotulo}</p>
            </div>
          ))}
          {paginaId && (
            <Button size="sm" variant="secondary" className="col-span-3" onClick={onDesempenho}>
              <BarChart3 /> Ver desempenho completo
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

const ATALHOS = [
  ['ps-publicar', 'Publicar'],
  ['ps-pagina', 'Página'],
  ['ps-perfil', 'Perfil'],
  ['ps-aparencia', 'Aparência'],
  ['ps-botoes', 'Botões'],
  ['ps-oferta', 'Oferta'],
  ['ps-conteudo', 'Conteúdo'],
  ['ps-extras', 'Extras'],
];

/* ── Editor ────────────────────────────────────────────────────────────── */

export default function Editor({ inicial, abaInicial, raiz, rotuloDoModelo, onFechar, onSalvou }) {
  const hist = useHistorico(inicial.config);
  const { desfazer, refazer } = hist;
  const config = hist.valor;
  const [id, setId] = useState(inicial.id || null);
  const [nome, setNome] = useState(inicial.nome);
  const [slug, setSlug] = useState(() => inicial.slug || limparSlug(inicial.config.name || inicial.nome).replace(/-+$/, ''));
  const [publicada, setPublicada] = useState(!!inicial.publicada);
  const [stats, setStats] = useState(inicial.stats || null);
  const [salvo, setSalvo] = useState(() => ({
    json: retrato(inicial.nome, inicial.config, inicial.slug || limparSlug(inicial.config.name || inicial.nome).replace(/-+$/, ''), !!inicial.publicada),
    slug: inicial.id ? inicial.slug || null : null,
    publicada: !!inicial.publicada,
  }));
  const [salvando, setSalvando] = useState(false);
  const [aba, setAba] = useState(abaInicial === 'desempenho' && inicial.id ? 'desempenho' : 'editar');
  const [sair, setSair] = useState(false);
  const [qr, setQr] = useState(false);
  const [grande, setGrande] = useState(false);
  const [links, setLinks] = useState([]);

  const set = p => hist.set(c => ({ ...c, ...p }));
  const t = config.theme;
  const setTema = p => hist.set(c => ({ ...c, theme: { ...c.theme, ...p } }));
  const setCard = (i, p) => hist.set(c => ({ ...c, cards: c.cards.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const tamanho = useMemo(() => tamanhoDaConfig(config), [config]);
  const grandeDemais = tamanho > MAX_BYTES;
  const sujo = retrato(nome, config, slug, publicada) !== salvo.json;
  const slugRuim = publicada && !!problemaSlug(slug);
  const { html, carregando } = usePrevia(config);

  useEffect(() => {
    api.get('/funil/links').then(r => setLinks((r.data.links || []).map(l => ({ url: l.url, label: `${l.username ? `@${l.username}` : 'Sem conta'}${l.rotulo ? ` · ${l.rotulo}` : ''}` })))).catch(() => {});
  }, []);

  const salvar = useCallback(async () => {
    if (salvando) return;
    if (grandeDemais) { avisar('error', 'Página grande demais', 'Use imagens menores ou menos imagens.'); return; }
    if (slugRuim) { avisar('error', 'Confira o endereço', problemaSlug(slug)); return; }
    setSalvando(true);
    try {
      const corpo = { nome: nome.trim() || 'Minha página', template: inicial.template, config, publicada, slug: publicada || salvo.slug ? slug || null : null };
      const { data } = id ? await api.put(`/presell/${id}`, corpo) : await api.post('/presell', corpo);
      const p = data.pagina;
      setId(p.id);
      if (p.stats) setStats(p.stats);
      setSalvo({ json: retrato(nome, config, slug, publicada), slug: p.slug, publicada: p.publicada });
      avisar('success', p.publicada ? 'Página salva e no ar.' : 'Página salva.');
      onSalvou?.(p);
    } catch (e) {
      avisar('error', 'Não deu para salvar', erroDe(e));
    } finally {
      setSalvando(false);
    }
  }, [salvando, grandeDemais, slugRuim, slug, nome, inicial.template, config, publicada, salvo.slug, id, onSalvou]);

  /* Ctrl+S salva; Ctrl+Z / Ctrl+Shift+Z desfazem e refazem (fora dos campos de texto, que têm o próprio). */
  useEffect(() => {
    const tecla = e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); salvar(); return; }
      const emCampo = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (emCampo) return;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); desfazer(); }
      if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); refazer(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [salvar, desfazer, refazer]);

  /* Fechar a aba com alteração não salva: o navegador pergunta. */
  useEffect(() => {
    if (!sujo) return undefined;
    const antes = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', antes);
    return () => window.removeEventListener('beforeunload', antes);
  }, [sujo]);

  const voltar = () => (sujo ? setSair(true) : onFechar());
  const irPara = alvo => document.getElementById(alvo)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const paginaAtual = { id, publicada: salvo.publicada };

  return (
    <div className="space-y-5" data-testid="presell-editor">
      {/* Barra de cima */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={voltar}><ArrowLeft /> Suas páginas</Button>
        <span className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">Modelo: {rotuloDoModelo}</span>
        {sujo ? <span className="text-xs font-medium text-warning">● Alterações não salvas</span> : id ? <span className="text-xs text-success">✓ Salvo</span> : <span className="text-xs text-muted-foreground">Nova página · ainda não salva</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="ghost" size="icon" aria-label="Desfazer (Ctrl+Z)" title="Desfazer (Ctrl+Z)" disabled={!hist.podeDesfazer} onClick={hist.desfazer}><Undo2 /></Button>
          <Button variant="ghost" size="icon" aria-label="Refazer (Ctrl+Shift+Z)" title="Refazer (Ctrl+Shift+Z)" disabled={!hist.podeRefazer} onClick={hist.refazer}><Redo2 /></Button>
          <Button variant="outline" disabled={grandeDemais} onClick={() => baixarHtml(nome, config)}><Download /> <span className="max-sm:hidden">Baixar HTML</span></Button>
          <Button disabled={salvando || grandeDemais || slugRuim} onClick={salvar} title="Salvar (Ctrl+S)">
            {salvando ? <Loader2 className="animate-spin" /> : <Save />} Salvar
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={aba} onChange={setAba} options={[['editar', 'Editar'], ['desempenho', 'Desempenho']]} label="Aba do editor" />
        <Input value={nome} onChange={e => setNome(e.target.value)} maxLength={80} aria-label="Nome da página (só para você)" placeholder="Nome da página (só para você)" className="h-9 max-w-xs flex-1 font-semibold" />
      </div>

      {aba === 'desempenho' ? (
        id ? <Desempenho pagina={paginaAtual} /> : (
          <Card className="p-8 text-center text-sm text-muted-foreground">Salve e publique a página para acompanhar visitas e cliques.</Card>
        )
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 space-y-4">
            {/* Atalhos para as seções */}
            <nav aria-label="Seções do editor" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {ATALHOS.map(([alvo, rotulo]) => (
                <button key={alvo} type="button" onClick={() => irPara(alvo)} className="shrink-0 rounded-full border bg-card/70 px-3 py-1 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:text-foreground">
                  {rotulo}
                </button>
              ))}
            </nav>

            <PainelPublicar
              slug={slug} publicada={publicada} slugSalvo={salvo.slug} publicadaSalva={salvo.publicada}
              onSlug={setSlug} onPublicada={setPublicada} stats={stats} raiz={raiz} paginaId={id}
              onDesempenho={() => setAba('desempenho')} onQr={() => setQr(true)}
            />

            <Bloco id="ps-pagina" icon={LayoutTemplate} title="Página">
              <Field label="Título da aba e da prévia do link" htmlFor="ps-title" hint="É o que aparece quando o link é colado no WhatsApp, Instagram ou Telegram.">
                <Input id="ps-title" value={config.pageTitle} onChange={e => set({ pageTitle: e.target.value })} maxLength={70} />
              </Field>
              <Escolha label="Topo" value={config.layout} onChange={v => set({ layout: v })} options={[['profile', 'Foto de perfil'], ['hero', 'Capa com foto grande']]} />
              {config.layout === 'hero' && (
                <Field label="Foto da capa" hint="Também vira a imagem da prévia do link.">
                  <ImagePick value={config.cover} onChange={v => set({ cover: v })} max={1080} label="Foto da capa" wide />
                </Field>
              )}
              <Toggle label="Esconder do Google" hint="A página só é achada por quem tem o link (recomendado)." checked={config.noindex} onChange={v => set({ noindex: v })} />
            </Bloco>

            <Bloco id="ps-perfil" icon={UserRound} title="Perfil">
              <ImagePick value={config.avatar} onChange={v => set({ avatar: v })} max={320} label="Foto do perfil" round />
              <Field label="Nome" htmlFor="ps-pname">
                <Input id="ps-pname" value={config.name} onChange={e => set({ name: e.target.value })} maxLength={60} />
              </Field>
              <Field label="Descrição" htmlFor="ps-bio">
                <Textarea id="ps-bio" value={config.bio} onChange={e => set({ bio: e.target.value })} rows={2} maxLength={240} />
              </Field>
              <Toggle label="Selo de verificado ao lado do nome" icon={BadgeCheck} checked={config.verified} onChange={v => set({ verified: v })} />
              <Toggle label="Etiqueta embaixo do nome" checked={config.status.enabled} onChange={v => set({ status: { ...config.status, enabled: v } })} />
              {config.status.enabled && (
                <Input value={config.status.text} onChange={e => set({ status: { ...config.status, text: e.target.value } })} placeholder="🟢 Respondo rápido" maxLength={50} aria-label="Etiqueta" />
              )}
            </Bloco>

            <Bloco id="ps-aparencia" icon={Palette} title="Aparência">
              <div className="space-y-1.5">
                <p className="text-[13px] font-semibold">Paletas prontas</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {PALETAS.map(p => {
                    const ativa = t.bg === p.bg && t.bg2 === p.bg2 && t.accent === p.accent;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={ativa}
                        onClick={() => setTema({ bg: p.bg, bg2: p.bg2, accent: p.accent, dark: p.dark })}
                        className={cn('group overflow-hidden rounded-xl border text-left transition hover:-translate-y-0.5 hover:border-primary/50', ativa && 'border-primary ring-2 ring-primary/30')}
                      >
                        <span className="relative block h-10" style={{ background: `radial-gradient(120% 90% at 50% 0%, ${p.bg2}, ${p.bg} 75%)` }}>
                          <span className="absolute right-2 bottom-1.5 size-3.5 rounded-full ring-2 ring-white/70" style={{ background: p.accent }} />
                        </span>
                        <span className="block truncate px-2 py-1 text-[11px] font-medium">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <Escolha label="Tema" value={t.dark ? 'dark' : 'light'} onChange={v => setTema({ dark: v === 'dark' })} options={[['dark', 'Escuro'], ['light', 'Claro']]} />
              <div className="grid gap-2 sm:grid-cols-3">
                <ColorField label="Fundo" value={t.bg} onChange={v => setTema({ bg: v })} />
                <ColorField label="Brilho" value={t.bg2} onChange={v => setTema({ bg2: v })} />
                <ColorField label="Destaque" value={t.accent} onChange={v => setTema({ accent: v })} />
              </div>
              <Escolha label="Fonte" value={t.font} onChange={v => setTema({ font: v })} options={FONTES.map(f => [f.id, f.label])} />
              <Escolha label="Acabamento dos botões" value={t.buttons} onChange={v => setTema({ buttons: v })} options={[['solid', 'Sólido'], ['gradient', 'Degradê'], ['glass', 'Vidro']]} />
              <p className="-mt-1 text-xs text-muted-foreground">O acabamento vale para os formatos Cartão com capa e Cápsula.</p>
              <Escolha label="Efeito do botão principal" value={t.highlightFx} onChange={v => setTema({ highlightFx: v })} options={EFEITOS.map(e => [e.id, e.label])} />
              <Toggle label="Fundo animado (suave)" checked={t.animatedBg} onChange={v => setTema({ animatedBg: v })} />
            </Bloco>

            <Bloco
              id="ps-botoes"
              icon={Link2}
              title={`Botões (${config.cards.length})`}
              hint="O primeiro da lista é o que aparece primeiro na página."
              right={
                <Button size="sm" variant="outline" disabled={config.cards.length >= LIMITES.cards} onClick={() => set({ cards: [...config.cards, novoCard('link')] })}>
                  <Plus /> Botão
                </Button>
              }
            >
              <EscolhaDeLayout value={t.buttonLayout} onChange={buttonLayout => setTema({ buttonLayout })} />
              {config.cards.map((c, i) => (
                <CardEditor
                  key={c.id}
                  c={c}
                  layoutPadrao={t.buttonLayout}
                  index={i}
                  total={config.cards.length}
                  links={links}
                  cliques={stats ? stats.byCard?.[c.id] ?? 0 : null}
                  onChange={p => setCard(i, p)}
                  onRemove={() => set({ cards: config.cards.filter((_, j) => j !== i) })}
                  onMove={d => set({ cards: mover(config.cards, i, d) })}
                />
              ))}
              {!config.cards.length && <p className="text-sm text-muted-foreground">Nenhum botão. Adicione pelo menos um.</p>}
            </Bloco>

            <Bloco
              icon={MousePointerClick}
              title="Botão fixo no rodapé"
              hint="Aparece quando a pessoa rola a página e os botões saem da tela."
              enabled={config.sticky.enabled}
              onEnabled={v => set({ sticky: { ...config.sticky, enabled: v, cardId: config.sticky.cardId || config.cards.find(c => c.highlight)?.id || config.cards[0]?.id || '' } })}
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <Input value={config.sticky.text} onChange={e => set({ sticky: { ...config.sticky, text: e.target.value } })} placeholder="Quero entrar" maxLength={40} aria-label="Texto do botão fixo" />
                <Select value={config.sticky.cardId} onChange={e => set({ sticky: { ...config.sticky, cardId: e.target.value } })} aria-label="Leva para o link de">
                  {config.cards.map(c => <option key={c.id} value={c.id}>Leva para: {c.title || 'botão sem título'}</option>)}
                </Select>
              </div>
            </Bloco>

            <Bloco id="ps-oferta" icon={Timer} title="Oferta" hint="Faixa no topo e contagem regressiva até um horário de verdade.">
              <Toggle label="Faixa de destaque no topo" checked={config.banner.enabled} onChange={v => set({ banner: { ...config.banner, enabled: v } })} />
              {config.banner.enabled && <Input value={config.banner.text} onChange={e => set({ banner: { ...config.banner, text: e.target.value } })} placeholder="🔥 50% OFF só hoje" maxLength={60} aria-label="Texto da faixa" />}
              <Toggle label="Contagem regressiva" checked={config.countdown.enabled} onChange={v => set({ countdown: { ...config.countdown, enabled: v } })} />
              {config.countdown.enabled && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input value={config.countdown.label} onChange={e => set({ countdown: { ...config.countdown, label: e.target.value } })} maxLength={40} aria-label="Texto da contagem" placeholder="A oferta termina em" />
                  <Input type="datetime-local" value={paraCampoDeData(config.countdown.endsAt)} onChange={e => set({ countdown: { ...config.countdown, endsAt: doCampoDeData(e.target.value) } })} aria-label="Fim da oferta" />
                  <Input value={config.countdown.endText} onChange={e => set({ countdown: { ...config.countdown, endText: e.target.value } })} maxLength={30} aria-label="Texto depois do fim" placeholder="Encerrada" />
                  <p className="text-xs text-muted-foreground sm:col-span-3">A contagem vai até o horário escolhido e depois mostra o texto do fim — igual para todo mundo, sem reiniciar.</p>
                </div>
              )}
            </Bloco>

            <Bloco
              icon={BarChart3}
              title="Destaques"
              hint="Números do seu conteúdo (ex.: +500 fotos, +120 vídeos)."
              enabled={config.highlights.enabled}
              onEnabled={v => set({ highlights: { ...config.highlights, enabled: v, items: config.highlights.items.length ? config.highlights.items : [{ value: '+100', label: 'fotos' }] } })}
              right={config.highlights.enabled && (
                <Button size="sm" variant="outline" disabled={config.highlights.items.length >= LIMITES.highlights} onClick={() => set({ highlights: { ...config.highlights, items: [...config.highlights.items, { value: '', label: '' }] } })}>
                  <Plus /> <span className="max-sm:hidden">Destaque</span>
                </Button>
              )}
            >
              {config.highlights.items.map((h, i) => {
                const upd = p => set({ highlights: { ...config.highlights, items: config.highlights.items.map((x, j) => (j === i ? { ...x, ...p } : x)) } });
                return (
                  <div key={i} className="flex items-center gap-2">
                    <Input value={h.value} onChange={e => upd({ value: e.target.value })} placeholder="+500" maxLength={12} className="w-24" aria-label="Número" />
                    <Input value={h.label} onChange={e => upd({ label: e.target.value })} placeholder="fotos" maxLength={24} className="flex-1" aria-label="O quê" />
                    <RowTools
                      index={i}
                      total={config.highlights.items.length}
                      onMove={d => set({ highlights: { ...config.highlights, items: mover(config.highlights.items, i, d) } })}
                      onRemove={() => set({ highlights: { ...config.highlights, items: config.highlights.items.filter((_, j) => j !== i) } })}
                    />
                  </div>
                );
              })}
            </Bloco>

            <div id="ps-conteudo" className="scroll-mt-24 space-y-4">
              <Bloco icon={Images} title="Prévia do conteúdo" hint="Até 6 fotos; desfocadas com cadeado despertam a curiosidade." enabled={config.gallery.enabled} onEnabled={v => set({ gallery: { ...config.gallery, enabled: v } })}>
                <Input value={config.gallery.title} onChange={e => set({ gallery: { ...config.gallery, title: e.target.value } })} placeholder="Prévia do conteúdo" maxLength={50} aria-label="Título da prévia" />
                <GalleryPick images={config.gallery.images} limite={LIMITES.gallery} onChange={images => set({ gallery: { ...config.gallery, images } })} />
                <Toggle label="Desfocar com cadeado" checked={config.gallery.blur} onChange={v => set({ gallery: { ...config.gallery, blur: v } })} />
                <Input value={config.gallery.caption} onChange={e => set({ gallery: { ...config.gallery, caption: e.target.value } })} placeholder="Conteúdo completo liberado no VIP 🔓" maxLength={80} aria-label="Legenda da prévia" />
              </Bloco>

              <Bloco
                icon={MessageSquareQuote}
                title="Depoimentos"
                hint="Use só depoimentos reais (com autorização de quem escreveu)."
                enabled={config.testimonials.enabled}
                onEnabled={v => set({ testimonials: { ...config.testimonials, enabled: v } })}
                right={config.testimonials.enabled && (
                  <Button size="sm" variant="outline" disabled={config.testimonials.items.length >= LIMITES.testimonials} onClick={() => set({ testimonials: { ...config.testimonials, items: [...config.testimonials.items, { name: '', text: '', stars: 5 }] } })}>
                    <Plus /> <span className="max-sm:hidden">Depoimento</span>
                  </Button>
                )}
              >
                <Input value={config.testimonials.title} onChange={e => set({ testimonials: { ...config.testimonials, title: e.target.value } })} placeholder="Quem já entrou" maxLength={50} aria-label="Título dos depoimentos" />
                {config.testimonials.items.map((r, i) => {
                  const upd = p => set({ testimonials: { ...config.testimonials, items: config.testimonials.items.map((x, j) => (j === i ? { ...x, ...p } : x)) } });
                  return (
                    <div key={i} className="space-y-2 rounded-2xl border bg-surface-2/40 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Input value={r.name} onChange={e => upd({ name: e.target.value })} placeholder="Nome (ou inicial)" maxLength={40} className="min-w-32 flex-1" aria-label="Nome" />
                        <div className="flex" role="radiogroup" aria-label="Estrelas">
                          {[1, 2, 3, 4, 5].map(n => (
                            <button key={n} type="button" role="radio" aria-checked={r.stars === n} aria-label={`${n} estrela${n > 1 ? 's' : ''}`} onClick={() => upd({ stars: n })} className="p-0.5">
                              <Star className={cn('size-4', n <= r.stars ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground')} />
                            </button>
                          ))}
                        </div>
                        <RowTools
                          index={i}
                          total={config.testimonials.items.length}
                          onMove={d => set({ testimonials: { ...config.testimonials, items: mover(config.testimonials.items, i, d) } })}
                          onRemove={() => set({ testimonials: { ...config.testimonials, items: config.testimonials.items.filter((_, j) => j !== i) } })}
                        />
                      </div>
                      <Textarea value={r.text} onChange={e => upd({ text: e.target.value })} rows={2} maxLength={240} placeholder="O que a pessoa disse" aria-label="Depoimento" />
                    </div>
                  );
                })}
              </Bloco>

              <Bloco
                icon={HelpCircle}
                title="Perguntas frequentes"
                hint="Responda as dúvidas antes de a pessoa sair da página."
                enabled={config.faq.enabled}
                onEnabled={v => set({ faq: { ...config.faq, enabled: v } })}
                right={config.faq.enabled && (
                  <Button size="sm" variant="outline" disabled={config.faq.items.length >= LIMITES.faq} onClick={() => set({ faq: { ...config.faq, items: [...config.faq.items, { q: '', a: '' }] } })}>
                    <Plus /> <span className="max-sm:hidden">Pergunta</span>
                  </Button>
                )}
              >
                <Input value={config.faq.title} onChange={e => set({ faq: { ...config.faq, title: e.target.value } })} placeholder="Perguntas frequentes" maxLength={50} aria-label="Título das perguntas" />
                {config.faq.items.map((f, i) => {
                  const upd = p => set({ faq: { ...config.faq, items: config.faq.items.map((x, j) => (j === i ? { ...x, ...p } : x)) } });
                  return (
                    <div key={i} className="space-y-2 rounded-2xl border bg-surface-2/40 p-3">
                      <div className="flex items-center gap-2">
                        <Input value={f.q} onChange={e => upd({ q: e.target.value })} placeholder="Pergunta" maxLength={120} className="flex-1" aria-label="Pergunta" />
                        <RowTools
                          index={i}
                          total={config.faq.items.length}
                          onMove={d => set({ faq: { ...config.faq, items: mover(config.faq.items, i, d) } })}
                          onRemove={() => set({ faq: { ...config.faq, items: config.faq.items.filter((_, j) => j !== i) } })}
                        />
                      </div>
                      <Textarea value={f.a} onChange={e => upd({ a: e.target.value })} rows={2} maxLength={400} placeholder="Resposta" aria-label="Resposta" />
                    </div>
                  );
                })}
              </Bloco>
            </div>

            <div id="ps-extras" className="scroll-mt-24 space-y-4">
              <Bloco icon={Share2} title="Redes sociais" hint="Ícones no fim da página (deixe em branco o que não usar).">
                <div className="grid gap-2 sm:grid-cols-2">
                  {REDES.map(r => (
                    <Input
                      key={r.id}
                      value={config.socials[r.id] || ''}
                      onChange={e => set({ socials: { ...config.socials, [r.id]: e.target.value } })}
                      placeholder={r.exemplo}
                      aria-label={r.label}
                      aria-invalid={!!config.socials[r.id] && !urlSegura(config.socials[r.id])}
                    />
                  ))}
                </div>
              </Bloco>

              <Bloco
                icon={Compass}
                title="Aviso “abrir no navegador”"
                hint="Só aparece para quem abre pelo app do Instagram, Facebook ou TikTok — onde links de Telegram e pagamento costumam travar."
                enabled={config.browserHint.enabled}
                onEnabled={v => set({ browserHint: { ...config.browserHint, enabled: v } })}
              >
                <Input value={config.browserHint.text} onChange={e => set({ browserHint: { ...config.browserHint, text: e.target.value } })} maxLength={90} aria-label="Texto do aviso" />
                <p className="text-xs text-muted-foreground">Na prévia ele aparece sempre, para você ver como fica.</p>
              </Bloco>

              <Bloco
                icon={ShieldCheck}
                title="Verificação de idade (18+)"
                hint="A página só aparece depois que a pessoa confirma que é maior de idade."
                enabled={config.ageGate.enabled}
                onEnabled={v => set({ ageGate: { ...config.ageGate, enabled: v } })}
              >
                <Input value={config.ageGate.title} onChange={e => set({ ageGate: { ...config.ageGate, title: e.target.value } })} maxLength={60} aria-label="Título do aviso" />
                <Textarea value={config.ageGate.text} onChange={e => set({ ageGate: { ...config.ageGate, text: e.target.value } })} rows={2} maxLength={200} aria-label="Texto do aviso" />
              </Bloco>

              <Bloco icon={Pencil} title="Rodapé">
                <Textarea value={config.footer} onChange={e => set({ footer: e.target.value })} rows={2} maxLength={200} placeholder="Ex.: Conteúdo para maiores de 18 anos." aria-label="Rodapé" />
              </Bloco>
            </div>
          </div>

          {/* Prévia ao vivo: coluna fixa no computador */}
          <div className="max-xl:hidden xl:sticky xl:top-4 xl:self-start">
            <div className="flex flex-col items-center gap-3">
              <div className="flex w-full items-center justify-between px-1">
                <span className="nx-eyebrow flex items-center gap-1.5"><Eye className="size-3.5" aria-hidden /> Prévia ao vivo</span>
                <Button size="sm" variant="ghost" onClick={() => setGrande(true)}><Maximize2 /> Ver maior</Button>
              </div>
              <Telefone html={html} scale={0.92} carregando={carregando} />
              <Tamanho tamanho={tamanho} grandeDemais={grandeDemais} />
            </div>
          </div>
        </div>
      )}

      {/* No celular e no tablet: a prévia abre por cima */}
      {aba === 'editar' && (
        <button
          type="button"
          onClick={() => setGrande(true)}
          className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[var(--nx-brand-2)] to-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-[var(--nx-glow-primary)] xl:hidden"
          data-testid="presell-abrir-previa"
        >
          <Eye className="size-4" /> Prévia
        </button>
      )}
      {aba === 'editar' && <div className="xl:hidden"><Tamanho tamanho={tamanho} grandeDemais={grandeDemais} /></div>}

      {grande && <PreviaGrande html={html} onFechar={() => setGrande(false)} />}
      {qr && id && <JanelaQr paginaId={id} onFechar={() => setQr(false)} />}
      <ConfirmModal
        open={sair}
        title="Sair sem salvar?"
        message="As alterações desta página que ainda não foram salvas vão se perder."
        confirmLabel="Sair sem salvar"
        onConfirm={() => { setSair(false); onFechar(); }}
        onCancel={() => setSair(false)}
      />
    </div>
  );
}

function Tamanho({ tamanho, grandeDemais }) {
  return (
    <p className={cn('text-center text-xs', grandeDemais ? 'text-destructive' : 'text-muted-foreground')}>
      Tamanho: {Math.round(tamanho / 1024)} KB {grandeDemais ? `— passou do limite de ${MAX_BYTES / 1048576} MB; use imagens menores.` : '· a prévia é exatamente a página do lead'}
    </p>
  );
}
