'use strict';

/**
 * Distribuição entre as contas (Nexora antigo): todas recebem todos, rodízio,
 * em blocos, dividir (teste) e personalizada — da tela até cada publicação.
 */

jest.mock('../src/services/conferirMidias', () => ({ conferirMidias: async () => [] })); // os arquivos daqui não existem
process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async () => ({ mediaId: `ig-${Math.random().toString(36).slice(2)}` })),
}));

const d = require('../src/services/distribuicao');
const { midiasDaRodada } = require('../src/services/rodizioDeMidias');

describe('distribuir (o mesmo do Nexora antigo)', () => {
  const contas = ['A', 'B', 'C'];
  test('todas, rodízio, blocos, dividir', () => {
    expect(d.distribuir(2, contas, 'todas')).toEqual([contas, contas]);
    expect(d.distribuir(5, contas, 'rodizio')).toEqual([['A'], ['B'], ['C'], ['A'], ['B']]);
    expect(d.distribuir(6, contas, 'blocos')).toEqual([['A'], ['A'], ['B'], ['B'], ['C'], ['C']]);
    expect(d.distribuir(2, ['A', 'B', 'C', 'D'], 'dividir')).toEqual([['A', 'C'], ['B', 'D']]);
  });

  test('personalizada segue a mídia (não a posição) e vem na ordem das contas', () => {
    // Tela mandou [m0, m1, m2]; depois de ordenar ficou [m2, m0, m1].
    const r = d.contasPorMidiaDoEnvio({
      modo: 'personalizada', qtdMidias: 3, contas: ['A', 'B', 'C'],
      personalizadas: [['C', 'A'], [], undefined], indiceOriginal: i => [2, 0, 1][i],
    });
    expect(r).toEqual([['A', 'B', 'C'], ['A', 'C'], []]);
  });

  test('rodadas e publicações', () => {
    const cpm = d.distribuir(5, ['A', 'B'], 'rodizio'); // A: 3, B: 2
    expect(d.totalDeRodadas({ midias: ['1', '2', '3', '4', '5'], contasPorMidia: cpm, porRodada: 1 })).toBe(3);
    expect(d.totalDePublicacoes({ midias: ['1', '2', '3', '4', '5'], contas: ['A', 'B'], contasPorMidia: cpm })).toBe(5);
    expect(d.totalDeRodadas({ midias: ['1', '2', '3'], contasPorMidia: null, porRodada: 2 })).toBe(2);
  });

  test('a rodada: cada conta publica a SUA próxima mídia, todas juntas', () => {
    const midias = ['m1', 'm2', 'm3', 'm4'];
    const contasPorMidia = d.distribuir(4, ['A', 'B'], 'rodizio');
    const r0 = midiasDaRodada({ midias, contas: ['A', 'B'], rodada: 0, contasPorMidia });
    expect(Object.fromEntries(r0.porConta)).toEqual({ A: ['m1'], B: ['m2'] });
    const r1 = midiasDaRodada({ midias, contas: ['A', 'B'], rodada: 1, contasPorMidia });
    expect(Object.fromEntries(r1.porConta)).toEqual({ A: ['m3'], B: ['m4'] });
    expect(r1.distintas).toEqual(['m3', 'm4']);
  });
});

describe('da tela ao envio', () => {
  const banco = require('./helpers/banco');
  const { sql } = banco;
  const cotaDaApi = require('../src/services/cotaDaApi');
  const { publicar } = require('../src/services/publicar');
  const worker = require('../src/worker');
  const { createPost, salvarIntervalo, listarIntervalos, ativarIntervalo, fimDaFila } = require('../src/controllers/postController');
  const relogioOriginal = { ...worker._relogio };

  beforeEach(async () => {
    await banco.limpar();
    publicar.mockClear();
    jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
    worker._relogio.esperar = async () => {};
  });
  afterAll(async () => { Object.assign(worker._relogio, relogioOriginal); await sql.end(); });

  const conta = username => banco.criarConta({ username, accessToken: 'x', igUserId: username });
  async function chamar(fn, req) {
    let corpo, code = 200;
    await fn(await banco.req(req), { status(c) { code = c; return this; }, json(c) { corpo = c; return this; } });
    return { code, corpo };
  }

  test('rodízio: cada mídia em uma conta, e o envio publica assim', async () => {
    const [a, b] = [await conta('a'), await conta('b')];
    const midias = [await banco.criarMidia({ filename: 'm1.mp4' }), await banco.criarMidia({ filename: 'm2.mp4' }), await banco.criarMidia({ filename: 'm3.mp4' })];
    const r = await chamar(createPost, { body: {
      accounts: JSON.stringify([a.id, b.id]), mediaIds: JSON.stringify(midias.map(m => m.id)),
      intervalMinutes: '10', ordemDasMidias: 'selecao', distribuicao: 'rodizio',
    }, files: [] });
    expect(r.code).toBe(200);
    const [job] = await sql`select * from jobs where id = ${r.corpo.job.id}`;
    expect(job).toMatchObject({ distribuicao: 'rodizio', totalRounds: 2, postsTotal: 3 });
    expect(job.contasPorMidia).toEqual([[a.id], [b.id], [a.id]]);

    await worker.processarRodada({ jobId: job.id });
    expect(publicar.mock.calls.map(([c, p]) => `${c.username}:${p.media}`).sort())
      .toEqual([`a:${midias[0].filename}`, `b:${midias[1].filename}`].sort());
    const posts = await sql`select media, account_ids from posts where job_id = ${job.id} order by media`;
    expect(posts.every(p => p.accountIds.length === 1)).toBe(true);
  });

  test('personalizada: mídia sem conta fica de fora', async () => {
    const [a, b] = [await conta('a'), await conta('b')];
    const midias = [await banco.criarMidia({ filename: 'm1.mp4' }), await banco.criarMidia({ filename: 'm2.mp4' })];
    const r = await chamar(createPost, { body: {
      accounts: JSON.stringify([a.id, b.id]), mediaIds: JSON.stringify(midias.map(m => m.id)),
      intervalMinutes: '10', ordemDasMidias: 'selecao', distribuicao: 'personalizada',
      contasPorMidia: JSON.stringify([[b.id], []]),
    }, files: [] });
    const [job] = await sql`select media_files, contas_por_midia, posts_total from jobs where id = ${r.corpo.job.id}`;
    expect(job).toEqual({ mediaFiles: [midias[0].filename], contasPorMidia: [[b.id]], postsTotal: 1 });
  });

  test('sem distribuição: o de sempre (todas recebem todas)', async () => {
    const [a, b] = [await conta('a'), await conta('b')];
    const midia = await banco.criarMidia();
    const r = await chamar(createPost, { body: { accounts: JSON.stringify([a.id, b.id]), mediaIds: JSON.stringify([midia.id]), intervalMinutes: '10' }, files: [] });
    const [job] = await sql`select distribuicao, contas_por_midia, posts_total from jobs where id = ${r.corpo.job.id}`;
    expect(job).toEqual({ distribuicao: 'todas', contasPorMidia: null, postsTotal: 2 });
  });

  test('intervalos salvos: criar, ativar (um só), listar', async () => {
    const um = await chamar(salvarIntervalo, { body: { nome: 'Rápido', intervalMinutes: 15, postsCount: 5 } });
    const dois = await chamar(salvarIntervalo, { body: { nome: 'Semana', intervalMinutes: 1440 } });
    expect((await chamar(salvarIntervalo, { body: { nome: '', intervalMinutes: 5 } })).code).toBe(400);
    await chamar(ativarIntervalo, { params: { id: um.corpo.id }, body: { ativo: true } });
    await chamar(ativarIntervalo, { params: { id: dois.corpo.id }, body: { ativo: true } });
    const lista = (await chamar(listarIntervalos, {})).corpo;
    expect(lista.map(i => [i.nome, i.ativo])).toEqual([['Semana', true], ['Rápido', false]]);
  });

  test('fim da fila: depois do último envio ativo nas contas', async () => {
    const a = await conta('a');
    await sql`insert into jobs ${sql({
      usuarioId: banco.DONO_ID, name: 'Antigo', type: 'post', status: 'waiting_interval', accountIds: [a.id],
      mediaFiles: ['x.mp4', 'y.mp4', 'z.mp4'], simultaneousLimit: 1, intervalMinutes: 30, totalRounds: 3, currentRound: 1,
      nextRoundAt: new Date(Date.now() + 10 * 60_000),
    })}`;
    const r = await chamar(fimDaFila, { query: { contas: a.id } });
    expect(r.corpo.envio.nome).toBe('Antigo');
    const fim = new Date(r.corpo.fimEm).getTime();
    // próxima rodada em 10 min + 1 rodada depois dela (30 min) = ~40 min
    expect(fim - Date.now()).toBeGreaterThan(39 * 60_000);
    expect(fim - Date.now()).toBeLessThan(41 * 60_000);
  });
});
