import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, MotionConfig } from 'framer-motion';
import MarcaGhostReels from '../components/MarcaGhostReels';
import {
  ArrowRight, BarChart3, BellRing, CalendarClock, Check, CheckCircle2, ChevronDown, Eye, Image, Camera as Instagram,
  LayoutDashboard, Mail, Send, ShieldCheck, TrendingUp, Trophy, Users, Webhook,
} from 'lucide-react';
import './Apresentacao.css';

/*
 * A página pública (quem chega sem login). Os textos são os mesmos de antes,
 * de propósito: descrevem só o que o painel faz de verdade — é a página que a
 * Meta e quem vai criar conta leem. O que muda é a apresentação. Tudo que
 * imita uma tela do painel leva "Exemplo ilustrativo" e usa nomes genéricos.
 */

const atalhos = [['recursos', 'Recursos'], ['desempenho', 'Desempenho'], ['como-funciona', 'Como funciona'], ['perguntas', 'Perguntas']];

const passos = [
  [ShieldCheck, 'Conecte suas contas', 'Autorize o GhostReels no Instagram usando uma conta profissional.'],
  [Image, 'Monte o envio', 'Escolha as mídias, ajuste legendas e capas e selecione as contas e o horário.'],
  [BellRing, 'Acompanhe a publicação', 'Confira o resultado por conta na fila e veja os insights à medida que a Meta disponibiliza os dados.'],
];

const perguntas = [
  ['Que tipo de conta do Instagram posso conectar?', 'Contas profissionais, nas modalidades Empresa ou Criador de conteúdo, com autorização pela Meta.'],
  ['Preciso informar minha senha do Instagram ao GhostReels?', 'A autorização é feita na tela oficial da Meta. O GhostReels recebe as permissões concedidas por você.'],
  ['O agendamento funciona com meu computador desligado?', 'Sim. A fila roda no servidor. A publicação depende da autorização da conta, das cotas e da disponibilidade da Meta.'],
  ['Quando as métricas aparecem?', 'Elas aparecem após a coleta da Meta. Stories precisam ser medidos enquanto estão ativos e o crescimento de seguidores depende de registros anteriores.'],
  ['Como encontro uma publicação que falhou?', 'Abra a fila no painel. Cada publicação mostra o andamento e, quando disponível, o aviso ou erro devolvido pelo Instagram.'],
];

const formatos = ['Reels', 'Stories', 'Posts do feed', 'Carrossel', 'Agendamento', 'Fila no servidor', 'Capas por perfil', 'Legendas salvas', 'Insights', 'Ranking de contas', 'Webhook de vendas'];

/* Entrada suave quando o bloco aparece na tela. Com "reduzir movimento"
   ligado no aparelho, o MotionConfig lá embaixo tira o deslocamento. */
function Surge({ children, atraso = 0, className = '', as = 'div', ...resto }) {
  const Comp = motion[as];
  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6, delay: atraso, ease: [0.22, 1, 0.36, 1] }}
      {...resto}
    >
      {children}
    </Comp>
  );
}

/* Luz que segue o ponteiro: escreve --x/--y no elemento sob o mouse, sem
   estado do React. Serve para os cartões e para o palco do painel. */
function luzDoPonteiro(e) {
  if (e.pointerType !== 'mouse') return;
  const alvo = e.target.closest?.('[data-luz]');
  if (!alvo) return;
  const r = alvo.getBoundingClientRect();
  alvo.style.setProperty('--x', `${e.clientX - r.left}px`);
  alvo.style.setProperty('--y', `${e.clientY - r.top}px`);
}

function Rotulo({ children }) {
  return <p className="ap-rotulo"><span className="ap-rotulo__ponto" aria-hidden />{children}</p>;
}

function Titulo({ rotulo, titulo, texto, centro = false }) {
  return (
    <Surge className={centro ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      <Rotulo>{rotulo}</Rotulo>
      <h2 className="ap-h2">{titulo}</h2>
      {texto && <p className="mt-4 text-[15.5px] leading-relaxed text-muted-foreground">{texto}</p>}
    </Surge>
  );
}

/* ── O painel de exemplo do topo ───────────────────────────────────────── */

const ESTADO = {
  Publicado: 'ap-estado--ok',
  'Na fila': 'ap-estado--fila',
  Agendado: 'ap-estado--agenda',
};

function PainelExemplo() {
  const palco = useRef(null);

  /* Inclina o painel na direção do mouse (só mouse; no toque fica parado). */
  const inclinar = e => {
    if (e.pointerType !== 'mouse' || !palco.current) return;
    const r = palco.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    palco.current.style.setProperty('--ry', `${(-8 + px * 10).toFixed(2)}deg`);
    palco.current.style.setProperty('--rx', `${(6 - py * 8).toFixed(2)}deg`);
  };
  const soltar = () => {
    palco.current?.style.removeProperty('--ry');
    palco.current?.style.removeProperty('--rx');
  };

  return (
    <div className="ap-palco" ref={palco} onPointerMove={inclinar} onPointerLeave={soltar}>
      <div className="ap-painel" aria-label="Exemplo ilustrativo do painel de publicação" role="img">
        <div className="ap-painel__barra">
          <span className="ap-painel__luzes" aria-hidden><i /><i /><i /></span>
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold">
            <LayoutDashboard className="size-4 shrink-0 text-primary" aria-hidden /> Painel de publicação
          </span>
          <span className="ap-painel__selo">Exemplo ilustrativo</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[['Na fila', '18', 'M0 14 L8 11 L16 12 L24 7 L32 9 L40 4'], ['Publicados', '42', 'M0 15 L8 13 L16 9 L24 10 L32 5 L40 2'], ['Visualizações', '12,8 mil', 'M0 16 L8 12 L16 13 L24 8 L32 6 L40 1']].map(([rotulo, valor, linha]) => (
            <div key={rotulo} className="ap-painel__numero">
              <p className="text-[11px] text-muted-foreground">{rotulo}</p>
              <p className="mt-1.5 text-lg font-bold tabular sm:text-xl">{valor}</p>
              <svg viewBox="0 0 40 18" className="ap-painel__mini" aria-hidden><path d={linha} /></svg>
            </div>
          ))}
        </div>

        <div className="ap-painel__grafico" aria-hidden>
          <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Visualizações · 7 dias</span>
            <span className="inline-flex items-center gap-1 font-semibold text-success"><TrendingUp className="size-3" /> em alta</span>
          </div>
          <svg viewBox="0 0 300 70" preserveAspectRatio="none" className="h-16 w-full">
            <defs>
              <linearGradient id="ap-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--nx-primary)', stopOpacity: 0.6 }} />
                <stop offset="100%" style={{ stopColor: 'var(--nx-primary)', stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            <path d="M0 58 C 30 52, 45 40, 75 44 S 120 30, 150 34 S 200 12, 225 20 S 270 8, 300 6 L300 70 L0 70 Z" fill="url(#ap-area)" />
            <path className="ap-painel__linha" d="M0 58 C 30 52, 45 40, 75 44 S 120 30, 150 34 S 200 12, 225 20 S 270 8, 300 6" />
          </svg>
        </div>

        <div className="ap-painel__lista">
          {[['Reel · novidades da semana', 'Publicado'], ['Story · bastidores', 'Na fila'], ['Post · anúncio', 'Agendado']].map(([nome, estado]) => (
            <div key={nome} className="ap-painel__item">
              <span className="ap-painel__midia" aria-hidden><Instagram className="size-3.5" /></span>
              <span className="min-w-0 flex-1 truncate text-[13px]">{nome}</span>
              <span className={`ap-estado ${ESTADO[estado]}`}>{estado}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Avisos flutuando em volta, como os que o painel mostra. */}
      <div className="ap-flutua ap-flutua--a" aria-hidden>
        <span className="ap-flutua__ico ap-flutua__ico--ok"><CheckCircle2 className="size-4" /></span>
        <span><b>Reel publicado</b><small>em 4 contas</small></span>
      </div>
      <div className="ap-flutua ap-flutua--b" aria-hidden>
        <span className="ap-flutua__ico"><Eye className="size-4" /></span>
        <span><b>+12,8 mil</b><small>visualizações no período</small></span>
      </div>
    </div>
  );
}

/* ── Ilustrações dos cartões de recursos (decorativas) ─────────────────── */

function VisContas() {
  const contas = [['L', 'ok'], ['M', 'ok'], ['C', 'ok'], ['A', 'aviso'], ['P', 'ok']];
  return (
    <div className="ap-vis ap-vis--contas" aria-hidden>
      {contas.map(([letra, estado], i) => (
        <span key={i} className="ap-avatar" style={{ '--i': i }}>
          {letra}<i className={`ap-avatar__ponto ap-avatar__ponto--${estado}`} />
        </span>
      ))}
      <span className="ap-vis__chip"><Check className="size-3" /> 4 conectadas</span>
    </div>
  );
}

function VisLotes() {
  return (
    <div className="ap-vis ap-vis--lotes" aria-hidden>
      <span className="ap-lote ap-lote--1" />
      <span className="ap-lote ap-lote--2" />
      <span className="ap-lote ap-lote--3"><Send className="size-5" /></span>
    </div>
  );
}

function VisAgenda() {
  return (
    <div className="ap-vis ap-vis--agenda" aria-hidden>
      {[['09:00', 'ok'], ['12:30', 'fila'], ['18:00', 'agenda']].map(([hora, estado]) => (
        <span key={hora} className="ap-hora">
          <i className={`ap-hora__ponto ap-hora__ponto--${estado}`} />{hora}
        </span>
      ))}
    </div>
  );
}

function VisMidias() {
  return (
    <div className="ap-vis ap-vis--midias" aria-hidden>
      {[0, 1, 2].map(i => <span key={i} className="ap-capa" style={{ '--i': i }}><Image className="size-4" /></span>)}
    </div>
  );
}

function VisInsights() {
  const barras = [38, 52, 44, 66, 58, 80, 72, 94];
  return (
    <div className="ap-vis ap-vis--insights" aria-hidden>
      {barras.map((h, i) => <span key={i} className="ap-barra" style={{ '--h': `${h}%`, '--i': i }} />)}
    </div>
  );
}

function VisFunil() {
  return (
    <div className="ap-vis ap-vis--funil" aria-hidden>
      {[['Leads', 100], ['Cliques em comprar', 62], ['Vendas', 34]].map(([nome, largura]) => (
        <span key={nome} className="ap-funil" style={{ '--w': `${largura}%` }}><b>{nome}</b></span>
      ))}
    </div>
  );
}

const recursos = [
  { Icon: Users, nome: 'Contas em um só painel', texto: 'Conecte seus perfis profissionais pela Meta e acompanhe a situação de cada conta.', Vis: VisContas, largo: true },
  { Icon: Send, nome: 'Publicação em lotes', texto: 'Escolha quais perfis recebem cada mídia. Envie Reels, posts do feed e Stories pelo mesmo painel.', Vis: VisLotes },
  { Icon: CalendarClock, nome: 'Agenda e fila', texto: 'Defina o dia de início, os intervalos e a quantidade por rodada. Veja o que está agendado e o resultado de cada envio.', Vis: VisAgenda },
  { Icon: BarChart3, nome: 'Insights do Instagram', texto: 'Compare visualizações, alcance, seguidores e o desempenho de posts e contas.', Vis: VisInsights, largo: true },
  { Icon: Image, nome: 'Preparação de mídias', texto: 'Adicione capas por perfil e prepare vídeos e imagens antes da publicação.', Vis: VisMidias },
  { Icon: Webhook, nome: 'Vendas do bot', texto: 'Conecte um webhook para reunir leads, cliques em comprar e vendas no painel.', Vis: VisFunil, largo: true },
];

/* ── Ranking de exemplo (seção Desempenho) ─────────────────────────────── */

function RankingExemplo() {
  const linhas = [['@perfil.um', '48,2 mil', 100], ['@perfil.dois', '31,7 mil', 66], ['@perfil.tres', '22,9 mil', 48], ['@perfil.quatro', '12,4 mil', 26]];
  return (
    <div className="ap-ranking" role="img" aria-label="Exemplo ilustrativo do ranking de contas">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-bold"><Trophy className="size-4 text-primary" aria-hidden /> Top contas · 30 dias</span>
        <span className="ap-painel__selo">Exemplo ilustrativo</span>
      </div>
      <ol className="space-y-3">
        {linhas.map(([nome, valor, largura], i) => (
          <li key={nome} className="ap-ranking__linha">
            <span className={`ap-ranking__pos ${i === 0 ? 'ap-ranking__pos--1' : ''}`}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="truncate font-semibold">{nome}</span>
                <span className="tabular text-muted-foreground">{valor}</span>
              </div>
              <span className="ap-ranking__trilho"><span style={{ '--w': `${largura}%`, '--i': i }} /></span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ── Página ────────────────────────────────────────────────────────────── */

export default function Apresentacao() {
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const medir = () => setRolou(window.scrollY > 8);
    medir();
    window.addEventListener('scroll', medir, { passive: true });
    return () => window.removeEventListener('scroll', medir);
  }, []);
  const ano = new Date().getFullYear();

  return (
    <MotionConfig reducedMotion="user">
      <div className="nx ap min-h-screen bg-background text-foreground">
        <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-3">Pular para o conteúdo</a>

        <header className="ap-topo" data-rolou={rolou || undefined}>
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-3.5 sm:px-8">
            <Link to="/" aria-label="GhostReels, início" className="ap-topo__marca"><MarcaGhostReels tamanho={32} /></Link>
            <nav aria-label="Sobre o GhostReels" className="ap-topo__nav order-3 w-full md:order-none md:w-auto">
              {atalhos.map(([id, nome]) => <a key={id} href={`#${id}`}>{nome}</a>)}
            </nav>
            <div className="flex items-center gap-2">
              <Link to="/login" className="ap-btn ap-btn--vidro ap-btn--p">Entrar</Link>
              <Link to="/cadastro" className="ap-btn ap-btn--primario ap-btn--p ap-so-largo">Criar conta <ArrowRight className="size-4" aria-hidden /></Link>
            </div>
          </div>
        </header>

        <main id="conteudo">
          {/* ── Topo ── */}
          <section className="ap-hero">
            <div className="ap-fundo" aria-hidden>
              <span className="ap-aurora ap-aurora--1" />
              <span className="ap-aurora ap-aurora--2" />
              <span className="ap-aurora ap-aurora--3" />
              <span className="ap-grade" />
              <span className="ap-cone" />
            </div>

            <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pt-14 pb-20 sm:px-8 sm:pt-20 lg:grid-cols-[1.02fr_1fr] lg:pt-24 lg:pb-28">
              <div className="min-w-0">
                <Surge>
                  <span className="ap-pilula">
                    <span className="ap-pilula__ico"><ShieldCheck className="size-3.5" aria-hidden /></span>
                    Autorização oficial da Meta · sem pedir sua senha
                  </span>
                </Surge>
                <Surge atraso={0.06} as="h1" className="ap-h1">
                  Publique em várias contas do Instagram <span className="ap-brilho">de um só lugar.</span>
                </Surge>
                <Surge atraso={0.12} as="p" className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
                  Monte seus envios, agende publicações e acompanhe o desempenho de cada conta no GhostReels.
                </Surge>
                <Surge atraso={0.18} className="mt-8 flex flex-wrap gap-3">
                  <Link to="/cadastro" className="ap-btn ap-btn--primario ap-btn--g">Criar conta <ArrowRight className="size-4" aria-hidden /></Link>
                  <a href="#recursos" className="ap-btn ap-btn--vidro ap-btn--g">Ver recursos</a>
                </Surge>
                <Surge atraso={0.24} as="ul" className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] text-muted-foreground">
                  {['Reels, posts e Stories', 'A fila roda no servidor', 'Métricas da API oficial'].map(t => (
                    <li key={t} className="inline-flex items-center gap-2"><span className="ap-visto"><Check className="size-3" aria-hidden /></span>{t}</li>
                  ))}
                </Surge>
              </div>

              <motion.div
                className="min-w-0"
                initial={{ opacity: 0, y: 30, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.9, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              >
                <PainelExemplo />
              </motion.div>
            </div>
          </section>

          {/* ── Faixa com o que dá para publicar e acompanhar ── */}
          <div className="ap-faixa" aria-label="Formatos e ferramentas">
            <ul className="ap-faixa__trilho">
              {[...formatos, ...formatos].map((f, i) => (
                <li key={i} aria-hidden={i >= formatos.length || undefined}><span className="ap-faixa__ponto" />{f}</li>
              ))}
            </ul>
          </div>

          <div className="mx-auto max-w-7xl space-y-28 px-5 py-24 sm:px-8 sm:py-28">
            {/* ── Recursos ── */}
            <section id="recursos" className="scroll-mt-24">
              <Titulo rotulo="Recursos" titulo="O que você pode fazer no GhostReels" texto="Do envio ao resultado: contas, publicação, agenda e métricas no mesmo painel." />
              <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3" onPointerMove={luzDoPonteiro}>
                {recursos.map(({ Icon, nome, texto, Vis, largo }, i) => (
                  <Surge key={nome} atraso={(i % 3) * 0.07} as="article" data-luz className={`ap-cartao ${largo ? 'lg:col-span-2' : ''}`}>
                    <Vis />
                    <div className="relative">
                      <span className="ap-ladrilho"><Icon className="size-5" aria-hidden /></span>
                      <h3 className="mt-4 text-lg font-bold tracking-tight">{nome}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{texto}</p>
                    </div>
                  </Surge>
                ))}
              </div>
            </section>

            {/* ── Desempenho ── */}
            <section id="desempenho" className="ap-bloco scroll-mt-24">
              <div className="ap-bloco__fundo" aria-hidden><span className="ap-grade" /></div>
              <div className="relative grid items-center gap-12 lg:grid-cols-2">
                <div>
                  <Titulo rotulo="Desempenho" titulo="Acompanhe o desempenho por conta" texto="Escolha um período para ver o que suas publicações ganharam em visualizações e alcance. Compare os perfis no ranking e abra o Reel ou post para conferir no Instagram." />
                  <dl className="mt-8 space-y-5">
                    {[
                      [Trophy, 'Melhor post', 'Destaque por visualizações ganhas no período, com detalhes por conta.'],
                      [Eye, 'Stories', 'Consulte as visualizações que a Meta informou enquanto os Stories estavam ativos.'],
                      [BarChart3, 'Top contas', 'Ordene por visualizações, curtidas, engajamento ou volume de posts.'],
                    ].map(([Icon, nome, texto], i) => (
                      <Surge key={nome} atraso={i * 0.08} className="flex gap-4">
                        <span className="ap-ladrilho ap-ladrilho--p"><Icon className="size-4" aria-hidden /></span>
                        <div>
                          <dt className="font-bold">{nome}</dt>
                          <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{texto}</dd>
                        </div>
                      </Surge>
                    ))}
                  </dl>
                </div>
                <Surge atraso={0.1}><RankingExemplo /></Surge>
              </div>
            </section>

            {/* ── Como funciona ── */}
            <section id="como-funciona" className="scroll-mt-24">
              <Titulo centro rotulo="Como funciona" titulo="Três passos até a primeira publicação" />
              <ol className="ap-passos mt-14">
                {passos.map(([Icon, nome, texto], i) => (
                  <Surge key={nome} atraso={i * 0.1} as="li" className="ap-passo">
                    <span className="ap-passo__num" aria-hidden>{i + 1}</span>
                    <div className="ap-passo__cartao">
                      <div className="flex items-center gap-3">
                        <span className="ap-ladrilho ap-ladrilho--p"><Icon className="size-4" aria-hidden /></span>
                        <h3 className="font-bold"><span className="sr-only">{i + 1}. </span>{nome}</h3>
                      </div>
                      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{texto}</p>
                    </div>
                  </Surge>
                ))}
              </ol>
            </section>

            {/* ── Perguntas ── */}
            <section id="perguntas" className="grid scroll-mt-24 gap-10 lg:grid-cols-[0.8fr_1.2fr]">
              <div className="lg:sticky lg:top-28 lg:self-start">
                <Titulo rotulo="Perguntas" titulo="Perguntas frequentes" texto="O que mais perguntam antes de conectar a primeira conta." />
                <Surge atraso={0.1}>
                  <a href="mailto:contato@instaflow.pro" className="ap-btn ap-btn--vidro ap-btn--p mt-6"><Mail className="size-4" aria-hidden /> Falar com a gente</a>
                </Surge>
              </div>
              <div className="space-y-3">
                {perguntas.map(([pergunta, resposta], i) => (
                  <Surge key={pergunta} atraso={i * 0.05}>
                    <details className="ap-pergunta group">
                      <summary>
                        {pergunta}
                        <span className="ap-pergunta__seta"><ChevronDown className="size-4 transition-transform duration-300 group-open:rotate-180" aria-hidden /></span>
                      </summary>
                      <p className="px-5 pb-5 text-sm leading-relaxed text-muted-foreground">{resposta}</p>
                    </details>
                  </Surge>
                ))}
              </div>
            </section>

            {/* ── Chamada final ── */}
            <Surge as="section" className="ap-cta" aria-labelledby="ap-cta-titulo">
              <div className="ap-fundo" aria-hidden>
                <span className="ap-aurora ap-aurora--1" />
                <span className="ap-aurora ap-aurora--3" />
                <span className="ap-grade" />
              </div>
              <div className="relative mx-auto max-w-2xl text-center">
                <span className="ap-cta__marca"><MarcaGhostReels tamanho={56} soIcone /></span>
                <h2 id="ap-cta-titulo" className="ap-h2 mt-6">Suas contas, um só painel.</h2>
                <p className="mx-auto mt-4 max-w-lg text-[15.5px] leading-relaxed text-muted-foreground">
                  Crie sua conta, conecte o primeiro perfil pela Meta e monte o primeiro envio.
                </p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                  <Link to="/cadastro" className="ap-btn ap-btn--primario ap-btn--g">Criar conta <ArrowRight className="size-4" aria-hidden /></Link>
                  <Link to="/login" className="ap-btn ap-btn--vidro ap-btn--g">Já tenho conta</Link>
                </div>
              </div>
            </Surge>
          </div>
        </main>

        <footer className="ap-rodape">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-5 py-8 text-sm text-muted-foreground sm:px-8">
            <div className="space-y-2">
              <MarcaGhostReels tamanho={24} />
              <p className="text-[13px]">Publicação e métricas para várias contas do Instagram. © {ano} GhostReels</p>
            </div>
            <nav aria-label="Links legais e contato" className="flex flex-wrap gap-x-5 gap-y-2">
              <Link to="/termos" className="hover:text-foreground">Termos de Uso</Link>
              <Link to="/privacidade" className="hover:text-foreground">Política de Privacidade</Link>
              <a href="mailto:contato@instaflow.pro" className="hover:text-foreground">Contato</a>
            </nav>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
