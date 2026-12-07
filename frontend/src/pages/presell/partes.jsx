/* Presell — peças do editor no visual do Nexora antigo (components/ui):
   campos, interruptor, bloco de seção, escolha de imagem, celular da prévia
   e a prévia ao vivo (montada no servidor, igual à página publicada). */

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import api from '../../services/api';
import { avisar } from '../../services/avisos';
import { comMarcadores, encolherImagem } from '../../services/presell';
import { cn } from '../../nexora/lib';
import { Button, Card } from '../../nexora/ui';

/* ── Campos ────────────────────────────────────────────────────────────── */

const CAMPO =
  'w-full min-w-0 rounded-xl border border-input bg-surface-2/40 px-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground/70 focus:border-primary/60 focus:ring-[3px] focus:ring-ring/20 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus:ring-destructive/20 disabled:opacity-50';

export function Input({ className, ...props }) {
  return <input className={cn(CAMPO, 'h-10', className)} {...props} />;
}

export function Textarea({ className, rows = 2, ...props }) {
  return <textarea rows={rows} className={cn(CAMPO, 'resize-y py-2 leading-relaxed', className)} {...props} />;
}

export function Select({ className, children, ...props }) {
  return (
    <select className={cn(CAMPO, 'h-10 cursor-pointer pr-8', className)} {...props}>
      {children}
    </select>
  );
}

export function Label({ htmlFor, children, className }) {
  return (
    <label htmlFor={htmlFor} className={cn('text-[13px] font-semibold text-foreground', className)}>
      {children}
    </label>
  );
}

/** Rótulo em cima, campo embaixo e, se houver, uma dica. */
export function Field({ label, htmlFor, hint, children, className }) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      {label && <Label htmlFor={htmlFor}>{label}</Label>}
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Interruptor liga/desliga (o Switch do Nexora). */
export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[22px] w-10 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50',
        checked ? 'border-transparent bg-primary shadow-[var(--nx-glow-primary)]' : 'border-border-strong bg-surface-3',
      )}
    >
      <span className={cn('pointer-events-none block size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[20px]' : 'translate-x-[3px]')} />
    </button>
  );
}

/** Uma linha "texto ............ interruptor". */
export function Toggle({ label, hint, checked, onChange, icon: Icon }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 font-medium">
          {Icon && <Icon className="size-4 shrink-0 text-primary" aria-hidden />} {label}
        </span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** Botões de escolha (como o Segmented, mas quebra linha e cabe no celular). */
export function Escolha({ value, onChange, options, label, className }) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      {label && <p className="text-[13px] font-semibold">{label}</p>}
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl border bg-surface-2/40 p-1">
        {options.map(([v, texto]) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn(
              'min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all',
              value === v ? 'bg-primary text-primary-foreground shadow-[var(--nx-glow-primary)]' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {texto}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ColorField({ label, value, onChange }) {
  return (
    <label className="flex min-w-0 cursor-pointer items-center justify-between gap-3 rounded-xl border bg-surface-2/40 p-2.5 text-sm">
      <span className="font-medium">{label}</span>
      <span className="flex items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground uppercase">{value}</span>
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="size-8 cursor-pointer rounded-lg border bg-transparent p-0.5" aria-label={label} />
      </span>
    </label>
  );
}

/* ── Bloco de seção do editor ──────────────────────────────────────────── */

/**
 * Bloco do editor: ícone, título, dica, um atalho à direita e, nos blocos
 * opcionais, o interruptor (o conteúdo só aparece ligado).
 */
export function Bloco({ id, icon: Icon, title, hint, right, enabled, onEnabled, children }) {
  const aberto = enabled ?? true;
  return (
    <Card id={id} className="scroll-mt-24 p-4 sm:p-5">
      <div className={cn('flex items-center gap-3', aberto && children ? 'mb-4' : '')}>
        <span className="nx-icon-tile size-8 rounded-lg">
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="leading-tight font-semibold">{title}</p>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {right}
        {onEnabled && <Switch checked={!!enabled} onChange={onEnabled} label={`Mostrar ${title}`} />}
      </div>
      {aberto && children && <div className="space-y-3">{children}</div>}
    </Card>
  );
}

/** Subir, descer e tirar um item de uma lista. */
export function RowTools({ index, total, onMove, onRemove }) {
  return (
    <div className="flex shrink-0">
      <Button size="icon-sm" variant="ghost" aria-label="Subir" disabled={index === 0} onClick={() => onMove(-1)}>
        <ArrowUp />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Descer" disabled={index === total - 1} onClick={() => onMove(1)}>
        <ArrowDown />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Tirar" onClick={onRemove}>
        <X />
      </Button>
    </div>
  );
}

/* ── Imagens ───────────────────────────────────────────────────────────── */

const ACEITAS = 'image/jpeg,image/png,image/webp';

export function ImagePick({ value, onChange, max, label, round, wide }) {
  const ref = useRef(null);
  const [lendo, setLendo] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className={cn(
          'grid shrink-0 place-items-center overflow-hidden border bg-surface-2/60 transition hover:border-primary/50',
          round ? 'size-16 rounded-full' : wide ? 'h-16 w-28 rounded-xl' : 'size-16 rounded-xl',
        )}
        aria-label={label}
      >
        {lendo ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : value ? <img src={value} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5 text-muted-foreground" />}
      </button>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => ref.current?.click()}>
          {value ? 'Trocar' : 'Escolher imagem'}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            <Trash2 /> Tirar
          </Button>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        accept={ACEITAS}
        hidden
        onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setLendo(true);
          try {
            onChange(await encolherImagem(f, max));
          } catch (err) {
            avisar('error', 'Não deu para usar a imagem', err.message);
          } finally {
            setLendo(false);
          }
        }}
      />
    </div>
  );
}

/** Galeria de prévia: até `limite` fotos (podem ir desfocadas com cadeado). */
export function GalleryPick({ images, onChange, limite }) {
  const ref = useRef(null);
  const sobra = limite - images.length;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {images.map((src, i) => (
          <div key={`${i}-${src.length}`} className="relative aspect-[3/4] overflow-hidden rounded-lg border bg-muted">
            <img src={src} alt="" className="size-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(images.filter((_, j) => j !== i))}
              className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/70 text-white"
              aria-label={`Tirar foto ${i + 1}`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {sobra > 0 && (
          <button type="button" onClick={() => ref.current?.click()} className="grid aspect-[3/4] place-items-center rounded-lg border border-dashed text-muted-foreground transition hover:border-primary/50 hover:bg-accent" aria-label="Adicionar fotos">
            <ImagePlus className="size-5" />
          </button>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        multiple
        accept={ACEITAS}
        hidden
        onChange={async e => {
          const files = [...(e.target.files || [])].slice(0, sobra);
          e.target.value = '';
          try {
            const novas = await Promise.all(files.map(f => encolherImagem(f, 640, 0.78)));
            onChange([...images, ...novas]);
          } catch (err) {
            avisar('error', 'Não deu para usar a imagem', err.message);
          }
        }}
      />
    </div>
  );
}

/* ── Prévia ────────────────────────────────────────────────────────────── */

/**
 * O HTML da página montado no servidor — o mesmo da página publicada. As
 * imagens vão como marcadores (não reenvia fotos a cada letra) e voltam no
 * HTML. `atraso`: espera a pessoa parar de digitar.
 */
export function usePrevia(config, { atraso = 300, ativo = true, modo } = {}) {
  const [html, setHtml] = useState('');
  const [carregando, setCarregando] = useState(false);
  const chave = ativo ? JSON.stringify(config) : '';
  useEffect(() => {
    if (!ativo || !chave) return undefined;
    const controle = new AbortController();
    const t = setTimeout(async () => {
      const { config: leve, trocar } = comMarcadores(JSON.parse(chave));
      setCarregando(true);
      try {
        const { data } = await api.post('/presell/preview', { config: leve, modo }, { responseType: 'text', signal: controle.signal });
        setHtml(trocar(data));
      } catch {
        /* cancelada ou fora do ar: fica a prévia anterior */
      } finally {
        if (!controle.signal.aborted) setCarregando(false);
      }
    }, atraso);
    return () => { clearTimeout(t); controle.abort(); };
  }, [chave, ativo, atraso, modo]);
  return { html, carregando };
}

/** Liga quando o elemento aparece na tela (as miniaturas só pedem a prévia quando vistas). */
export function useVisivel() {
  const ref = useRef(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visivel) return undefined;
    if (!('IntersectionObserver' in window)) { setVisivel(true); return undefined; }
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisivel(true); obs.disconnect(); } }, { rootMargin: '200px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [visivel]);
  return [ref, visivel];
}

/** Prévia dentro de um celular: o mesmo HTML da página publicada. */
export function Telefone({ html, scale = 1, className, carregando, interativo = true }) {
  return (
    <div
      className={cn('relative shrink-0 overflow-hidden rounded-[2.2rem] border-[6px] border-zinc-800 bg-zinc-900 shadow-2xl', className)}
      style={{ width: 390 * scale + 12, height: 780 * scale + 12 }}
    >
      <div className="absolute top-1.5 left-1/2 z-10 h-4 w-20 -translate-x-1/2 rounded-full bg-zinc-800" style={{ transform: `translateX(-50%) scale(${Math.max(scale, 0.4)})` }} aria-hidden />
      {html ? (
        <iframe
          title="Prévia da página"
          srcDoc={html}
          sandbox="allow-scripts"
          className={cn('origin-top-left border-0 bg-white', !interativo && 'pointer-events-none')}
          style={{ width: 390, height: 780, transform: `scale(${scale})` }}
          tabIndex={interativo ? 0 : -1}
        />
      ) : (
        <div className="grid size-full place-items-center bg-zinc-950">
          <Loader2 className="size-6 animate-spin text-zinc-600" aria-hidden />
        </div>
      )}
      {carregando && html && <span className="absolute right-3 bottom-3 size-2 animate-pulse rounded-full bg-primary" aria-hidden />}
    </div>
  );
}
