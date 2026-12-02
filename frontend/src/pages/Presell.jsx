import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus, Trash2, Copy, Check, ExternalLink, ArrowLeft, Pencil, Eye, MousePointerClick,
  ImagePlus, GripVertical, Globe, Link2,
} from 'lucide-react';
import PageShell from '../components/PageShell';
import ConfirmModal from '../components/ConfirmModal';
import api from '../services/api';
import { avisar } from '../services/avisos';
import { MODELOS, TIPOS_CARD, limparSlug, problemaSlug, novoCard, encolherImagem } from '../services/presell';

const rotulo = { fontSize: 'var(--mf-t-nano)', fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mf-text-3)', marginBottom: 6, display: 'block' };
const secao = { padding: 'var(--mf-4)', borderRadius: 'var(--mf-r-lg)', background: 'var(--mf-surface-1)', border: '1px solid var(--mf-border)', display: 'grid', gap: 'var(--mf-3)' };
const fmt = n => Number(n || 0).toLocaleString('pt-BR');

function Toggle({ on, onChange, children }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--mf-t-sm)', color: 'var(--mf-text-2)', cursor: 'pointer' }}>
      <input type="checkbox" checked={!!on} onChange={e => onChange(e.target.checked)} /> {children}
    </label>
  );
}

function Campo({ label, children }) {
  return <div><span style={rotulo}>{label}</span>{children}</div>;
}

/* ── Um botão (card) no editor ──────────────────────────────────────────── */
function CardEditor({ card, onChange, onRemove }) {
  const muda = p => onChange({ ...card, ...p });
  return (
    <div style={{ padding: 'var(--mf-3)', borderRadius: 'var(--mf-r-md)', background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <GripVertical size={14} style={{ color: 'var(--mf-text-3)', flexShrink: 0 }} />
        <select className="inp" value={card.kind} onChange={e => muda({ kind: e.target.value })} style={{ width: 130 }}>
          {TIPOS_CARD.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.label}</option>)}
        </select>
        <input className="inp" placeholder="Título do botão" value={card.title} onChange={e => muda({ title: e.target.value })} style={{ flex: 1 }} />
        <button type="button" className="btn-ghost btn-sm" onClick={onRemove} aria-label="Remover botão" style={{ padding: 6 }}><Trash2 size={14} /></button>
      </div>
      <input className="inp" placeholder="Descrição (opcional)" value={card.subtitle} onChange={e => muda({ subtitle: e.target.value })} />
      <input className="inp" placeholder="Link de destino (https://…)" value={card.url} onChange={e => muda({ url: e.target.value })} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="inp" placeholder="Selo (ex.: GRÁTIS)" value={card.badge} onChange={e => muda({ badge: e.target.value })} style={{ width: 150 }} />
        <Toggle on={card.highlight} onChange={v => muda({ highlight: v })}>Botão principal (destaque)</Toggle>
      </div>
    </div>
  );
}

/* ── Editor de uma página ───────────────────────────────────────────────── */
function Editor({ pagina, onVoltar, onSalvou }) {
  const [nome, setNome] = useState(pagina.nome || 'Nova página');
  const [template, setTemplate] = useState(pagina.template || 'clean');
  const [config, setConfig] = useState(pagina.config);
  const [slug, setSlug] = useState(pagina.slug || '');
  const [publicada, setPublicada] = useState(pagina.publicada || false);
  const [salvando, setSalvando] = useState(false);
  const [html, setHtml] = useState('');
  const entradaAvatar = useRef(null);

  const muda = parcial => setConfig(c => ({ ...c, ...parcial }));
  const mudaTema = parcial => setConfig(c => ({ ...c, theme: { ...c.theme, ...parcial } }));

  /* Prévia ao vivo: o servidor monta o mesmo HTML da página publicada. */
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      api.post('/presell/preview', { config }, { responseType: 'text' })
        .then(r => { if (vivo) setHtml(r.data); }).catch(() => {});
    }, 450);
    return () => { vivo = false; clearTimeout(t); };
  }, [config]);

  async function trocarModelo(id) {
    setTemplate(id);
    try {
      const { data } = await api.get(`/presell/modelo/${id}`);
      setConfig(data.config);
    } catch { /* mantém o que está */ }
  }

  async function enviarAvatar(file) {
    if (!file) return;
    try { muda({ avatar: await encolherImagem(file, 400) }); }
    catch (e) { avisar('error', 'Não deu para usar a imagem', e.message); }
  }

  const problema = publicada ? problemaSlug(slug) : '';

  async function salvar() {
    if (problema) { avisar('error', 'Confira o endereço', problema); return; }
    setSalvando(true);
    try {
      const corpo = { nome, template, slug: slug || null, publicada, config };
      const { data } = pagina.id
        ? await api.put(`/presell/${pagina.id}`, corpo)
        : await api.post('/presell', corpo);
      avisar('success', 'Página salva', publicada ? 'Está no ar.' : 'Guardada como rascunho.');
      onSalvou(data.pagina);
    } catch (e) {
      avisar('error', 'Não deu para salvar', e.response?.data?.error || e.message);
    } finally { setSalvando(false); }
  }

  const cards = config.cards || [];
  const mudaCard = (i, novo) => muda({ cards: cards.map((c, k) => (k === i ? novo : c)) });

  return (
    <div style={{ display: 'grid', gap: 'var(--mf-4)', gridTemplateColumns: 'minmax(0, 1fr) minmax(300px, 380px)' }} className="presell-grade">
      {/* Formulário */}
      <div style={{ display: 'grid', gap: 'var(--mf-4)', alignContent: 'start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost btn-sm" onClick={onVoltar} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><ArrowLeft size={14} /> Voltar</button>
          <input className="inp" value={nome} onChange={e => setNome(e.target.value)} aria-label="Nome da página" style={{ flex: 1, minWidth: 160, fontWeight: 700 }} />
          <button type="button" className="btn-primary" disabled={salvando} onClick={salvar} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Check size={15} /> {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>

        <div style={secao}>
          <Campo label="Modelo">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {MODELOS.map(m => (
                <button key={m.id} type="button" onClick={() => trocarModelo(m.id)} title={m.desc}
                  style={{ padding: '6px 12px', borderRadius: 'var(--mf-r-sm)', cursor: 'pointer', fontSize: 'var(--mf-t-xs)', fontWeight: 650,
                    border: `1px solid ${template === m.id ? 'var(--mf-primary-500)' : 'var(--mf-border)'}`,
                    background: template === m.id ? 'color-mix(in oklch, var(--mf-primary-500) 14%, transparent)' : 'transparent',
                    color: template === m.id ? 'var(--mf-text)' : 'var(--mf-text-2)' }}>{m.label}</button>
              ))}
            </div>
          </Campo>
        </div>

        <div style={secao}>
          <span style={{ ...rotulo, marginBottom: 0 }}>Perfil</span>
          <div style={{ display: 'flex', gap: 'var(--mf-3)', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', overflow: 'hidden', background: 'var(--mf-surface-3)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              {config.avatar ? <img src={config.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImagePlus size={18} style={{ color: 'var(--mf-text-3)' }} />}
            </div>
            <button type="button" className="btn-ghost btn-sm" onClick={() => entradaAvatar.current?.click()}><ImagePlus size={13} /> {config.avatar ? 'Trocar foto' : 'Enviar foto'}</button>
            {config.avatar && <button type="button" className="btn-ghost btn-sm" onClick={() => muda({ avatar: null })}>Remover</button>}
            <input ref={entradaAvatar} type="file" accept="image/*" hidden onChange={e => { enviarAvatar(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          <Campo label="Nome exibido"><input className="inp" value={config.name} onChange={e => muda({ name: e.target.value })} /></Campo>
          <Campo label="Bio / descrição"><input className="inp" value={config.bio} onChange={e => muda({ bio: e.target.value })} /></Campo>
          <Toggle on={config.verified} onChange={v => muda({ verified: v })}>Selo de verificado</Toggle>
        </div>

        <div style={secao}>
          <span style={{ ...rotulo, marginBottom: 0 }}>Aparência</span>
          <div style={{ display: 'flex', gap: 'var(--mf-4)', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <Campo label="Cor de destaque"><input className="inp" type="color" value={config.theme?.accent || '#ff3b6b'} onChange={e => mudaTema({ accent: e.target.value })} /></Campo>
            <Campo label="Estilo do botão">
              <select className="inp" value={config.theme?.buttons || 'solid'} onChange={e => mudaTema({ buttons: e.target.value })}>
                <option value="solid">Sólido</option><option value="gradient">Degradê</option><option value="glass">Vidro</option>
              </select>
            </Campo>
            <Toggle on={config.theme?.dark} onChange={v => mudaTema({ dark: v })}>Fundo escuro</Toggle>
          </div>
          <Toggle on={config.status?.enabled} onChange={v => muda({ status: { ...config.status, enabled: v } })}>Mostrar status</Toggle>
          {config.status?.enabled && <input className="inp" placeholder="🟢 Online agora" value={config.status?.text || ''} onChange={e => muda({ status: { ...config.status, text: e.target.value } })} />}
          <Toggle on={config.banner?.enabled} onChange={v => muda({ banner: { ...config.banner, enabled: v } })}>Faixa no topo</Toggle>
          {config.banner?.enabled && <input className="inp" placeholder="🔥 50% OFF só hoje" value={config.banner?.text || ''} onChange={e => muda({ banner: { ...config.banner, text: e.target.value } })} />}
          <Toggle on={config.ageGate?.enabled} onChange={v => muda({ ageGate: { ...config.ageGate, enabled: v } })}>Confirmar maioridade (18+)</Toggle>
        </div>

        <div style={secao}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ ...rotulo, marginBottom: 0 }}>Botões</span>
            <button type="button" className="btn-ghost btn-sm" onClick={() => muda({ cards: [...cards, novoCard('link')] })}><Plus size={13} /> Adicionar</button>
          </div>
          {cards.length === 0 && <div style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>Nenhum botão ainda. Adicione o primeiro.</div>}
          {cards.map((c, i) => <CardEditor key={c.id} card={c} onChange={novo => mudaCard(i, novo)} onRemove={() => muda({ cards: cards.filter((_, k) => k !== i) })} />)}
        </div>

        <div style={secao}>
          <span style={{ ...rotulo, marginBottom: 0 }}>Publicar</span>
          <Toggle on={publicada} onChange={setPublicada}>Publicar no domínio do Nexora</Toggle>
          {publicada && (
            <Campo label="Endereço da página">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-sm)' }}>/p/</span>
                <input className="inp" value={slug} onChange={e => setSlug(limparSlug(e.target.value))} placeholder="minha-bio" style={{ width: 200 }} />
              </div>
              {problema && <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-danger-500)', marginTop: 4 }}>{problema}</div>}
            </Campo>
          )}
          <Campo label="Rodapé (opcional)"><input className="inp" value={config.footer || ''} onChange={e => muda({ footer: e.target.value })} placeholder="© 2026 · todos os direitos reservados" /></Campo>
        </div>
      </div>

      {/* Prévia ao vivo */}
      <div style={{ position: 'sticky', top: 0, alignSelf: 'start' }}>
        <div style={{ ...rotulo }}><Eye size={11} style={{ verticalAlign: '-1px' }} /> Prévia ao vivo</div>
        <div style={{ borderRadius: 24, overflow: 'hidden', border: '1px solid var(--mf-border-strong)', background: '#000', boxShadow: 'var(--mf-shadow-2)' }}>
          <iframe title="Prévia da página" srcDoc={html} style={{ width: '100%', height: 620, border: 0, display: 'block' }} />
        </div>
      </div>
      <style>{`@media (max-width: 860px){ .presell-grade{ grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

/* ── Um cartão na lista ─────────────────────────────────────────────────── */
function CardDaPagina({ p, onEditar, onApagar }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => { navigator.clipboard?.writeText(p.url).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500); }); };
  return (
    <div className="mf-card" style={{ padding: 'var(--mf-4)', display: 'grid', gap: 'var(--mf-3)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: 'var(--mf-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nome}</div>
          <div style={{ fontSize: 'var(--mf-t-micro)', color: p.publicada ? 'var(--mf-success-500)' : 'var(--mf-text-3)', fontWeight: 600 }}>
            {p.publicada ? '● No ar' : '○ Rascunho'}{p.slug ? ` · /p/${p.slug}` : ''}
          </div>
        </div>
        <button type="button" className="btn-ghost btn-sm" onClick={() => onEditar(p)} aria-label="Editar"><Pencil size={14} /></button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => onApagar(p)} aria-label="Apagar"><Trash2 size={14} /></button>
      </div>
      <div style={{ display: 'flex', gap: 'var(--mf-4)', fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)' }}>
        <span><Eye size={12} style={{ verticalAlign: '-2px' }} /> {fmt(p.stats?.views30d)} visitas</span>
        <span><MousePointerClick size={12} style={{ verticalAlign: '-2px' }} /> {fmt(p.stats?.clicks30d)} cliques</span>
        <span style={{ color: 'var(--mf-text-3)' }}>· 30 dias</span>
      </div>
      {p.url && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost btn-sm" onClick={copiar} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {copiado ? <Check size={13} /> : <Copy size={13} />} {copiado ? 'Copiado' : 'Copiar link'}
          </button>
          <a className="btn-ghost btn-sm" href={p.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><ExternalLink size={13} /> Abrir</a>
        </div>
      )}
    </div>
  );
}

export default function Presell() {
  const [itens, setItens] = useState(null);
  const [editando, setEditando] = useState(null);
  const [apagando, setApagando] = useState(null);
  const [criandoModelo, setCriandoModelo] = useState(false);

  const carregar = useCallback(async () => {
    try { const { data } = await api.get('/presell'); setItens(data.itens || []); }
    catch { setItens([]); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function novaPagina(template) {
    setCriandoModelo(false);
    try {
      const { data } = await api.get(`/presell/modelo/${template}`);
      setEditando({ id: null, nome: MODELOS.find(m => m.id === template)?.label || 'Nova página', template, config: data.config, slug: '', publicada: false });
    } catch (e) { avisar('error', 'Não deu para criar', e.message); }
  }

  async function apagar() {
    const p = apagando; setApagando(null);
    try { await api.delete(`/presell/${p.id}`); avisar('success', 'Página apagada', ''); carregar(); }
    catch (e) { avisar('error', 'Não deu para apagar', e.response?.data?.error || e.message); }
  }

  if (editando) {
    return (
      <PageShell icon={<Link2 size={18} />} title="Presell" subtitle="Página de link na bio" accent="green">
        <Editor pagina={editando} onVoltar={() => setEditando(null)} onSalvou={() => { setEditando(null); carregar(); }} />
      </PageShell>
    );
  }

  return (
    <PageShell
      icon={<Link2 size={18} />} title="Presell" subtitle="Páginas de link na bio / pré-venda" accent="green"
      actions={<button type="button" className="btn-primary" onClick={() => setCriandoModelo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Plus size={15} /> Nova página</button>}
    >
      {itens === null ? (
        <div style={{ color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-sm)', padding: 'var(--mf-4)' }}>Carregando…</div>
      ) : itens.length === 0 ? (
        <div className="mf-card" style={{ padding: 'var(--mf-8)', textAlign: 'center', display: 'grid', gap: 10, placeItems: 'center' }}>
          <Globe size={32} style={{ color: 'var(--mf-text-3)' }} />
          <div style={{ fontWeight: 700, color: 'var(--mf-text)' }}>Crie sua primeira página</div>
          <div style={{ fontSize: 'var(--mf-t-sm)', color: 'var(--mf-text-3)', maxWidth: 420, lineHeight: 1.6 }}>
            Uma página de links (Telegram, Privacy, WhatsApp…) publicada no domínio do Nexora, com visitas e cliques contados.
          </div>
          <button type="button" className="btn-primary" onClick={() => setCriandoModelo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6 }}><Plus size={15} /> Nova página</button>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 'var(--mf-3)', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {itens.map(p => <CardDaPagina key={p.id} p={p} onEditar={setEditando} onApagar={setApagando} />)}
        </div>
      )}

      {criandoModelo && (
        <div role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget) setCriandoModelo(false); }}
          style={{ position: 'fixed', inset: 0, zIndex: 'var(--mf-z-modal)', background: 'var(--mf-overlay)', display: 'grid', placeItems: 'center', padding: 'var(--mf-4)' }}>
          <div className="mf-card" style={{ padding: 'var(--mf-5)', maxWidth: 440, width: '100%', display: 'grid', gap: 'var(--mf-3)' }}>
            <div style={{ fontWeight: 700, color: 'var(--mf-text)' }}>Escolha um modelo</div>
            {MODELOS.map(m => (
              <button key={m.id} type="button" onClick={() => novaPagina(m.id)}
                style={{ textAlign: 'left', padding: 'var(--mf-3)', borderRadius: 'var(--mf-r-md)', background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)', cursor: 'pointer' }}>
                <div style={{ fontWeight: 650, color: 'var(--mf-text)' }}>{m.label}</div>
                <div style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>{m.desc}</div>
              </button>
            ))}
            <button type="button" className="btn-ghost btn-sm" onClick={() => setCriandoModelo(false)} style={{ justifySelf: 'end' }}>Cancelar</button>
          </div>
        </div>
      )}

      <ConfirmModal open={!!apagando} title="Apagar esta página?" message={apagando ? `"${apagando.nome}" será removida. Se estiver no ar, sai do ar.` : ''}
        confirmLabel="Apagar" onConfirm={apagar} onCancel={() => setApagando(null)} />
    </PageShell>
  );
}
