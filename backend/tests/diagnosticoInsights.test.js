'use strict';

/** Diagnóstico dos números do Instagram: Meta agora × guardado × calculado, por conta. */

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '0'.repeat(63) + '1';

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../src/services/instagramAPI', () => ({ get: (...a) => mockGet(...a), post: (...a) => mockPost(...a) }));

const banco = require('./helpers/banco');
const { sql } = banco;
const { etiqueta } = require('../src/services/periodoDeMetricas');
const diag = require('../src/services/diagnosticoInsights');

beforeEach(async () => { await banco.limpar(); mockGet.mockReset(); mockPost.mockReset(); });
afterAll(() => sql.end());

test('mostra o que a Meta diz agora, o que está guardado e o que foi calculado', async () => {
  const c = await banco.criarConta({ username: 'ana', igUserId: 'ig1', accessToken: 'tok', healthStatus: 'ativa', followers: 120 });
  const ontem = etiqueta(new Date(Date.now() - 86_400_000));
  await sql`insert into seguidores_do_dia ${sql({ accountId: c.id, dia: ontem, username: 'ana', seguidores: 100, seguindo: 1, publicacoes: 3 })}`;
  await sql`insert into insights ${sql({ accountId: c.id, username: 'ana', igMediaId: 'p1', mediaType: 'VIDEO', videoViews: 900, reach: 500, postedAt: new Date(Date.now() - 3 * 86_400_000), syncedAt: new Date() })}`;
  await sql`insert into insights_do_dia ${sql({ accountId: c.id, igMediaId: 'p1', dia: ontem, usuarioId: banco.DONO_ID, views: 600, reach: 400, primeirasViews: 500, primeiroAlcance: 300 })}`;

  mockGet.mockImplementation(async (rota, p) => {
    if (rota === '/ig1/stories') return { data: [{ id: 's1', media_type: 'IMAGE', timestamp: new Date().toISOString() }] };
    if (rota === '/s1/insights') {
      if (p.metric === 'views,reach') throw Object.assign(new Error('Invalid metric'), { code: 100 });
      return { data: [{ name: 'reach', values: [{ value: 42 }] }] };
    }
    if (rota === '/p1/insights') return { data: [{ name: 'views', values: [{ value: 950 }] }, { name: 'reach', total_value: { value: 520 } }] };
    if (rota === '/ig1/content_publishing_limit') return { data: [{ quota_usage: 7, config: { quota_total: 50 } }] };
    throw new Error(`rota inesperada ${rota}`);
  });

  const r = await diag.gerar(banco.DONO_ID);
  const ana = r.contas.find(x => x.username === 'ana');
  expect(r.servidor).toHaveProperty('versao');   // a versão no ar (deploy.sh)
  expect(new Date(r.servidor.noArDesde).getTime()).toBeLessThanOrEqual(Date.now());
  expect(ana.seguidores).toMatchObject({ agora: 120, base: { dia: ontem, seguidores: 100, ganho: 20 } });
  expect(ana.posts).toMatchObject({ lidosHoje: 1, viewsGanhasHoje: 300 });
  expect(ana.melhorPost).toMatchObject({ igMediaId: 'p1', publicadoHoje: false, viewsUsadas: 900, ganhoCalculado: 300 });
  expect(ana.melhorPost.metaAgora).toMatchObject({ pedido: 'views,reach', meta: { views: 950, reach: 520 } });
  expect(ana.melhorPost.numerosDoDia[0]).toMatchObject({ dia: ontem, views: 600 });
  expect(ana.stories.noArAgora).toBe(1);
  expect(ana.stories.itens[0].metaAgora.pedido).toBe('impressions,reach');
  expect(ana.stories.itens[0].metaAgora.recusas[0]).toMatch(/^views,reach: 100 Invalid metric/);
  expect(ana.stories.itens[0].salvo).toBeNull();

  // Envios: a cota que a Meta diz agora, por conta.
  expect(r.envios.porConta[0]).toMatchObject({ username: 'ana', cotaNaMeta: { quota_usage: 7 } });
  expect(Array.isArray(r.envios.fila)).toBe(true);
});

test('envios: os últimos posts com o erro exato e os envios ativos', async () => {
  const c = await banco.criarConta({ username: 'ana', igUserId: 'ig1', accessToken: 'tok', healthStatus: 'ativa' });
  const job = await banco.criarJob({ accountIds: [c.id], name: 'Lote 1', status: 'waiting_interval' });
  await banco.criarPost({ jobId: job.id, accountIds: [c.id], status: 'erro', error: '@ana: A mídia não pôde ser baixada' });
  mockGet.mockImplementation(async rota => {
    if (rota === '/ig1/stories') return { data: [] };
    return { data: [{ quota_usage: 0 }] };
  });
  const r = await diag.gerar(banco.DONO_ID);
  expect(r.envios.ultimos[0]).toMatchObject({ status: 'erro', error: '@ana: A mídia não pôde ser baixada' });
  expect(r.envios.ativos[0]).toMatchObject({ name: 'Lote 1', status: 'waiting_interval', contas: 1 });
});

test('erro da Meta na lista de stories aparece no relatório, sem derrubar o resto', async () => {
  await banco.criarConta({ username: 'bia', igUserId: 'ig2', accessToken: 'tok', healthStatus: 'ativa' });
  mockGet.mockImplementation(async () => { throw Object.assign(new Error('Application request limit reached'), { code: 4 }); });
  const r = await diag.gerar(banco.DONO_ID);
  expect(r.contas[0].stories.erroNaLista).toMatch(/^4 Application request limit/);
});

describe('teste real: a Meta baixa uma foto deste servidor?', () => {
  const config = require('../src/config');
  const reserva = require('../src/services/enderecoReserva');
  let antes;
  beforeEach(() => {
    antes = { publicUrl: config.publicUrl, resolve4: reserva._deps.resolve4, fetch: global.fetch };
    config.publicUrl = 'https://painel.exemplo/api';
    reserva._cache.clear();
    reserva._deps.resolve4 = async () => ['54.38.1.2'];
    diag._espera.ms = 1;
    // O próprio servidor baixa pelos dois endereços.
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(2624) }));
  });
  afterEach(() => {
    config.publicUrl = antes.publicUrl;
    reserva._deps.resolve4 = antes.resolve4;
    global.fetch = antes.fetch;
  });

  test('pelo domínio ERROR, pelo IP FINISHED — nada é publicado', async () => {
    await banco.criarConta({ username: 'ana', igUserId: 'ig1', accessToken: 'tok', healthStatus: 'ativa' });
    mockPost.mockImplementation(async (rota, campos) => ({ id: campos.image_url.startsWith('http://54.38.1.2/') ? 'CIP' : 'CDOM' }));
    mockGet.mockImplementation(async rota => (rota === '/CIP' ? { status_code: 'FINISHED' } : { status_code: 'ERROR', status: 'Error: 2207052' }));

    const r = await diag.testeDaMeta(banco.DONO_ID);
    expect(r.conta).toBe('ana');
    expect(r.dominio).toMatchObject({ estado: 'ERROR', status: 'Error: 2207052', servidorBaixa: { ok: true } });
    expect(r.dominio.url).toMatch(/^https:\/\/painel\.exemplo\/api\/uploads\/diagnostico\/teste-meta\.jpg\?t=\d+$/);
    expect(r.ip).toMatchObject({ estado: 'FINISHED' });
    expect(r.ip.url).toMatch(/^http:\/\/54\.38\.1\.2\/api\/uploads\/diagnostico\/teste-meta\.jpg\?t=/);
    expect(mockPost.mock.calls.map(c => c[0])).toEqual(['/ig1/media', '/ig1/media']);   // nenhum media_publish
    expect(require('fs').existsSync(require('path').resolve(__dirname, '../uploads/diagnostico/teste-meta.jpg'))).toBe(true);
  });

  test('conta com token ruim: testa com a próxima', async () => {
    await banco.criarConta({ username: 'aaa', igUserId: 'igA', accessToken: 'tok', healthStatus: 'ativa' });
    await banco.criarConta({ username: 'bbb', igUserId: 'igB', accessToken: 'tok', healthStatus: 'ativa' });
    mockPost.mockImplementation(async rota => {
      if (rota === '/igA/media') throw Object.assign(new Error('Error validating access token: Session has expired'), { code: 190 });
      return { id: 'C1' };
    });
    mockGet.mockImplementation(async () => ({ status_code: 'FINISHED' }));
    const r = await diag.testeDaMeta(banco.DONO_ID);
    expect(r).toMatchObject({ conta: 'bbb', dominio: { estado: 'FINISHED' }, ip: { estado: 'FINISHED' } });
  });

  test('sem conta conectada: diz isso', async () => {
    expect(await diag.testeDaMeta(banco.DONO_ID)).toEqual({ erro: 'Nenhuma conta conectada para testar.' });
  });
});
