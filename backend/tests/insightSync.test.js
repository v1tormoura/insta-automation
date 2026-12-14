'use strict';

/**
 * Métricas das publicações (o botão "Atualizar" do Top posts e o ciclo de 30 min).
 *
 * O que estes testes protegem: a leitura passou a ser em paralelo e a gravação
 * em lote. Nada disso pode mudar O QUE é gravado — cada mídia com as suas
 * métricas, uma mídia repetida pela paginação sem derrubar o lote, e o tempo
 * assistido antigo mantido quando a leitura nova não o traz.
 */

const mockGet = jest.fn();
jest.mock('../src/services/instagramAPI', () => ({ get: (...a) => mockGet(...a) }));

const banco = require('./helpers/banco');
const { syncAccountInsights } = require('../src/services/insightSyncService');

const gravado = async id => (await banco.sql`select * from insights where ig_media_id = ${id}`)[0];
const espera = ms => new Promise(r => setTimeout(r, ms));
/** Faz de conta que a última leitura foi há `horas` horas. */
const envelhecerLeitura = horas => banco.sql`update insights set synced_at = now() - make_interval(hours => ${horas})`;

/** Uma conta com N mídias; a segunda página repete a última da primeira. */
function grafoFalso(n, { atraso = 0, semTempo = false } = {}) {
  const midias = Array.from({ length: n }, (_, i) => ({
    id: `m${i}`, media_type: i % 2 ? 'IMAGE' : 'VIDEO', caption: `post ${i}`,
    timestamp: '2026-10-01T12:00:00Z', like_count: i, comments_count: 1,
  }));
  const metade = Math.ceil(n / 2);
  let emVoo = 0;
  const estado = { maxSimultaneas: 0 };
  mockGet.mockImplementation(async (caminho, params) => {
    emVoo++;
    estado.maxSimultaneas = Math.max(estado.maxSimultaneas, emVoo);
    try {
      await espera(atraso);
      if (caminho === '/ig1/media') return { data: midias.slice(0, metade), paging: { next: 'pagina-2' } };
      if (caminho === 'pagina-2') return { data: midias.slice(metade - 1) };
      const id = caminho.split('/')[1];
      const i = Number(id.slice(1));
      // Uma chamada só por mídia (como o Nexora antigo): Reels já trazem o tempo assistido junto.
      const data = [{ name: 'reach', values: [{ value: 100 + i }] }, { name: 'views', values: [{ value: 500 + i }] }, { name: 'likes', values: [{ value: i }] }];
      if (params.metric.includes('ig_reels') && !semTempo) {
        data.push({ name: 'ig_reels_avg_watch_time', values: [{ value: 1000 + i }] }, { name: 'ig_reels_video_view_total_time', values: [{ value: 9000 }] });
      }
      return { data };
    } finally {
      emVoo--;
    }
  });
  return estado;
}

describe('syncAccountInsights — leitura em paralelo, gravação em lote', () => {
  let conta;
  beforeEach(async () => {
    await banco.limpar();
    mockGet.mockReset();
    const c = await banco.criarConta({ username: 'loja', igUserId: 'ig1' });
    conta = { ...c, accessToken: 'tok' };
  });

  test('grava cada mídia com as suas métricas, sem duplicar a repetida', async () => {
    grafoFalso(9);
    const r = await syncAccountInsights(conta);
    expect(r).toEqual({ synced: 9, total: 9, lidos: 9 });
    expect(await banco.sql`select count(*)::int as n from insights`).toEqual([{ n: 9 }]);

    const video = await gravado('m4');
    expect(video).toMatchObject({ accountId: conta.id, username: 'loja', mediaType: 'VIDEO', reach: 104, videoViews: 504, likeCount: 4, avgWatchTimeMs: 1004, totalWatchTimeMs: 9000 });
    const foto = await gravado('m3');
    expect(foto).toMatchObject({ mediaType: 'IMAGE', reach: 103, avgWatchTimeMs: null });
  });

  test('lê várias mídias ao mesmo tempo', async () => {
    const estado = grafoFalso(12, { atraso: 20 });
    await syncAccountInsights(conta);
    expect(estado.maxSimultaneas).toBeGreaterThan(1);
  });

  test('o tempo assistido já gravado fica quando a leitura nova não o traz', async () => {
    grafoFalso(2);
    await syncAccountInsights(conta);
    await envelhecerLeitura(2);
    grafoFalso(2, { semTempo: true });
    await syncAccountInsights(conta);
    expect((await gravado('m0')).avgWatchTimeMs).toBe(1000);
  });

  test('a lista de mídias falhando não grava nada e devolve o erro', async () => {
    mockGet.mockRejectedValue(new Error('token expirado'));
    expect(await syncAccountInsights(conta)).toEqual({ error: 'token expirado' });
    expect(await banco.sql`select count(*)::int as n from insights`).toEqual([{ n: 0 }]);
  });
});

describe('leitura resiliente, como no Nexora antigo', () => {
  let conta;
  const midia = (id, horasAtras) => ({ id, media_type: 'VIDEO', like_count: 5, comments_count: 1, timestamp: new Date(Date.now() - horasAtras * 3600_000).toISOString() });
  const metricas = (views, reach) => ({ data: [{ name: 'views', values: [{ value: views }] }, { name: 'reach', values: [{ value: reach }] }] });
  const erroGraph = (code, message) => Object.assign(new Error(message), { code });
  const doDia = async id => (await banco.sql`select views, reach from insights_do_dia where ig_media_id = ${id}`)[0];

  beforeEach(async () => {
    await banco.limpar();
    mockGet.mockReset();
    const c = await banco.criarConta({ username: 'loja', igUserId: 'ig1' });
    conta = { ...c, accessToken: 'tok', usuarioId: c.usuarioId };
  });

  test('leitura limitada pela Meta não grava 0 por cima do número certo, nem o número do dia', async () => {
    mockGet.mockImplementation(async (rota, p) => {
      if (rota === '/ig1/media') return { data: [midia('a', 200)] };
      if (p.metric.startsWith('ig_reels')) return { data: [] };
      return metricas(1000, 700);
    });
    await syncAccountInsights(conta);
    await envelhecerLeitura(2);
    const chamadas = [];
    mockGet.mockImplementation(async (rota, p) => {
      if (rota === '/ig1/media') return { data: [midia('a', 200), midia('b', 300)] };
      chamadas.push(rota);
      throw erroGraph(4, 'Application request limit reached');
    });
    const r = await syncAccountInsights(conta);
    expect(r.parada).toMatch(/limit/);
    expect(await gravado('a')).toMatchObject({ videoViews: 1000, reach: 700 });
    expect(await gravado('b')).toBeUndefined();
    expect(await doDia('a')).toEqual({ views: 1000, reach: 700 });
  });

  test('métrica recusada (código 100): pede uma por uma e fica com as que vierem', async () => {
    const pedidas = [];
    mockGet.mockImplementation(async (rota, p) => {
      if (rota === '/ig1/media') return { data: [midia('a', 1)] };
      if (p.metric.startsWith('ig_reels')) return { data: [] };
      pedidas.push(p.metric);
      if (p.metric.includes(',') || p.metric === 'total_interactions') throw erroGraph(100, 'metric not supported');
      if (p.metric === 'views') return { data: [{ name: 'views', values: [{ value: 900 }] }] };
      if (p.metric === 'reach') return { data: [{ name: 'reach', values: [{ value: 400 }] }] };
      return { data: [{ name: p.metric, values: [{ value: 2 }] }] };
    });
    await syncAccountInsights(conta);
    // Reel: as métricas do Nexora antigo e o tempo assistido, numa chamada só.
    expect(pedidas[0]).toBe('views,reach,likes,comments,shares,saved,total_interactions,ig_reels_avg_watch_time,ig_reels_video_view_total_time');
    expect(pedidas).toContain('views');
    expect(await gravado('a')).toMatchObject({ videoViews: 900, reach: 400, shareCount: 2, savedCount: 2 });
    expect(await doDia('a')).toEqual({ views: 900, reach: 400 });
  });

  test('sem `views` na resposta, o número do dia não vira o alcance', async () => {
    mockGet.mockImplementation(async (rota, p) => {
      if (rota === '/ig1/media') return { data: [midia('a', 1)] };
      if (p.metric.startsWith('ig_reels')) return { data: [] };
      return { data: [{ name: 'reach', values: [{ value: 300 }] }] };
    });
    await syncAccountInsights(conta);
    expect(await doDia('a')).toEqual({ views: null, reach: 300 });
  });

  test('post recente é lido em todo ciclo; o antigo, só depois de uma hora', async () => {
    const lidas = [];
    mockGet.mockImplementation(async (rota, p) => {
      if (rota === '/ig1/media') return { data: [midia('novo', 5), midia('velho', 24 * 30)] };
      if (p.metric.startsWith('ig_reels')) return { data: [] };
      lidas.push(rota.split('/')[1]);
      return metricas(10, 5);
    });
    await syncAccountInsights(conta);
    expect(lidas.sort()).toEqual(['novo', 'velho']);
    lidas.length = 0;
    await syncAccountInsights(conta);
    expect(lidas).toEqual(['novo']);
    await envelhecerLeitura(2);
    lidas.length = 0;
    await syncAccountInsights(conta);
    expect(lidas.sort()).toEqual(['novo', 'velho']);
  });
});

describe('uma chamada por mídia, com o grupo de métricas do Nexora antigo', () => {
  const { grupoDaMidia, _metricasDaMidia } = require('../src/services/insightSyncService');

  test('Reels (e vídeo fora do feed) pedem o tempo assistido junto; foto e carrossel, não', () => {
    expect(grupoDaMidia({ media_type: 'VIDEO', media_product_type: 'REELS' })).toBe('REELS');
    expect(grupoDaMidia({ media_type: 'VIDEO' })).toBe('REELS');
    expect(grupoDaMidia({ media_type: 'VIDEO', media_product_type: 'FEED' })).toBe('FEED');
    expect(grupoDaMidia({ media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED' })).toBe('FEED');
    expect(grupoDaMidia({ media_type: 'IMAGE' })).toBe('FEED');
  });

  test('um pedido só para o Reel, com tudo', async () => {
    mockGet.mockReset();
    mockGet.mockResolvedValue({ data: [{ name: 'views', values: [{ value: 10 }] }, { name: 'ig_reels_avg_watch_time', values: [{ value: 2500 }] }] });
    const m = await _metricasDaMidia('r1', 'tok', 'REELS');
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][1].metric).toContain('ig_reels_avg_watch_time');
    expect(m).toMatchObject({ views: 10, ig_reels_avg_watch_time: 2500 });
  });
});
