'use strict';

/**
 * Insights como no Nexora antigo: o que as contas GANHARAM no período.
 *
 * O que estava errado (e quebraria calado de novo):
 *   foto e carrossel sem views → a sincronização pedia `impressions` (descontinuada)
 *   "visualizações hoje"       → eram as views dos posts PUBLICADOS hoje, não as ganhas
 *   "+416 seguidores hoje"     → uma foto do dia com 0 (perfil não lido) virava a base
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const banco = require('./helpers/banco');
const { sql } = banco;
const ganhos = require('../src/services/ganhosDiarios');
const { etiqueta } = require('../src/services/periodoDeMetricas');
const { getMetricasGlobais, getRankingUsuarios } = require('../src/controllers/nexoraController');

const DIA = 86_400_000;
const ontem = () => etiqueta(new Date(Date.now() - DIA));
const hoje = () => etiqueta(new Date());
const diasAtras = n => new Date(Date.now() - n * DIA);

async function chamar(fn, query = {}, usuario = null) {
  let corpo, code = 200;
  await fn(await banco.req({ query }, usuario), { status(c) { code = c; return this; }, json(c) { corpo = c; return this; } });
  return { code, corpo };
}
const conta = (username, extra = {}) => banco.criarConta({ username, accessToken: 'x', igUserId: username, healthStatus: 'ativa', ...extra });
const post = (c, igMediaId, campos) => sql`insert into insights ${sql({
  accountId: c.id, username: c.username, igMediaId, mediaType: 'VIDEO', syncedAt: new Date(), ...campos,
})}`;
const doDia = (c, igMediaId, dia, views, primeiras = views) => sql`insert into insights_do_dia ${sql({
  accountId: c.id, igMediaId, dia, usuarioId: banco.DONO_ID, views, reach: views, primeirasViews: primeiras, primeiroAlcance: primeiras,
})}`;

beforeEach(() => banco.limpar());
afterAll(() => sql.end());

describe('métricas globais (Contas conectadas)', () => {
  test('visualizações = o que cada post GANHOU hoje, não as dos posts publicados hoje', async () => {
    const c = await conta('a');
    // Post de 3 dias atrás: ontem tinha 100, agora 150 → ganhou 50 hoje.
    await post(c, 'velho', { postedAt: diasAtras(3), videoViews: 150, reach: 120 });
    await doDia(c, 'velho', ontem(), 100);
    // Publicado hoje: conta inteiro.
    await post(c, 'novo', { postedAt: new Date(), videoViews: 80, reach: 60 });
    // Sem número antes de hoje: conta a partir da primeira leitura de hoje (120 → 150).
    await post(c, 'sem-historico', { postedAt: diasAtras(10), videoViews: 150, reach: 150 });
    await doDia(c, 'sem-historico', hoje(), 150, 120);

    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g.views).toBe(50 + 80 + 30);
    expect(g.bestPost).toMatchObject({ igMediaId: 'novo', gained: 80, views: 80, username: 'a' });
    expect(g.connectedAccounts).toBe(1);
  });

  test('stories entram só no card deles', async () => {
    const c = await conta('a');
    await post(c, 'story1', { mediaType: 'STORY', postedAt: new Date(), impressions: 40, reach: 40 });
    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g.storyViews).toBe(40);
    expect(g.views).toBeNull();
  });

  test('Stories separa views acumuladas do crescimento observado no período', async () => {
    const c = await conta('story-anterior');
    await post(c, 'story-antigo', { mediaType: 'STORY', postedAt: diasAtras(1), impressions: 120 });
    await doDia(c, 'story-antigo', hoje(), 120, 120);
    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g).toMatchObject({ storyViews: 0, storyViewsObservadas: 120 });
  });

  test('alcance sem views não vira visualizações, mesmo com impressões legadas', async () => {
    const c = await conta('parcial');
    await post(c, 'parcial', { postedAt: new Date(), videoViews: 0, impressions: 900, reach: 60 });
    await ganhos.registrar([{ accountId: c.id, igMediaId: 'parcial', usuarioId: banco.DONO_ID, views: null, reach: 60 }]);
    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g).toMatchObject({ views: null, reach: 60, bestPost: null, storyViews: null });
  });

  test('seguidores: ganho = agora − a última foto antes do período; sem foto, fica vazio', async () => {
    const a = await conta('a', { followers: 416 });
    const b = await conta('b', { followers: 300 });
    await sql`insert into seguidores_do_dia ${sql({ accountId: a.id, usuarioId: banco.DONO_ID, dia: ontem(), seguidores: 400, seguindo: 10, publicacoes: 5 })}`;

    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g.followers).toBe(716);
    expect(g.followersGrowth).toBe(16); // só "a" tem foto de ontem; "b" não entra

    await sql`delete from seguidores_do_dia`;
    expect((await chamar(getMetricasGlobais, { period: 'hoje' })).corpo.followersGrowth).toBeNull();
    expect(b.id).toBeTruthy();
  });

  test('perfil não lido (tudo zerado) não vira foto do dia', async () => {
    const c = await conta('nova', { followers: 0, following: 0, postsCount: 0 });
    expect(await require('../src/services/serieDeSeguidores').registrar(c)).toBeNull();
    const [{ n }] = await sql`select count(*)::int as n from seguidores_do_dia`;
    expect(n).toBe(0);
  });

  test('avisa desde quando mede, se a medição começou depois do início do período', async () => {
    const c = await conta('a');
    await doDia(c, 'x', ontem(), 10);
    expect((await chamar(getMetricasGlobais, { period: '7d' })).corpo.measuredSince).toBe(ontem());
    expect((await chamar(getMetricasGlobais, { period: 'hoje' })).corpo.measuredSince).toBeNull();
  });
});

describe('a foto do dia', () => {
  test('número que não veio mantém o anterior; a primeira leitura do dia fica guardada', async () => {
    const c = await conta('a');
    await ganhos.registrar([{ accountId: c.id, igMediaId: 'm', usuarioId: banco.DONO_ID, views: 100, reach: 90 }]);
    await ganhos.registrar([{ accountId: c.id, igMediaId: 'm', usuarioId: banco.DONO_ID, views: 130, reach: null }]);
    const [linha] = await sql`select views, reach, primeiras_views from insights_do_dia`;
    expect(linha).toEqual({ views: 130, reach: 90, primeirasViews: 100 });
  });

  test('uma leitura menor no mesmo dia não baixa o número (views só sobem)', async () => {
    const c = await conta('a');
    await ganhos.registrar([{ accountId: c.id, igMediaId: 'm', usuarioId: banco.DONO_ID, views: 500, reach: 300 }]);
    await ganhos.registrar([{ accountId: c.id, igMediaId: 'm', usuarioId: banco.DONO_ID, views: 0, reach: 0 }]);
    const [linha] = await sql`select views, reach from insights_do_dia`;
    expect(linha).toEqual({ views: 500, reach: 300 });
  });
});

describe('leitura ruim no passado', () => {
  test('um número baixo errado ontem não vira ganho de hoje: a base é o maior antes do período', async () => {
    const c = await conta('a');
    await post(c, 'p', { postedAt: diasAtras(5), videoViews: 1050, reach: 600 });
    await doDia(c, 'p', etiqueta(diasAtras(2)), 1000);
    await doDia(c, 'p', ontem(), 0); // leitura que falhou e gravou 0
    const { corpo: g } = await chamar(getMetricasGlobais, { period: 'hoje' });
    expect(g.views).toBe(50);
  });

  test('ranking de usuários também ignora o mergulho', async () => {
    const c = await conta('a');
    await post(c, 'p', { postedAt: diasAtras(20), videoViews: 1100 });
    await doDia(c, 'p', etiqueta(diasAtras(2)), 1000);
    await doDia(c, 'p', ontem(), 0);
    await doDia(c, 'p', hoje(), 1100);
    const { corpo: r } = await chamar(getRankingUsuarios);
    expect(r.items.find(i => i.id === banco.DONO_ID)).toMatchObject({ today: 100 });
  });
});

describe('ranking de usuários por ganho', () => {
  test('hoje, 7 e 30 dias = views ganhas; total = o número de agora', async () => {
    const c = await conta('a');
    await post(c, 'p', { postedAt: diasAtras(20), videoViews: 500 });
    await doDia(c, 'p', etiqueta(diasAtras(10)), 100);
    await doDia(c, 'p', etiqueta(diasAtras(3)), 300);
    await doDia(c, 'p', hoje(), 500);

    const { corpo: r } = await chamar(getRankingUsuarios);
    const eu = r.items.find(i => i.id === banco.DONO_ID);
    expect(eu).toMatchObject({ today: 200, week: 400, month: 400, total: 500 });
  });
});

describe('a sincronização', () => {
  test('pede `views` também para foto, e grava o número do dia', async () => {
    const graph = require('../src/services/instagramAPI');
    const pedidas = [];
    const spy = jest.spyOn(graph, 'get').mockImplementation(async (rota, params) => {
      if (rota.endsWith('/media')) return { data: [{ id: 'foto1', media_type: 'IMAGE', like_count: 3, comments_count: 1, timestamp: new Date().toISOString() }] };
      pedidas.push(params.metric);
      return { data: [{ name: 'views', values: [{ value: 777 }] }, { name: 'reach', values: [{ value: 500 }] }] };
    });
    const c = await conta('a');
    await require('../src/services/insightSyncService').syncAccountInsights({ ...c, usuarioId: banco.DONO_ID });
    spy.mockRestore();

    expect(pedidas[0]).toContain('views');
    const [i] = await sql`select video_views from insights where ig_media_id = 'foto1'`;
    expect(i.videoViews).toBe(777);
    const [d] = await sql`select views, dia from insights_do_dia where ig_media_id = 'foto1'`;
    expect(d).toEqual({ views: 777, dia: hoje() });
  });
});
