'use strict';

/**
 * Audiência dos stories.
 *
 * O que estes testes protegem: story vive 24h e some. A contagem gravada só
 * pode subir — uma coleta parcial ou um erro momentâneo não podem rebaixar o
 * total que o painel mostra, porque o número original não volta mais.
 */

const mockGet = jest.fn();
jest.mock('../src/services/instagramAPI', () => ({ get: (...a) => mockGet(...a) }));

const banco = require('./helpers/banco');
const { _gravar, _metricasGraph } = require('../src/services/storyInsightSync');

let conta;
const gravado = async id => (await banco.sql`select * from insights where ig_media_id = ${id}`)[0];

describe('_gravar — a contagem só sobe', () => {
  beforeEach(async () => {
    await banco.limpar();
    conta = await banco.criarConta({ username: 'teste' });
  });

  test('uma leitura menor não rebaixa o que já foi contado', async () => {
    await _gravar(conta, { story_id: 's1', viewers: 42, taken_at: 1787000000 });
    await _gravar(conta, { story_id: 's1', viewers: 10 });
    await _gravar(conta, { story_id: 's1', viewers: 55 });
    const s = await gravado('s1');
    expect(s.impressions).toBe(55);
    expect(s.reach).toBe(0);
    await _gravar(conta, { story_id: 's1', viewers: 3 });
    expect((await gravado('s1')).impressions).toBe(55);
  });

  test('grava como STORY, que é o que o painel soma', async () => {
    await _gravar(conta, { story_id: 's1', viewers: 5 });
    expect((await gravado('s1')).mediaType).toBe('STORY');
  });

  test('taken_at em segundos vira a data da publicação', async () => {
    await _gravar(conta, { story_id: 's1', viewers: 5, taken_at: 1787000000 });
    expect((await gravado('s1')).postedAt.getTime()).toBe(1787000000 * 1000);
  });

  test('sem taken_at, mantém desconhecida a data de publicação', async () => {
    await _gravar(conta, { story_id: 's1', viewers: 5 });
    expect((await gravado('s1')).postedAt).toBeNull();
  });

  test('audiência ausente não vira zero gravado', async () => {
    for (const viewers of [null, undefined, 'muitas', '']) {
      await expect(_gravar(conta, { story_id: 's1', viewers })).resolves.toBe(false);
    }
    // Number(null) e Number('') valem 0 — sem checagem explícita, story sem
    // audiência conhecida entraria como zero e rebaixaria o total do painel.
    expect(await gravado('s1')).toBeUndefined();
  });

  test('zero legítimo é gravado — story sem visualização existe', async () => {
    await expect(_gravar(conta, { story_id: 's1', viewers: 0 })).resolves.toBe(true);
    expect((await gravado('s1')).impressions).toBe(0);
  });

  test('valor negativo é recusado', async () => {
    await expect(_gravar(conta, { story_id: 's1', viewers: -3 })).resolves.toBe(false);
  });
});

describe('_metricasGraph — cadeia de fallback', () => {
  beforeEach(() => mockGet.mockReset());

  test('pede views primeiro (o número do app), como o Nexora antigo', async () => {
    mockGet.mockResolvedValueOnce({ data: [
      { name: 'views',   values: [{ value: 120 }] },
      { name: 'reach',   values: [{ value: 100 }] },
      { name: 'replies', values: [{ value: 2 }] },
    ]});

    const m = await _metricasGraph('s1', 'tok');
    expect(m).toEqual({ views: 120, reach: 100, replies: 2 });
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0][1].metric).toBe('views,reach,replies');
  });

  test('alcance parcial não interrompe a procura de views', async () => {
    mockGet
      .mockResolvedValueOnce({ data: [{ name: 'reach', values: [{ value: 60 }] }] })
      .mockResolvedValueOnce({ data: [{ name: 'views', values: [{ value: 112 }] }] });
    expect(await _metricasGraph('s1', 'tok')).toEqual({ reach: 60, views: 112 });
  });

  test('story com menos de 5 visualizações (código 10 "Not enough viewers") vale 0 e não derruba a conta', async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("(#10) Pas assez de spectateurs"), {
      code: 10, tecnica: '(#10) Not enough viewers for the media to show insights',
    }));
    expect(await _metricasGraph('s1', 'tok')).toEqual({ views: 0, reach: 0, poucas: true });
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  test('código 10 sem ser "poucas visualizações" (permissão) continua parando a conta', async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error('(#10) Application does not have permission for this action'), { code: 10 }));
    await expect(_metricasGraph('s1', 'tok')).rejects.toThrow(/permission/);
  });

  test('prefere total de views e trata permissão negada como erro da coleta', async () => {
    mockGet.mockResolvedValueOnce({ data: [
      { name: 'views', values: [{ value: 0 }], total_value: { value: 97 } },
    ] });
    expect(await _metricasGraph('s1', 'tok')).toEqual({ views: 97 });
    mockGet.mockRejectedValueOnce(Object.assign(new Error('Permissão recusada'), { code: 200 }));
    await expect(_metricasGraph('s2', 'tok')).rejects.toThrow('Permissão recusada');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  test('métrica recusada cai para o conjunto seguinte, não devolve vazio', async () => {
    // `replies` às vezes derruba a chamada inteira.
    mockGet
      .mockRejectedValueOnce(new Error('(#100) replies is not supported'))
      .mockResolvedValueOnce({ data: [{ name: 'views', values: [{ value: 88 }] }] });

    const m = await _metricasGraph('s1', 'tok');
    expect(m.views).toBe(88);
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  test('cai até `reach` sozinho antes de desistir (impressions só no fim)', async () => {
    mockGet
      .mockRejectedValueOnce(new Error('erro 1'))
      .mockRejectedValueOnce(new Error('erro 2'))
      .mockRejectedValueOnce(new Error('erro 3'))
      .mockRejectedValueOnce(new Error('erro 4'))
      .mockResolvedValueOnce({ data: [{ name: 'reach', values: [{ value: 30 }] }] });

    const m = await _metricasGraph('s1', 'tok');
    expect(m.reach).toBe(30);
    expect(mockGet.mock.calls.map(c => c[1].metric)).toEqual(['views,reach,replies', 'views,reach', 'views', 'impressions,reach', 'reach']);
  });

  test('todas recusadas devolve objeto vazio, não exceção', async () => {
    mockGet.mockRejectedValue(new Error('sem permissão'));
    await expect(_metricasGraph('s1', 'tok')).resolves.toEqual({});
  });

  test('resposta sem métrica nenhuma continua tentando', async () => {
    mockGet
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ name: 'reach', values: [{ value: 7 }] }] });

    const m = await _metricasGraph('s1', 'tok');
    expect(m.reach).toBe(7);
  });
});
