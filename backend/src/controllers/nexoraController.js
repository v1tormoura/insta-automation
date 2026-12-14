'use strict';

/**
 * Dashboard no formato do Nexora antigo (publicador): os mesmos blocos e os
 * mesmos números, calculados das tabelas do insta.
 *
 *   GET /dashboard/nexora            contas, fila, 14 dias, previsão, ranking das contas, top posts, saúde
 *   GET /dashboard/vendas            vendas do bot (funil_eventos): hoje e 7 dias
 *   GET /dashboard/ranking-usuarios  só o administrador: usuários por visualizações (hoje/semana/mês/total)
 *
 * Uma publicação = uma mídia no ar numa conta (`posts.midias_publicadas`);
 * uma falha = uma conta de um post em erro/parcial em que ela não publicou.
 */

const { sql } = require('../db');
const { accounts, anexarContas } = require('../repos');
const { somarFilas, contarJobs } = require('./contagemDaFila');
const { etiqueta } = require('../services/periodoDeMetricas');
const {
  FUSO, inicioDoDia, diasAtras, hojeDaConta, publicadasPorDia, jobsAtivos, enviosAtivos, enviosComoProximos,
} = require('./dashboardController')._interno;

const PROBLEMAS = ['banida', 'restrita', 'token_invalido'];
const SEM_ACESSO = ['banida', 'token_invalido', 'conta_pessoal'];
const DIA = 86_400_000;

/* O que é "visualização" de um post: a mesma regra em todo o painel (ver ganhosDiarios). */
const ganhos = require('../services/ganhosDiarios');
const { VIEWS } = ganhos;
const RUINS = ['banida', 'token_invalido'];

/** Início do dia `n` dias atrás (0 = hoje), no fuso do processo. */
function inicioHa(n) {
  const d = inicioDoDia();
  d.setDate(d.getDate() - n);
  return d;
}

/** As etiquetas YYYY-MM-DD dos últimos `dias` (o último é hoje). */
function ultimosDias(dias) {
  const out = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    out.push(etiqueta(d));
  }
  return out;
}

/** Contas de um post em erro/parcial que não publicaram, por dia. */
function falhasPorDia(uid, desde) {
  return sql`
    select to_char((p.updated_at at time zone ${FUSO})::date, 'YYYY-MM-DD') as dia, count(*)::int as n
    from posts p, unnest(p.account_ids) as conta
    where p.usuario_id = ${uid} and p.status in ('erro', 'parcial') and p.updated_at >= ${desde}
      and not exists (select 1 from jsonb_array_elements(p.midias_publicadas) m where m->>'accountId' = conta::text)
    group by 1`;
}

/* ── Saúde das contas ───────────────────────────────────────────────────────
   Mesmo semáforo do Nexora antigo: cada conta ganha um nível (good, info,
   warning, critical), uma nota de 0 a 100 e os motivos, o pior primeiro. */

const PESO = { critical: 60, warning: 20, info: 5 };
const ORDEM = { critical: 0, warning: 1, info: 2 };

function saudeDaConta(c, s, agora) {
  const motivos = [];
  const add = (code, level) => motivos.push({ code, level });

  if (SEM_ACESSO.includes(c.healthStatus)) add('access', 'critical');
  else if (c.tokenExpiresAt && new Date(c.tokenExpiresAt) < agora) add('access', 'critical');
  else if (c.tokenExpiresAt && new Date(c.tokenExpiresAt) - agora < 7 * DIA) add('token', 'warning');
  if (c.healthStatus === 'restrita') add('error', 'warning');
  if (s.falhas24h >= 3) add('failures', 'warning');
  const tentativas = s.pub7 + s.falhas7;
  if (tentativas >= 5 && s.falhas7 / tentativas >= 0.2) add('failRate', 'warning');
  if (s.ganho7 != null && s.ganho7 < 0) add('followersDown', 'warning');
  if (!SEM_ACESSO.includes(c.healthStatus) && s.pub7 === 0 && !s.naFila) add('idle', 'info');

  motivos.sort((a, b) => ORDEM[a.level] - ORDEM[b.level]);
  const level = motivos[0]?.level || 'good';
  const score = Math.max(0, 100 - motivos.reduce((t, m) => t + PESO[m.level], 0));
  return {
    accountId: c.id,
    username: c.username || '',
    profilePictureUrl: c.avatar || null,
    level,
    score,
    reasons: motivos.map(m => ({ code: m.code })),
  };
}

/* ── GET /dashboard/nexora ─────────────────────────────────────────────── */

exports.getNexora = async (req, res) => {
  const uid = req.user.id;
  const agora = new Date();
  const hoje = inicioDoDia();
  const d14 = inicioHa(13);
  const d7 = inicioHa(6);
  const d30 = inicioHa(29);

  const [
    contas, [contagem], jobs, avulsos, publicadas, falhas,
    pubPorConta, falhasPorConta, seguidores, ranking, topPosts,
  ] = await Promise.all([
    accounts.de(uid).findMany(),
    sql`
      select count(*) filter (where status = 'agendado' and job_id is null)::int as agendados,
             count(*) filter (where status = 'processando' and job_id is null)::int as processando,
             count(*) filter (where status = 'pendente' and job_id is null)::int as pendentes
      from posts where usuario_id = ${uid}`,
    jobsAtivos(uid),
    sql`select * from posts where usuario_id = ${uid} and status in ('agendado', 'pendente', 'processando') and job_id is null
        order by scheduled_at asc nulls last limit 500`,
    publicadasPorDia(uid, d14),
    falhasPorDia(uid, d14),
    sql`
      select (m->>'accountId')::uuid as account_id, count(*)::int as n
      from posts p, jsonb_array_elements(p.midias_publicadas) m
      where p.usuario_id = ${uid} and (m->>'em')::timestamptz >= ${d7}
      group by 1`,
    sql`
      select conta as account_id,
        count(*)::int as falhas7,
        count(*) filter (where p.updated_at >= ${diasAtras(1)})::int as falhas24h
      from posts p, unnest(p.account_ids) as conta
      where p.usuario_id = ${uid} and p.status in ('erro', 'parcial') and p.updated_at >= ${d7}
        and not exists (select 1 from jsonb_array_elements(p.midias_publicadas) m where m->>'accountId' = conta::text)
      group by conta`,
    sql`
      select distinct on (account_id) account_id,
        seguidores - first_value(seguidores) over (partition by account_id order by dia) as ganho,
        count(*) over (partition by account_id) as dias
      from seguidores_do_dia
      where usuario_id = ${uid} and dia >= ${etiqueta(d7)}
      order by account_id, dia desc`.catch(() => []),
    sql`
      select i.account_id, max(a.username) as username, max(a.name) as name, max(a.avatar) as avatar,
        max(a.followers)::int as followers,
        avg(${VIEWS})::float8 as avg_views,
        avg(i.like_count)::float8 as avg_likes,
        avg(i.like_count + i.comments_count + i.share_count + i.saved_count)::float8 as avg_inter,
        count(*)::int as posts
      from insights i join accounts a on a.id = i.account_id
      where i.usuario_id = ${uid} and i.posted_at >= ${d30} and i.media_type <> 'STORY' and a.health_status <> all(${RUINS}) and a.usuario_id = ${uid}
      group by i.account_id`,
    sql`
      select i.ig_media_id, i.permalink, coalesce(nullif(i.thumbnail_url, ''), case when i.media_type not in ('VIDEO', 'REEL', 'REELS') then nullif(i.media_url, '') end) as thumbnail_url,
        coalesce(nullif(i.username, ''), a.username) as username, (${VIEWS})::int as views
      from insights i join accounts a on a.id = i.account_id
      where i.usuario_id = ${uid} and i.posted_at >= ${d30} and i.media_type <> 'STORY' and a.health_status <> all(${RUINS}) and a.usuario_id = ${uid}
        and (${VIEWS}) > 0
      order by views desc, i.posted_at desc, i.ig_media_id limit 6`,
  ]);

  /* Fila: avulsos + envios (Postar/Loop), na unidade publicação. */
  const ativos = enviosAtivos(jobs, contas);
  const { rodando, enfileirados } = contarJobs(ativos);
  const fila = somarFilas(
    { agendados: contagem.agendados, processando: contagem.processando, pendentes: contagem.pendentes },
    { rodando, enfileirados },
  );
  anexarContas(avulsos, contas);
  const proximos = [...avulsos, ...enviosComoProximos(ativos)];
  const em24h = agora.getTime() + DIA;
  const quantidade = p => p.accounts?.filter(a => a.healthStatus !== 'banida').length || 0;
  const next24h = proximos.reduce((total, p) =>
    total + (!p.scheduledAt || new Date(p.scheduledAt).getTime() <= em24h ? quantidade(p) : 0), 0);

  /* Previsão: o que está marcado para cada um dos próximos 7 dias. */
  const previsao = new Map();
  for (const p of proximos) {
    const k = etiqueta(p.scheduledAt && new Date(p.scheduledAt) > agora ? p.scheduledAt : agora);
    previsao.set(k, (previsao.get(k) || 0) + quantidade(p));
  }
  const forecast = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    const k = etiqueta(d);
    forecast.push({ date: k, count: previsao.get(k) || 0 });
  }

  /* 14 dias: publicadas e falhas. */
  const pubDia = Object.fromEntries(publicadas.map(r => [r.dia, Number(r.n) || 0]));
  const falDia = Object.fromEntries(falhas.map(r => [r.dia, Number(r.n) || 0]));
  const daily = ultimosDias(14).map(date => ({ date, published: pubDia[date] || 0, failed: falDia[date] || 0 }));
  const ult7 = daily.slice(-7);
  const pub7 = ult7.reduce((t, d) => t + d.published, 0);
  const fal7 = ult7.reduce((t, d) => t + d.failed, 0);
  const hojeK = daily[daily.length - 1];

  /* Saúde de cada conta. */
  const pubConta = new Map(pubPorConta.map(r => [r.accountId, r.n]));
  const falConta = new Map(falhasPorConta.map(r => [r.accountId, r]));
  const segConta = new Map(seguidores.map(r => [r.accountId, Number(r.dias) > 1 ? Number(r.ganho) : null]));
  const naFila = new Set();
  for (const p of proximos) for (const a of p.accounts || []) naFila.add(a.id || a);
  const health = contas.map(c => saudeDaConta(c, {
    pub7: pubConta.get(c.id) || 0,
    falhas7: falConta.get(c.id)?.falhas7 || 0,
    falhas24h: falConta.get(c.id)?.falhas24h || 0,
    ganho7: segConta.has(c.id) ? segConta.get(c.id) : null,
    naFila: naFila.has(c.id),
  }, agora));

  const ehAtiva = a => a.healthStatus === 'ativa' || (a.accessToken && a.igUserId && !PROBLEMAS.includes(a.healthStatus));
  const ativas = contas.filter(ehAtiva);
  const saudePorId = new Map(health.map(h => [h.accountId, h]));
  const comProblemaAtiva = ativas.filter(a => ['warning', 'critical'].includes(saudePorId.get(a.id)?.level)).length;
  const criadas = desde => contas.filter(a => new Date(a.createdAt) >= desde).length;
  const comProblema = desde => contas.filter(a => PROBLEMAS.includes(a.healthStatus) && (!desde || new Date(a.updatedAt) >= desde)).length;

  res.json({
    accounts: {
      total: contas.length,
      active: ativas.length,
      problem: comProblemaAtiva,
      followers: contas.reduce((t, a) => t + (Number(a.followers) || 0), 0),
      added: { today: criadas(hoje), d7: criadas(d7), d30: criadas(d30) },
      problems: { today: comProblema(hoje), d7: comProblema(d7), d30: comProblema(null) },
    },
    jobs: {
      scheduled: fila.agendados,
      active: fila.pendentes + fila.processando,
      processing: fila.processando,
      publishedToday: hojeK.published,
      errorsToday: hojeK.failed,
      successRate7d: pub7 + fal7 > 0 ? Math.round((pub7 / (pub7 + fal7)) * 1000) / 10 : null,
      next24h,
    },
    daily,
    forecast: { daily: forecast },
    ranking: ranking.map(r => ({
      accountId: r.accountId,
      username: r.username || '',
      name: r.name || '',
      profilePictureUrl: r.avatar || null,
      avgViews: r.avgViews || 0,
      avgLikes: r.avgLikes || 0,
      engagementRate: r.followers > 0 ? Math.round(((r.avgInter || 0) / r.followers) * 1000) / 10 : null,
      posts: r.posts,
    })),
    topPosts: topPosts.map(p => ({
      igMediaId: p.igMediaId,
      permalink: p.permalink || null,
      thumbnailUrl: p.thumbnailUrl || null,
      views: p.views || 0,
      username: p.username || '',
    })),
    health,
    // Instagram pediu verificação (checkpoint): a Meta recusa tudo dessas contas
    // até a pessoa entrar em instagram.com com cada uma e concluir.
    verificationNeeded: contas
      .filter(c => c.healthStatus !== 'banida' && precisaVerificar(c.lastError))
      .map(c => ({ accountId: c.id, username: c.username || '', profilePictureUrl: c.avatar || null })),
  });
};

function precisaVerificar(erro) {
  const v = require('../services/verificacaoDoInstagram');
  const texto = String(erro || '');
  return texto === v.MENSAGEM_DE_VERIFICACAO || v.ehVerificacaoPendente(texto) || /verifica[çc][ãa]o/i.test(texto);
}

/* ── GET /dashboard/vendas ─────────────────────────────────────────────── */

const ETAPA = { entrou: 'joined', checkout: 'checkout', comprou: 'purchased' };

exports.getVendas = async (req, res) => {
  const uid = req.user.id;
  const desde = inicioHa(6);
  const [linhas, [ultimo]] = await Promise.all([
    sql`
      select to_char((criado_em at time zone ${FUSO})::date, 'YYYY-MM-DD') as dia, etapa,
        count(distinct coalesce(nullif(lead, ''), id::text))::int as n,
        coalesce(sum(valor), 0)::float8 as valor
      from funil_eventos
      where usuario_id = ${uid} and criado_em >= ${desde} and etapa in ('entrou', 'checkout', 'comprou')
      group by 1, 2`,
    sql`select max(criado_em) as em from funil_eventos where usuario_id = ${uid} and criado_em >= ${desde}`,
  ]);

  const dias = ultimosDias(7);
  const hojeK = dias[dias.length - 1];
  const vazio = () => ({ joined: 0, checkout: 0, purchased: 0, revenue: 0 });
  const porDia = new Map(dias.map(d => [d, vazio()]));
  for (const l of linhas) {
    const d = porDia.get(l.dia);
    if (!d) continue;
    d[ETAPA[l.etapa]] += l.n;
    if (l.etapa === 'comprou') d.revenue += l.valor;
  }
  const stages = { joined: 0, checkout: 0, purchased: 0 };
  let revenue = 0;
  for (const d of porDia.values()) {
    stages.joined += d.joined; stages.checkout += d.checkout; stages.purchased += d.purchased;
    revenue += d.revenue;
  }
  res.json({
    today: porDia.get(hojeK),
    stages,
    revenue,
    series: dias.map(date => ({ date, revenue: porDia.get(date).revenue, purchased: porDia.get(date).purchased })),
    lastEventAt: ultimo?.em || null,
  });
};

/* ── GET /dashboard/ranking-usuarios (só o administrador) ──────────────── */

exports.getRankingUsuarios = async (req, res) => {
  if (req.user?.papel !== 'admin') return res.status(403).json({ error: 'Só o administrador vê o ranking.' });
  /* Hoje, 7 e 30 dias = o que as contas de cada usuário GANHARAM (como no
     Nexora antigo, via insights_do_dia); total = a soma do número de agora de
     cada post e story lido. */
  const [linhas, porGanho] = await Promise.all([
    sql`
      with v as (
        select i.usuario_id, coalesce(sum(${VIEWS}), 0)::float8 as total
        from insights i group by i.usuario_id
      ), c as (
        select usuario_id, count(*)::int as contas from accounts group by usuario_id
      )
      select u.id, u.nome, u.avatar, c.contas, coalesce(v.total, 0) as total
      from usuarios u
      join c on c.usuario_id = u.id
      left join v on v.usuario_id = u.id
      where u.status = 'ativo'`,
    ganhos.ganhoPorUsuario({ hoje: etiqueta(new Date()), semana: etiqueta(inicioHa(6)), mes: etiqueta(inicioHa(29)) }),
  ]);
  const ganho = new Map(porGanho.map(g => [g.usuarioId, g]));

  const items = linhas.map(u => ({
    id: u.id,
    name: u.nome || '',
    avatarUrl: u.avatar || null,
    accounts: u.contas,
    today: Math.round(ganho.get(u.id)?.today || 0),
    week: Math.round(ganho.get(u.id)?.week || 0),
    month: Math.round(ganho.get(u.id)?.month || 0),
    total: Math.round(u.total),
  }));
  const soma = k => items.reduce((t, r) => t + r[k], 0);
  res.json({ items, totals: { today: soma('today'), week: soma('week'), month: soma('month'), total: soma('total') } });
};

/* ── GET /dashboard/metricas-globais?period=hoje|7d|30d|90d ─────────────────
   O "Contas conectadas" do Nexora antigo (insights/analytics.service.ts,
   getGlobalMetrics): o que as contas GANHARAM no período — views e alcance
   dos posts, views dos stories, o melhor post (o que mais ganhou) e os
   seguidores que entraram (agora − a última foto antes do período). */

const PERIODOS = {
  hoje: { dias: 1, rotulo: 'Hoje' },
  '7d': { dias: 7, rotulo: 'Últimos 7 dias' },
  '30d': { dias: 30, rotulo: 'Últimos 30 dias' },
  '90d': { dias: 90, rotulo: 'Últimos 90 dias' },
};

exports.getMetricasGlobais = async (req, res) => {
  const uid = req.user.id;
  const period = Object.hasOwn(PERIODOS, req.query.period) ? req.query.period : 'hoje';
  const { dias, rotulo } = PERIODOS[period];
  const inicio = inicioHa(dias - 1);
  const diaInicio = etiqueta(inicio);

  // Conectadas: com token e não banidas/sem acesso.
  const contas = await sql`
    select id, username, avatar, followers from accounts
    where usuario_id = ${uid} and health_status <> all(${RUINS}) and access_token <> '' and ig_user_id <> '' and (token_expires_at is null or token_expires_at >= now())
    order by followers desc, username`;
  const ids = contas.map(c => c.id);
  const [lista, antes, [meta]] = await Promise.all([
    ganhos.ganhosDesde({ usuarioId: uid, inicio, contaIds: ids }),
    ids.length ? sql`
      select distinct on (account_id) account_id, seguidores from seguidores_do_dia
      where usuario_id = ${uid} and account_id = any(${ids}::uuid[]) and dia < ${diaInicio}
      order by account_id, dia desc` : [],
    sql`
      select max(atualizado_em) as synced_at, min(dia) as medido_desde
      from insights_do_dia where usuario_id = ${uid} and account_id = any(${ids}::uuid[])`,
  ]);

  const porId = new Map(contas.map(c => [c.id, c]));
  const post = g => ({
    accountId: g.accountId,
    username: porId.get(g.accountId)?.username || g.username || '',
    igMediaId: g.igMediaId,
    thumbnailUrl: g.thumbnailUrl || null,
    permalink: g.permalink || null,
    mediaType: g.mediaType,
    views: Math.round(g.views),
    reach: Math.round(g.reach),
    gained: Math.round(g.ganhoViews),
  });

  let views = null, reach = null, storyViews = null, storyViewsObservadas = null;
  const melhor = new Map();
  for (const g of lista) {
    if (g.mediaType === 'STORY') {
      if (g.ganhoViews != null) storyViews = (storyViews ?? 0) + g.ganhoViews;
      if (g.viewsMedidas != null) storyViewsObservadas = (storyViewsObservadas ?? 0) + g.viewsMedidas;
      continue;
    }
    if (g.ganhoViews != null) views = (views ?? 0) + g.ganhoViews;
    if (g.ganhoAlcance != null) reach = (reach ?? 0) + g.ganhoAlcance;
    const atual = melhor.get(g.accountId);
    if (g.ganhoViews > 0 && (!atual || g.ganhoViews > atual.ganhoViews || (g.ganhoViews === atual.ganhoViews && g.views > atual.views))) melhor.set(g.accountId, g);
  }
  const posts = new Map([...melhor].map(([id, g]) => [id, post(g)]));
  const topo = [...posts.values()].sort((a, b) => b.gained - a.gained || b.views - a.views)[0] || null;

  // Seguidores: só as contas com uma foto ANTES do período entram no ganho.
  const base = new Map(antes.map(a => [a.accountId, Number(a.seguidores)]));
  const medidas = contas.filter(c => base.has(c.id));
  const medidoDesde = meta?.medidoDesde || null;

  res.json({
    period,
    label: rotulo,
    connectedAccounts: contas.length,
    followers: contas.reduce((t, c) => t + (Number(c.followers) || 0), 0),
    followersGrowth: medidas.length ? medidas.reduce((t, c) => t + (Number(c.followers) || 0) - base.get(c.id), 0) : null,
    followersMeasuredAccounts: medidas.length,
    views,
    reach,
    storyViews,
    storyViewsObservadas,
    bestPost: topo,
    bestByAccount: contas
      .map(c => ({ accountId: c.id, username: c.username, profilePictureUrl: c.avatar || null, post: posts.get(c.id) || null }))
      .sort((a, b) => (b.post?.gained ?? -1) - (a.post?.gained ?? -1)),
    syncedAt: meta?.syncedAt || null,
    // Medição começou depois do início do período: a tela avisa que o período conta a partir dela.
    measuredSince: medidoDesde && medidoDesde > diaInicio ? medidoDesde : null,
  });
};
