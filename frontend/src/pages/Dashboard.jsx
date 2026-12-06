import '../dashboard.css';
import { useEffect, useState, useCallback, useRef, useMemo, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Segmentado from '../components/Segmentado';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle, ChevronDown, ChevronRight, Users2,
  Clock3, Flame, FolderOpen, Layers3,
  Plus, RefreshCw, Send,
  ShieldCheck,
  ListVideo, Eye, Timer,
} from 'lucide-react';
/* O gráfico usa o recharts (~350 KB): carrega à parte, depois dos números. */
const GraficoDePrevisao = lazy(() => import('../components/GraficoDePrevisao'));
import api from '../services/api';
import { avisar } from '../services/avisos';
import { getUsuario } from '../services/auth';
import { MetricaLinha, ListaDeMetricas } from '../components/Metrica';
import FilaDePostagens from '../components/FilaDePostagens';
import ProgressRing from '../components/viz/ProgressRing';

/** Barra de proporção das contas (ativas × restantes), estilo publicador. */
function BarraDeContas({ ativas = 0, total = 0 }) {
  const inativas = Math.max(0, total - ativas);
  if (total <= 0) return null;
  return (
    <div style={{ display: 'flex', height: 7, width: '100%', gap: 3 }} aria-hidden>
      {ativas > 0 && <span style={{ flexGrow: ativas, borderRadius: 'var(--mf-r-full)', background: 'var(--mf-success-500)' }} />}
      {inativas > 0 && <span style={{ flexGrow: inativas, borderRadius: 'var(--mf-r-full)', background: 'var(--mf-border-strong)' }} />}
    </div>
  );
}
import { useServerEvents } from '../services/useServerEvents';
import { NumberTicker } from '../components/magicui/number-ticker';
import { BlurFade } from '../components/magicui/blur-fade';
import ConnectedAccountsMetrics from '../components/ConnectedAccountsMetrics';
import MapaDeAudiencia from '../components/MapaDeAudiencia';
import ResumoDoWebhook from '../components/ResumoDoWebhook';
import { EsqueletoMetricas } from '../components/Estados';

/* ── helpers (unchanged) ── */
const fmt  = v => Number(v || 0).toLocaleString('pt-BR');
const fmtK = v => { const n = Number(v||0); return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':String(n); };
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';
const proxyImg = url => {
  if (!url) return '';
  if (url.startsWith('/uploads/')) return `${API_BASE}${url}`;
  return `${API_BASE}/image-proxy?url=${encodeURIComponent(url)}`;
};

/* ── animation presets ── */
const fadeUp  = { hidden:{ opacity:0, y:16 }, show:{ opacity:1, y:0 } };
const stagger = { show:{ transition:{ staggerChildren:.06 } } };
const spring  = { type:'spring', stiffness:260, damping:22 };
const ease    = [0.21, 0.47, 0.32, 0.98];

/* ── design tokens (inline) — oklch dark-first navy */
/* Superfície única de painel. Todo card da dashboard herda daqui, então a
   troca de tema/densidade acontece nos tokens e não em ~20 objetos inline. */
const card = {
  background: 'var(--mf-surface-1)',
  border: '1px solid var(--mf-border)',
  borderRadius: 'var(--mf-r-lg)',
  position: 'relative',
  overflow: 'hidden',
  containerType: 'inline-size',
};

/* ── InsightThumb ── */
function InsightThumb({ ins, rank }) {
  const [err, setErr] = useState(false);
  const src = !err ? proxyImg(ins.thumbnailUrl || ins.mediaUrl) : null;
  const color = ['var(--mf-mod-publicar)','var(--mf-info-500)','var(--mf-mod-contas)','var(--mf-success-500)','var(--mf-warning-500)','var(--mf-danger-500)'][rank] || 'var(--mf-mod, var(--mf-accent-500))';
  return (
    <motion.div whileHover={{ scale:1.03, y:-3 }} transition={spring}
      style={{ position:'relative', aspectRatio:'9/16', borderRadius: 'var(--mf-r-md)', overflow:'hidden', background:'var(--mf-surface-1)', border:'1px solid var(--mf-border)', cursor:'pointer' }}>
      {src
        ? <img src={src} alt="" onError={() => setErr(true)} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
        : <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', color:'var(--mf-border)' }}><Flame size={24} /></div>
      }
      <div style={{ position:'absolute', inset:0, background:'linear-gradient(to bottom,rgba(0,0,0,.3) 0%,transparent 40%,rgba(0,0,0,.7) 100%)' }} />
      <div style={{ position:'absolute', top:7, right:7, background:color, color:'var(--mf-primary-fg)', fontSize: 'var(--mf-t-nano)', fontWeight:800, width:20, height:20, borderRadius: 'var(--mf-r-full)', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:`0 0 10px ${color}80` }}>
        #{rank+1}
      </div>
      <div style={{ position:'absolute', bottom:7, left:7, right:7 }}>
        <div style={{ fontSize: 'var(--mf-t-nano)', color:'oklch(1 0 0)', fontWeight:600, textShadow:'0 1px 2px oklch(0 0 0 / 0.6)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>@{ins.username}</div>
        <div style={{ fontSize: 'var(--mf-t-nano)', color:'oklch(1 0 0 / 0.86)', textShadow:'0 1px 2px oklch(0 0 0 / 0.6)', display:'flex', gap:6, marginTop:2 }}>
          <span>👁 {fmtK(ins.videoViews || ins.impressions)}</span>
          <span>❤️ {fmtK(ins.likeCount)}</span>
        </div>
      </div>
    </motion.div>
  );
}

const tooltipStyle = {
  background: 'var(--mf-surface-1)',
  border: '1px solid color-mix(in oklch, var(--mf-mod-contas) 20%, transparent)',
  borderRadius: 'var(--mf-r-md)',
  color: 'var(--mf-text)',
  boxShadow: 'var(--mf-shadow-3)',
  fontSize: 'var(--mf-t-xs)',
};

const PERIODS = [
  { label: 'Hoje',    value: 'hoje' },
  { label: '7 dias',  value: '7d'   },
  { label: '30 dias', value: '30d'  },
];

const quickActions = [
  { title: 'Postar agora',  subtitle: 'Nova publicação manual',         icon: Send,      to: '/posts'     },
  { title: 'Agendamentos',  subtitle: 'Calendário de posts',            icon: Clock3,    to: '/scheduler' },
  { title: 'Stories',       subtitle: 'Publicar para todos os stories', icon: Plus,      to: '/stories'   },
  { title: 'Contas',        subtitle: 'Perfis e conexões',              icon: Users2,    to: '/accounts'  },
];

/* ── AvatarChip ── */
function AvatarChip({ username, avatar, size = 32 }) {
  const [err, setErr] = useState(false);
  const src = avatar && !err ? proxyImg(avatar) : null;
  if (src) return <img src={src} alt={username} onError={() => setErr(true)} style={{ width:size, height:size, borderRadius: 'var(--mf-r-full)', objectFit:'cover', flexShrink:0 }} />;
  return (
    <span style={{ width:size, height:size, borderRadius: 'var(--mf-r-full)', background:'linear-gradient(135deg,color-mix(in oklch, var(--mf-primary-500) 40%, transparent),color-mix(in oklch, var(--mf-mod-publicar) 40%, transparent))', color:'var(--mf-mod-publicar)', fontSize:Math.floor(size/2.5), fontWeight:700, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
      {(username||'?').slice(0,2).toUpperCase()}
    </span>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   PRIMITIVAS VISUAIS — migradas para o design system (src/design/*.css)
   As props e o comportamento são exatamente os de antes: só a apresentação
   mudou, então nenhum consumidor precisou ser alterado.
   ══════════════════════════════════════════════════════════════════════════ */

/* ── PanelHeader ── */
function PanelHeader({ title, icon: Icon, right }) {
  return (
    <div className="mf-card__head">
      <div className="mf-row" style={{ gap: 'var(--mf-2)', minWidth: 0 }}>
        {Icon && <Icon size={14} style={{ color: 'var(--mf-mod, var(--mf-accent-500))', flexShrink: 0 }} />}
        <span className="mf-trunc" style={{
          fontSize: 'var(--mf-t-micro)', fontWeight: 700, letterSpacing: '.09em',
          color: 'var(--mf-text-3)', textTransform: 'uppercase',
        }}>{title}</span>
      </div>
      {right}
    </div>
  );
}

/* Mantido para o resto da página, agora no vocabulário novo. */
function SelectBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} className="mf-btn mf-btn--sm"
      style={{
        height: 26, padding: '0 8px', fontSize: 'var(--mf-t-micro)',
        background: active ? 'color-mix(in oklch, var(--mf-accent-500) 14%, transparent)' : 'var(--mf-border-subtle)',
        color: active ? 'var(--mf-accent-500)' : 'var(--mf-text-3)',
        border: `1px solid ${active ? 'color-mix(in oklch, var(--mf-accent-500) 30%, transparent)' : 'var(--mf-border)'}`,
      }}>{children}</button>
  );
}

/* ── MetricCard ───────────────────────────────────────────────────────────
   Continua recebendo title/value/meta/orbType/spark. O que mudou:
   • a cor sai do módulo, não de um hex por card;
   • o número usa fonte tabular — sem isso, um contador que vai de 9 para 10
     empurra o texto ao lado a cada atualização;
   • a linha ganha o ponto final destacado, que é onde o olho procura "agora";
   • o tamanho do número responde ao PRÓPRIO card (cqw), então o mesmo
     componente serve a uma coluna estreita e a um bloco largo. */
function MetricCard({ title, value, meta, orbType = 'cyan', spark = [], delay = 0, Icone, ring, barra }) {
  /* `orbType` nomeava um matiz ("violet"), não um significado — e por isso o
     contador de ERROS aparecia em violeta, a cor de publicação, sem nada
     que dissesse "isto é um problema". Os nomes de intenção entram aqui e
     os antigos continuam valendo, então nenhuma chamada quebra. */
  const POR_TIPO = {
    erro:      'var(--mf-danger-500)',
    alerta:    'var(--mf-warning-500)',
    sucesso:   'var(--mf-success-500)',
    fila:      'var(--mf-mod-publicar)',
    // nomes antigos, por matiz
    warm:      'var(--mf-mod-jobs)',
    violet:    'var(--mf-mod-publicar)',
    cyan:      'var(--mf-mod-contas)',
  };
  const cor = POR_TIPO[orbType] || 'var(--mf-mod-contas)';
  const nums = spark.length ? spark : [0, 0];
  const mx = Math.max(...nums), mn = Math.min(...nums), faixa = mx - mn || 1;
  const pontos = nums.map((p, i) => `${(i / Math.max(1, nums.length - 1)) * 100},${34 - ((p - mn) / faixa) * 26}`);
  const d = pontos.join(' L ');
  const gid = `mg-${String(title).replace(/\W+/g, '')}`;
  /* x,y do último ponto, para o marcador luminoso no fim da série. */
  const [ultimoX, ultimoY] = pontos[pontos.length - 1].split(',').map(Number);

  return (
    /* Bloco, não cartão.

       Ele era um `.mf-card` com quatro camadas decorativas empilhadas —
       filete no topo, textura de grade, halo no canto e o brilho diagonal do
       `.sheen` — mais um orbe de 62px, com 154px de altura mínima. Cada
       camada era defensável sozinha; somadas, produziam exatamente a queixa
       do redesign: excesso de elemento e cartão em todo lugar.

       O que sobrou é o que a pessoa vem buscar: rótulo, número, contexto,
       tendência. A separação entre um bloco e o vizinho passou a ser o vão da
       própria grade, de 1px — sem moldura por bloco, e sem borda solta no fim
       de fileira, que é o defeito de pôr `border-right` em cada item.

       O número em peso 300 não é capricho: a Geist é variável de 100 a 900,
       então 300 é instância real, e um número grande em peso leve lê como
       dado medido, enquanto o mesmo número em 700 lê como anúncio. */
    <motion.article
      variants={fadeUp} transition={{ duration: .35, ease, delay }}
      className="metric-card"
      style={{ '--mf-mod': cor }}
    >
      <div className="metric-card__topo">
        {/* O disco de icone.

            Ha uma tensao aqui, e vale registrar: o comentario acima conta que
            este cartao PERDEU quatro camadas decorativas de proposito. O disco
            volta porque nao e decoracao — com o rotulo em 10px e maiusculas, o
            icone e o que identifica os quatro cartoes numa varredura, antes de
            qualquer texto ser lido. E um so, e nao quatro camadas. */}
        {Icone && (
          <span className="metric-card__ico" aria-hidden="true"><Icone size={15} /></span>
        )}
        <div style={{ minWidth: 0 }}>
          {/* O rótulo usa a cor do módulo, não o cinza: é ele que diz de que
              área é o número, e em cinza essa informação se perdia. */}
          <div className="mf-mono mf-trunc metric-card__rot"
               style={{ color: 'color-mix(in oklch, var(--mf-mod) 72%, var(--mf-text-3))' }}>{title}</div>
          <div className="mf-mono metric-card__num">
            <NumberTicker value={Number(String(value).replace(/\D/g, '')) || 0} />
          </div>
        </div>
        {ring && <div style={{ marginLeft: 'auto', alignSelf: 'center' }}>{ring}</div>}
      </div>

      <div className="metric-card__pe">
        <span className="mf-trunc metric-card__meta">{meta}</span>
        {nums.length > 2 && (
          <svg viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true"
               className="metric-card__spark" style={{ overflow: 'visible' }}>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--mf-mod)" stopOpacity=".25" />
                <stop offset="100%" stopColor="var(--mf-mod)" stopOpacity="1" />
              </linearGradient>
            </defs>
            <path d={`M ${d}`} fill="none" stroke={`url(#${gid})`} strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
            {/* O mesmo ponto luminoso do WideMetric, em miniatura — aqui o
                gráfico é pequeno demais para preenchimento de área caber sem
                virar mancha; o marcador do fim sozinho já resolve. */}
            <circle cx={ultimoX} cy={ultimoY} r="3.2" fill="var(--mf-mod)" opacity=".25" />
            <circle cx={ultimoX} cy={ultimoY} r="1.4" fill="var(--mf-mod)" />
          </svg>
        )}
      </div>
      {barra && <div style={{ padding: '0 var(--mf-4) var(--mf-4)' }}>{barra}</div>}
    </motion.article>
  );
}

/* ── Visual ───────────────────────────────────────────────────────────────
   As ilustrações (ampulheta, orbe, cristal, gelo) permanecem: são a
   assinatura visual que o produto já tinha, e trocá-las seria descartar
   identidade em nome de padronização. */
/* ── WideMetric ── */
function WideMetric({ title, value, subtitle, activePeriod, onPeriodChange, chip, tone = 'cyan', spark = [] }) {
  const mod = tone === 'muted' ? 'sistema' : 'metricas';
  const nums = spark.length ? spark : [0, 0];
  const mx = Math.max(...nums), mn = Math.min(...nums), faixa = mx - mn || 1;

  /* Pontos como array, não só a string do path — o marcador do fim e a área
     preenchida precisam das coordenadas do último ponto, e recalculá-las a
     partir da string seria refazer a mesma conta duas vezes. */
  const pontos = nums.map((p, i) => [
    (i / Math.max(1, nums.length - 1)) * 100,
    26 - ((p - mn) / faixa) * 22,
  ]);
  const d = pontos.map(([x, y]) => `${x},${y}`).join(' L ');
  const [ultimoX, ultimoY] = pontos[pontos.length - 1];
  /* A área fecha na base do viewBox (y=30) e volta pelo início — é o que
     transforma a linha solta num preenchimento, a mesma linguagem visual do
     resto do painel ciber. */
  const areaD = `M ${pontos[0][0]},30 L ${d} L ${ultimoX},30 Z`;
  const areaGid = `wm-area-${String(title).replace(/\W+/g, '')}`;
  const negativo = String(chip || '').startsWith('-');

  return (
    <motion.article transition={spring} whileHover={{ y: -2 }}
      className="mf-card mf-card--hover sheen metric-wide"
      style={{ '--mf-mod': `var(--mf-mod-${mod})`, padding: 'var(--mf-4) var(--mf-5)' }}>
      <span aria-hidden="true" style={{ position: 'absolute', top: 0, left: 20, right: 20, height: 1,
        background: 'linear-gradient(90deg, transparent, color-mix(in oklch, var(--mf-mod) 40%, transparent), transparent)' }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--mf-4)',
        flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
        <div style={{ minWidth: 0 }}>
          <span className="mf-trunc" style={{ display: 'block', fontSize: 'var(--mf-t-micro)', fontWeight: 700,
            letterSpacing: '.08em', color: 'var(--mf-text-3)', textTransform: 'uppercase', marginBottom: 5 }}>{title}</span>
          <div className="mf-mono" style={{ fontSize: 'clamp(1.4rem, 1.1rem + 0.9cqw, 1.85rem)',
            fontWeight: 650, letterSpacing: '-.03em', color: 'var(--mf-text)', lineHeight: 1 }}>{value}</div>
          <small style={{ fontSize: 'var(--mf-t-xs)', color: 'var(--mf-text-3)' }}>{subtitle}</small>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'var(--mf-2)' }}>
          <Segmentado opcoes={PERIODS} valor={activePeriod} onChange={onPeriodChange} mod={mod} rotulo="Período" />
          {chip && (
            <span className="mf-badge" data-tone={negativo ? undefined : 'info'}>{chip}</span>
          )}
        </div>
      </div>

      {/* `overflow: visible` deixa o halo do ponto final vazar um pouco além
          do viewBox — cortá-lo no limite exato apagaria metade do brilho que
          é o próprio motivo dele existir. */}
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"
        style={{ width: '100%', height: 30, marginTop: 'var(--mf-3)', display: 'block',
                 position: 'relative', zIndex: 1, overflow: 'visible' }}>
        <defs>
          <linearGradient id={areaGid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor="var(--mf-mod)" stopOpacity=".28" />
            <stop offset="100%" stopColor="var(--mf-mod)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* A área: o que separa "linha desenhada" de "gráfico" — o mesmo
            preenchimento suave que o resto do painel usa para dar volume. */}
        <path d={areaD} fill={`url(#${areaGid})`} stroke="none" />

        <path d={`M ${d}`} fill="none" stroke="var(--mf-mod)" strokeWidth="1.6"
          vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />

        {/* O ponto luminoso no fim da série — onde a linha aterrissa "agora".
            Duas camadas em vez de um filtro de blur: um halo translúcido maior
            atrás e um núcleo sólido pequeno na frente. Mais barato que
            feGaussianBlur e não depende do suporte a filtro do renderizador. */}
        <circle cx={ultimoX} cy={ultimoY} r="2.1" fill="var(--mf-mod)" />
      </svg>

    </motion.article>
  );
}

/* ══════════════════════════════════════════════════════
   ── FILA DE POSTAGENS
   ══════════════════════════════════════════════════════ */
function QueuePanel({ d, accountStats }) {
  const naFila      = (d.pendingPosts || 0) + (d.scheduledPosts || 0);
  const processando = d.processingPosts  || 0;
  const cutoff24h   = Date.now() + 24 * 60 * 60 * 1000;
  const proximas24h = (d.upcomingPosts || []).filter(p =>
    !p.scheduledAt || new Date(p.scheduledAt) <= cutoff24h
  ).length;
  const emCooldown  = d.cooldownAccounts || 0;
  const postsHoje   = d.postsToday      || 0;
  const metaHoje    = d.dailyPostLimit  || 0;
  const progresso   = metaHoje > 0 ? Math.min(100, Math.round(postsHoje / metaHoje * 100)) : 0;
  const queueItems  = (d.upcomingPosts  || []).slice(0, 5);
  const pausedCount = accountStats.filter(a => a.autoPaused || a.pausedByLimit).length;
  const proximoItem = queueItems[0];

  /* Cada métrica recebe uma cor do sistema em vez de um hex próprio: a mesma
     cor que identifica o módulo na barra lateral reaparece aqui, então o
     usuário liga "roxo = publicar" sem precisar aprender uma legenda nova. */
  const stats4 = [
    { label:'Na fila',     value:naFila,      cor:'var(--mf-mod-contas)',   icon:Layers3   },
    { label:'Processando', value:processando, cor:'var(--mf-success-500)',  icon:RefreshCw },
    { label:'Próx. 24h',   value:proximas24h, cor:'var(--mf-mod-publicar)', icon:Timer     },
    { label:'Cooldown',    value:emCooldown,  cor:'var(--mf-warning-500)',  icon:Clock3    },
  ];

  const fmtTime = v => {
    if (!v) return 'agora';
    const d = new Date(v);
    const diff = d - Date.now();
    if (diff < 60000) return 'agora';
    if (diff < 3600000) return `em ${Math.round(diff/60000)}m`;
    return d.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' });
  };

  const STATUS_LABEL = { pendente:'PENDENTE', processando:'PROCESSANDO', concluido:'CONCLUÍDO', agendado:'AGENDADO', parcial:'PARCIAL', erro:'ERRO' };
  const STATUS_COLOR = { pendente:'var(--mf-warning-500)', processando:'var(--mf-mod, var(--mf-accent-500))', concluido:'var(--mf-success-500)', agendado:'var(--mf-text-2)', parcial:'var(--mf-warning-500)', erro:'var(--mf-danger-500)' };

  return (
    <div className="mf-card mf-card--hover sheen" style={{ ...card, '--mf-mod':'var(--mf-mod-publicar)', display:'flex', flexDirection:'column' }}>
      <span aria-hidden="true" style={{ position:'absolute', top:0, left:20, right:20, height:1,
        background:'linear-gradient(90deg, transparent, color-mix(in oklch, var(--mf-mod) 45%, transparent), transparent)' }} />
      <span aria-hidden="true" style={{ position:'absolute', inset:'-60px -40px auto auto', width:180, height:180, borderRadius:'var(--mf-r-full)',
        background:'radial-gradient(circle, color-mix(in oklch, var(--mf-mod) 9%, transparent), transparent 70%)', pointerEvents:'none' }} />

      {/* Header */}
      <div className="mf-card__head">
        <div className="mf-row" style={{ gap:'var(--mf-2)', minWidth:0 }}>
          <span style={{ width:26, height:26, borderRadius:'var(--mf-r-sm)', display:'grid', placeItems:'center', flexShrink:0,
            background:'color-mix(in oklch, var(--mf-mod) 12%, transparent)',
            border:'1px solid color-mix(in oklch, var(--mf-mod) 26%, transparent)' }}>
            <Send size={12} style={{ color:'var(--mf-mod)' }} />
          </span>
          <span className="mf-trunc" style={{ fontSize:'var(--mf-t-micro)', fontWeight:700, letterSpacing:'.09em', color:'var(--mf-text-3)', textTransform:'uppercase' }}>Fila de postagens</span>
        </div>
        <Link to="/scheduler" className="mf-btn mf-btn--ghost mf-btn--sm" style={{ textDecoration:'none', flexShrink:0 }}>
          Ver agenda <ChevronRight size={12} />
        </Link>
      </div>

      {/* 2×2 stat grid */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, padding:'12px 12px 8px' }}>
        {stats4.map((s, idx) => {
          const Icon = s.icon;
          return (
            <motion.div key={s.label} initial={{ opacity:0, y:8 }} animate={{ opacity:1, y:0 }} transition={{ delay:idx*.06, duration:.3 }}
              style={{ '--c':s.cor, position:'relative', overflow:'hidden', minWidth:0,
                background:'color-mix(in oklch, var(--c) 8%, transparent)',
                border:'1px solid color-mix(in oklch, var(--c) 20%, transparent)',
                borderRadius:'var(--mf-r-md)', padding:'var(--mf-3)' }}>
              <span aria-hidden="true" style={{ position:'absolute', inset:'auto -8px -10px auto', width:44, height:44, borderRadius:'var(--mf-r-full)',
                background:'radial-gradient(circle, color-mix(in oklch, var(--c) 16%, transparent), transparent 70%)' }} />
              <Icon size={12} style={{ color:'var(--c)', opacity:.9, display:'block', marginBottom:6 }} />
              {/* mono + tabular: o valor troca a cada poll, e um dígito mais
                  largo empurraria o rótulo logo abaixo a cada atualização */}
              <div className="mf-mono" style={{ fontSize:'clamp(1.25rem, 1rem + 1.6cqw, 1.6rem)', fontWeight:650, color:'var(--c)', lineHeight:1, letterSpacing:'-.03em' }}>
                <NumberTicker value={s.value} />
              </div>
              <div className="mf-trunc" style={{ fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)', marginTop:5, letterSpacing:'.05em', textTransform:'uppercase', fontWeight:600 }}>{s.label}</div>
            </motion.div>
          );
        })}
      </div>

      {/* Progress bar */}
      {metaHoje > 0 && (
        <div style={{ padding:'0 12px 8px' }}>
          <div style={{ display:'flex', justifyContent:'space-between', gap:'var(--mf-2)', marginBottom:6 }}>
            <span style={{ fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)', letterSpacing:'.06em', textTransform:'uppercase', fontWeight:600 }}>Progresso de hoje</span>
            <span className="mf-mono" style={{ fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)' }}>
              {postsHoje}/{metaHoje} · <span style={{ color:'var(--mf-mod)', fontWeight:700 }}>{progresso}%</span>
            </span>
          </div>
          <div className="mf-prog" role="progressbar" aria-valuenow={progresso} aria-valuemin={0} aria-valuemax={100}
            aria-label={`Progresso de hoje: ${postsHoje} de ${metaHoje}`}>
            <motion.div className="mf-prog__fill" initial={{ width:0 }} animate={{ width:`${progresso}%` }} transition={{ duration:.9, ease }} />
          </div>
        </div>
      )}

      {/* Próximo disparo */}
      {proximoItem && (
        <div style={{ margin:'0 var(--mf-4) var(--mf-3)', padding:'var(--mf-2) var(--mf-3)', display:'flex', alignItems:'center', gap:'var(--mf-2)', flexShrink:0, minWidth:0,
          background:'color-mix(in oklch, var(--mf-mod) 7%, transparent)',
          border:'1px solid color-mix(in oklch, var(--mf-mod) 18%, transparent)',
          borderRadius:'var(--mf-r-md)' }}>
          <span style={{ width:7, height:7, borderRadius:'var(--mf-r-full)', background:'var(--mf-success-500)', flexShrink:0, animation:'mf-pulse 1.8s var(--mf-ease-inout) infinite' }} />
          <span style={{ fontSize:'var(--mf-t-xs)', color:'var(--mf-text-2)', flexShrink:0 }}>Próximo</span>
          <span className="mf-trunc" style={{ fontSize:'var(--mf-t-xs)', fontWeight:700, color:'var(--mf-mod)' }}>@{(() => { const a = (proximoItem.accounts||[]).find(x => x && typeof x === 'object' && x.username); return a?.username || '—'; })()}</span>
          <span className="mf-mono" style={{ fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)', marginLeft:'auto', flexShrink:0 }}>{fmtTime(proximoItem.scheduledAt)}</span>
        </div>
      )}

      {/* Queue list */}
      <div style={{ flex:1, overflow:'hidden', padding:'0 8px' }}>
        {queueItems.length === 0 ? (
          <div className="mf-empty" style={{ minHeight:110, padding:'var(--mf-4)' }}>
            <span className="mf-empty__ico"><Layers3 size={18} /></span>
            <span className="mf-empty__t">Fila vazia</span>
            <span className="mf-empty__d">Nada agendado no momento.</span>
          </div>
        ) : (
          <div>
            {queueItems.map((item, i) => {
              const acc = (item.accounts||[]).find(a => a && typeof a === 'object' && a.username);
              return (
              <motion.div key={item.id || i} initial={{ opacity:0, x:-6 }} animate={{ opacity:1, x:0 }} transition={{ delay:i*.04 }}
                style={{ display:'flex', alignItems:'center', gap:'var(--mf-2)', padding:'8px 4px', minWidth:0, borderRadius:'var(--mf-r-sm)', borderBottom:'1px solid var(--mf-border-subtle)', transition:'background var(--mf-fast) var(--mf-ease-out)' }}
                onMouseEnter={e => e.currentTarget.style.background='var(--mf-surface-2)'}
                onMouseLeave={e => e.currentTarget.style.background='transparent'}
              >
                <AvatarChip username={acc?.username} avatar={acc?.avatar} size={26} />
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize: 'var(--mf-t-xs)', fontWeight:600, color:'var(--mf-text)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>@{acc?.username || '—'}</div>
                  <div style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:1 }}>{item.postType || 'Reels'}</div>
                </div>
                <div style={{ textAlign:'right', flexShrink:0 }}>
                  <div style={{ fontFamily:'var(--mf-mono)', fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>{fmtTime(item.scheduledAt)}</div>
                  <div style={{ fontFamily:'var(--mf-mono)', fontSize: 'var(--mf-t-nano)', fontWeight:700, color: STATUS_COLOR[item.status] || 'var(--mf-text-3)', marginTop:2, letterSpacing:'.04em' }}>
                    {STATUS_LABEL[item.status] || String(item.status||'PENDENTE').toUpperCase()}
                  </div>
                </div>
              </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Paused alert */}
      <AnimatePresence>
        {pausedCount > 0 && (
          <motion.div initial={{ opacity:0, y:4 }} animate={{ opacity:1, y:0 }} exit={{ opacity:0 }}
            style={{ margin:'8px 14px 14px', padding:'8px 12px', background:'color-mix(in oklch, var(--mf-warning-500) 6%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-warning-500) 18%, transparent)', borderRadius: 'var(--mf-r-md)', display:'flex', alignItems:'center', gap:7, fontSize: 'var(--mf-t-micro)', color:'var(--mf-warning-500)' }}>
            <AlertTriangle size={13} style={{ flexShrink:0 }} />
            {pausedCount} conta(s) em pausa automática.
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ══════════════════════════════════════════════════════
   ── TOP CONTAS · VISUALIZAÇÕES
   ══════════════════════════════════════════════════════ */
const MEDALS = ['🥇','🥈','🥉'];

/* Ranking "top players" ordenável, no estilo do publicador (RankingPanel):
   abas (Views / Curtidas / Posts), pódio dos 3 primeiros e lista do 4º em
   diante com barra comparada ao líder. Constante no módulo (estável). */
const SORTS_CONTAS = [
  { key: 'views',    label: 'Views',    val: a => a.totalViews || 0, fmt: fmtK,        unit: 'views'    },
  { key: 'curtidas', label: 'Curtidas', val: a => a.totalLikes || 0, fmt: fmtK,        unit: 'curtidas' },
  { key: 'posts',    label: 'Posts',    val: a => a.totalPosts || 0, fmt: v => fmt(v), unit: 'posts'    },
];
const valDeConta = k => (SORTS_CONTAS.find(s => s.key === k) || SORTS_CONTAS[0]).val;

function TopViewsRanking({ d }) {
  const SORTS = SORTS_CONTAS;
  const [sortKey, setSortKey] = useState('views');
  const sort = SORTS.find(s => s.key === sortKey) || SORTS[0];

  const list = useMemo(() => {
    const val = valDeConta(sortKey);
    const arr = [...(d.avgEngagementByAccount || [])];
    arr.sort((a, b) => val(b) - val(a));
    return arr.slice(0, 8);
  }, [d.avgEngagementByAccount, sortKey]);
  const maxV   = useMemo(() => Math.max(...list.map(valDeConta(sortKey)), 1), [list, sortKey]);
  const totalV = useMemo(() => { const val = valDeConta(sortKey); return list.reduce((s, a) => s + val(a), 0); }, [list, sortKey]);

  const avatarDe = a => a?.avatar
    ? (a.avatar.startsWith('/uploads') ? `${API_BASE}${a.avatar}` : proxyImg(a.avatar))
    : null;

  if (list.length === 0) return (
    <div style={{ ...card, padding:'32px', textAlign:'center', color:'var(--mf-text-3)' }}>
      <Eye size={28} style={{ marginBottom:10, opacity:.18 }} />
      <div style={{ fontSize:'var(--mf-t-sm)' }}>Sem métricas nos últimos 30 dias. Faça Sync em Top Posts.</div>
    </div>
  );

  const top = list.slice(0, 3);
  const rest = list.slice(3);
  const ordem = [1, 0, 2]; // 2º à esquerda, 1º no centro, 3º à direita

  return (
    <div style={{ ...card, overflow:'hidden', borderColor:'color-mix(in oklch, var(--mf-warning-500) 10%, transparent)' }} className="lift">
      <div style={{ position:'absolute', top:-50, right:-40, width:160, height:160, borderRadius:'var(--mf-r-full)', background:'radial-gradient(circle,color-mix(in oklch, var(--mf-warning-500) 7%, transparent),transparent 70%)', pointerEvents:'none' }} />
      <div style={{ position:'absolute', top:0, left:20, right:20, height:1, background:'linear-gradient(90deg,transparent,oklch(0.85 0.15 80 / 0.5),transparent)' }} />

      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 16px', borderBottom:'1px solid var(--mf-border-subtle)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <div style={{ width:28, height:28, borderRadius:'var(--mf-r-sm)', background:'color-mix(in oklch, var(--mf-warning-500) 10%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-warning-500) 22%, transparent)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <Eye size={13} style={{ color:'var(--mf-warning-500)' }} />
          </div>
          <div>
            <span style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', fontWeight:700, letterSpacing:'.12em', color:'var(--mf-text-2)', textTransform:'uppercase', display:'block' }}>Top Contas</span>
            <span style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', color:'var(--mf-text-3)', letterSpacing:'.04em' }}>RANKING · 30 DIAS · {fmtK(totalV)} {sort.unit.toUpperCase()}</span>
          </div>
        </div>
        <Link to="/top-posts" style={{ display:'flex', alignItems:'center', gap:4, fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)', textDecoration:'none', padding:'2px 8px', borderRadius:'var(--mf-r-sm)', border:'1px solid var(--mf-border)', background:'var(--mf-border-subtle)' }}>Top posts <ChevronRight size={12} /></Link>
      </div>

      {/* Abas de ordenação (top players) */}
      <div style={{ display:'flex', gap:6, padding:'12px 16px 2px' }}>
        {SORTS.map(s => {
          const on = s.key === sortKey;
          return (
            <button key={s.key} onClick={() => setSortKey(s.key)}
              style={{ flex:1, padding:'6px 4px', borderRadius:'var(--mf-r-md)', cursor:'pointer', fontSize:'var(--mf-t-micro)', fontWeight:700, letterSpacing:'.04em',
                border:`1px solid ${on ? 'color-mix(in oklch, var(--mf-warning-500) 45%, transparent)' : 'var(--mf-border)'}`,
                background: on ? 'color-mix(in oklch, var(--mf-warning-500) 14%, transparent)' : 'transparent',
                color: on ? 'var(--mf-warning-500)' : 'var(--mf-text-3)', transition:'all .15s' }}>
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Pódio — top 3 */}
      <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'center', gap:8, padding:'14px 14px 12px' }}>
        {ordem.map(pos => {
          const acc = top[pos];
          if (!acc) return <div key={`v-${pos}`} style={{ flex:1, maxWidth:120 }} />;
          const first = pos === 0;
          const url = avatarDe(acc);
          const rc = ['var(--mf-warning-500)','var(--mf-text-2)','#cd7c3a'][pos];
          const sz = first ? 54 : 42;
          return (
            <motion.div key={acc.accountId || pos} initial={{ opacity:0, y:12 }} animate={{ opacity:1, y:0 }} transition={{ duration:.4, delay:pos*.06, ease }}
              style={{ flex:1, maxWidth:first?150:120, display:'flex', flexDirection:'column', alignItems:'center', textAlign:'center',
                padding:first?'14px 8px 12px':'10px 8px 10px', marginBottom:first?0:10, borderRadius:'var(--mf-r-lg)',
                border:`1px solid ${first ? 'color-mix(in oklch, var(--mf-warning-500) 45%, transparent)' : 'var(--mf-border)'}`,
                background:first ? 'linear-gradient(180deg, color-mix(in oklch, var(--mf-warning-500) 16%, transparent), color-mix(in oklch, var(--mf-warning-500) 4%, transparent), transparent)' : 'var(--mf-surface-1)',
                boxShadow:first ? '0 0 22px color-mix(in oklch, var(--mf-warning-500) 22%, transparent)' : 'none' }}>
              <div style={{ fontSize:first?22:18, lineHeight:1, marginBottom:6 }}>{MEDALS[pos]}</div>
              <div style={{ width:sz, height:sz, borderRadius:'var(--mf-r-full)', overflow:'hidden', flexShrink:0, border:`2px solid ${rc}`, background:'var(--mf-surface-2)', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:first ? '0 0 14px color-mix(in oklch, var(--mf-warning-500) 40%, transparent)' : 'none' }}>
                {url ? <img src={url} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} onError={e => { e.target.style.display='none'; }} /> : <span style={{ fontSize:first?20:16, fontWeight:800, color:rc }}>{(acc.username||'?')[0].toUpperCase()}</span>}
              </div>
              <div style={{ marginTop:8, fontSize:first?13:12, fontWeight:700, color:first?'#ffe9a0':'var(--mf-text)', maxWidth:'100%', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>@{acc.username}</div>
              <div style={{ marginTop:3, fontSize:first?18:15, fontWeight:800, letterSpacing:'-0.5px', fontVariantNumeric:'tabular-nums', color:first?'var(--mf-warning-500)':'var(--mf-mod, var(--mf-accent-500))' }}>{sort.fmt(sort.val(acc))}</div>
              <div style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>{sort.unit}</div>
            </motion.div>
          );
        })}
      </div>

      {/* Lista do 4º em diante, com barra comparada ao líder */}
      {rest.length > 0 && (
        <div style={{ padding:'0 12px 12px', display:'flex', flexDirection:'column', gap:6 }}>
          {rest.map((acc, i) => {
            const v = sort.val(acc);
            const pct = Math.round((v / maxV) * 100);
            const url = avatarDe(acc);
            return (
              <div key={acc.accountId || i} style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 10px', borderRadius:'var(--mf-r-md)', border:'1px solid var(--mf-border-subtle)', background:'var(--mf-surface-1)' }}>
                <span style={{ width:18, textAlign:'center', fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', fontWeight:700, color:'var(--mf-text-3)' }}>{i + 4}</span>
                <div style={{ width:28, height:28, borderRadius:'var(--mf-r-full)', overflow:'hidden', flexShrink:0, border:'1.5px solid var(--mf-border-strong)', background:'var(--mf-surface-2)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                  {url ? <img src={url} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} onError={e => { e.target.style.display='none'; }} /> : <span style={{ fontSize:11, fontWeight:700, color:'var(--mf-mod, var(--mf-accent-500))' }}>{(acc.username||'?')[0].toUpperCase()}</span>}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:'var(--mf-text)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>@{acc.username}</div>
                  <div style={{ marginTop:4, height:3, background:'var(--mf-border-subtle)', borderRadius:'var(--mf-r-full)', overflow:'hidden' }}>
                    <div style={{ height:'100%', width:`${Math.max(3,pct)}%`, borderRadius:'var(--mf-r-full)', background:'linear-gradient(90deg, var(--mf-warning-500), var(--mf-mod, var(--mf-accent-500)))' }} />
                  </div>
                </div>
                <div style={{ textAlign:'right', flexShrink:0, fontFamily:'var(--mf-mono)', fontSize:13, fontWeight:800, color:'var(--mf-text)', fontVariantNumeric:'tabular-nums' }}>{sort.fmt(v)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Nota */}
      <div style={{ margin:'0 12px 12px', padding:'8px 12px', borderRadius:'var(--mf-r-md)', border:'1px solid var(--mf-border-subtle)', background:'var(--mf-surface-1)', fontSize:'var(--mf-t-nano)', color:'var(--mf-text-3)', lineHeight:1.5 }}>
        Total em 30 dias · Reels e feed. Ordene por Views, Curtidas ou Posts.
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════
   ── TOP USUÁRIOS · VISUALIZAÇÕES (só o administrador)
   ══════════════════════════════════════════════════════
   O ranking de clientes do painel antigo (publicador: TopUsersSection):
   soma as views das contas de cada usuário, pódio + lista. */
function TopUsuariosPanel() {
  const [lista, setLista] = useState([]);
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.get('/dashboard/top-usuarios')
      .then(({ data }) => { if (vivo) { setLista(Array.isArray(data) ? data : []); setPronto(true); } })
      .catch(() => { if (vivo) setPronto(true); });
    return () => { vivo = false; };
  }, []);
  if (!pronto || lista.length === 0) return null;

  const maxV = Math.max(...lista.map(u => u.totalViews || 0), 1);
  const ini = n => (String(n || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('') || '?').toUpperCase();
  const nomeDe = u => u.nome || u.email || 'Usuário';
  const avatarDe = u => u.avatar ? (u.avatar.startsWith('/uploads') ? `${API_BASE}${u.avatar}` : proxyImg(u.avatar)) : null;
  const top = lista.slice(0, 3);
  const rest = lista.slice(3);
  const ordem = [1, 0, 2];

  return (
    <div style={{ ...card, overflow:'hidden', borderColor:'color-mix(in oklch, var(--mf-mod-metricas) 12%, transparent)' }} className="lift">
      <div style={{ position:'absolute', top:0, left:20, right:20, height:1, background:'linear-gradient(90deg,transparent,color-mix(in oklch, var(--mf-mod-metricas) 50%, transparent),transparent)' }} />
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 16px', borderBottom:'1px solid var(--mf-border-subtle)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <div style={{ width:28, height:28, borderRadius:'var(--mf-r-sm)', background:'color-mix(in oklch, var(--mf-mod-metricas) 12%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-mod-metricas) 24%, transparent)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <Users2 size={13} style={{ color:'var(--mf-mod-metricas)' }} />
          </div>
          <div>
            <span style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', fontWeight:700, letterSpacing:'.12em', color:'var(--mf-text-2)', textTransform:'uppercase', display:'block' }}>Top Usuários · Visualizações</span>
            <span style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', color:'var(--mf-text-3)', letterSpacing:'.04em' }}>RANKING DO SISTEMA · 30 DIAS</span>
          </div>
        </div>
        <Link to="/usuarios" style={{ display:'flex', alignItems:'center', gap:4, fontSize:'var(--mf-t-micro)', color:'var(--mf-text-3)', textDecoration:'none', padding:'2px 8px', borderRadius:'var(--mf-r-sm)', border:'1px solid var(--mf-border)', background:'var(--mf-border-subtle)' }}>Usuários <ChevronRight size={12} /></Link>
      </div>

      {/* Pódio */}
      <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'center', gap:8, padding:'16px 14px 12px' }}>
        {ordem.map(pos => {
          const u = top[pos];
          if (!u) return <div key={`v-${pos}`} style={{ flex:1, maxWidth:120 }} />;
          const first = pos === 0;
          const url = avatarDe(u);
          const rc = ['var(--mf-warning-500)','var(--mf-text-2)','#cd7c3a'][pos];
          const sz = first ? 54 : 42;
          return (
            <div key={u.id || pos} style={{ flex:1, maxWidth:first?150:120, display:'flex', flexDirection:'column', alignItems:'center', textAlign:'center', padding:first?'14px 8px 12px':'10px 8px 10px', marginBottom:first?0:10, borderRadius:'var(--mf-r-lg)', border:`1px solid ${first ? 'color-mix(in oklch, var(--mf-mod-metricas) 45%, transparent)' : 'var(--mf-border)'}`, background:first ? 'linear-gradient(180deg, color-mix(in oklch, var(--mf-mod-metricas) 16%, transparent), color-mix(in oklch, var(--mf-mod-metricas) 4%, transparent), transparent)' : 'var(--mf-surface-1)', boxShadow:first ? '0 0 22px color-mix(in oklch, var(--mf-mod-metricas) 22%, transparent)' : 'none' }}>
              <div style={{ fontSize:first?22:18, lineHeight:1, marginBottom:6 }}>{MEDALS[pos]}</div>
              <div style={{ width:sz, height:sz, borderRadius:'var(--mf-r-full)', overflow:'hidden', flexShrink:0, border:`2px solid ${rc}`, background:'var(--mf-surface-2)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                {url ? <img src={url} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} onError={e=>{e.target.style.display='none';}} /> : <span style={{ fontSize:first?18:14, fontWeight:800, color:rc }}>{ini(nomeDe(u))}</span>}
              </div>
              <div style={{ marginTop:8, fontSize:first?13:12, fontWeight:700, color:'var(--mf-text)', maxWidth:'100%', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{nomeDe(u)}</div>
              <div style={{ marginTop:3, fontSize:first?18:15, fontWeight:800, letterSpacing:'-0.5px', fontVariantNumeric:'tabular-nums', color:'var(--mf-mod-metricas)' }}>{fmtK(u.totalViews||0)}</div>
              <div style={{ fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>views · {u.contas||0} conta(s)</div>
            </div>
          );
        })}
      </div>

      {/* Lista do 4º em diante */}
      {rest.length > 0 && (
        <div style={{ padding:'0 12px 12px', display:'flex', flexDirection:'column', gap:6 }}>
          {rest.map((u, i) => {
            const v = u.totalViews || 0;
            const pct = Math.round((v / maxV) * 100);
            const url = avatarDe(u);
            return (
              <div key={u.id || i} style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 10px', borderRadius:'var(--mf-r-md)', border:'1px solid var(--mf-border-subtle)', background:'var(--mf-surface-1)' }}>
                <span style={{ width:18, textAlign:'center', fontFamily:'var(--mf-mono)', fontSize:'var(--mf-t-nano)', fontWeight:700, color:'var(--mf-text-3)' }}>{i + 4}</span>
                <div style={{ width:28, height:28, borderRadius:'var(--mf-r-full)', overflow:'hidden', flexShrink:0, border:'1.5px solid var(--mf-border-strong)', background:'var(--mf-surface-2)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                  {url ? <img src={url} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} onError={e=>{e.target.style.display='none';}} /> : <span style={{ fontSize:11, fontWeight:700, color:'var(--mf-mod-metricas)' }}>{ini(nomeDe(u))}</span>}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:'var(--mf-text)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{nomeDe(u)}</div>
                  <div style={{ marginTop:4, height:3, background:'var(--mf-border-subtle)', borderRadius:'var(--mf-r-full)', overflow:'hidden' }}>
                    <div style={{ height:'100%', width:`${Math.max(3,pct)}%`, borderRadius:'var(--mf-r-full)', background:'linear-gradient(90deg, var(--mf-mod-metricas), var(--mf-primary-500))' }} />
                  </div>
                </div>
                <div style={{ textAlign:'right', flexShrink:0, fontFamily:'var(--mf-mono)', fontSize:13, fontWeight:800, color:'var(--mf-text)', fontVariantNumeric:'tabular-nums' }}>{fmtK(v)}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════
   ── PAINEL DE POSTAGENS EM TEMPO REAL
   ══════════════════════════════════════════════════════ */
const LIVE_TABS = [
  { key:'processing', label:'Processando', color:'var(--mf-mod-contas)',  emptyText:'Nenhuma publicação em andamento.' },
  { key:'queue',      label:'Fila',        color:'var(--mf-mod-publicar)',  emptyText:'Fila vazia.' },
  { key:'errors',     label:'Erros (1h)',  color:'var(--mf-danger-500)',  emptyText:'Nenhum erro na última hora.' },
  { key:'completed',  label:'Concluídos (1h)', color:'var(--mf-success-500)', emptyText:'Nenhuma publicação concluída na última hora.' },
];

const LIVE_STATUS_COLOR = {
  processando:'var(--mf-mod-contas)', pendente:'var(--mf-mod-publicar)', agendado:'var(--mf-warning-500)',
  concluido:'var(--mf-success-500)',   parcial:'var(--mf-warning-500)',  erro:'var(--mf-danger-500)',
};
const LIVE_STATUS_LABEL = {
  processando:'PROCESSANDO', pendente:'NA FILA', agendado:'AGENDADO',
  concluido:'CONCLUÍDO',     parcial:'PARCIAL',  erro:'ERRO',
};

function LivePostRow({ post }) {
  const acc     = (post.accounts||[])[0];
  const caption = (post.caption||'').slice(0, 55) + ((post.caption||'').length > 55 ? '…' : '');
  const sc      = LIVE_STATUS_COLOR[post.status] || '#888';
  const sl      = LIVE_STATUS_LABEL[post.status] || post.status?.toUpperCase();
  const fmtAgo  = t => {
    if (!t) return '';
    const s = Math.round((Date.now() - new Date(t)) / 1000);
    if (s < 60)  return `${s}s atrás`;
    if (s < 3600) return `${Math.round(s/60)}m atrás`;
    return `${Math.round(s/3600)}h atrás`;
  };

  return (
    <motion.div initial={{ opacity:0, x:-4 }} animate={{ opacity:1, x:0 }}
      style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', borderBottom:'1px solid var(--mf-border-subtle)', transition:'background .15s' }}
      onMouseEnter={e => e.currentTarget.style.background='var(--mf-border-subtle)'}
      onMouseLeave={e => e.currentTarget.style.background='transparent'}
    >
      {acc && <AvatarChip username={acc.username} avatar={acc.avatar} size={28} />}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize: 'var(--mf-t-micro)', fontWeight:700, color:'var(--mf-text)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
          {acc ? `@${acc.username}` : '—'}
          {(post.accounts||[]).length > 1 && (
            <span style={{ marginLeft:5, fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>+{post.accounts.length-1}</span>
          )}
        </div>
        {caption && <div style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:1 }}>{caption}</div>}
        {post.error && <div style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-danger-500)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', marginTop:1 }}>{post.error.slice(0,80)}</div>}
      </div>
      <div style={{ textAlign:'right', flexShrink:0, display:'flex', flexDirection:'column', alignItems:'flex-end', gap:3 }}>
        <span style={{ fontFamily:'var(--mf-mono)', fontSize: 'var(--mf-t-nano)', fontWeight:800, color:sc, background:`${sc}14`, border:`1px solid ${sc}30`, padding:'2px 4px', borderRadius: 'var(--mf-r-xs)', letterSpacing:'.05em' }}>{sl}</span>
        <span style={{ fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>{fmtAgo(post.updatedAt)}</span>
      </div>
    </motion.div>
  );
}

function LivePostsPanel() {
  const [tab,  setTab]  = useState('processing');
  const [data, setData] = useState({ processing:[], queue:[], errors:[], completed:[] });

  const load = useCallback(async () => {
    try { const r = await api.get('/dashboard/live-posts'); setData(r.data || {}); } catch { /* segue sem este dado */ }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(load, 5_000); return () => clearInterval(id); }, [load]);
  useServerEvents(['posts'], load);

  const active   = LIVE_TABS.find(t => t.key === tab);
  const rows     = data[tab] || [];
  const counts   = { processing: data.processing?.length||0, queue: data.queue?.length||0, errors: data.errors?.length||0, completed: data.completed?.length||0 };

  return (
    <div style={{ ...card, display:'flex', flexDirection:'column', minHeight:340 }} className="lift">
      <div style={{ position:'absolute', top:0, left:20, right:20, height:1, background:'linear-gradient(90deg,transparent,color-mix(in oklch, var(--mf-mod-contas) 32%, transparent),transparent)' }} />

      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 16px', borderBottom:'1px solid var(--mf-border-subtle)', flexWrap:'wrap', gap:8, flexShrink:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <div style={{ width:28, height:28, borderRadius: 'var(--mf-r-sm)', background:'color-mix(in oklch, var(--mf-mod-contas) 10%, transparent)', border:'1px solid color-mix(in oklch, var(--mf-mod-contas) 20%, transparent)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <ListVideo size={13} style={{ color:'var(--mf-mod, var(--mf-accent-500))' }} />
          </div>
          <span style={{ fontFamily:'var(--mf-mono)', fontSize: 'var(--mf-t-nano)', fontWeight:700, letterSpacing:'.12em', color:'var(--mf-text-2)', textTransform:'uppercase' }}>Postagens em tempo real</span>
        </div>
        {/* Dot pulse when processing */}
        {counts.processing > 0 && (
          <span style={{ display:'inline-flex', alignItems:'center', gap:5, fontSize: 'var(--mf-t-micro)', color:'var(--mf-mod, var(--mf-accent-500))', fontWeight:700 }}>
            <span style={{ width:7, height:7, borderRadius: 'var(--mf-r-full)', background:'var(--mf-mod, var(--mf-accent-500))', boxShadow:'0 0 8px var(--mf-mod, var(--mf-accent-500))', animation:'blink 1.4s infinite', display:'inline-block' }} />
            {counts.processing} publicando agora
          </span>
        )}
      </div>

      {/* Tabs */}
      <div style={{ display:'flex', gap:4, padding:'8px 12px 4px', flexShrink:0, overflowX:'auto' }}>
        {LIVE_TABS.map(t => {
          const isActive = tab === t.key;
          const cnt = counts[t.key];
          return (
            <button key={t.key} onClick={() => setTab(t.key)} style={{
              padding:'4px 12px', borderRadius: 'var(--mf-r-sm)', fontSize: 'var(--mf-t-nano)', fontWeight:700, cursor:'pointer', whiteSpace:'nowrap', flexShrink:0,
              background: isActive ? `${t.color}18` : 'var(--mf-border-subtle)',
              color:      isActive ? t.color : 'var(--mf-text-3)',
              border:     `1px solid ${isActive ? `${t.color}35` : 'var(--mf-border)'}`,
              transition:'all .15s',
            }}>
              {t.label}
              {cnt > 0 && (
                <span style={{ marginLeft:5, background:isActive?`${t.color}28`:'var(--mf-border)', color:isActive?t.color:'var(--mf-text-3)', borderRadius: 'var(--mf-r-md)', padding:'2px 4px', fontSize: 'var(--mf-t-nano)', fontWeight:800 }}>{cnt}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Rows */}
      <div style={{ flex:1, overflowY:'auto' }}>
        {rows.length === 0 ? (
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:120, color:'var(--mf-text-3)', fontSize: 'var(--mf-t-xs)', gap:8 }}>
            <Eye size={18} opacity={.2} />{active?.emptyText}
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {rows.map(p => <LivePostRow key={p.id} post={p} />)}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════
   ── DASHBOARD
   ══════════════════════════════════════════════════════ */
export default function Dashboard() {
  const navigate = useNavigate();
  const [data,          setData]          = useState(null);
  const [accountStats,  setAccountStats]  = useState([]);
  const [topInsights,   setTopInsights]   = useState([]);
  const [syncingIns,    setSyncingIns]    = useState(false);
  const [refreshing,    setRefreshing]    = useState(false);
  const [period,        setPeriod]        = useState(7);
  const [accountsPeriod,setAccountsPeriod]= useState('hoje');
  const [problemsPeriod,setProblemsPeriod]= useState('hoje');

  const [primeiraCarga, setPrimeiraCarga] = useState(true);
  const loadRef  = useRef(null);
  // chartContainerRef removed — ResponsiveContainer handles sizing

  const load        = useCallback(async () => { try { const r = await api.get('/dashboard');                                                setData(r.data); }       catch { setData(d => d ?? {}); }
    /* Só a primeira carga mostra esqueleto: o painel recarrega sozinho, e
       trocar as métricas por blocos cinzas a cada ciclo faria a tela
       piscar sem ninguém ter pedido. */
    finally { setPrimeiraCarga(false); } }, []);
  const loadStats   = useCallback(async () => { try { const r = await api.get('/dashboard/account-stats');                                 setAccountStats(r.data||[]); } catch { /* segue sem este dado */ } }, []);
  const loadInsights= useCallback(async () => { try { const r = await api.get('/insights', { params:{ period:'30d', limit:6 } });          setTopInsights(r.data?.insights||[]); } catch { /* segue sem este dado */ } }, []);

  loadRef.current = load;

  useEffect(() => { load(); loadStats(); loadInsights(); }, [load, loadStats, loadInsights]);
  useEffect(() => {
    const id = setInterval(() => { loadRef.current?.(); loadStats(); loadInsights(); }, 15_000);
    return () => clearInterval(id);
  }, [loadStats, loadInsights]);

  useServerEvents(['posts','accounts','stories','insights'], () => {
    loadRef.current?.(); loadStats(); loadInsights();
  });

  const handleRefresh = () => {
    setRefreshing(true);
    Promise.all([load(), loadStats(), loadInsights()]).finally(() => {
      setTimeout(() => setRefreshing(false), 600);
      avisar('success', 'Dados sincronizados');
    });
  };

  const d = data || {};
  /* A soma das três filas, nomeada: ela aparecia inteira dentro do JSX do
     cartão, e o mesmo número era recalculado para decidir o rodapé. */
  const filaTotal = (d.pendingPosts || 0) + (d.processingPosts || 0) + (d.scheduledPosts || 0);

  const sparkDaily   = useMemo(() => (d.dailyPosts||[]).slice(-period).map(x => x.posts||0), [d.dailyPosts, period]);
  const sparkErrors  = useMemo(() => (d.dailyErrors7d||[]).map(x => x.errors||0), [d.dailyErrors7d]);
  const forecastData = useMemo(() => {
    const past = (d.dailyPosts||[]).slice(-period).map(x => ({
      // Formatado aqui (e não o rótulo pronto do servidor): sai no idioma do painel.
      day:  x.date ? new Date(x.date + 'T12:00:00').toLocaleDateString('pt-BR', { day:'2-digit', month:'short' }) : (x.label || ''),
      iso:  (x.date || '').slice(0, 10),
      value: x.posts || 0,
      forecast: false,
    }));
    // Dia LOCAL: toISOString é UTC, e depois das 21h o agendado de hoje caía em amanhã.
    const diaLocal = dt => new Date(dt).toLocaleDateString('en-CA');
    const todayISO = past.length > 0 ? past[past.length - 1].iso : diaLocal(new Date());
    const futureMap = {};
    (d.upcomingPosts||[]).forEach(post => {
      let iso;
      try { iso = post.scheduledAt ? diaLocal(post.scheduledAt) : todayISO; }
      catch { iso = todayISO; }
      const count = post.accounts?.length || 1;
      futureMap[iso] = (futureMap[iso]||0) + count;
    });
    Object.entries(futureMap).forEach(([iso, value]) => {
      const existing = past.find(p => p.iso === iso);
      if (existing) { existing.value += value; existing.forecast = true; }
      else {
        const dt = new Date(iso + 'T12:00:00Z');
        past.push({ day: dt.toLocaleDateString('pt-BR', { day:'2-digit', month:'short' }), iso, value, forecast: true });
      }
    });
    // Separa em duas séries para colorir publicado (azul) e previsto (laranja)
    return past.map((p, i, arr) => {
      const isJunction = !p.forecast && (i === arr.length - 1 || arr[i + 1]?.forecast);
      return {
        ...p,
        published:  !p.forecast ? p.value : null,
        forecasted: p.forecast  ? p.value : (isJunction ? p.value : null),
      };
    });
  }, [d.dailyPosts, d.upcomingPosts, period]);

  const queueItems = [
    { label:'Postados hoje',   value:d.postsToday     ||0, color:'var(--mf-mod, var(--mf-accent-500))'   },
    { label:'Erros hoje',      value:d.errorsToday    ||0, color:'var(--mf-danger-500)'    },
    { label:'Na fila',         value:d.pendingPosts   ||0, color:'var(--mf-warning-500)'  },
    { label:'Processando',     value:d.processingPosts||0, color:'var(--mf-success-500)'  },
    { label:'Agendados',       value:d.scheduledPosts ||0, color:'var(--mf-mod-publicar)'       },
    { label:'Taxa de sucesso', value:`${d.successRate ||0}%`, color:'var(--mf-mod, var(--mf-accent-500))'},
  ];

  const sysLoaded    = data !== null;
  const sysOk        = sysLoaded && d.system?.backend && d.system?.banco;
  const sysDotColor  = !sysLoaded ? 'var(--mf-text-3)' : sysOk ? 'var(--mf-success-500)' : 'var(--mf-danger-500)';

  const accountsAddedValue = accountsPeriod==='hoje'?(d.accountsAddedToday||0):accountsPeriod==='7d'?(d.accountsAdded7d||0):(d.accountsAdded30d||0);
  const problemsValue      = problemsPeriod==='hoje'?(d.problemsToday||0):problemsPeriod==='7d'?(d.problems7d||0):(d.problems30d||0);

  return (
    <div style={{ display:'contents' }}>
      <div className="ambient-glow glow-one" aria-hidden="true" />
      <div className="ambient-glow glow-two" aria-hidden="true" />

      {/* Era <main>, mas a casca já fornece o <main> da página. Dois deles
          aninhados são HTML inválido e criam duas regiões de conteúdo
          principal, o que faz o leitor de tela anunciar a mesma área duas
          vezes. A classe fica: é dela que vem todo o layout desta tela. */}
      <div className="dashboard">

        {/* ── Header ── */}
        <BlurFade delay={0}>
          <header className="dash-header">
            <div className="header-left">
              <div>
                <div className="eyebrow">DASHBOARD</div>
                <div className="title-line">
                  {/* O nome de quem está logado — estava escrito fixo, e todo usuário
                      via o nome do dono da plataforma. */}
                  <h1>Visão geral, <span className="text-gradient-brand" data-sem-traducao>{(getUsuario()?.nome || '').split(' ').slice(0, 2).join(' ') || 'bem-vindo'}</span></h1>
                  <span className="live-status">
                    <span style={{ background:sysDotColor, boxShadow:`0 0 10px ${sysDotColor}` }} />
                    {!sysLoaded ? 'Carregando...' : sysOk ? 'Todos os sistemas operacionais' : 'Verificar sistemas'}
                  </span>
                </div>
                <p>Contas, filas e atividade em tempo real.</p>
              </div>
            </div>
            <div className="toolbar">
              <button className="toolbar-button" onClick={() => setPeriod(p => p===7?14:p===14?30:7)}>
                <span>{period}d</span><ChevronDown size={14} />
              </button>
              <motion.button whileHover={{ scale:1.02 }} whileTap={{ scale:.97 }}
                className={`refresh-button ${refreshing?'is-refreshing':''}`} onClick={handleRefresh}>
                <RefreshCw size={16} style={{ animation:refreshing?'dash-spin .7s linear infinite':'' }} />Atualizar
              </motion.button>
              {/* A acao primaria. A referencia diz "+ Novo projeto"; este
                  produto nao tem projetos, e um botao que abre nada seria
                  pior que nenhum botao. Leva ao que ele de fato faz. */}
              <motion.button whileHover={{ scale:1.02 }} whileTap={{ scale:.97 }}
                className="btn-novo" onClick={() => navigate('/posts')}>
                <Plus size={16} />Nova publicação
              </motion.button>
            </div>
          </header>
        </BlurFade>

        {/* ── KPI Cards ── */}
        {primeiraCarga && !data ? (
          <EsqueletoMetricas quantas={4} />
        ) : (
        <motion.section variants={stagger} initial="hidden" animate="show" className="metric-grid">
          {/* O rodapé de cada cartão só existe se ACRESCENTA: ou dá o
              denominador, ou diz o que o número significa. Repetir o valor em
              miniatura logo abaixo dele — "9" e "9 total" — é ruído, e era o
              que os quatro faziam. */}
          <MetricCard title="CONTAS ATIVAS"  value={fmt(d.activeAccounts)}
            meta={(d.totalAccounts || 0) > (d.activeAccounts || 0) ? `de ${fmt(d.totalAccounts)} conectadas` : 'todas conectadas'}
            orbType="cyan" spark={[]} delay={0} Icone={Users2}
            barra={<BarraDeContas ativas={d.activeAccounts || 0} total={d.totalAccounts || 0} />} />
          <MetricCard title="POSTAGENS HOJE" value={fmt(d.postsToday)}
            meta={d.dailyPostLimit > 0 ? `meta ${fmt(d.dailyPostLimit)}` : ''}
            orbType="warm" spark={sparkDaily} delay={.06} Icone={Send} />
          <MetricCard title="ERROS HOJE"     value={fmt(d.errorsToday)}
            meta={d.errorsToday > 0 ? 'ver no histórico' : `sucesso ${d.successRate ?? 100}% (geral)`}
            orbType="erro" spark={sparkErrors} delay={.12} Icone={AlertTriangle}
            ring={<ProgressRing value={(d.successRate ?? 100) / 100} size={46} stroke={5} color="var(--mf-success-500)" label="Taxa de sucesso das publicações">
              <span style={{ fontSize: '10px', fontWeight: 800, fontFamily: 'var(--mf-mono)', color: 'var(--mf-success-500)' }}>{d.successRate ?? 100}%</span>
            </ProgressRing>} />
          <MetricCard title="FILA"           value={fmt(filaTotal)}
            meta={filaTotal === 0 ? 'nada esperando' : (d.processingPosts > 0 ? `${fmt(d.processingPosts)} saindo agora` : 'aguardando o intervalo')}
            orbType="fila" spark={[]} delay={.18} Icone={Layers3} />
            {/* As duas métricas de conta vinham numa fileira própria logo
                abaixo. Medindo: 154px de altura e três textos cada, o mesmo
                conteúdo de um cartão KPI — só que em 471px de largura contra
                220px. Metade da largura da tela para um número.

                Juntas aqui, os seis números ficam comparáveis lado a lado, que
                é o ganho de verdade: antes, comparar "contas ativas" com
                "contas com problema" exigia olhar duas seções separadas por
                três painéis. A altura total é praticamente a mesma. */}
          {/* Sem legenda de período: o seletor à direita já diz "Hoje".
              Sem selo repetindo o valor — "+2" ao lado de um "2" em corpo
              grande não é tendência, é eco. E "-0" é um número que não
              existe: o selo agora só aparece quando há o que mostrar. */}
          <WideMetric title="CONTAS ADICIONADAS" value={fmt(accountsAddedValue)}
          subtitle={(d.totalAccounts || 0) > 0 ? `de ${fmt(d.totalAccounts)} no total` : ''}
          activePeriod={accountsPeriod} onPeriodChange={setAccountsPeriod} spark={sparkDaily} />
          <WideMetric title="CONTAS COM PROBLEMA" value={fmt(problemsValue)}
          subtitle={problemsValue > 0 ? 'precisam de atenção' : 'nenhuma precisa de atenção'}
          activePeriod={problemsPeriod} onPeriodChange={setProblemsPeriod} tone="muted" spark={sparkDaily} />
        </motion.section>)}

        {/* ── VENDAS DO BOT (webhook) — some sozinho sem eventos ── */}
        <BlurFade delay={0.02} inView>
          <ResumoDoWebhook />
        </BlurFade>

        {/* ── MÉTRICAS GLOBAIS · CONTAS CONECTADAS ── */}
        <BlurFade delay={0.04} inView>
          <ConnectedAccountsMetrics />
        </BlurFade>

        {/* ── AUDIÊNCIA POR ESTADO ── */}
        <BlurFade delay={0.06} inView>
          <MapaDeAudiencia />
        </BlurFade>

        {/* ── POSTAGENS EM TEMPO REAL ── */}
        <BlurFade delay={0.08} inView>
          <LivePostsPanel />
        </BlurFade>

        {/* ── FILA · TOP CONTAS ── */}
        <BlurFade delay={0.1} inView>
          <div className="dash-main-panels dash-main-panels--2">
            <QueuePanel d={d} accountStats={accountStats} />
            <TopViewsRanking d={d} />
          </div>
        </BlurFade>

        {/* ── TOP USUÁRIOS · VISUALIZAÇÕES (só o administrador) ── */}
        {getUsuario()?.papel === 'admin' && (
          <BlurFade delay={0.11} inView>
            <TopUsuariosPanel />
          </BlurFade>
        )}

        {/* ── Quick actions ── */}
        <section className="quick-grid">
          {quickActions.map(({ title, subtitle, icon: Icon, to }, i) => (
            <motion.div key={title} variants={fadeUp} initial="hidden" animate="show" transition={{ delay:.1+i*.05, duration:.35, ease }}
              whileHover={{ y:-2, borderColor:'color-mix(in oklch, var(--mf-mod-contas) 22%, transparent)', boxShadow:'0 10px 32px rgba(0,0,0,.45)' }}
            >
              <Link to={to} style={{ textDecoration:'none', display:'flex', alignItems:'center', gap:12, padding:'12px 12px', borderRadius: 'var(--mf-r-lg)', background:'color-mix(in oklch, var(--mf-surface-1) 88%, transparent)', border:'1px solid var(--mf-border)', backdropFilter:'blur(14px)', cursor:'pointer', width:'100%', transition:'all .22s cubic-bezier(.4,0,.2,1)' }} className="sheen">
                <span className="quick-icon"><Icon size={22} /></span>
                <span className="quick-copy"><strong>{title}</strong><small>{subtitle}</small></span>
                <ChevronRight className="quick-chevron" size={18} />
              </Link>
            </motion.div>
          ))}
        </section>

        {/* ── Forecast + Queue summary ── */}
        <BlurFade delay={0} inView>
          <section className="operations-grid">
            <div className="panel forecast-panel" style={{ ...card, borderRadius: 'var(--mf-r-xl)' }}>
              <PanelHeader title="Previsão de postagens" icon={FolderOpen} right={
                <div style={{ display:'flex', gap:4 }}>
                  {[7,14,30].map(p => <SelectBtn key={p} active={period===p} onClick={() => setPeriod(p)}>{p}d</SelectBtn>)}
                </div>
              } />
              <div style={{ minHeight:190 }}>
                {forecastData.some(x => x.value>0) ? (
                  <>
                    <div style={{ padding:'8px 4px 4px', minHeight:160 }}>
                      <Suspense fallback={<div style={{ height: 160 }} />}>
                        <GraficoDePrevisao dados={forecastData} tooltipStyle={tooltipStyle} />
                      </Suspense>
                    </div>
                    {forecastData.some(x => x.forecast) && (
                      <div style={{ display:'flex', gap:12, justifyContent:'flex-end', padding:'0 8px 8px', fontSize: 'var(--mf-t-nano)', color:'var(--mf-text-3)' }}>
                        <span style={{ display:'flex', alignItems:'center', gap:4 }}>
                          <span style={{ width:8, height:8, borderRadius: 'var(--mf-r-xs)', background:'var(--mf-mod, var(--mf-accent-500))', display:'inline-block' }} />Publicado
                        </span>
                        <span style={{ display:'flex', alignItems:'center', gap:4 }}>
                          <span style={{ width:8, height:8, borderRadius: 'var(--mf-r-xs)', background:'var(--mf-warning-500)', display:'inline-block' }} />Previsto
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:190, gap:10, padding:'16px 16px', textAlign:'center' }}>
                    <div style={{ color:'var(--mf-mod, var(--mf-accent-500))', opacity:.55 }}>
                      <FolderOpen size={44} strokeWidth={1.2} />
                    </div>
                    <div style={{ fontSize: 'var(--mf-t-sm)', fontWeight:600, color:'var(--mf-text-2)' }}>Nenhuma postagem no período.</div>
                    <div style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)', lineHeight:1.5, maxWidth:240 }}>
                      Ative um loop ou crie uma postagem para visualizar a previsão aqui.
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="panel queue-panel" style={{ ...card, borderRadius: 'var(--mf-r-xl)' }}>
              <PanelHeader title="Resumo da fila" icon={Layers3} right={<SelectBtn active={false} onClick={() => {}}>Todos<ChevronDown size={12} style={{ marginLeft:2 }}/></SelectBtn>} />
              <div className="queue-body">
                <ListaDeMetricas>
                  {queueItems.map(item => (
                    <MetricaLinha key={item.label} rotulo={item.label} valor={item.value} cor={item.color} />
                  ))}
                </ListaDeMetricas>
              </div>
            </div>
          </section>
        </BlurFade>

        {/* ── Top Posts widget ── */}
        <BlurFade delay={0} inView>
          <div style={{ ...card }} className="lift">
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 16px 12px', borderBottom:'1px solid var(--mf-border-subtle)', flexWrap:'wrap', gap:8 }}>
              <div>
                <div style={{ fontFamily:'var(--mf-mono)', display:'flex', alignItems:'center', gap:7, fontSize: 'var(--mf-t-nano)', fontWeight:700, letterSpacing:'.12em', color:'var(--mf-mod, var(--mf-accent-500))', textTransform:'uppercase' }}>
                  <Flame size={13} /> Posts com mais visualizações
                </div>
                <div style={{ fontSize: 'var(--mf-t-micro)', color:'var(--mf-text-3)', marginTop:3 }}>Top {topInsights.length||6} dos últimos 30 dias · dados da API do Instagram.</div>
              </div>
              <div style={{ display:'flex', gap:8 }}>
                <motion.button whileHover={{ scale:1.02 }} whileTap={{ scale:.97 }}
                  disabled={syncingIns}
                  onClick={async () => { setSyncingIns(true); try { await api.post('/insights/sync'); await new Promise(r => setTimeout(r,1200)); await loadInsights(); } catch { /* segue sem este dado */ } finally { setSyncingIns(false); } }}
                  style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 12px', borderRadius: 'var(--mf-r-sm)', border:'1px solid color-mix(in oklch, var(--mf-mod-contas) 25%, transparent)', background:'color-mix(in oklch, var(--mf-mod-contas) 8%, transparent)', color:'var(--mf-mod, var(--mf-accent-500))', fontSize: 'var(--mf-t-micro)', fontWeight:700, cursor:syncingIns?'not-allowed':'pointer', opacity:syncingIns?.6:1 }}>
                  <RefreshCw size={12} style={{ animation:syncingIns?'dash-spin .8s linear infinite':'none' }} />SYNC
                </motion.button>
                <Link to="/top-posts" style={{ display:'flex', alignItems:'center', gap:5, padding:'4px 12px', borderRadius: 'var(--mf-r-sm)', border:'1px solid var(--mf-border)', background:'var(--mf-border-subtle)', color:'var(--mf-text-2)', fontSize: 'var(--mf-t-micro)', fontWeight:700, textDecoration:'none' }}>
                  VER TUDO <ChevronRight size={12} />
                </Link>
              </div>
            </div>
            <div style={{ padding:'12px 16px' }}>
              {topInsights.length === 0 ? (
                <div style={{ padding:'16px 0', textAlign:'center', fontSize: 'var(--mf-t-xs)', color:'var(--mf-text-3)' }}>Nenhum insight sincronizado. Clique em SYNC para importar.</div>
              ) : (
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(130px,100%),1fr))', gap:10 }}>
                  {topInsights.slice(0,6).map((ins,i) => (
                    <Link key={ins.id} to="/top-posts" style={{ textDecoration:'none' }}>
                      <InsightThumb ins={ins} rank={i} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </BlurFade>


        {/* ── Footer ── */}
        {/* ── A fila, por inteiro ─────────────────────────────────────────
            O cartão de "Fila de postagens" mais acima é o resumo — quantas, o
            progresso do dia, o próximo disparo. Isto é a fila em si: linha por
            linha, com o motivo de cada falha, filtro por status/formato/envio e
            paginação.

            Depois do resumo e antes do rodapé de propósito: quem abre o painel
            quer primeiro o número, e só desce à tabela quando o número
            surpreende. */}
        <div style={{ margin: '0 0 var(--mf-5)' }}>
          <FilaDePostagens />
        </div>

        <footer className="system-footer">
          <span><ShieldCheck size={13} />{!sysLoaded?'Carregando...':sysOk?'Sistema operacional':'Verificar sistemas'}</span>
          <span><i style={{ background:sysDotColor, boxShadow:`0 0 8px ${sysDotColor}` }} />{!sysLoaded?'–':sysOk?'Online':'Offline'}</span>
          <span>Banco <b style={{ color:d.system?.banco?'var(--mf-success-500)':'var(--mf-danger-500)' }}>{d.system?.banco?'OK':'Erro'}</b></span>
          <span>Worker <b style={{ color:d.system?.worker?'var(--mf-success-500)':'var(--mf-danger-500)' }}>{d.system?.worker?'Ativo':'Parado'}</b></span>
          <span>Contas <b>{fmt(d.totalAccounts)}</b></span>
          <span>Posts <b>{fmt(d.totalPosts)}</b></span>
        </footer>
      </div>
    </div>
  );
}
