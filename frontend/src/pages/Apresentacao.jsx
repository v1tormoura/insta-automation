import { Link } from 'react-router-dom';
import MarcaGhostReels from '../components/MarcaGhostReels';
import {
  ArrowRight, BarChart3, BellRing, CalendarClock, ChevronDown, Image, Camera as Instagram,
  LayoutDashboard, Send, ShieldCheck, Users, Webhook,
} from 'lucide-react';

const atalhos = [['recursos', 'Recursos'], ['desempenho', 'Desempenho'], ['como-funciona', 'Como funciona'], ['perguntas', 'Perguntas']];
const recursos = [
  [Users, 'Contas em um só painel', 'Conecte seus perfis profissionais pela Meta e acompanhe a situação de cada conta.'],
  [Send, 'Publicação em lotes', 'Escolha quais perfis recebem cada mídia. Envie Reels, posts do feed e Stories pelo mesmo painel.'],
  [CalendarClock, 'Agenda e fila', 'Defina o dia de início, os intervalos e a quantidade por rodada. Veja o que está agendado e o resultado de cada envio.'],
  [Image, 'Preparação de mídias', 'Adicione capas por perfil e prepare vídeos e imagens antes da publicação.'],
  [BarChart3, 'Insights do Instagram', 'Compare visualizações, alcance, seguidores e o desempenho de posts e contas.'],
  [Webhook, 'Vendas do bot', 'Conecte um webhook para reunir leads, cliques em comprar e vendas no painel.'],
];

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

const botao = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary';
const primario = `${botao} bg-primary text-primary-foreground hover:brightness-110`;
const secundario = `${botao} border bg-card/70 hover:border-primary/50`;
const titulo = 'text-3xl font-extrabold tracking-tight sm:text-4xl';

function PainelExemplo() {
  return (
    <div className="min-w-0 rounded-3xl border border-primary/25 bg-card p-4 shadow-2xl shadow-primary/15 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 font-bold"><LayoutDashboard className="size-5 text-primary" /> Painel de publicação</span>
        <span className="rounded-md border px-2 py-1 text-xs text-muted-foreground">Exemplo ilustrativo</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[['Na fila', '18'], ['Publicados', '42'], ['Visualizações', '12,8 mil']].map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-xl border bg-background/60 p-3">
            <p className="text-xs text-muted-foreground">{rotulo}</p>
            <p className="mt-2 font-mono text-xl font-bold">{valor}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-2 rounded-xl border bg-background/50 p-3">
        {[['Reel · novidades da semana', 'Publicado'], ['Story · bastidores', 'Na fila'], ['Post · anúncio', 'Agendado']].map(([nome, estado]) => (
          <div key={nome} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-0">
            <span className="flex items-center gap-2 text-sm"><Instagram className="size-4 text-primary" /> {nome}</span>
            <span className="rounded-md bg-primary/10 px-2 py-1 text-xs text-primary">{estado}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Apresentacao() {
  return (
    <div className="nx min-h-screen bg-background text-foreground">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-3">Pular para o conteúdo</a>
      <header className="relative z-10 border-b bg-background/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" aria-label="GhostReels, início"><MarcaGhostReels tamanho={34} /></Link>
          <nav aria-label="Sobre o GhostReels" className="order-3 flex w-full flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground md:order-none md:w-auto">
            {atalhos.map(([id, nome]) => <a key={id} href={`#${id}`} className="hover:text-foreground">{nome}</a>)}
          </nav>
          <Link to="/login" className={secundario}>Entrar <ArrowRight className="size-4" aria-hidden /></Link>
        </div>
      </header>

      <main id="conteudo" className="mx-auto max-w-7xl space-y-20 px-5 py-12 sm:px-8 sm:py-20">
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6">
            <h1 className="text-[clamp(2.6rem,6vw,4.8rem)] leading-[1.03] font-black tracking-tight">
              Publique em várias contas do Instagram <span className="text-primary">de um só lugar.</span>
            </h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              Monte seus envios, agende publicações e acompanhe o desempenho de cada conta no GhostReels.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/cadastro" className={primario}>Criar conta <ArrowRight className="size-4" aria-hidden /></Link>
              <a href="#recursos" className={secundario}>Ver recursos</a>
            </div>
          </div>
          <PainelExemplo />
        </section>

        <section id="recursos" className="scroll-mt-8">
          <h2 className={titulo}>O que você pode fazer no GhostReels</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recursos.map(([Icon, nome, texto]) => (
              <article key={nome} className="rounded-2xl border bg-card p-5">
                <Icon className="mb-4 size-6 text-primary" aria-hidden />
                <h3 className="text-lg font-bold">{nome}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{texto}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="desempenho" className="grid scroll-mt-8 items-start gap-6 rounded-3xl border bg-card p-6 sm:p-8 lg:grid-cols-2">
          <div>
            <h2 className={titulo}>Acompanhe o desempenho por conta</h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">Escolha um período para ver o que suas publicações ganharam em visualizações e alcance. Compare os perfis no ranking e abra o Reel ou post para conferir no Instagram.</p>
          </div>
          <dl className="space-y-4 text-sm">
            <div><dt className="font-bold">Melhor post</dt><dd className="mt-1 text-muted-foreground">Destaque por visualizações ganhas no período, com detalhes por conta.</dd></div>
            <div><dt className="font-bold">Stories</dt><dd className="mt-1 text-muted-foreground">Consulte as visualizações que a Meta informou enquanto os Stories estavam ativos.</dd></div>
            <div><dt className="font-bold">Top contas</dt><dd className="mt-1 text-muted-foreground">Ordene por visualizações, curtidas, engajamento ou volume de posts.</dd></div>
          </dl>
        </section>

        <section id="como-funciona" className="scroll-mt-8">
          <h2 className={titulo}>Como funciona</h2>
          <ol className="mt-6 grid gap-3 md:grid-cols-3">
            {passos.map(([Icon, nome, texto], i) => (
              <li key={nome} className="rounded-2xl border bg-card p-5">
                <div className="mb-3 flex items-center gap-3"><Icon className="size-5 text-primary" aria-hidden /><h3 className="font-bold">{i + 1}. {nome}</h3></div>
                <p className="text-sm leading-relaxed text-muted-foreground">{texto}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="perguntas" className="mx-auto max-w-3xl scroll-mt-8">
          <h2 className={titulo}>Perguntas frequentes</h2>
          <div className="mt-6 space-y-2">
            {perguntas.map(([pergunta, resposta]) => (
              <details key={pergunta} className="group rounded-xl border bg-card px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">
                  {pergunta}<ChevronDown className="size-4 shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="pt-3 text-sm leading-relaxed text-muted-foreground">{resposta}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-muted-foreground sm:px-8">
          <MarcaGhostReels tamanho={22} />
          <nav aria-label="Links legais e contato" className="flex flex-wrap gap-4">
            <Link to="/termos" className="hover:text-foreground">Termos de Uso</Link>
            <Link to="/privacidade" className="hover:text-foreground">Política de Privacidade</Link>
            <a href="mailto:contato@instaflow.pro" className="hover:text-foreground">Contato</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
