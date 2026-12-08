import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import api from '../services/api';
import { enviarMidias, LIMITE_POR_ENVIO } from '../services/enviarMidias';
import { useServerEvents } from '../services/useServerEvents';
import Toast from '../components/Toast';
import PageShell from '../components/PageShell';
import Segmentado from '../components/Segmentado';
import AccountPicker from '../components/AccountPicker';
import LibraryPickerModal from '../components/LibraryPickerModal';
import CapasPorPerfil from '../components/CapasPorPerfil';
import SeletorTipoPublicacao from '../components/SeletorTipoPublicacao';
import { useCotas, diasPelaCota } from '../services/useCotas';
import TituloDeCartao from '../components/TituloDeCartao';
import { MARCA_PADRAO } from '../services/marcaDagua';
import ChaveDeOpcao from '../components/ChaveDeOpcao';
import LogoNoVideo, { useLogo } from '../components/LogoNoVideo';
import { getCTASuffix, setCTASuffix, applyCTASuffix } from '../services/captionSuffix';
import { EsqueletoLista } from '../components/Estados';
import { rodar, useTarefa, consumir } from '../services/tarefas';
import { Check, Minus, Plus, Clock, Layers, Users, Send, Timer, Tag, CalendarClock } from 'lucide-react';

/* ── Custom legend dropdown ── */
function LegendDropdown({ legends, value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  const selected = legends.find(l => l.id === value);

  return (
    <div ref={ref} style={{ position: 'relative', marginBottom: 10 }}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'color-mix(in oklch, var(--mf-bg) 80%, transparent)',
          border: `1px solid ${open ? 'var(--mf-mod, var(--mf-accent-500))' : 'var(--mf-border)'}`,
          borderRadius: open ? '9px 9px 0 0' : 9,
          padding: '8px 12px', fontSize: 'var(--mf-t-sm)', cursor: 'pointer', textAlign: 'left',
          color: selected ? 'var(--mf-text)' : 'var(--mf-text-3)',
          transition: 'border-color var(--mf-fast) var(--mf-ease-out)',
          boxShadow: open ? '0 0 0 3px color-mix(in oklch, var(--mf-primary-500) 8%, transparent)' : 'none',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
          {selected ? selected.title : 'Selecione uma legenda salva...'}
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
          style={{ flexShrink: 0, marginLeft: 8, transition: 'transform var(--mf-normal) var(--mf-ease-out)', transform: open ? 'rotate(180deg)' : 'none', color: 'var(--mf-text-3)' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 999,
          background: 'color-mix(in oklch, var(--mf-surface-1) 98%, transparent)', border: '1px solid var(--mf-border)',
          borderTop: 'none', borderRadius: '0 0 10px 10px',
          boxShadow: '0 16px 40px oklch(0 0 0 / 0.55)', maxHeight: 220, overflowY: 'auto',
          backdropFilter: 'blur(16px)',
        }}>
          {[{ id: '', title: 'Selecione uma legenda salva...' }, ...legends].map((l, i) => (
            <div
              key={l.id || 'empty'}
              onClick={() => { onChange(l.id); setOpen(false); }}
              style={{
                padding: '8px 12px', fontSize: 'var(--mf-t-sm)', cursor: 'pointer',
                color: l.id === '' ? 'var(--mf-text-3)' : l.id === value ? 'var(--mf-mod, var(--mf-accent-500))' : 'var(--mf-text)',
                background: l.id !== '' && l.id === value ? 'color-mix(in oklch, var(--mf-primary-500) 8%, transparent)' : 'transparent',
                borderBottom: i < legends.length ? '1px solid var(--mf-border-subtle)' : 'none',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                transition: 'background .1s',
                fontStyle: l.id === '' ? 'italic' : 'normal',
              }}
              onMouseEnter={e => { if (l.id !== value) e.currentTarget.style.background = 'var(--mf-border-subtle)'; }}
              onMouseLeave={e => { if (l.id !== value) e.currentTarget.style.background = l.id === value ? 'color-mix(in oklch, var(--mf-primary-500) 8%, transparent)' : 'transparent'; }}
            >
              {l.title}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/* ── Card de mídia com thumbnail real (canvas para vídeo, objectURL para imagem) ── */
/** Rótulo com ícone, controle e uma linha de ajuda — o mesmo formato em todo o cartão. */
function Campo({ rotulo, icone: Icone, ajuda, extra, children }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, minHeight: 20 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 'var(--mf-t-micro)', fontWeight: 700,
          letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mf-text-3)' }}>
          {Icone && <Icone size={13} style={{ color: 'var(--mf-primary-500)' }} />}{rotulo}
        </span>
        {extra}
      </div>
      {children}
      {ajuda && <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginTop: 8, lineHeight: 1.5 }}>{ajuda}</div>}
    </div>
  );
}

/** Grade de cartões de escolha: título + subtítulo, o marcado com borda e check. */
function Opcoes({ opcoes, atual, onEscolher, colunas = 3 }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`, gap: 6 }}>
      {opcoes.map(([valor, titulo, sub, largo]) => {
        const ativo = valor === atual;
        return (
          <button key={String(valor)} type="button" onClick={() => onEscolher(valor)} aria-pressed={ativo}
            style={{
              position: 'relative', gridColumn: largo ? 'span 2' : undefined, minWidth: 0, textAlign: 'left',
              padding: '9px 10px', borderRadius: 'var(--mf-r-md)', cursor: 'pointer',
              background: ativo ? 'color-mix(in oklch, var(--mf-primary-500) 10%, var(--mf-surface-1))' : 'var(--mf-surface-2)',
              border: `1px solid ${ativo ? 'color-mix(in oklch, var(--mf-primary-500) 55%, transparent)' : 'var(--mf-border)'}`,
              boxShadow: ativo ? '0 0 16px -6px color-mix(in oklch, var(--mf-primary-500) 60%, transparent)' : 'none',
              transition: 'border-color var(--mf-fast) var(--mf-ease-out), background var(--mf-fast) var(--mf-ease-out)',
            }}>
            <span style={{ display: 'block', fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingRight: ativo ? 14 : 0 }}>{titulo}</span>
            {sub && <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: ativo ? 'var(--mf-text-2)' : 'var(--mf-text-3)',
              marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</span>}
            {ativo && <Check size={13} style={{ position: 'absolute', top: 9, right: 8, color: 'var(--mf-primary-500)' }} />}
          </button>
        );
      })}
    </div>
  );
}

/** Número com − e + numa só peça, ocupando a linha. */
function Contador({ valor, min, max, onChange, sufixo }) {
  const botao = (Icone, novo, desab, rotulo) => (
    <button type="button" disabled={desab} onClick={() => onChange(novo)} aria-label={rotulo}
      style={{ width: 40, height: 40, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 'var(--mf-r-sm)', border: '1px solid var(--mf-border)',
        background: desab ? 'transparent' : 'var(--mf-surface-3)', color: desab ? 'var(--mf-text-3)' : 'var(--mf-text)',
        cursor: desab ? 'not-allowed' : 'pointer', opacity: desab ? .45 : 1 }}>
      <Icone size={15} />
    </button>
  );
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 4, borderRadius: 'var(--mf-r-md)',
      background: 'var(--mf-surface-2)', border: '1px solid var(--mf-border)' }}>
      {botao(Minus, Math.max(min, valor - 1), valor <= min, 'Menos')}
      <div style={{ flex: 1, textAlign: 'center', lineHeight: 1.1 }}>
        <div style={{ fontSize: 'var(--mf-t-h2)', fontWeight: 800, color: 'var(--mf-text)', fontVariantNumeric: 'tabular-nums' }}>{valor}</div>
        {sufixo && <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>{sufixo}</div>}
      </div>
      {botao(Plus, Math.min(max, valor + 1), valor >= max, 'Mais')}
    </div>
  );
}

/** "30 min", "1 hora", "4 horas" — em vez de 240 min, que ninguém lê como 4h. */
function rotuloDeIntervalo(min) {
  const n = Math.max(1, Number(min) || 1);
  if (n < 60) return `${n} min`;
  const horas = n / 60;
  const texto = Number.isInteger(horas) ? String(horas) : horas.toFixed(1);
  return `${texto} ${horas === 1 ? 'hora' : 'horas'}`;
}

/* ── Quando começar ────────────────────────────────────────────────────────

   "Daqui 1h" e "Daqui X horas" são contados a partir do clique em Publicar,
   não de quando a opção foi escolhida: a tela fica aberta enquanto se escolhe
   mídia e conta, e "daqui 3 horas" precisa valer a partir do envio. */
const INICIOS = [
  { id: 'agora',    rotulo: 'Agora' },
  { id: 'em1h',     rotulo: 'Daqui 1h' },
  { id: 'emHoras',  rotulo: 'Daqui X horas' },
  { id: 'escolher', rotulo: 'Escolher' },
];
const HORAS_DEPOIS = [2, 3, 4, 5, 6, 8, 10, 12, 18, 24, 36, 48];

/** Quando o envio começa (Date) — ou null para "agora". */
function inicioDoEnvio(id, horas, escolhido) {
  if (id === 'em1h') return new Date(Date.now() + 3_600_000);
  if (id === 'emHoras') return new Date(Date.now() + Math.max(1, Number(horas) || 1) * 3_600_000);
  if (id === 'escolher' && escolhido) return new Date(escolhido);
  return null;
}
const horaCurta = d => d.toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');

/**
 * Data no formato que `<input type="datetime-local">` aceita.
 *
 * `toISOString()` não serve: ele converte para UTC, então às 19:00 de Brasília
 * o campo mostraria 22:00. O formato do campo é sempre hora local.
 */
function paraCampoLocal(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function MediaCard({ file, index, onRemove }) {
  const [thumb, setThumb] = useState(null);
  const isVideo = file.type?.startsWith('video/');

  useEffect(() => {
    let objectUrl;
    if (!isVideo) {
      objectUrl = URL.createObjectURL(file);
      setThumb(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = objectUrl;
    video.onloadeddata = () => {
      video.currentTime = Math.min(1, (video.duration || 0) * 0.05);
    };
    video.onseeked = () => {
      try {
        const W = 270, H = 480;
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext('2d');
        const vr = video.videoWidth / video.videoHeight;
        const cr = W / H;
        let sw, sh, sx, sy;
        if (vr > cr) { sh = video.videoHeight; sw = sh * cr; sx = (video.videoWidth - sw) / 2; sy = 0; }
        else { sw = video.videoWidth; sh = sw / cr; sx = 0; sy = (video.videoHeight - sh) / 2; }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
        setThumb(canvas.toDataURL('image/jpeg', 0.75));
      } catch { /* canvas tainted ou erro */ }
      URL.revokeObjectURL(objectUrl);
    };
    video.onerror = () => URL.revokeObjectURL(objectUrl);
    return () => { video.src = ''; URL.revokeObjectURL(objectUrl); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- roda só quando estes mudam, de propósito

  return (
    <div style={{
      position: 'relative', borderRadius: 'var(--mf-r-md)', overflow: 'hidden',
      background: 'var(--mf-bg)', border: '1px solid var(--mf-border)',
      aspectRatio: '9/16',
    }}>
      <button
        type="button"
        onClick={() => onRemove(index)}
        style={{
          position: 'absolute', top: 5, right: 5, zIndex: 2,
          background: 'color-mix(in oklch, var(--mf-danger-500) 85%, transparent)', border: 'none', color: 'var(--mf-text)',
          borderRadius: 'var(--mf-r-xs)', width: 20, height: 20, cursor: 'pointer', fontSize: 'var(--mf-t-nano)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >✕</button>

      {thumb ? (
        <img src={thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <div style={{
          width: '100%', height: '100%', display: 'flex', alignItems: 'center',
          justifyContent: 'center', color: isVideo ? 'var(--mf-primary-300)' : 'var(--mf-info-500)', opacity: .55,
        }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            {isVideo
              ? <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></>
              : <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></>}
          </svg>
        </div>
      )}

      <div style={{
        position: 'absolute', bottom: 0, left: 0, right: 0,
        background: 'linear-gradient(transparent, oklch(0 0 0 / 0.78))',
        padding: '24px 4px 4px', pointerEvents: 'none',
      }}>
        <div style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 700, color: 'oklch(1 0 0)', textShadow:'0 1px 2px oklch(0 0 0 / 0.6)', fontFamily: 'var(--mf-mono)' }}>
          #{index + 1}
        </div>
        <div style={{ fontSize: 'var(--mf-t-nano)', color: 'oklch(1 0 0 / 0.86)', textShadow:'0 1px 2px oklch(0 0 0 / 0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {file.name}
        </div>
      </div>
    </div>
  );
}

/* ── Prévia da variação de legenda (spintax) ──────────────────────────────
   Espelha backend/services/variarLegenda.js: só grupos COM `|` são escolha
   (`{data}`, uma variável, fica intacta). A prévia é ilustrativa — no publish a
   semente é post+conta e aqui é só a conta, mas a propriedade que importa (cada
   conta uma combinação FIXA e DIFERENTE) é a mesma. */
function _temVariacao(tpl) {
  return /\{[^{}]*\|[^{}]*\}/.test(String(tpl || ''));
}
function _previewLegenda(tpl, seed) {
  const texto = String(tpl == null ? '' : tpl);
  if (texto.indexOf('{') === -1) return texto;
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  let k = 0;
  return texto.replace(/\{([^{}]*\|[^{}]*)\}/g, (_todo, corpo) => {
    const opcoes = corpo.split('|');
    const idx = (h + k * 2654435761) >>> 0; k += 1;
    return opcoes[idx % opcoes.length].trim();
  });
}

const CTA_PADRAO_KEY = 'posts_cta_padrao_v1';
const CTA_PADRAO_SISTEMA = 'Completo nos destaques! 🔥➡️ @{username}';
/* O exemplo antigo ("Acesse meu bot gratuito no Telegram") pode ter ficado
   guardado como padrão de quem só marcou e desmarcou. Não é escolha de
   ninguém — cede ao padrão novo. */
const CTA_EXEMPLO_ANTIGO = '👇 Acesse meu bot gratuito no Telegram!\n🤖 {link}';
const ctaPadrao = () => {
  try {
    const salvo = localStorage.getItem(CTA_PADRAO_KEY);
    return (salvo && salvo !== CTA_EXEMPLO_ANTIGO) ? salvo : CTA_PADRAO_SISTEMA;
  } catch { return CTA_PADRAO_SISTEMA; }
};
const lembrarCta = v => { if (String(v).trim()) { try { localStorage.setItem(CTA_PADRAO_KEY, v); } catch { /* segue sem este dado */ } } };

export default function Posts() {
  const navigate = useNavigate();
  const [posts, setPosts] = useState([]);
  const [postType, setPostType] = useState('reel');
  const [accounts, setAccounts] = useState([]);
  const [caption, setCaption] = useState('');
  const [media, setMedia] = useState([]);
  const [cover, setCover] = useState(null);
  const [coverLibFile, setCoverLibFile] = useState(null);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  /* Capa por perfil: { [accountId]: { arquivo? (biblioteca), file? (upload
     ainda não enviado), url, rotulo } }. A capa geral (`cover`/`coverLibFile`)
     continua valendo para quem não tem a sua. */
  const [capaPorPerfil, setCapaPorPerfil] = useState(false);
  const [capasPorConta, setCapasPorConta] = useState({});
  const [pickerCapaDe, setPickerCapaDe] = useState(null);   // accountId aguardando escolha na biblioteca

  /* A biblioteca guarda o arquivo em `filename` e o caminho servido em `url`,
     e nenhum dos dois é obrigatório. Derivar aqui, uma vez, evita repetir a
     checagem nos três lugares que usam a capa — e foi a falta dela que fez
     escolher uma capa apagar a tela. */
  const nomeDaCapa = coverLibFile?.originalName || coverLibFile?.filename || '';
  /* `API`, do escopo do módulo — não `API_URL`, que só existe dentro de um
     callback lá embaixo. Referenciado aqui, lançava ReferenceError, e esta
     linha só executa quando há capa escolhida: era a tela azul ao selecionar
     capa da biblioteca. O build não pega, porque o Vite não analisa escopo. */
  const urlDaCapa  = coverLibFile
    ? (coverLibFile.url ? `${API}${coverLibFile.url}` : `${API}/uploads/${coverLibFile.filename || ''}`)
    : '';
  const [selectedAccounts, setSelectedAccounts] = useState([]);
  const [scheduledAt, setScheduledAt] = useState('');
  const [intervalMins, setIntervalMins] = useState(3);   // backend exige >= 1
  const [simultaneousLimit, setSimultaneousLimit] = useState(1);
  /* Minutos entre uma conta e a próxima na mesma rodada (0 = todas juntas), como no Nexora antigo. */
  const [intervaloEntreContas, setIntervaloEntreContas] = useState(0);
  const [toast, setToast] = useState(null);
  const [legends, setLegends] = useState([]);
  const [selectedLegend, setSelectedLegend] = useState('');
  /* Sortear uma legenda da biblioteca A CADA POST (o worker sorteia por
     rodada, sem repetir em sequência). A caixa continua existindo como
     reserva: só entra se a biblioteca ficar vazia. */
  const [legendaAleatoria, setLegendaAleatoria] = useState({ ativa: false, categoria: '' });
  const [ctaSuffix, setCtaSuffixState] = useState(() => getCTASuffix());

  function updateCtaSuffix(patch) {
    const next = { ...ctaSuffix, ...patch };
    setCtaSuffixState(next);
    setCTASuffix(next);
  }
  const [retryingId, setRetryingId] = useState(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [postPage, setPostPage] = useState(1);
  const [postPagination, setPostPagination] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  /* O envio roda FORA da tela (services/tarefas): sair do Postar não o perde,
     e ao voltar a tela lê o progresso daqui. */
  const tarefaDeEnvio = useTarefa('postar');
  const posting = tarefaDeEnvio?.fase === 'rodando';
  const [posted, setPosted]   = useState(false);
  /* Comentário fixado: ligado por padrão, com o texto padrão da pessoa. */
  const [ctaComment, setCtaComment]       = useState(ctaPadrao);
  const [comentarioAtivo, setComentarioAtivo] = useState(true);
  const [mediaSource, setMediaSource]     = useState('upload');
  const [libraryMedia, setLibraryMedia]   = useState([]);
  const [showLibPicker, setShowLibPicker] = useState(false);

  /* ── Ordem da fila e marca d'água ─────────────────────────────────────────
     Todas estas escolhas viajam para o backend e são resolvidas na criação do
     job: a ordem fixa `mediaFiles`, o loop infinito escolhe `type`, e a marca
     é gravada como configuração — o texto dela é o @ de cada conta, resolvido
     no servidor na hora de publicar. */
  const [ordemDasMidias,  setOrdemDasMidias]  = useState('antigos_primeiro');
  const [midiasAleatorias, setMidiasAleatorias] = useState(false);
  /* Rodízio: cada conta percorre a mesma fila começando de um ponto
     diferente. Sem ele, a rodada manda a MESMA mídia para todas as contas —
     dez perfis com o mesmo reel no mesmo intervalo. */
  const [rodizioDeMidias, setRodizioDeMidias] = useState(false);
  const [loopInfinito,    setLoopInfinito]    = useState(false);
  const [marcaDagua,      setMarcaDagua]      = useState(MARCA_PADRAO);
  const [logoSalvo,       setLogoSalvo]       = useLogo();

  /* ── Configurações de envio ───────────────────────────────────────────────
     `postsPor24h` NÃO fica no job: ele é gravado em `Account.dailyPostLimit`,
     que é o campo que o planejador e a verificação de publicação já obedecem.
     Um segundo número no job criaria duas respostas para "quantas esta conta
     pode hoje". */
  const [nomeDoEnvio,     setNomeDoEnvio]     = useState('');
  /* Etiqueta do comparativo de conteúdo (Performance): "Original", "Repost"… */
  const [rotuloDoEnvio,   setRotuloDoEnvio]   = useState('');
  const [postsPor24h,     setPostsPor24h]     = useState(10);
  const [inicioEscolhido, setInicioEscolhido] = useState('agora');
  const [horasDepois,     setHorasDepois]     = useState(3);
  const inicio = inicioDoEnvio(inicioEscolhido, horasDepois, scheduledAt);

  const DRAFT_POSTS_KEY = 'posts_form_draft_v1';

  /* O comentário fixado que a pessoa escreve vira o PADRÃO dela: ao marcar
     "Ativo" volta o texto que ela usa, não o exemplo do código. Antes, cada
     envio apagava o campo e o "Ativo" trazia de volta o exemplo — quem usava
     um texto próprio digitava de novo a cada publicação. */

  /* ── Restaura rascunho de posts salvo ────────────────────────────────────── */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_POSTS_KEY);
      if (saved) {
        const d = JSON.parse(saved);
        if (d.caption !== undefined) setCaption(d.caption);
        if (d.postType) setPostType(d.postType);
        if (d.intervalMins !== undefined) setIntervalMins(d.intervalMins);
        if (d.simultaneousLimit !== undefined) setSimultaneousLimit(d.simultaneousLimit);
        if (d.ctaComment !== undefined) setCtaComment(d.ctaComment || ctaPadrao());
        // Rascunho antigo: comentário vazio era o "desligado".
        if (d.comentarioAtivo !== undefined) setComentarioAtivo(!!d.comentarioAtivo);
        else if (d.ctaComment !== undefined) setComentarioAtivo(!!String(d.ctaComment).trim());
        if (Array.isArray(d.selectedAccounts) && d.selectedAccounts.length) setSelectedAccounts(d.selectedAccounts);
        if (d.mediaSource) setMediaSource(d.mediaSource);
        if (d.ordemDasMidias) setOrdemDasMidias(d.ordemDasMidias);
        if (d.midiasAleatorias !== undefined) setMidiasAleatorias(!!d.midiasAleatorias);
        if (d.rodizioDeMidias !== undefined) setRodizioDeMidias(!!d.rodizioDeMidias);
        if (d.loopInfinito !== undefined) setLoopInfinito(!!d.loopInfinito);
        if (d.marcaDagua) setMarcaDagua({ ...MARCA_PADRAO, ...d.marcaDagua });
        if (d.nomeDoEnvio !== undefined) setNomeDoEnvio(d.nomeDoEnvio);
        if (d.postsPor24h !== undefined) setPostsPor24h(d.postsPor24h);
        if (d.intervaloEntreContas !== undefined) setIntervaloEntreContas(Math.min(1440, Math.max(0, Number(d.intervaloEntreContas) || 0)));
        if (d.legendaAleatoria && typeof d.legendaAleatoria === 'object') setLegendaAleatoria({ ativa: !!d.legendaAleatoria.ativa, categoria: String(d.legendaAleatoria.categoria || '') });
        if (d.capaPorPerfil !== undefined) setCapaPorPerfil(!!d.capaPorPerfil);
        if (d.capasPorConta && typeof d.capasPorConta === 'object') {
          const so = {};
          for (const [id, c] of Object.entries(d.capasPorConta)) if (c?.arquivo) so[id] = { arquivo: c.arquivo, url: c.url || '', rotulo: c.rotulo || c.arquivo };
          setCapasPorConta(so);
        }
      }
    } catch { /* segue sem este dado */ }
  }, []);

  /* ── Salva rascunho de posts automaticamente ────────────────────────────── */
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_POSTS_KEY, JSON.stringify({
        caption, postType, intervalMins, simultaneousLimit,
        ctaComment, comentarioAtivo, selectedAccounts, mediaSource,
        ordemDasMidias, midiasAleatorias, rodizioDeMidias, loopInfinito, marcaDagua,
        nomeDoEnvio, postsPor24h, intervaloEntreContas, legendaAleatoria, capaPorPerfil,
        /* Só o que veio da biblioteca: um File escolhido do computador não
           sobrevive ao refresh, e guardar só o nome enganaria. */
        capasPorConta: Object.fromEntries(Object.entries(capasPorConta).filter(([, c]) => c?.arquivo).map(([id, c]) => [id, { arquivo: c.arquivo, url: c.url, rotulo: c.rotulo }])),
      }));
    } catch { /* segue sem este dado */ }
  }, [caption, postType, intervalMins, simultaneousLimit, ctaComment, comentarioAtivo, selectedAccounts, mediaSource, ordemDasMidias, midiasAleatorias, rodizioDeMidias, loopInfinito, marcaDagua, nomeDoEnvio, postsPor24h, intervaloEntreContas, legendaAleatoria, capaPorPerfil, capasPorConta]);

  /* A biblioteca, do jeito que o sorteio a vê: só ativas, agrupadas por
     categoria. É o que o bloco "sortear a cada post" mostra — o mesmo filtro
     que o worker aplica (`isActive`, e `category` quando escolhida). */
  const legendasAtivas = legends.filter(l => l.isActive !== false);
  const categoriasDeLegenda = [...legendasAtivas.reduce((m, l) => {
    const nome = (l.category || 'Geral').trim() || 'Geral';
    m.set(nome, (m.get(nome) || 0) + 1);
    return m;
  }, new Map())].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  const legendasNoSorteio = legendaAleatoria.categoria
    ? legendasAtivas.filter(l => ((l.category || 'Geral').trim() || 'Geral') === legendaAleatoria.categoria).length
    : legendasAtivas.length;

  const selectedCount  = selectedAccounts.length;
  const activeMediaCount = mediaSource === 'library' ? libraryMedia.length : media.length;
  const totalEstimated = activeMediaCount * selectedCount;

  /* Cota da API por conta, para o seletor e para a estimativa de duração.
     O gargalo é a conta selecionada com MENOS cota restante hoje: todas
     recebem todas as mídias. */
  const { cotas, limite: limiteDaCota } = useCotas();
  const restantes = selectedAccounts.map(id => cotas[String(id)]?.restante).filter(v => v != null);
  const restanteMinimo = restantes.length ? Math.min(...restantes) : null;
  const diasCota = diasPelaCota({ midias: activeMediaCount, restanteMinimo, limite: limiteDaCota });
  const espacoDaRodada = selectedCount > 1 ? (selectedCount - 1) * intervaloEntreContas : 0;
  const horasIntervalo = activeMediaCount > 0
    ? (Math.ceil(activeMediaCount / Math.max(1, simultaneousLimit)) * (Math.max(1, intervalMins || 1) + espacoDaRodada)) / 60
    : 0;

  function showToast(type, title, message) {
    setToast({ type, title, message });
    setTimeout(() => setToast(null), 3500);
  }

  const [primeiraCarga, setPrimeiraCarga] = useState(true);

  async function load(targetPage = postPage) {
    /* Três buscas INDEPENDENTES, não um `Promise.all`.

       Estavam juntas num `Promise.all` com catch silencioso: se `/legends`
       (ou `/posts`) falhasse, a promessa inteira rejeitava e as CONTAS nunca
       eram preenchidas — o seletor mostrava "Nenhuma conta disponível" por
       causa de um erro em outra rota, sem nada na tela explicando. Agora cada
       uma preenche a sua lista no próprio sucesso; a falha de uma não derruba
       as outras. */
    const [postsR, accountsR, legendsR] = await Promise.allSettled([
      api.get(`/posts?page=${targetPage}&limit=20`),
      api.get('/accounts?limit=200'),
      api.get('/legends'),
    ]);
    if (postsR.status === 'fulfilled') {
      setPosts(postsR.value.data.posts || []);
      setPostPagination(postsR.value.data.pagination || null);
    }
    if (accountsR.status === 'fulfilled') {
      setAccounts(accountsR.value.data.accounts || []);
    } else {
      console.warn('[Posts] falha ao carregar contas:', accountsR.reason?.message);
    }
    if (legendsR.status === 'fulfilled') {
      setLegends(Array.isArray(legendsR.value.data) ? legendsR.value.data : []);
    }
    setPrimeiraCarga(false);
  }

  function goToPostPage(p) { setPostPage(p); load(p); }
  useServerEvents(['posts', 'accounts'], load);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- roda só quando estes mudam, de propósito

  async function retryPost(id) {
    try { setRetryingId(id); await api.post(`/posts/${id}/retry`); showToast('success', 'Reprocessando', 'Post adicionado à fila novamente.'); load(); }
    catch (err) { showToast('error', 'Erro', err.response?.data?.error || 'Erro ao reprocessar.'); }
    finally { setRetryingId(null); }
  }

  async function retryAllErrors() {
    try {
      setRetryingAll(true);
      const res = await api.post('/posts/retry-errors');
      const total = res.data.total || 0;
      showToast('success', 'Reprocessando', total > 0 ? `${total} posts adicionados à fila.` : 'Nenhum post com erro.');
      load();
    } catch (err) { showToast('error', 'Erro', err.response?.data?.error || 'Erro ao reprocessar.'); }
    finally { setRetryingAll(false); }
  }

  async function useRandomLegend() {
    try { const res = await api.get('/legends/random'); setCaption(res.data.text); showToast('success', 'Legenda carregada', 'Legenda aleatória aplicada.'); }
    catch { showToast('warning', 'Sem legendas', 'Nenhuma legenda encontrada.'); }
  }

  function handleDrop(e) {
    e.preventDefault(); setDragOver(false);
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('video/') || f.type.startsWith('image/'));
    if (files.length) setMedia(prev => [...prev, ...files]);
  }

  async function createPost(e) {
    e.preventDefault();
    const hasMedia = mediaSource === 'library' ? libraryMedia.length > 0 : media.length > 0;
    if (!hasMedia) return showToast('warning', 'Atenção', 'Selecione pelo menos uma mídia');
    if (!selectedAccounts.length) return showToast('warning', 'Atenção', 'Selecione uma conta');
    /* Envio grande: as mídias sobem antes para a biblioteca, em lotes, e o
       envio segue pelos ids — uma requisição só com tudo leva minutos e, se
       cair, perde tudo. */
    const passaDoLimite = mediaSource !== 'library'
      && media.reduce((s, f) => s + f.size, 0) + (cover?.size || 0) > LIMITE_POR_ENVIO;
    const form = new FormData();
    if (mediaSource === 'library') {
      form.append('mediaIds', JSON.stringify(libraryMedia.map(m => m.id)));
    } else if (!passaDoLimite) {
      media.forEach(file => form.append('media', file));
    }
    if (cover) form.append('cover', cover);
    else if (coverLibFile?.filename) form.append('coverFilename', coverLibFile.filename);
    /* Capa por perfil: uploads vão no campo `capas` (na ordem) e a lista diz
       qual conta recebe qual — por `indice` (upload desta requisição) ou por
       `arquivo` (já na biblioteca). Só contas ainda selecionadas. */
    if (capaPorPerfil) {
      const itens = [];
      let indice = 0;
      for (const [accountId, c] of Object.entries(capasPorConta)) {
        if (!selectedAccounts.includes(accountId) || !c) continue;
        if (c.file) { form.append('capas', c.file); itens.push({ accountId, indice: indice++ }); }
        else if (c.arquivo) itens.push({ accountId, arquivo: c.arquivo });
      }
      if (itens.length) form.append('capasPorConta', JSON.stringify(itens));
    }
    form.append('caption', applyCTASuffix(caption, ctaSuffix));
    /* O sufixo vai SEPARADO no sorteio: a caixa (com sufixo colado) é só a
       reserva; o texto que sai é o sorteado, e o worker cola o sufixo nele. */
    if (legendaAleatoria.ativa) {
      form.append('legendaAleatoria', JSON.stringify({
        ativa: true,
        categoria: legendaAleatoria.categoria || '',
        sufixo: ctaSuffix.enabled && ctaSuffix.text.trim() ? ctaSuffix.text : '',
      }));
    }
    form.append('postType', postType);
    form.append('accounts', JSON.stringify(selectedAccounts));
    form.append('intervalMinutes', intervalMins);
    form.append('intervaloEntreContas', selectedCount > 1 ? intervaloEntreContas : 0);
    form.append('simultaneousLimit', simultaneousLimit);
    /* Ordem, loop e marca. `multipart/form-data` só carrega texto — por isso a
       marca vai como JSON e os booleanos como 'true'/'false'. O backend aceita
       as duas formas; ver `lerDoCorpo` em marcaDagua.js. */
    form.append('ordemDasMidias', ordemDasMidias);
    form.append('midiasAleatorias', String(midiasAleatorias));
    form.append('rodizioDeMidias', String(rodizioDeMidias));
    form.append('loopInfinito', String(loopInfinito));
    if (nomeDoEnvio.trim()) form.append('name', nomeDoEnvio.trim());
    if (rotuloDoEnvio.trim()) form.append('rotulo', rotuloDoEnvio.trim());
    /* `postsPor24h` não vai mais: o teto diário saiu deste painel a pedido do
       usuário. Sem o campo, o backend (`normalizarTeto` → null) não mexe no
       `dailyPostLimit` das contas — cada uma mantém o seu. */
    if (marcaDagua.ativa) form.append('marcaDagua', JSON.stringify(marcaDagua));
    if (comentarioAtivo && ctaComment.trim()) form.append('ctaComment', ctaComment);
    /* Recalculado agora, no clique: "daqui 1h" conta a partir do envio. */
    const comeca = inicioDoEnvio(inicioEscolhido, horasDepois, scheduledAt);
    if (comeca) form.append('scheduledAt', comeca.toISOString());
    const mensagemDoFim = comeca ? 'Posts agendados!' : loopInfinito ? 'Loop infinito iniciado!' : 'Posts enviados!';
    /* Loop infinito não tem total: ele volta ao começo quando as mídias
       acabam, então anunciar um número seria anunciar um fim que não vem. */
    const detalheDoFim = loopInfinito
      ? `${activeMediaCount} mídia(s) em ${selectedCount} conta(s), repetindo a cada ${intervalMins} min.`
      : `${totalEstimated} publicações adicionadas à fila.`;
    const rotulo = nomeDoEnvio.trim() ? `Enviando “${nomeDoEnvio.trim()}”` : `Enviando ${activeMediaCount} mídia(s) para ${selectedCount} conta(s)`;

    rodar('postar', { rotulo, rota: '/posts', etapa: 'Subindo os arquivos', dados: { local: true } }, async progresso => {
      if (passaDoLimite) {
        const subidas = await enviarMidias(media, {
          aoProgredir: (env, tot) => progresso({ pct: tot ? Math.min(99, Math.round((env / tot) * 95)) : null, etapa: 'Subindo os arquivos' }),
        });
        form.append('mediaIds', JSON.stringify(subidas.map(m => m.id)));
      }
      await api.post('/posts', form, {
        onUploadProgress: e => { if (!passaDoLimite && e.total) progresso({ pct: Math.min(99, Math.round((e.loaded / e.total) * 100)), etapa: 'Subindo os arquivos' }); },
      });
      // Concluído: o rascunho sai já — se a tela não estiver aberta, ela volta limpa.
      try { localStorage.removeItem(DRAFT_POSTS_KEY); } catch { /* segue */ }
      return { mensagem: mensagemDoFim, dados: { detalhe: detalheDoFim } };
    }).catch(() => { /* o erro chega pela tarefa (efeito abaixo) */ });
  }

  /** Tudo o que foi escolhido para ESTE envio volta ao zero; as preferências (intervalo, marca…) ficam. */
  function limparFormulario() {
    setCaption(''); setMedia([]); setLibraryMedia([]); setCover(null); setCoverLibFile(null);
    setCapasPorConta({}); setCapaPorPerfil(false); setSelectedAccounts([]);
    setScheduledAt(''); setInicioEscolhido('agora'); setSelectedLegend('');
    setNomeDoEnvio(''); setRotuloDoEnvio(''); setLoopInfinito(false);
    setLegendaAleatoria(l => ({ ...l, ativa: false }));
  }

  /* O fim do envio — com a tela aberta na hora ou ao voltar para ela depois. */
  useEffect(() => {
    if (!tarefaDeEnvio || tarefaDeEnvio.fase === 'rodando') return;
    if (tarefaDeEnvio.fase === 'ok') {
      limparFormulario();  
      showToast('success', tarefaDeEnvio.mensagem || 'Posts enviados!', tarefaDeEnvio.dados?.detalhe || '');
      setPosted(true);
      setTimeout(() => setPosted(false), 2500);
      load();
    } else {
      showToast('error', 'Erro', tarefaDeEnvio.mensagem || 'Erro ao criar posts.');
    }
    consumir('postar');
  }, [tarefaDeEnvio]); // eslint-disable-line react-hooks/exhaustive-deps

  function statusBadgeClass(status) {
    if (status === 'concluido') return 'badge-green';
    if (status === 'erro') return 'badge-red';
    if (status === 'processando') return 'badge-indigo';
    if (status === 'agendado') return 'badge-amber';
    if (status === 'parcial') return 'badge-amber';
    return 'badge-gray';
  }


  /* ── Icon ── */
  const pageIcon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>
    </svg>
  );

  /* ── Header actions ── */
  const pageActions = (
    <>
      <button className="btn-ghost" style={{ fontSize: 'var(--mf-t-sm)', padding: '8px 12px', borderRadius: 'var(--mf-r-sm)' }} type="button" onClick={retryAllErrors} disabled={retryingAll}>
        ↻ {retryingAll ? 'Reprocessando...' : 'Reprocessar vencidos'}
      </button>
      <button className="btn-primary" style={{ fontSize: 'var(--mf-t-sm)', padding: '8px 16px', borderRadius: 'var(--mf-r-sm)', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, minWidth: 120, justifyContent: 'center', opacity: posting ? 0.8 : 1 }} type="button"
        disabled={posting}
        onClick={() => document.getElementById('postform').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))}>
        {posting ? (
          <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>{posting && tarefaDeEnvio?.pct != null ? `Publicando… ${tarefaDeEnvio.pct}%` : 'Publicando…'}</>
        ) : posted ? (
          <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>Publicado!</>
        ) : (
          inicio ? 'Agendar' : 'Publicar agora'
        )}
      </button>
    </>
  );

  /* ── Premium card style ── */
  /* Superfícies do formulário sobre os tokens do sistema. O backdrop-filter
     saiu: a tela tem oito cards empilhados, e desfocar o que está atrás de
     cada um custa uma camada de composição por card sem nada por baixo que
     valha a pena ver desfocado. */
  const cardHdStyle = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    gap: 'var(--mf-3)', padding: 'var(--mf-3) var(--mf-4)',
    borderBottom: '1px solid var(--mf-border)',
    flexWrap: 'wrap', rowGap: 'var(--mf-2)',
  };
  const cardBodyStyle = { padding: 'var(--mf-4)' };

  return (
    <>
      <Toast toast={toast} onClose={() => setToast(null)} />

      <PageShell
        icon={pageIcon}
        title="Painel de Publicação"
        subtitle="Publicações em tempo real · múltiplas contas"
        accent="purple"
        actions={pageActions}
      >
        {/* Form grid */}
        {/* Envio em andamento — inclusive o que começou antes de sair desta tela. */}
        {posting && (
          <div role="status" data-envio-em-andamento style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', marginBottom: 16,
            borderRadius: 'var(--mf-r-lg)', background: 'color-mix(in oklch, var(--mf-primary-500) 9%, var(--mf-surface-1))',
            border: '1px solid color-mix(in oklch, var(--mf-primary-500) 40%, transparent)' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--mf-primary-500)" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }}><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 700, color: 'var(--mf-text)' }}>
                {tarefaDeEnvio.rotulo}{tarefaDeEnvio.pct != null ? ` — ${tarefaDeEnvio.pct}%` : ''}
              </div>
              <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginTop: 2 }}>
                {tarefaDeEnvio.etapa || 'Em andamento'}. Pode usar outras telas — ao terminar, o formulário é limpo. Só não feche esta aba.
              </div>
              <div style={{ height: 4, borderRadius: 2, background: 'var(--mf-surface-3)', marginTop: 8, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${tarefaDeEnvio.pct ?? 10}%`, background: 'var(--mf-primary-500)', transition: 'width .3s' }} />
              </div>
            </div>
          </div>
        )}
        <form id="postform" onSubmit={createPost} className="layout-form-2col" style={{ marginBottom: 20 }}>

          {/* ── LEFT COLUMN ── */}
          <motion.div
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >

            {/* Cabeçalho do grupo — "Compor": mídia, legenda, comentário, modo */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 24, height: 24, borderRadius: 7, flexShrink: 0, background: 'color-mix(in oklch, var(--mf-mod-publicar) 15%, transparent)', color: 'var(--mf-mod-publicar)', display: 'grid', placeItems: 'center' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </span>
              <h2 style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mf-text-2)', margin: 0 }}>Compor</h2>
              <span style={{ flex: 1, height: 1, background: 'var(--mf-border)' }} />
            </div>

            {/* Upload / Biblioteca */}
            {showLibPicker && (
              <LibraryPickerModal
                onClose={() => setShowLibPicker(false)}
                onConfirm={items => setLibraryMedia(prev => {
                  const existing = new Map(prev.map(m => [m.id, m]));
                  items.forEach(m => existing.set(m.id, m));
                  return Array.from(existing.values());
                })}
              />
            )}

            {/* Picker de capa da biblioteca */}
            {showCoverPicker && (
              <LibraryPickerModal
                mode="single"
                accept="image"
                onClose={() => setShowCoverPicker(false)}
                onConfirm={items => {
                  /* Recusa o item sem arquivo na hora da escolha. Aceitar e
                     falhar depois, na hora de publicar, esconde o problema
                     atrás de um passo que o usuário já considerava resolvido. */
                  const escolhido = items.find(i => i?.filename);
                  if (escolhido) { setCoverLibFile(escolhido); setCover(null); }
                  else if (items.length) setToast({ type: 'error', title: 'Capa inválida', message: 'Esse item da biblioteca está sem arquivo. Escolha outro.' });
                  setShowCoverPicker(false);
                }}
              />
            )}
            {/* Picker de capa POR PERFIL: mesma biblioteca, mas o resultado vai
                para a conta que abriu o modal. */}

            {pickerCapaDe && (
              <LibraryPickerModal
                mode="single"
                accept="image"
                onClose={() => setPickerCapaDe(null)}
                onConfirm={items => {
                  const escolhido = items.find(i => i?.filename);
                  if (escolhido) {
                    const url = escolhido.url ? `${API}${escolhido.url}` : `${API}/uploads/${escolhido.filename}`;
                    setCapasPorConta(p => ({ ...p, [pickerCapaDe]: { arquivo: escolhido.filename, url, rotulo: escolhido.originalName || escolhido.filename } }));
                  } else if (items.length) setToast({ type: 'error', title: 'Capa inválida', message: 'Esse item da biblioteca está sem arquivo. Escolha outro.' });
                  setPickerCapaDe(null);
                }}
              />
            )}
            <div className="mf-card">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="midia">Mídia</TituloDeCartao>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {/* Source toggle */}
                  <Segmentado
                    rotulo="Origem da mídia"
                    opcoes={[{ value:'upload', label:'Upload' }, { value:'library', label:'Biblioteca' }]}
                    valor={mediaSource} onChange={setMediaSource} mod="publicar"
                  />
                  <span className="mf-mono" style={{ fontSize:'var(--mf-t-micro)', borderRadius:'var(--mf-r-full)', padding:'2px 8px', whiteSpace:'nowrap',
                    background:'color-mix(in oklch, var(--mf-mod-contas) 12%, transparent)',
                    color:'var(--mf-mod-contas)',
                    border:'1px solid color-mix(in oklch, var(--mf-mod-contas) 26%, transparent)' }}>
                    {activeMediaCount} {activeMediaCount === 1 ? 'arquivo' : 'arquivos'}
                  </span>
                </div>
              </div>
              <div style={cardBodyStyle}>
                {/* Tipo da publicação — cartões grandes: é a decisão que muda
                    formato do arquivo, existência de capa e caminho de publicação. */}
                <div style={{ marginBottom: 'var(--mf-4)' }}>
                  <SeletorTipoPublicacao valor={postType} onChange={setPostType} mod="publicar" />
                </div>

                {/* O par "Upload de arquivos | Abrir biblioteca" que ficava aqui
                    duplicava o seletor do cabeçalho (que escolhe a fonte) E os
                    botões de dentro da área de arraste (que fazem a ação). Eram
                    seis botões para duas ações, um terço da tela em 510px. */}

                {mediaSource === 'upload' ? (
                  <>
                    <label
                      className={`upload-zone${dragOver ? ' drag-over' : ''}`}
                      style={{ cursor: 'pointer' }}
                      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={handleDrop}
                    >
                      <input type="file" accept="image/*,video/*" multiple style={{ display: 'none' }}
                        onChange={e => setMedia(Array.from(e.target.files || []))} />
                      <div style={{ marginBottom: 8 }}>
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--mf-mod, var(--mf-primary-500))' }}>
                          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                        </svg>
                      </div>
                      <strong>Arraste ou envie seus vídeos / fotos</strong>
                      <span>MP4, MOV, JPG, PNG — sem limite de quantidade</span>
                      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                        <button type="button" className="btn btn-primary btn-sm">Selecionar arquivos</button>
                        <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowLibPicker(true); setMediaSource('library'); }} className="btn btn-ghost btn-sm">Usar da biblioteca</button>
                      </div>
                    </label>
                    {media.length > 0 && (
                      /* Teto de altura com rolagem própria. Sem ele, 40 vídeos
                         viravam 40 cartões empilhados e a página inteira crescia
                         até o botão Publicar sumir para baixo da dobra. O
                         `paddingRight` deixa a barra de rolagem fora dos cartões
                         em vez de cobrir a coluna da direita. */
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(100px,1fr))', gap: 8, marginTop: 12,
                        maxHeight: 'min(520px, 55vh)', overflowY: 'auto', paddingRight: 4, alignContent: 'start' }}>
                        {media.map((file, i) => (
                          <MediaCard
                            key={`${file.name}-${i}`}
                            file={file}
                            index={i}
                            onRemove={idx => setMedia(m => m.filter((_, j) => j !== idx))}
                          />
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setShowLibPicker(true)}
                      style={{ width: '100%', padding: '16px 16px', border: '1.5px dashed color-mix(in oklch, var(--mf-primary-500) 35%, transparent)', borderRadius: 'var(--mf-r-md)', background: 'color-mix(in oklch, var(--mf-primary-500) 4%, transparent)', cursor: 'pointer', color: 'var(--mf-mod, var(--mf-accent-500))', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, transition: 'all var(--mf-fast) var(--mf-ease-out)' }}>
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>
                      <span style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 600 }}>Escolher da biblioteca</span>
                      <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)' }}>Selecione mídias já enviadas nas suas pastas</span>
                    </button>
                    {libraryMedia.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                          <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>{libraryMedia.length} selecionado(s)</span>
                          <button type="button" onClick={() => setShowLibPicker(true)} style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-mod, var(--mf-accent-500))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>+ Adicionar mais</button>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(80px,1fr))', gap: 6,
                          maxHeight: 'min(520px, 55vh)', overflowY: 'auto', paddingRight: 4, alignContent: 'start' }}>
                          {libraryMedia.map((m, i) => {
                            const isVideo = /\.(mp4|mov|webm|avi|mkv)$/i.test(m.filename || '');
                            const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
                            const src = isVideo ? `${API_URL}/uploads/${(m.filename||'').replace(/\.[^.]+$/,'')}.thumb.jpg` : `${API_URL}${m.url || `/uploads/${m.filename}`}`;
                            return (
                              <div key={m.id} style={{ position: 'relative', aspectRatio: '9/16', borderRadius: 'var(--mf-r-sm)', overflow: 'hidden', border: '1px solid var(--mf-border)', background: 'var(--mf-bg)' }}>
                                {/* Esconder a imagem quebrada deixava o cartão PRETO, com só o
                                    botão de remover — foi o que apareceu no celular com vinte
                                    mídias escolhidas, porque a miniatura só era gerada no upload
                                    do Loop (ver services/miniaturaDeVideo.js). A miniatura agora
                                    é gerada nos dois caminhos, mas ela leva alguns segundos para
                                    ficar pronta e os vídeos antigos podem não ter: sem imagem, o
                                    cartão mostra o ÍCONE e o nome, que é o que identifica. */}
                                <img src={src} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                                  onError={e => { e.target.style.visibility = 'hidden'; e.target.parentElement?.setAttribute('data-sem-capa', 'sim'); }} />
                                <span aria-hidden="true" className="sem-capa-ico" style={{ position: 'absolute', inset: 0, display: 'none', alignItems: 'center', justifyContent: 'center', color: 'var(--mf-text-3)' }}>
                                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3z"/>
                                  </svg>
                                </span>
                                <button type="button" onClick={() => setLibraryMedia(prev => prev.filter(x => x.id !== m.id))}
                                   style={{ position: 'absolute', top: 3, right: 3, width: 18, height: 18, borderRadius: 'var(--mf-r-xs)', background: 'color-mix(in oklch, var(--mf-danger-500) 85%, transparent)', border: 'none', color: 'var(--mf-text)', cursor: 'pointer', fontSize: 'var(--mf-t-nano)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'linear-gradient(transparent,oklch(0 0 0 / .7))', padding: '12px 4px 2px' }}>
                                  <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text)', fontFamily: 'var(--mf-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>#{i+1} {m.originalName || m.filename}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* ── Ordem da fila ────────────────────────────────────────
                    Estas três opções decidem em que ordem as mídias entram na
                    fila, e a ordem é fixada na criação do job — o worker só
                    caminha pelo array. Ver `ordemDasMidias.js`.

                    Só aparecem com duas ou mais mídias: com uma, ordem não é
                    uma pergunta. */}
                {activeMediaCount > 1 && (
                  <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--mf-border)' }}>
                    <label style={{ fontSize: 'var(--mf-t-micro)', fontWeight: 700, color: 'var(--mf-text-3)', letterSpacing: .5, textTransform: 'uppercase', display: 'block', marginBottom: 7 }}>
                      Ordem de postagem
                    </label>
                    <select className="inp" value={ordemDasMidias} onChange={e => setOrdemDasMidias(e.target.value)}
                      disabled={midiasAleatorias}
                      style={{ width: '100%', opacity: midiasAleatorias ? .5 : 1 }}>
                      <option value="antigos_primeiro">Mais antigos primeiro (padrão)</option>
                      <option value="recentes_primeiro">Mais recentes primeiro</option>
                      <option value="selecao">Na ordem em que eu escolhi</option>
                    </select>
                    <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 6, lineHeight: 1.6 }}>
                      {mediaSource === 'library'
                        ? 'Define em que ordem os vídeos entram na fila. Ex: subiu 400 vídeos e quer postar os mais novos primeiro? Escolha "Mais recentes primeiro".'
                        /* Upload direto não tem data na biblioteca: todos
                           acabaram de subir. Dizer isso evita a pergunta
                           "escolhi recentes primeiro e nada mudou". */
                        : 'No upload direto todos os arquivos acabaram de subir, então a ordem é a que você selecionou no seletor.'}
                    </div>

                    <ChaveDeOpcao
                      titulo="Ordem Aleatória"
                      descricao="Posta os vídeos embaralhados. Sem marcar, segue a ordem escolhida acima."
                      marcada={midiasAleatorias}
                      onChange={setMidiasAleatorias}
                    />
                    <ChaveDeOpcao
                      titulo="Rodízio entre as contas"
                      descricao={selectedCount > 1 && activeMediaCount > 1
                        ? `Cada conta começa a fila num ponto diferente: as ${selectedCount} publicam as ${activeMediaCount} mídias, mas nunca duas com o mesmo vídeo ao mesmo tempo. Sem marcar, a mesma mídia vai para todas de uma vez.`
                        : 'Cada conta começa a fila num ponto diferente — todas publicam tudo, mas nunca duas com o mesmo vídeo ao mesmo tempo. Sem marcar, a mesma mídia vai para todas de uma vez.'}
                      marcada={rodizioDeMidias}
                      onChange={setRodizioDeMidias}
                    />
                    <ChaveDeOpcao
                      titulo="Modo Loop Infinito"
                      descricao="Repete as mesmas mídias continuamente, respeitando o intervalo. Sem marcar, termina quando as mídias acabam."
                      marcada={loopInfinito}
                      onChange={setLoopInfinito}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Cover */}
            <div className="mf-card">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="capa">Capa do Reel</TituloDeCartao>
                <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)' }}>{capaPorPerfil ? 'Geral + uma por perfil' : 'Opcional — aplica a todos'}</span>
              </div>
              <div style={cardBodyStyle}>
                {/* Botões de origem */}
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  <button type="button"
                    onClick={() => setShowCoverPicker(true)}
                    style={{ flex: 1, padding: '8px 0', borderRadius: 'var(--mf-r-sm)', border: '1px solid var(--mf-border)', background: coverLibFile ? 'color-mix(in oklch, var(--mf-mod-contas) 8%, transparent)' : 'var(--mf-border-subtle)', color: coverLibFile ? 'var(--mf-mod, var(--mf-accent-500))' : 'var(--mf-text-2)', fontSize: 'var(--mf-t-xs)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, transition: 'all var(--mf-fast) var(--mf-ease-out)' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                    {/* `filename` não é obrigatório no modelo de mídia, então
                        pode chegar vazio. Antes isto era `.slice()` direto num
                        possível undefined, e a exceção derrubava o render
                        inteiro — a tela ficava em branco ao escolher a capa. */}
                    {nomeDaCapa ? nomeDaCapa.slice(0, 18) + (nomeDaCapa.length > 18 ? '…' : '') : 'Da biblioteca'}
                  </button>
                  <label style={{ flex: 1, padding: '8px 0', borderRadius: 'var(--mf-r-sm)', border: '1px solid var(--mf-border)', background: cover ? 'color-mix(in oklch, var(--mf-info-500) 8%, transparent)' : 'var(--mf-border-subtle)', color: cover ? 'var(--mf-info-500)' : 'var(--mf-text-2)', fontSize: 'var(--mf-t-xs)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, transition: 'all var(--mf-fast) var(--mf-ease-out)' }}>
                    <input type="file" accept="image/*" style={{ display: 'none' }}
                      onChange={e => { setCover(e.target.files?.[0] || null); setCoverLibFile(null); }} />
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                    {cover ? cover.name.slice(0, 18) + '…' : 'Upload'}
                  </label>
                </div>
                {/* Preview / estado vazio */}
                {(cover || coverLibFile) ? (
                  <div style={{ position: 'relative', display: 'inline-block' }}>
                    {cover
                      ? <img src={URL.createObjectURL(cover)} alt="Capa" style={{ height: 80, borderRadius: 'var(--mf-r-sm)', objectFit: 'cover', border: '1px solid var(--mf-border)' }} />
                      : <img src={urlDaCapa} alt="Capa" style={{ height: 80, borderRadius: 'var(--mf-r-sm)', objectFit: 'cover', border: '1px solid var(--mf-border)' }} />
                    }
                    <button type="button" onClick={() => { setCover(null); setCoverLibFile(null); }}
                      style={{ position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: 'var(--mf-r-full)', background: 'var(--mf-danger-500)', border: 'none', color: 'var(--mf-text)', fontSize: 'var(--mf-t-micro)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>✕</button>
                  </div>
                ) : (
                  <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', fontStyle: 'italic' }}>Sem capa — usa o primeiro frame do vídeo</div>
                )}

                {/* ── Capa por perfil ───────────────────────────────────────
                    Uma capa diferente para cada conta do envio (a cara da dona
                    do perfil, a cor da marca). Quem não tem a sua herda a capa
                    geral acima. O backend troca `cover` por conta na hora de
                    publicar — capaPorConta.js. */}
                <div style={{ marginTop: 12, borderTop: '1px solid var(--mf-border)', paddingTop: 10 }}>
                  <label style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
                    <input type="checkbox" checked={capaPorPerfil} onChange={e => setCapaPorPerfil(e.target.checked)}
                      style={{ accentColor: 'var(--mf-mod, var(--mf-accent-500))', width: 14, height: 14 }} />
                    Capa por perfil
                    <span style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 600, color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>uma capa para cada conta</span>
                  </label>
                  {capaPorPerfil && (
                    <div style={{ marginTop: 8 }}>
                      <CapasPorPerfil
                        contas={accounts.filter(a => selectedAccounts.includes(a.id))}
                        capas={capasPorConta}
                        capaGeralUrl={cover ? URL.createObjectURL(cover) : (coverLibFile ? urlDaCapa : '')}
                        onBiblioteca={id => setPickerCapaDe(id)}
                        onArquivo={(id, f) => setCapasPorConta(p => ({ ...p, [id]: { file: f, url: URL.createObjectURL(f), rotulo: f.name } }))}
                        onLimpar={id => setCapasPorConta(p => { const n = { ...p }; delete n[id]; return n; })}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ── Logo no vídeo ─────────────────────────────────────────
                O logo da pessoa no canto de cada vídeo e foto deste envio.
                Vai como marca d'água (só o logo, sem o @): o servidor o
                desenha na conversão de cada conta — marcaDagua.js. */}
            <div className="mf-card" data-logo-postar>
              <div style={cardHdStyle}>
                <TituloDeCartao icone="marca">Logo no vídeo</TituloDeCartao>
                <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)' }}>Opcional — aplica a todos</span>
              </div>
              <div style={cardBodyStyle}>
                <LogoNoVideo
                  logo={logoSalvo} setLogo={setLogoSalvo}
                  valor={{ ativa: marcaDagua.ativa && marcaDagua.logo, canto: marcaDagua.logoCanto, tamanho: marcaDagua.logoTamanho, opacidade: marcaDagua.logo ? marcaDagua.opacidade : 90 }}
                  onChange={v => setMarcaDagua({ ...MARCA_PADRAO, ativa: v.ativa, arroba: false, logo: v.ativa, logoCanto: v.canto, logoTamanho: v.tamanho, opacidade: v.opacidade })}
                />
              </div>
            </div>

            {/* Caption */}
            <div className="mf-card">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="legenda">Legenda</TituloDeCartao>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/legends')}>Gerenciar →</button>
                  <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>{caption.length}/2200</span>
                </div>
              </div>
              <div style={cardBodyStyle}>
                {legends.length > 0 && (
                  <LegendDropdown
                    legends={legends}
                    value={selectedLegend}
                    onChange={id => {
                      setSelectedLegend(id);
                      const l = legends.find(l => l.id === id);
                      if (l) setCaption(l.text);
                      else if (!id) setCaption('');
                    }}
                  />
                )}
                <textarea className="txta"
                  placeholder="Escreva a legenda do seu post. Use #hashtags e {variáveis}."
                  value={caption} maxLength={2200} onChange={e => setCaption(e.target.value)} rows={4} />
                <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginTop: 4, fontFamily: 'var(--mf-mono)' }}>
                  Variáveis: {'{data}'} {'{hora}'} {'{username}'} {'{nome}'} {'{cidade}'}
                </div>
                {(() => {
                  /* O Instagram aceita até 5 hashtags por post; acima disso a Meta
                     pode publicar SEM a legenda. O servidor corta as excedentes. */
                  const n = (applyCTASuffix(caption, ctaSuffix).match(/#[\p{L}\p{N}_]+/gu) || []).length;
                  if (n <= 5) return n ? (
                    <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginTop: 4 }}>{n}/5 hashtags</div>
                  ) : null;
                  return (
                    <div data-testid="aviso-hashtags" style={{ fontSize: 'var(--mf-t-small)', color: 'var(--mf-warning-500, #f5af20)', marginTop: 6, lineHeight: 1.4 }}>
                      ⚠️ {n} hashtags — o Instagram aceita até 5 por post. Só as 5 primeiras vão; as outras {n - 5} saem antes de publicar (com mais de 5, a Meta pode publicar sem a legenda).
                    </div>
                  );
                })()}
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={useRandomLegend}>Aleatória</button>
                </div>

                {/* ── Sortear da biblioteca a cada post ─────────────────────
                    "Aleatória" acima preenche a caixa UMA vez; isto aqui faz o
                    worker sortear uma legenda diferente para cada post do
                    envio (legendaAleatoria.js), sem repetir em sequência. */}
                <div style={{ marginTop: 10, borderTop: '1px solid var(--mf-border)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <label style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
                      <input type="checkbox" checked={legendaAleatoria.ativa}
                        onChange={e => setLegendaAleatoria(p => ({ ...p, ativa: e.target.checked }))}
                        style={{ accentColor: 'var(--mf-mod, var(--mf-accent-500))', width: 14, height: 14 }} />
                      Sortear da biblioteca a cada post
                      <span style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 600, color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>{legendasAtivas.length} ativa{legendasAtivas.length === 1 ? '' : 's'}</span>
                    </label>
                    {legendaAleatoria.ativa && categoriasDeLegenda.length > 1 && (
                      <select className="inp" value={legendaAleatoria.categoria}
                        onChange={e => setLegendaAleatoria(p => ({ ...p, categoria: e.target.value }))}
                        style={{ width: 'auto', padding: '4px 8px', fontSize: 'var(--mf-t-xs)' }} aria-label="Categoria das legendas sorteadas">
                        <option value="">Todas as categorias</option>
                        {categoriasDeLegenda.map(([nome, n]) => <option key={nome} value={nome}>{nome} ({n})</option>)}
                      </select>
                    )}
                  </div>
                  {legendaAleatoria.ativa && (
                    <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', marginTop: 6, lineHeight: 1.65 }}>
                      {legendasNoSorteio > 0 ? (
                        <>Cada post recebe uma das <strong style={{ color: 'var(--mf-text-2)' }}>{legendasNoSorteio}</strong> legendas{legendaAleatoria.categoria ? <> de <strong style={{ color: 'var(--mf-text-2)' }}>{legendaAleatoria.categoria}</strong></> : ''}, sem repetir em sequência. Variáveis, <code style={{ fontFamily: 'var(--mf-mono)', color: 'var(--mf-mod-publicar)' }}>{'{a|b}'}</code> e o sufixo continuam valendo. O texto acima só entra se a biblioteca ficar vazia.</>
                      ) : (
                        <span style={{ color: 'var(--mf-warning-500)' }}>
                          Nenhuma legenda ativa{legendaAleatoria.categoria ? ` em ${legendaAleatoria.categoria}` : ' na biblioteca'} — o envio sairia com o texto acima.{' '}
                          <button type="button" onClick={() => navigate('/legends')} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--mf-mod-publicar)', cursor: 'pointer', fontSize: 'inherit', fontWeight: 700 }}>Cadastrar legendas →</button>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* ── Variação de legenda por conta (spintax) ──────────────────
                    Guia + prévia. O backend resolve `{a|b}` por conta no publish
                    (variarLegenda.js) sempre que houver o padrão — a UI aqui só
                    explica e mostra o resultado. Distinto das {variáveis}: aqui
                    é escolha entre opções, com `|`. */}
                <div style={{ marginTop: 10, borderTop: '1px solid var(--mf-border)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--mf-t-xs)', color: 'var(--mf-mod-publicar)', fontWeight: 700, marginBottom: 4 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>
                    Variação de legenda
                    <span style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 600, color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>engajamento</span>
                  </div>
                  <div style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', lineHeight: 1.65 }}>
                    Escreva opções entre chaves separadas por <code style={{ fontFamily: 'var(--mf-mono)', color: 'var(--mf-mod-publicar)' }}>|</code>: <code style={{ fontFamily: 'var(--mf-mono)', color: 'var(--mf-text-2)' }}>{'{Bom dia|Oi|E aí}'} pessoal</code>. Cada conta recebe uma combinação fixa e diferente — evita a mesma legenda idêntica em todas.
                  </div>
                  {_temVariacao(applyCTASuffix(caption, ctaSuffix)) && selectedCount > 0 && (
                    <div style={{ marginTop: 8, border: '1px solid var(--mf-border)', borderRadius: 'var(--mf-r-sm)', overflow: 'hidden' }}>
                      <div style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 700, letterSpacing: .5, textTransform: 'uppercase', color: 'var(--mf-text-3)', padding: '7px 10px', background: 'var(--mf-surface-2)', borderBottom: '1px solid var(--mf-border)' }}>
                        Prévia por conta
                      </div>
                      {accounts.filter(a => selectedAccounts.includes(a.id)).slice(0, 3).map(a => (
                        <div key={a.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--mf-border-subtle)' }}>
                          <div style={{ fontSize: 'var(--mf-t-nano)', fontWeight: 700, color: 'var(--mf-mod-publicar)', fontFamily: 'var(--mf-mono)' }}>@{a.username}</div>
                          <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-2)', lineHeight: 1.5, marginTop: 2, whiteSpace: 'pre-wrap' }}>
                            {_previewLegenda(applyCTASuffix(caption, ctaSuffix), a.username)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {/* CTA sufixo automático */}
                <div style={{ marginTop: 10, borderTop: '1px solid var(--mf-border)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: ctaSuffix.enabled ? 8 : 0 }}>
                    <label style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-2)', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
                      <input type="checkbox" checked={ctaSuffix.enabled} onChange={e => updateCtaSuffix({ enabled: e.target.checked })}
                        style={{ accentColor: 'var(--mf-mod, var(--mf-accent-500))', width: 14, height: 14 }} />
                      Sufixo automático na legenda
                    </label>
                    {ctaSuffix.enabled && (
                      <span style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>adicionado ao final</span>
                    )}
                  </div>
                  {ctaSuffix.enabled && (
                    <textarea
                      value={ctaSuffix.text}
                      onChange={e => updateCtaSuffix({ text: e.target.value })}
                      rows={2}
                      placeholder={`Ex: \n\n🔗 Link na bio`}
                      style={{ width:'100%', padding:'var(--mf-3)', borderRadius:'var(--mf-r-md)', border:'1px solid var(--mf-border)', background:'var(--mf-surface-2)', color:'var(--mf-text)', fontSize:'var(--mf-t-sm)', lineHeight:1.5, resize:'vertical', fontFamily:'inherit', boxSizing:'border-box', outline:'none' }}
                    />
                  )}
                </div>

              </div>
            </div>

            {/* Comentário fixado: sempre aberto; o interruptor só liga/desliga neste envio. */}
            <div className="mf-card" data-testid="comentario-fixado">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="comentario">Comentário fixado automático</TituloDeCartao>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 'var(--mf-t-xs)', color: comentarioAtivo ? 'var(--mf-mod, var(--mf-accent-500))' : 'var(--mf-text-3)' }}>
                  <input type="checkbox" checked={comentarioAtivo} onChange={e => setComentarioAtivo(e.target.checked)} aria-label="Comentário fixado ativo" />
                  {comentarioAtivo ? 'Ativo' : 'Desligado'}
                </label>
              </div>
              <div style={{ ...cardBodyStyle, opacity: comentarioAtivo ? 1 : 0.55 }}>
                <textarea className="txta" rows={3}
                  placeholder="Ex: Completo nos destaques! 🔥➡️ @{username}"
                  value={ctaComment}
                  onChange={e => { setCtaComment(e.target.value); lembrarCta(e.target.value); if (e.target.value.trim()) setComentarioAtivo(true); }} />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  {['{username}', '{nome}', '{data}', '{hora}'].map(v => (
                    <button key={v} type="button" className="btn btn-ghost btn-sm" style={{ fontFamily: 'var(--mf-mono)' }}
                      onClick={() => { const t = `${ctaComment}${ctaComment && !/\s$/.test(ctaComment) ? ' ' : ''}${v}`; setCtaComment(t); lembrarCta(t); setComentarioAtivo(true); }}>
                      {v}
                    </button>
                  ))}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCtaComment(CTA_PADRAO_SISTEMA); lembrarCta(CTA_PADRAO_SISTEMA); }}>Padrão</button>
                </div>
                {comentarioAtivo && ctaComment.trim() && (
                  <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--mf-border)', background: 'color-mix(in oklch, var(--mf-bg) 60%, transparent)', fontSize: 'var(--mf-t-xs)' }}>
                    <span style={{ color: 'var(--mf-text-3)' }}>Prévia na conta{selectedAccounts.length ? ` @${accounts.find(a => String(a.id) === String(selectedAccounts[0]))?.username || 'conta'}` : ''}: </span>
                    <span>{ctaComment.replace(/\{username\}/gi, `@${accounts.find(a => String(a.id) === String(selectedAccounts[0]))?.username || 'suaconta'}`).replace(/@{2,}/g, '@')}</span>
                  </div>
                )}
                <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginTop: 6, lineHeight: 1.5 }}>
                  Sai ~2 min após cada publicação, na própria conta · {'{username}'} vira o @ de quem publicou · o texto fica salvo como padrão · se a Meta recusar, o motivo aparece no post (a API oficial não permite fixar o comentário no topo).
                </div>
              </div>
            </div>

          </motion.div>

          {/* ── RIGHT COLUMN ── */}
          <motion.div
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.06 }}
          >

            {/* Cabeçalho do grupo — "Enviar": ritmo, contas, publicar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 24, height: 24, borderRadius: 7, flexShrink: 0, background: 'color-mix(in oklch, var(--mf-mod-publicar) 15%, transparent)', color: 'var(--mf-mod-publicar)', display: 'grid', placeItems: 'center' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>
              </span>
              <h2 style={{ fontSize: 'var(--mf-t-sm)', fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--mf-text-2)', margin: 0 }}>Enviar</h2>
              <span style={{ flex: 1, height: 1, background: 'var(--mf-border)' }} />
            </div>

            {/* ── Configurações de envio ─────────────────────────────────────
                Quatro blocos na ordem em que se decide: nome, ritmo, início e
                o resumo do que vai acontecer. Cada bloco com um rótulo e uma
                linha de ajuda, no máximo. */}
            <div className="mf-card">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="envio">Configurações de envio</TituloDeCartao>
              </div>
              <div style={{ ...cardBodyStyle, display: 'grid', gap: 'var(--mf-5)' }}>

                <Campo rotulo="Nome do envio" icone={Tag} ajuda="Aparece em Jobs e nas notificações.">
                  <input className="inp" value={nomeDoEnvio} onChange={e => setNomeDoEnvio(e.target.value)}
                    placeholder="Ex.: Reels da semana" style={{ height: 42 }} />
                </Campo>

                <Campo rotulo="Etiqueta do conteúdo" icone={Tag}
                  ajuda="Agrupa este envio no Comparativo de conteúdo (Performance) para ver o que alcança mais.">
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {['Original', 'Repost', 'Licenciado', 'Teste'].map(s => {
                      const ativo = rotuloDoEnvio === s;
                      return (
                        <button key={s} type="button" aria-pressed={ativo} onClick={() => setRotuloDoEnvio(ativo ? '' : s)}
                          style={{ height: 32, padding: '0 12px', borderRadius: 'var(--mf-r-full)', cursor: 'pointer', fontSize: 'var(--mf-t-xs)', fontWeight: 700,
                            background: ativo ? 'color-mix(in oklch, var(--mf-primary-500) 14%, transparent)' : 'var(--mf-surface-2)',
                            border: `1px solid ${ativo ? 'color-mix(in oklch, var(--mf-primary-500) 55%, transparent)' : 'var(--mf-border)'}`,
                            color: ativo ? 'var(--mf-text)' : 'var(--mf-text-3)' }}>{s}</button>
                      );
                    })}
                    <input className="inp" value={rotuloDoEnvio} onChange={e => setRotuloDoEnvio(e.target.value)} maxLength={40}
                      placeholder="ou um tema…" aria-label="Etiqueta do conteúdo" style={{ flex: '1 1 120px', height: 32 }} />
                  </div>
                </Campo>

                {/* Um campo só (antes eram 6 botões de atalho): o número que a pessoa quer. */}
                <Campo rotulo="Intervalo entre rodadas" icone={Clock}
                  ajuda={`Uma rodada a cada ${rotuloDeIntervalo(intervalMins)}.`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input className="inp sem-setas" type="number" min="1" max="1440" value={intervalMins} inputMode="numeric"
                      aria-label="Intervalo entre rodadas, em minutos"
                      onChange={e => setIntervalMins(Math.min(1440, Math.max(1, Number(e.target.value) || 1)))}
                      style={{ flex: 1, height: 40, textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} />
                    <span style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>minutos</span>
                  </div>
                </Campo>

                {/* Do Nexora antigo: o mesmo post sai numa conta e, depois deste tempo,
                    na próxima — na ordem em que as contas foram escolhidas. */}
                {selectedCount > 1 && (
                  <Campo rotulo="Intervalo entre contas" icone={Users}
                    ajuda={intervaloEntreContas > 0
                      ? `Uma conta a cada ${rotuloDeIntervalo(intervaloEntreContas)}, na ordem escolhida — a rodada leva ${rotuloDeIntervalo(espacoDaRodada)} para passar pelas ${selectedCount} contas.`
                      : `0 = as ${selectedCount} contas publicam ao mesmo tempo.`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input className="inp sem-setas" type="number" min="0" max="1440" value={intervaloEntreContas} inputMode="numeric"
                        aria-label="Intervalo entre contas, em minutos"
                        onChange={e => setIntervaloEntreContas(Math.min(1440, Math.max(0, Math.round(Number(e.target.value) || 0))))}
                        style={{ flex: 1, height: 40, textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} />
                      <span style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>minutos</span>
                    </div>
                  </Campo>
                )}

                <Campo rotulo="Mídias por rodada" icone={Layers}
                  ajuda={`Cada rodada publica ${simultaneousLimit} mídia${simultaneousLimit === 1 ? '' : 's'} em todas as contas escolhidas${selectedCount > 1 && intervaloEntreContas > 0 ? `, uma conta a cada ${rotuloDeIntervalo(intervaloEntreContas)}` : ', ao mesmo tempo'}.`}>
                  <Contador
                    valor={Math.min(simultaneousLimit, Math.max(activeMediaCount, 1))}
                    min={1} max={Math.max(activeMediaCount, 1)}
                    onChange={setSimultaneousLimit}
                    sufixo={`de ${Math.max(activeMediaCount, 1)} mídia${Math.max(activeMediaCount, 1) === 1 ? '' : 's'}`}
                  />
                </Campo>

                <Campo rotulo="Início" icone={CalendarClock}
                  ajuda={inicio
                    ? `Começa em ${inicio.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${inicioEscolhido === 'escolher' ? '' : ' (contado a partir de quando você publicar)'}.`
                    : inicioEscolhido === 'escolher' ? 'Escolha a data e a hora.' : 'Começa assim que você publicar.'}>
                  <Opcoes colunas={2}
                    opcoes={INICIOS.map(i => {
                      const sub = i.id === 'agora' ? 'Imediato'
                        : i.id === 'em1h' ? horaCurta(inicioDoEnvio('em1h'))
                        : i.id === 'emHoras' ? (inicioEscolhido === 'emHoras' ? `${horasDepois}h · ${horaCurta(inicioDoEnvio('emHoras', horasDepois))}` : 'Escolher no menu')
                        : 'Data e hora';
                      return [i.id, i.id === 'emHoras' && inicioEscolhido === 'emHoras' ? `Daqui ${horasDepois}h` : i.rotulo, sub];
                    })}
                    atual={inicioEscolhido}
                    onEscolher={id => {
                      setInicioEscolhido(id);
                      if (id !== 'escolher') setScheduledAt('');
                    }}
                  />
                  {inicioEscolhido === 'emHoras' && (
                    <select className="inp" data-horas-depois aria-label="Daqui quantas horas" style={{ marginTop: 8, height: 42 }}
                      value={horasDepois} onChange={e => setHorasDepois(Number(e.target.value))}>
                      {HORAS_DEPOIS.map(h => <option key={h} value={h}>Daqui {h} horas</option>)}
                    </select>
                  )}
                  {inicioEscolhido === 'escolher' && (
                    <input className="inp" type="datetime-local" style={{ marginTop: 8, height: 42 }}
                      min={paraCampoLocal(new Date())}
                      value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} />
                  )}
                </Campo>

                {/* ── Resumo ── */}
                <div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                    {[
                      ['Mídias', activeMediaCount, Layers],
                      ['Contas', selectedCount, Users],
                      ['Publicações', totalEstimated, Send, true],
                      ['Duração', activeMediaCount > 0
                        ? (horasIntervalo < 1 ? `${Math.round(horasIntervalo * 60)} min`
                          : horasIntervalo < 48 ? `${horasIntervalo.toFixed(horasIntervalo < 10 ? 1 : 0)} h`
                          : `${(horasIntervalo / 24).toFixed(1)} d`)
                        : '—', Timer],
                    ].map(([rot, val, Icone, destaque]) => (
                      <div key={rot} style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
                        borderRadius: 'var(--mf-r-md)',
                        background: destaque ? 'color-mix(in oklch, var(--mf-primary-500) 9%, var(--mf-surface-1))' : 'var(--mf-surface-2)',
                        border: `1px solid ${destaque ? 'color-mix(in oklch, var(--mf-primary-500) 35%, transparent)' : 'var(--mf-border)'}` }}>
                        <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 'var(--mf-r-sm)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                          background: 'color-mix(in oklch, var(--mf-primary-500) 14%, transparent)', color: 'var(--mf-primary-500)' }}>
                          <Icone size={15} />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 'var(--mf-t-body)', fontWeight: 800, color: 'var(--mf-text)',
                            fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', lineHeight: 1.2 }}>{val}</span>
                          <span style={{ display: 'block', fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)' }}>{rot}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                  {diasCota != null && diasCota > 1 && (
                    <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 'var(--mf-r-sm)',
                      background: 'color-mix(in oklch, var(--mf-warning-500) 8%, transparent)', border: '1px solid color-mix(in oklch, var(--mf-warning-500) 30%, transparent)',
                      fontSize: 'var(--mf-t-micro)', color: 'var(--mf-warning-500)', lineHeight: 1.5 }}>
                      A API aceita {limiteDaCota} publicações por conta em 24h: este envio leva ≈ {diasCota} dias.
                      {selectedCount === 1 && ' Dividir entre mais contas encurta.'}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Accounts */}
            <div className="mf-card">
              <div style={cardHdStyle}>
                <TituloDeCartao icone="contas">Contas</TituloDeCartao>
              </div>
              <div style={cardBodyStyle}>
                <div style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', marginBottom: 10 }}>
                  Cada conta publica cada mídia uma vez.
                </div>

                <AccountPicker
                  cotas={cotas}
                  accounts={accounts}
                  selected={selectedAccounts}
                  onChange={setSelectedAccounts}
                />

                <button className="btn-primary" type="submit" disabled={posting}
                  style={{
                    width: '100%', justifyContent: 'center', padding: '14px 12px', marginTop: 12,
                    fontSize: 'var(--mf-t-body)', fontWeight: 750, letterSpacing: '.01em',
                    display: 'flex', alignItems: 'center', gap: 9, borderRadius: 'var(--mf-r-lg)',
                    border: 'none',
                    transition: 'all var(--mf-normal) var(--mf-ease-out)',
                    /* Gradiente e brilho: e o botao que dispara a acao da tela
                       inteira, e ate aqui tinha o mesmo peso de um secundario. */
                    background: posted
                      ? 'linear-gradient(135deg, var(--mf-success-500), #059669)'
                      : 'linear-gradient(135deg, color-mix(in oklch, var(--mf-mod-publicar) 86%, white) 0%, var(--mf-mod-publicar) 48%, color-mix(in oklch, var(--mf-mod-publicar) 72%, black) 100%)',
                    boxShadow: posting ? 'none'
                      : '0 6px 20px -6px color-mix(in oklch, var(--mf-mod-publicar) 65%, transparent), inset 0 1px 0 color-mix(in oklch, white 28%, transparent)',
                    opacity: posting ? 0.85 : 1,
                  }}>
                  {posting ? (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }}><path d="M21 12a9 9 0 11-6.219-8.56"/></svg>
                      {posting && tarefaDeEnvio?.pct != null ? `Publicando… ${tarefaDeEnvio.pct}%` : 'Publicando…'}
                    </>
                  ) : posted ? (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12"/></svg>
                      Publicado!
                    </>
                  ) : (
                    <>
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                        {inicio
                          ? <><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></>
                          : <><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></>}
                      </svg>
                      {inicio ? 'Agendar postagens' : 'Publicar agora'}
                    </>
                  )}
                </button>
                <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
              </div>
            </div>
          </motion.div>
        </form>

        {/* Posts list */}
        {posts.length > 0 && (
          <div className="mf-card" style={{ marginTop: 4 }}>
            <div style={cardHdStyle}>
              <TituloDeCartao icone="fila">Posts registrados</TituloDeCartao>
              <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>{postPagination?.total || posts.length} no total</span>
            </div>
            <div className="queue-list">
              {primeiraCarga && !posts.length && <EsqueletoLista itens={5} />}
              {posts.map(post => (
                <div className="queue-row" key={post.id}>
                  <div className="queue-icon" style={{ background: post.postType === 'reel' ? 'var(--indigo-dim)' : 'var(--cyan-dim)' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      {post.postType === 'reel'
                        ? <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></>
                        : <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></>
                      }
                    </svg>
                  </div>
                  <div className="queue-info">
                    <strong>{post.postType === 'reel' ? 'Reel' : 'Post'}</strong>
                    <span>{post.accounts?.map(a => `@${a.username}`).join(', ') || 'Sem conta'}</span>
                    {post.error && <em style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-danger-500)', display: 'block', marginTop: 1 }}>{post.error}</em>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <span className={`badge ${statusBadgeClass(post.status)}`}>{post.status}</span>
                    <span style={{ fontSize: 'var(--mf-t-nano)', color: 'var(--mf-text-3)', fontFamily: 'var(--mf-mono)' }}>
                      {post.scheduledAt ? new Date(post.scheduledAt).toLocaleString('pt-BR') : new Date(post.createdAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  {['erro', 'parcial', 'cancelado'].includes(post.status) && (
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => retryPost(post.id)} disabled={retryingId === post.id}>
                      {retryingId === post.id ? '...' : '↺ Retry'}
                    </button>
                  )}
                </div>
              ))}
            </div>
            {postPagination && postPagination.pages > 1 && (
              <div className="pagination">
                <button className="btn btn-ghost btn-sm" disabled={postPage <= 1} onClick={() => goToPostPage(postPage - 1)}>← Anterior</button>
                <span>Página {postPagination.page} de {postPagination.pages} · {postPagination.total} posts</span>
                <button className="btn btn-ghost btn-sm" disabled={postPage >= postPagination.pages} onClick={() => goToPostPage(postPage + 1)}>Próxima →</button>
              </div>
            )}
          </div>
        )}
      </PageShell>
    </>
  );
}
