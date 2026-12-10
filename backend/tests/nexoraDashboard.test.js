'use strict';

/**
 * Dashboard no formato do Nexora antigo (controllers/nexoraController.js).
 *
 * O que quebraria calado:
 *   contar linha de post    → uma mídia que saiu em 3 contas contaria 1
 *   falha da conta que saiu → post `parcial` contaria falha também na conta que publicou
 *   lead repetido           → o mesmo lead entrando 2 vezes viraria 2 leads
 *   ranking aberto          → usuário comum veria as views de todo mundo
 */

const banco = require('./helpers/banco');
const { getNexora, getVendas, getRankingUsuarios } = require('../src/controllers/nexoraController');
const { getDashboard } = require('../src/controllers/dashboardController');

function resposta() {
  return {
    code: 200,
    body: undefined,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
const chamar = async (fn, usuario) => {
  const res = resposta();
  await fn(await banco.req({}, usuario), res);
  return res;
};

const agora = () => new Date().toISOString();
const DIA = 86_400_000;

beforeEach(() => banco.limpar());

describe('GET /dashboard/nexora', () => {
  test('publicações e falhas contadas por conta, e o resto dos blocos no formato do Nexora', async () => {
    const a = await banco.criarConta({ username: 'boa', healthStatus: 'ativa', followers: 1000, accessToken: 't', igUserId: '1' });
    const b = await banco.criarConta({ username: 'tambem', healthStatus: 'ativa', followers: 500, accessToken: 't', igUserId: '2' });
    const ban = await banco.criarConta({ username: 'banida', healthStatus: 'banida' });

    // Uma mídia no ar em duas contas = 2 publicações.
    await banco.criarPost({ status: 'concluido', accountIds: [a.id, b.id], midiasPublicadas: banco.sql.json([{ accountId: a.id, em: agora() }, { accountId: b.id, em: agora() }]) });
    // Parcial: saiu em `a`, falhou em `ban` → 1 publicação e 1 falha (não 2).
    await banco.criarPost({ status: 'parcial', accountIds: [a.id, ban.id], midiasPublicadas: banco.sql.json([{ accountId: a.id, em: agora() }]) });
    await banco.sql`insert into insights ${banco.sql({ accountId: a.id, igMediaId: 'm1', mediaType: 'VIDEO', postedAt: new Date(), videoViews: 900, likeCount: 90, permalink: 'https://x/p/1' })}`;
    await banco.sql`insert into insights ${banco.sql({ accountId: b.id, igMediaId: 'm2', mediaType: 'VIDEO', postedAt: new Date(), videoViews: 300, likeCount: 10 })}`;

    const { body: d } = await chamar(getNexora);

    expect(d.accounts).toMatchObject({ total: 3, active: 2, followers: 1500 });
    expect(d.daily).toHaveLength(14);
    expect(d.daily.at(-1)).toMatchObject({ published: 3, failed: 1 });
    expect(d.jobs).toMatchObject({ publishedToday: 3, errorsToday: 1, successRate7d: 75 });
    expect(d.forecast.daily).toHaveLength(7);

    expect(d.ranking.map(r => r.username)).toEqual(expect.arrayContaining(['boa', 'tambem']));
    const boa = d.ranking.find(r => r.username === 'boa');
    expect(boa).toMatchObject({ avgViews: 900, avgLikes: 90, posts: 1, engagementRate: 9 });
    expect(d.topPosts[0]).toMatchObject({ igMediaId: 'm1', views: 900, username: 'boa' });

    const saude = Object.fromEntries(d.health.map(h => [h.accountId, h]));
    expect(saude[ban.id]).toMatchObject({ level: 'critical', reasons: [{ code: 'access' }] });
    expect(saude[a.id].level).toBe('good');
  });

  test('previsão usa o horário real da fila e conta cada conta do envio', async () => {
    const a = await banco.criarConta({ username: 'a' });
    const b = await banco.criarConta({ username: 'b' });
    const job = await banco.criarJob({ accountIds: [a.id, b.id], mediaFiles: ['a.mp4'], status: 'queued' });
    await banco.sql`insert into queue_jobs (name, data, run_at)
      values ('job_round', ${banco.sql.json({ jobId: job.id })}, ${new Date(Date.now() + 2 * DIA)})`;

    const { body: d } = await chamar(getNexora);
    expect(d.jobs.next24h).toBe(0);
    expect(d.forecast.daily.slice(0, 3).map(dia => dia.count)).toEqual([0, 0, 2]);
  });

  test('token vencendo e falhas seguidas viram "atenção"', async () => {
    const c = await banco.criarConta({ username: 'vence', healthStatus: 'ativa', accessToken: 't', igUserId: '1', tokenExpiresAt: new Date(Date.now() + 2 * DIA) });
    for (let i = 0; i < 3; i++) await banco.criarPost({ status: 'erro', accountIds: [c.id] });

    const { body: d } = await chamar(getNexora);
    const h = d.health.find(x => x.accountId === c.id);
    expect(h.level).toBe('warning');
    expect(h.reasons.map(r => r.code)).toEqual(expect.arrayContaining(['token', 'failures']));
    expect(h.score).toBeLessThan(100);
    expect(d.accounts.problem).toBe(1);
  });
});

describe('GET /dashboard/vendas', () => {
  test('lead repetido conta uma vez; receita só das compras', async () => {
    const uid = banco.DONO_ID;
    const ev = (etapa, lead, valor = null, criadoEm = new Date()) =>
      banco.sql`insert into funil_eventos ${banco.sql({ usuarioId: uid, etapa, lead, valor, criadoEm })}`;
    await ev('entrou', 'L1');
    await ev('entrou', 'L1');
    await ev('entrou', 'L2');
    await ev('checkout', 'L1');
    await ev('comprou', 'L1', 49.9);
    await ev('comprou', 'L3', 97, new Date(Date.now() - 2 * DIA));

    const { body: s } = await chamar(getVendas);
    expect(s.today).toEqual({ joined: 2, checkout: 1, purchased: 1, revenue: 49.9 });
    expect(s.stages).toEqual({ joined: 2, checkout: 1, purchased: 2 });
    expect(s.revenue).toBeCloseTo(146.9);
    expect(s.series).toHaveLength(7);
    expect(s.lastEventAt).not.toBeNull();
  });
});

describe('GET /dashboard/ranking-usuarios', () => {
  test('só o administrador vê', async () => {
    const comum = await banco.criarUsuario();
    const res = await chamar(getRankingUsuarios, comum);
    expect(res.code).toBe(403);
  });

  test('hoje/semana/mês = views GANHAS (como no Nexora antigo); total = número de agora; sem conta não entra', async () => {
    const fulano = await banco.criarUsuario({ nome: 'Fulano' });
    await banco.criarUsuario({ nome: 'Sem conta' });
    const c = await banco.criarConta({ usuarioId: fulano.id, username: 'f1' });
    const { etiqueta } = require('../src/services/periodoDeMetricas');
    // Post antigo: ontem 1000, hoje 1100 → ganhou 100 hoje. Story publicado hoje: conta inteiro (50).
    await banco.sql`insert into insights ${banco.sql({ accountId: c.id, igMediaId: 'velho', mediaType: 'VIDEO', postedAt: new Date(Date.now() - 60 * DIA), videoViews: 1100 })}`;
    await banco.sql`insert into insights ${banco.sql({ accountId: c.id, igMediaId: 'story', mediaType: 'STORY', postedAt: new Date(), impressions: 50 })}`;
    const dia = d => ({ accountId: c.id, usuarioId: fulano.id, dia: etiqueta(d) });
    await banco.sql`insert into insights_do_dia ${banco.sql([
      { ...dia(new Date(Date.now() - DIA)), igMediaId: 'velho', views: 1000, primeirasViews: 1000 },
      { ...dia(new Date()), igMediaId: 'velho', views: 1100, primeirasViews: 1050 },
      { ...dia(new Date()), igMediaId: 'story', views: 50, primeirasViews: 50 },
    ])}`;

    const { body: r } = await chamar(getRankingUsuarios);
    expect(r.items.map(i => i.name)).toEqual(['Fulano']);
    expect(r.items[0]).toMatchObject({ accounts: 1, today: 150, week: 150, month: 150, total: 1150 });
    expect(r.totals).toEqual({ today: 150, week: 150, month: 150, total: 1150 });
  });
});

test('Top Posts do Dashboard e a lista usam views e excluem stories', async () => {
  const c = await banco.criarConta({ username: 'medida' });
  const coletaMaisRecente = new Date('2026-01-02T13:00:00Z');
  for (const midia of [
    { igMediaId: 'reel', mediaType: 'VIDEO', videoViews: 200, syncedAt: new Date('2026-01-01T13:00:00Z') },
    { igMediaId: 'foto', mediaType: 'IMAGE', videoViews: 0, impressions: 999, syncedAt: coletaMaisRecente },
    { igMediaId: 'story', mediaType: 'STORY', videoViews: 500, impressions: 500, syncedAt: new Date() },
  ]) {
    await banco.sql`insert into insights ${banco.sql({ accountId: c.id, postedAt: new Date(), ...midia })}`;
  }
  const req = await banco.req({ query: { metric: 'views', period: '30d' } });
  const res = resposta();
  await require('../src/controllers/insightController').getInsights(req, res);
  expect(res.body.insights.map(i => i.igMediaId)).toEqual(['reel', 'foto']);
  expect(res.body.totals).toMatchObject({ views: 200, posts: 2 });
  expect(res.body.lastSync).toEqual(coletaMaisRecente);
  const { body } = await chamar(getNexora);
  expect(body.topPosts.map(p => p.igMediaId)).toEqual(['reel']);
});

test('ranking operacional do dashboard não mistura visualizações de Stories com posts', async () => {
  const c = await banco.criarConta({ username: 'medida' });
  await banco.sql`insert into insights ${banco.sql({ accountId: c.id, igMediaId: 'reel-operacional', mediaType: 'VIDEO', postedAt: new Date(), videoViews: 200 })}`;
  await banco.sql`insert into insights ${banco.sql({ accountId: c.id, igMediaId: 'story-operacional', mediaType: 'STORY', postedAt: new Date(), videoViews: 5000, impressions: 5000 })}`;

  const { body } = await chamar(getDashboard);

  expect(body.avgEngagementByAccount).toHaveLength(1);
  expect(body.avgEngagementByAccount[0]).toMatchObject({ avgViews: 200, totalViews: 200, totalPosts: 1 });
});
