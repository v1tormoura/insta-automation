import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import MarcaGhostReels from '../components/MarcaGhostReels';
import { useEffect, useMemo, useRef, useState } from 'react';
import '../design/tokens.css';
import '../design/sistema.css';
import '../design/avancado.css';
import '../design/ponte.css';
import '../design/cores-legado.css';
import { removeToken, getUsuario, setUsuario, isAdmin } from '../services/auth';
import { aoMudarConta } from '../services/contaDoUsuario';
import api from '../services/api';
import { useServerEvents } from '../services/useServerEvents';
import { pushNotification } from '../services/useNotifications';
import { SmartActivityProvider, SinoDeNotificacoes, PilhaDeAvisos } from '../components/SmartActivity';
import IndicadorDeTarefas from '../components/IndicadorDeTarefas';
import FundoCiber from '../components/FundoCiber';
import { PaginaAtual, nomeDoGrupo } from '../components/paginaAtual';
import AvisoDeVersao from '../components/AvisoDeVersao';
import { lidas as lerPreferencias, salvar as salvarPreferencias, sincronizar as sincronizarPreferencias } from '../services/preferencias';

/**
 * Alterna o tema, no topo.
 *
 * O tema claro existia no CSS desde sempre e nao tinha como ser ligado. Agora
 * ele tem uma tela (Minha Conta) e este botao — e os dois escrevem no MESMO
 * lugar, `services/preferencias`, que aplica no `<html>` e grava no navegador.
 * Um segundo caminho com estado proprio faria os dois discordarem no primeiro
 * clique.
 *
 * Grava no servidor sem esperar: a troca ja aconteceu na tela, e travar o
 * botao por uma ida a rede para confirmar o que se esta vendo seria pedir
 * confirmacao do obvio. Se a gravacao falhar, a preferencia vale neste
 * aparelho — que e o que o recado em Minha Conta explica.
 */
function BotaoDeTema() {
  const [tema, setTema] = useState(() => lerPreferencias().tema);

  const alternar = () => {
    const novo = tema === 'claro' ? 'escuro' : 'claro';
    setTema(novo);
    salvarPreferencias({ tema: novo });
    api.put('/conta/preferencias', { preferencias: { tema: novo } }).catch(() => {});
  };

  const claro = tema === 'claro';
  return (
    <button className="mf-pilula" onClick={alternar}
      title={claro ? 'Mudar para o tema escuro' : 'Mudar para o tema claro'}
      aria-label={claro ? 'Mudar para o tema escuro' : 'Mudar para o tema claro'}>
      {claro ? ICONS.sol : ICONS.lua}
    </button>
  );
}

/**
 * O relogio do topo.
 *
 * A referencia tem um seletor de PERIODO aqui. Nao coloquei: o periodo filtra
 * os dados do painel, e um controle na casca — visivel em todas as trinta
 * telas — que so mudasse uma delas prometeria mais do que faz. O periodo
 * continua no painel, ao lado do que ele filtra.
 *
 * O relogio fica porque e verdade em qualquer tela.
 */
function RelogioDoTopo() {
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    /* Alinhado ao proximo minuto cheio, e nao a cada 1000 ms: um relogio sem
       segundos que atualiza a cada segundo faz 59 renders inuteis por minuto. */
    let id;
    const agendar = () => {
      const restam = 60000 - (Date.now() % 60000);
      id = setTimeout(() => { setAgora(new Date()); agendar(); }, restam + 50);
    };
    agendar();
    return () => clearTimeout(id);
  }, []);

  return (
    <span className="mf-pilula mf-pilula--larga" title="Data e hora deste aparelho">
      {ICONS.calendario}
      <span className="mf-mono" style={{ fontSize: 'var(--mf-t-micro)' }}>
        {agora.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
        {' · '}
        {agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </span>
    </span>
  );
}

/**
 * O circulo do usuario na barra do topo.
 *
 * Era um `<div>` com "VM" e "Vitor Marcelo Moura" escritos no codigo. Agora le
 * `/conta` e leva para a pagina — o lugar onde o nome e a foto sao trocados e
 * o lugar onde eles aparecem tem de ser o mesmo dado.
 *
 * Falha em silencio: se a rota nao responder, sobra o circulo com iniciais. Um
 * erro na barra do topo apareceria em toda tela do painel, por causa de um
 * enfeite.
 */
function AvatarDoUsuario() {
  const navigate = useNavigate();
  const [conta, setConta] = useState(null);

  useEffect(() => {
    let ignorar = false;
    const ler = () => api.get('/conta')
      .then(({ data }) => {
        if (ignorar) return;
        setConta(data);
        // Tema, idioma e fundo escolhidos na conta valem em qualquer aparelho.
        sincronizarPreferencias(data.preferencias);
        // Mantém o papel guardado em dia (menu do admin) com o que o servidor diz.
        setUsuario({ ...(getUsuario() || {}), id: data.id, nome: data.nome, email: data.email, papel: data.papel, avatar: data.avatar });
      })
      .catch(() => {});
    ler();
    const parar = aoMudarConta(ler);
    return () => { ignorar = true; parar(); };
  }, []);

  const nome = conta?.nome || '';
  const iniciais = nome.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'EU';
  const API = import.meta.env.VITE_API_URL || 'http://localhost:3000';
  // Foto que não carrega (arquivo sumido, endereço antigo): as iniciais, não um círculo vazio.
  const [fotoFalhou, setFotoFalhou] = useState('');

  return (
    <button className="mf-usuario" onClick={() => navigate('/minha-conta')}
      title={nome ? `${nome} — minha conta` : 'Minha conta'}>
      <span className="mf-usuario__foto">
        {conta?.avatar && fotoFalhou !== conta.avatar
          ? <img src={`${API}${conta.avatar}`} alt="" onError={() => setFotoFalhou(conta.avatar)}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : iniciais}
      </span>
      <span className="mf-usuario__txt">
        <span className="mf-usuario__n">{nome || 'Minha conta'}</span>
        <span className="mf-usuario__p">{conta?.papel === 'admin' ? 'Administrador' : 'Usuário'}</span>
      </span>
    </button>
  );
}

const ic = (children, w = 18) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    {children}
  </svg>
);

const ICONS = {
  variacoes: ic(<><path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></>),
  atividade: ic(<><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4l2 2"/></>),
  presell:   ic(<><rect x='3' y='4' width='18' height='16' rx='3'/><circle cx='12' cy='9' r='2.2'/><path d='M8.5 16c.6-2 2-3 3.5-3s2.9 1 3.5 3'/></>),
  webhook:   ic(<><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2"/><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06"/><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8"/></>),
  dashboard: ic(<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>),
  posts:     ic(<><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></>),
  accounts:  ic(<><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></>),
  media:     ic(<><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></>),
  scheduler: ic(<><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>),
  stories:   ic(<><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></>),
  health:    ic(<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>),
  legends:   ic(<path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>),
  loop:      ic(<><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 014-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/></>),
  jobs:      ic(<><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 3h-4a2 2 0 00-2 2v2h8V5a2 2 0 00-2-2z"/><path d="M12 12v4M10 14h4"/></>),
  topposts:  ic(<><path d="M8.5 14.5A2.5 2.5 0 0011 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 11-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 002.5 3z"/></>),
  logs:      ic(<><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></>),
  settings:  ic(<><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></>),
  menu:      ic(<><path d="M3 12h18M3 6h18M3 18h18"/></>),
  search:    ic(<><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></>, 15),
  chevron:   ic(<><path d="m15 18-6-6 6-6"/></>),
  logout:    ic(<><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></>),
  bell:        ic(<><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></>),
  ranking:     ic(<><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></>),
  performance: ic(<><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></>),
  apimeta:     ic(<><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/><circle cx="12" cy="16" r="1"/></>),
  lua:         ic(<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>, 15),
  sol:         ic(<><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>, 15),
  calendario:  ic(<><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>, 14),
  usuario:     ic(<><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1"/></>),
  perfis:      ic(<><circle cx="9" cy="7" r="3"/><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/><path d="M18 14v-3M21 14V8"/></>),
  fila:        ic(<><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></>),
  trofeu:      ic(<><path d="M6 9H4.5a2.5 2.5 0 010-5H6"/><path d="M18 9h1.5a2.5 2.5 0 000-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0012 0V2z"/></>),
  oauth:       ic(<><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></>),
};

/* ── O menu ────────────────────────────────────────────────────────────────
 *
 * Os grupos seguem a TAREFA, e cada grupo tem uma cor de módulo só.
 *
 * Antes eles se contradiziam com a cor: "Performance" é métrica e vivia em
 * CONTEÚDO; "Engajamento" é de contas e estava no mesmo lugar; "Limpador" era
 * pintado de sistema no meio de conteúdo. As métricas, que são uma pergunta
 * só ("como foi?"), estavam espalhadas por três grupos — VISÃO GERAL, CONTEÚDO
 * e MAIS. E "MAIS" não é um assunto: é onde se joga o que não se decidiu.
 *
 * Também sai o único jargão em inglês do menu ("Jobs"), e "Agendamentos"
 * deixa de se anunciar como "fila" para não competir com a tela ao lado.
 */
const NAV_GROUPS = [
  {
    title: 'VISÃO GERAL',
    items: [
      { to: '/', mod: 'metricas', label: 'Dashboard', sub: 'O dia de hoje', icon: ICONS.dashboard },
    ],
  },
  {
    /* Tudo que COLOCA conteúdo no ar, do envio avulso à regra automática. */
    title: 'PUBLICAR',
    items: [
      { to: '/posts', mod: 'publicar',         label: 'Postar',       sub: 'Criar e agendar',        icon: ICONS.posts     },
      { to: '/fila', mod: 'publicar',          label: 'Fila',         sub: 'O que está saindo',      icon: ICONS.fila      },
      { to: '/stories', mod: 'publicar',       label: 'Stories',      sub: 'Publicar em massa',      icon: ICONS.stories   },
      { to: '/scheduler', mod: 'jobs',         label: 'Agendamentos', sub: 'Calendário de posts',    icon: ICONS.scheduler },
    ],
  },
  {
    /* O material e as ferramentas que o preparam, antes de virar publicação. */
    title: 'CONTEÚDO',
    items: [
      { to: '/biblioteca', mod: 'publicar',      label: 'Biblioteca',     sub: 'Mídias e pastas',     icon: ICONS.media       },
      { to: '/preparo-de-midia', mod: 'publicar', label: 'Preparo de Mídia', sub: 'Converte e melhora', icon: ICONS.variacoes },
      { to: '/legends', mod: 'publicar',         label: 'Legendas',       sub: 'Textos salvos',       icon: ICONS.legends     },
    ],
  },
  {
    /* Uma pergunta só: como foi? Antes a resposta morava em três grupos. */
    title: 'MÉTRICAS',
    items: [
      { to: '/performance', mod: 'metricas',     label: 'Performance',       sub: 'Alcance e retenção',     icon: ICONS.performance },
      { to: '/metricas-perfis', mod: 'metricas', label: 'Perfis',            sub: 'Seguidores e curtidas',  icon: ICONS.perfis      },
      { to: '/top-posts', mod: 'metricas',       label: 'Top Posts',         sub: 'Republique os melhores', icon: ICONS.topposts    },
      { to: '/webhook', mod: 'metricas',         label: 'Webhook',           sub: 'Leads e vendas do bot',  icon: ICONS.webhook     },
      { to: '/presell', mod: 'metricas',         label: 'Presell',           sub: 'Página de link na bio',  icon: ICONS.presell     },
    ],
  },
  {
    /* Os perfis e o que os mantém vivos — conexão, saúde, IP, aquecimento.
       Contas não é "configuração": é a tela que mais se abre depois do Postar. */
    title: 'CONTAS',
    items: [
      { to: '/accounts', mod: 'contas',     label: 'Contas',      sub: 'Gerenciar contas',     icon: ICONS.accounts },
    ],
  },
  {
    title: 'SISTEMA',
    items: [
      { to: '/usuarios', mod: 'sistema',              label: 'Usuários',    sub: 'Cadastros e acessos',        icon: ICONS.perfis, admin: true },
      { to: '/admin/ranking', mod: 'sistema',         label: 'Ranking',     sub: 'Top usuários do sistema',    icon: ICONS.trofeu, admin: true },
      { to: '/api-meta', mod: 'sistema',              label: 'API Meta',    sub: 'Apps Meta / OAuth',          icon: ICONS.apimeta },
      { to: '/settings/notificacoes', mod: 'sistema', label: 'Notificações', sub: 'Quando e como avisar',      icon: ICONS.bell    },
      { to: '/minha-conta', mod: 'sistema',           label: 'Minha Conta', sub: 'Perfil, senha e aparência',  icon: ICONS.usuario },
      { to: '/logs', mod: 'sistema',                  label: 'Histórico',   sub: 'Logs de atividade',          icon: ICONS.logs    },
      { to: '/atividade', mod: 'sistema',             label: 'Atividade',   sub: 'Logins e ações de cada um',  icon: ICONS.atividade },
    ],
  },
];

/** Os itens que este usuário vê: os marcados `admin` só aparecem para o admin. */
const visiveis = itens => itens.filter(i => !i.admin || isAdmin());

/* ── build notification from SSE event ── */
function buildNotif(data, event) {
  const a = data?.action || '';
  if (event === 'posts') {
    if (a === 'post_completed' || data?.status === 'concluido')
      return { type: 'success', msg: `Post publicado${data.username ? ` @${data.username}` : ''}${data.caption ? ` — "${String(data.caption).slice(0,40)}"` : ''}` };
    if (a === 'post_failed' || data?.status === 'erro')
      return { type: 'error', msg: `Falha ao publicar${data.username ? ` @${data.username}` : ''}${data.error ? `: ${String(data.error).slice(0,60)}` : ''}` };
    if (a === 'post_started')
      return { type: 'info', msg: `Publicação iniciada${data.username ? ` @${data.username}` : ''}` };
    if (data?.status) return null;
  }
  if (event === 'accounts') {
    if (a === 'oauth_connected')   return { type: 'success', msg: `${data.username || 'Conta'} conectada via OAuth` };
    if (a === 'facebook_import' && (data.conectadas || 0) > 0) {
      const nomes = (data.nomes || []).map(n => '@' + n).join(', ');
      return { type: 'success', msg: `${data.conectadas} conta(s) nova(s) pelo Facebook/BM${nomes ? `: ${nomes}` : ''}` };
    }
    if (a === 'token_recovered')   return { type: 'success', msg: `Token renovado: @${data.username || ''}` };
    if (a === 'tokens_refreshed' && (data.refreshed || 0) > 0)
      return { type: 'success', msg: `${data.refreshed} token(s) renovado(s)` };
    if (a === 'health_update' && data.healthStatus && data.healthStatus !== 'ativa')
      return { type: data.healthStatus === 'banida' ? 'error' : 'warn', msg: `Atenção @${data.username || ''}: ${data.error || data.healthStatus}` };
    if (a === 'sync_done') return { type: 'info', msg: `Sincronização concluída${data.count ? ` — ${data.count} contas` : ''}` };
  }
  if (event === 'loop') {
    if (a === 'loop_started') return { type: 'info',    msg: 'Loop de postagens iniciado' };
    if (a === 'loop_stopped') return { type: 'info',    msg: 'Loop pausado' };
    if (a === 'loop_error')   return { type: 'error',   msg: `Erro no loop${data.error ? `: ${String(data.error).slice(0,60)}` : ''}` };
    if (a === 'post_sent')    return { type: 'success', msg: `Loop publicou${data.username ? ` @${data.username}` : ''}` };
  }
  if (event === 'insights' && a === 'sync_done')
    return { type: 'info', msg: `Insights sincronizados${data.count ? ` (${data.count} posts)` : ''}` };
  return null;
}

/* ── Paleta de comandos ────────────────────────────────────────────────────
   Navega para as rotas REAIS do NAV_GROUPS — não é uma lista paralela que
   precisaria ser mantida em sincronia com a barra lateral. */
function PaletaComandos({ aberta, aoFechar }) {
  const navigate = useNavigate();
  const [busca, setBusca] = useState('');
  const [ativo, setAtivo] = useState(0);
  const campoRef = useRef(null);

  const itens = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const todos = NAV_GROUPS.flatMap(g => visiveis(g.items).map(i => ({ ...i, grupo: g.title })));
    return termo
      ? todos.filter(i => `${i.label} ${i.sub || ''}`.toLowerCase().includes(termo))
      : todos;
  }, [busca]);

  useEffect(() => { if (aberta) { setBusca(''); setAtivo(0); campoRef.current?.focus(); } }, [aberta]);
  useEffect(() => { setAtivo(0); }, [busca]);

  if (!aberta) return null;

  const escolher = (item) => { navigate(item.to); aoFechar(); };

  const aoTeclar = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo(i => Math.min(itens.length - 1, i + 1)); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setAtivo(i => Math.max(0, i - 1)); }
    if (e.key === 'Enter' && itens[ativo]) escolher(itens[ativo]);
  };

  return (
    <div className="mf-cmd-backdrop" onClick={e => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className="mf-cmd" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <input ref={campoRef} className="mf-cmd__input" autoComplete="off"
          placeholder="Ir para uma página…"
          value={busca} onChange={e => setBusca(e.target.value)} onKeyDown={aoTeclar} />
        <div className="mf-cmd__list">
          {itens.length === 0 && (
            <div style={{ padding: 'var(--mf-6)', textAlign: 'center', color: 'var(--mf-text-3)', fontSize: 'var(--mf-t-sm)' }}>
              Nada encontrado para “{busca}”.
            </div>
          )}
          {itens.map((i, idx) => (
            <button key={i.to} className="mf-cmd__item" data-active={idx === ativo}
              style={{ '--mf-mod': `var(--mf-mod-${i.mod || 'sistema'})` }}
              onMouseEnter={() => setAtivo(idx)} onClick={() => escolher(i)}>
              <span className="mf-nav-item__ico">{i.icon}</span>
              <span className="mf-trunc" style={{ flex: 1 }}>{i.label}</span>
              <span style={{ fontSize: 'var(--mf-t-micro)', color: 'var(--mf-text-3)' }}>{i.grupo}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MainLayout({ children }) {
  const [gaveta, setGaveta]       = useState(false);
  /* Rail por padrão. A queixa era a sidebar ocupar espaço demais: 264px
     presos com 28 itens de duas alturas cada. Quem prefere expandida clica
     uma vez e a escolha fica gravada — o padrão serve a maioria sem tirar a
     opção de ninguém.

     A leitura tolera localStorage indisponível (janela anônima, storage
     bloqueado): ali o acesso LANÇA, e um `try` ausente derrubaria o layout
     inteiro em vez de só perder uma preferência. */
  /* ── O padrão volta a ser o RAIL ──────────────────────────────────────

     A barra nasce recolhida — só a coluna de ícones — e abre quando o cursor
     passa por cima: ela SOBREPÕE o conteúdo em vez de empurrá-lo, com 140ms de
     atraso para abrir e nenhum para fechar (ver a media query do rail em
     ponte.css para o porquê de cada um). Essa mecânica nunca saiu do CSS —
     só ficou sem uso enquanto o padrão foi "aberta".

     ── Por que voltou

     Pedido explícito, depois de ver a barra fixa em 220px o tempo todo: o
     rail com abertura ao passar o cursor é o comportamento pedido, não a
     barra presa aberta.

     ── Quarta chave, mesmo motivo das anteriores

     O valor gravado sobrevive à mudança de padrão. Reaproveitar a chave
     anterior (`mf-sidebar-rail`, que guardava "recolhida" como desvio de um
     padrão aberto) faria quem clicou "Fixar aberta" naquele intervalo
     continuar preso naquele estado, sem saber que o padrão voltou a ser
     outro. Com uma chave nova, todo mundo nasce no rail; quem realmente quer
     a barra presa aberta clica uma vez, agora sobre o padrão certo — e essa
     escolha é o que a chave nova guarda.

     A leitura tolera localStorage indisponível (janela anônima, storage
     bloqueado): ali o acesso LANÇA, e um `try` ausente derrubaria o layout
     inteiro em vez de só perder uma preferência. */
  const [recolhida, setRecolhida] = useState(() => {
    /* RECOLHIDA por padrão. A chave guarda o desvio — "fixada aberta" — e por
       isso a leitura é `!== '1'`: só sai do rail quem gravou essa escolha. */
    try { return localStorage.getItem('mf-sidebar-fixa-aberta') !== '1'; }
    catch { return true; }   /* aba privada: cai no padrão, que é o rail */
  });

  const alternarSidebar = () => setRecolhida(r => {
    const nova = !r;
    /* '1' guarda "fixada aberta", que é o desvio do padrão agora que a barra
       volta a nascer recolhida. Gravar o estado que FOGE do padrão deixa o
       padrão livre para mudar de novo sem arrastar ninguém. */
    try { localStorage.setItem('mf-sidebar-fixa-aberta', nova ? '0' : '1'); } catch { /* sem preferência */ }
    return nova;
  });
  const [paleta, setPaleta]       = useState(false);
  const location   = useLocation();
  /* O item do menu que corresponde a esta rota, para a trilha do cabeçalho. */
  const paginaAtual = useMemo(() => {
    for (const g of NAV_GROUPS) {
      const item = g.items.find(i => i.to === location.pathname);
      if (item) return { grupo: nomeDoGrupo(g.title), label: item.label };
    }
    return null;
  }, [location.pathname]);
  const navigate   = useNavigate();

  useEffect(() => { setGaveta(false); }, [location]);

  /* A lista do menu: sombra no topo/rodapé SÓ quando há item escondido naquela
     direção (data-topo / data-fim), e o item da página atual sempre à vista —
     antes um esmaecimento fixo cortava o primeiro ícone quando a lista rolava. */
  const navRef = useRef(null);
  const medirRolagem = () => {
    const el = navRef.current;
    if (!el) return;
    el.toggleAttribute('data-mais-acima', el.scrollTop > 2);
    el.toggleAttribute('data-mais-abaixo', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
  };
  useEffect(() => {
    const el = navRef.current;
    if (!el) return undefined;
    const ativo = el.querySelector('[aria-current="page"]');
    if (ativo) {
      const a = ativo.getBoundingClientRect(), n = el.getBoundingClientRect();
      if (a.top < n.top + 8 || a.bottom > n.bottom - 8) {
        el.scrollTo({ top: el.scrollTop + (a.top - n.top) - (n.height - a.height) / 2, behavior: 'smooth' });
      }
    }
    medirRolagem();
    const obs = new ResizeObserver(medirRolagem);
    obs.observe(el);
    return () => obs.disconnect();
  }, [location.pathname]);

  /* SSE → notificações globais. Lógica preservada integralmente do layout
     anterior: só a apresentação foi trocada nesta migração. */
  useServerEvents(
    ['posts', 'accounts', 'loop', 'insights'],
    (data, event) => {
      const n = buildNotif(data, event);
      if (n) pushNotification(n);
    }
  );

  /* Admin: quantos cadastros esperam aprovação — o número no item "Usuários". */
  const [pendentes, setPendentes] = useState(0);
  const lerPendentes = () => {
    if (!isAdmin()) return;
    api.get('/usuarios', { params: { status: 'pendente' } })
      .then(({ data }) => setPendentes(data?.pendentes || 0))
      .catch(() => {});
  };
  useEffect(lerPendentes, [location.pathname]);
  useServerEvents(['usuarios'], lerPendentes);

  useEffect(() => {
    const aoTeclar = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaleta(p => !p);
      }
      if (e.key === 'Escape') { setPaleta(false); setGaveta(false); }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, []);

  function logout() { removeToken(); navigate('/login'); }

  return (
    /* O provider envolve a casca inteira: o sino fica na barra superior e a
       pilha de avisos flutua sobre o conteúdo, e os dois precisam ler o mesmo
       estado. Fora daqui, o aviso não teria onde aparecer. */
    <SmartActivityProvider>
    <div data-mf>
      <div className="mf-app" data-collapsed={recolhida} data-drawer={gaveta}>

        {/* O fundo vivo, DENTRO da casca — e o "dentro" é o ponto.

            Ele morava aqui fora, irmão de `.mf-app`, com o comentário "fica em
            z-index: -1, atrás de tudo". Estava certo sobre o que fazia e errado
            sobre o que isso significa: atrás de tudo inclui atrás de
            `.mf-app::before`, que pinta `--mf-bg` opaco na tela inteira. O
            canvas desenhava perfeitamente e era coberto — medido na produção,
            pintando o canvas de vermelho puro a tela não mudava de cor.

            `.mf-app` tem `isolation: isolate` (ponte.css), então é ela quem
            fecha o contexto de empilhamento. Aqui dentro, o `z-index: -1` do
            canvas passa a significar "acima do fundo desta casca e abaixo do
            conteúdo dela" — que é o que sempre se quis dizer. Ordem de pintura
            entre os três de z-index -1 é a ordem da árvore: `::before` (base +
            grade), o canvas, e `::after` (o halo) por cima. */}
        <FundoCiber />

        {gaveta && <div className="mf-scrim" onClick={() => setGaveta(false)} aria-hidden="true" />}

        <aside className="mf-side" aria-label="Navegação principal">
          <div className="mf-side__brand">
            {/* A marca GhostReels: só o fantasma no rail recolhido; fantasma +
                nome com o menu aberto. */}
            <button onClick={() => navigate('/')} aria-label="GhostReels, início"
              style={{ display: 'flex', alignItems: 'center', background: 'none', border: 'none', cursor: 'pointer', padding: 0, minWidth: 0, overflow: 'hidden' }}>
              <img src="/ghostreels.svg" alt="GhostReels" className="mf-side__icone-so" />
              <MarcaGhostReels tamanho={30} className="mf-side__logo" />
            </button>
          </div>

          <nav className="mf-side__nav" ref={navRef} onScroll={medirRolagem}>
            {NAV_GROUPS.map(grupo => (
              <div className="mf-side__group" key={grupo.title}>
                <div className="mf-side__label">{grupo.title}</div>
                {visiveis(grupo.items).map(item => (
                  <NavLink key={item.to} to={item.to} end={item.to === '/'}
                    className="mf-nav-item"
                    data-dica={item.label}
                    title={item.sub || undefined}
                    style={{ '--mf-mod': `var(--mf-mod-${item.mod || 'sistema'})`, textDecoration: 'none' }}>
                    <span className="mf-nav-item__ico">{item.icon}</span>
                    <span className="mf-nav-item__txt">
                      <span className="mf-nav-item__t">
                        {item.label}
                        {item.to === '/usuarios' && pendentes > 0 && (
                          <span title={`${pendentes} cadastro(s) esperando aprovação`} style={{
                            marginLeft: 6, padding: '0 6px', borderRadius: 'var(--mf-r-full)', fontSize: 'var(--mf-t-nano)',
                            fontWeight: 700, background: 'var(--mf-warning-500)', color: 'var(--mf-bg)', verticalAlign: 'middle',
                          }}>{pendentes}</span>
                        )}
                      </span>
                      {/* A descrição (`sub`) não aparece mais no menu — itens de uma
                          linha só, mais limpos. Ela continua na dica e na busca. */}
                    </span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          <div className="mf-side__foot">
            {/* O rótulo segue o ESTADO, não o botão.

                Antes dizia "Recolher" sempre, e a armadilha era esta: no rail,
                passar o cursor abre a barra e revela este botão ainda dizendo
                "Recolher" — clicá-lo FIXA a barra aberta e grava a preferência.
                A partir daí o cursor não abre mais nada, porque não há mais o
                que abrir, e o produto fica com a barra presa aberta sem
                caminho visível de volta. Foi o que aconteceu.

                Com o rótulo honesto, o mesmo clique continua fazendo o mesmo,
                mas a pessoa lê antes o que vai acontecer. */}
            <button className="mf-nav-item mf-side__fixar" onClick={alternarSidebar}
              data-dica={recolhida ? 'Fixar aberta' : 'Recolher'}
              title={recolhida ? 'Fixar a barra aberta' : 'Recolher — depois basta passar o cursor para abrir'}
              aria-label={recolhida ? 'Fixar a barra aberta' : 'Recolher a barra'}>
              <span className="mf-nav-item__ico"
                style={{ transform: recolhida ? 'rotate(180deg)' : 'none', transition: 'transform var(--mf-normal) var(--mf-ease-out)' }}>
                {ICONS.chevron}
              </span>
              <span className="mf-nav-item__txt">
                <span className="mf-nav-item__t">{recolhida ? 'Fixar aberta' : 'Recolher'}</span>
              </span>
            </button>
            {/* Sair no tom de perigo: é a única ação da barra que desfaz
                algo, e nas outras vinte e oito o cinza significa "navegar". */}
            <button className="mf-nav-item mf-nav-item--sair" onClick={logout}>
              <span className="mf-nav-item__ico">{ICONS.logout}</span>
              <span className="mf-nav-item__txt">
                <span className="mf-nav-item__t">Sair</span>
                <span className="mf-nav-item__s">Encerrar sessão</span>
              </span>
            </button>
          </div>
        </aside>

        <div className="mf-main">
          <header className="mf-top">
            <button className="mf-btn mf-btn--ghost mf-btn--icon mf-only-mobile"
              onClick={() => setGaveta(v => !v)} aria-label="Abrir menu">
              {ICONS.menu}
            </button>

            <button className="mf-cmd-trigger" onClick={() => setPaleta(true)}>
              {ICONS.search}
              <span className="mf-trunc" style={{ flex: 1, textAlign: 'left' }}>Buscar página…</span>
              <kbd className="mf-kbd">Ctrl K</kbd>
            </button>

            <div className="mf-top__spacer" />

            <BotaoDeTema />
            <RelogioDoTopo />

            <SinoDeNotificacoes />

            <AvatarDoUsuario />
          </header>

          {/* `mf-container` centraliza e limita a largura; as páginas ainda não
              migradas continuam com o próprio espaçamento interno, então a
              migração pode seguir uma tela por vez sem quebrar as demais. */}
          <main className="mf-container" style={{ flex: 1, minWidth: 0, paddingBottom: 'var(--mf-10)' }}>
            {/* O cabeçalho de cada página lê daqui a trilha "Início › grupo ›
                item", em vez de cada página repetir a que seção pertence. */}
            <PaginaAtual.Provider value={paginaAtual}>
              {children}
            </PaginaAtual.Provider>
          </main>
          {/* "Nova versão — Atualizar": o app instalado no celular não recarrega sozinho. */}
          <AvisoDeVersao />
        </div>
      </div>

      <PaletaComandos aberta={paleta} aoFechar={() => setPaleta(false)} />
      <PilhaDeAvisos />
      <IndicadorDeTarefas />
    </div>
    </SmartActivityProvider>
  );
}
