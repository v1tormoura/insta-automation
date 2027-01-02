'use strict';

/**
 * Intervalo entre contas (como no Nexora antigo): o mesmo post sai numa conta
 * e, X minutos depois, na próxima — na ordem em que as contas foram escolhidas.
 *
 *   ordem do banco       → as contas vinham na ordem da consulta, não na escolhida
 *   espera muda          → minutos parada sem sinal de vida pareceria rodada travada
 *   pausar não pausa     → pausar no meio da espera precisa impedir as contas seguintes
 */

jest.mock('../src/services/conferirMidias', () => ({ conferirMidias: async () => [] })); // os arquivos daqui não existem
process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async (_conta, _post, { antesDePublicar } = {}) => {
    await antesDePublicar?.();
    return { mediaId: `ig-${Math.random().toString(36).slice(2)}` };
  }),
}));

const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const worker = require('../src/worker');
const verificacao = require('../src/services/verificacaoDoInstagram');

/* Relógio de mentira: esperar avança o tempo na hora, e guarda cada espera. */
let agora = 0;
let esperas = [];
const relogioOriginal = { ...worker._relogio };
beforeEach(async () => {
  await banco.limpar();
  publicar.mockClear();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
  agora = 1_000_000;
  esperas = [];
  worker._relogio.agora = () => agora;
  worker._relogio.esperar = async ms => { esperas.push(ms); agora += ms; };
});
afterAll(async () => { Object.assign(worker._relogio, relogioOriginal); await sql.end(); });

async function envio(contas, intervaloEntreContas) {
  const [job] = await sql`insert into jobs ${sql({
    usuarioId: banco.DONO_ID, name: 'Envio', type: 'post', status: 'queued',
    accountIds: contas.map(c => c.id), mediaFiles: ['a.mp4'], simultaneousLimit: 1, intervalMinutes: 60,
    totalRounds: 1, intervaloEntreContas,
  })} returning *`;
  return job;
}
const conta = (username, extra = {}) => banco.criarConta({ username, accessToken: 'x', igUserId: username, ...extra });
const publicadas = () => publicar.mock.calls.map(([c]) => c.username);

test('publica uma conta de cada vez, na ordem escolhida, com o intervalo entre elas', async () => {
  const [a, b, c] = [await conta('a'), await conta('b'), await conta('c')];
  const job = await envio([c, a, b], 10);

  await worker.processarRodada({ jobId: job.id });

  expect(publicadas()).toEqual(['c', 'a', 'b']);
  // 2 intervalos de 10 min, em pulsos de no máximo 30 s (sinal de vida no envio).
  expect(esperas.reduce((t, ms) => t + ms, 0)).toBe(2 * 10 * 60_000);
  expect(Math.max(...esperas)).toBeLessThanOrEqual(30_000);
});

test('com 0, as contas publicam juntas, sem esperar', async () => {
  const contas = [await conta('a'), await conta('b'), await conta('c')];
  const job = await envio(contas, 0);

  await worker.processarRodada({ jobId: job.id });

  expect(publicadas().sort()).toEqual(['a', 'b', 'c']);
  expect(esperas).toEqual([]);
});

test('pausar durante o intervalo entre posts da mesma conta impede o próximo post', async () => {
  const a = await conta('a');
  const job = await envio([a], 10);
  await sql`update jobs set media_files = ${['a.mp4', 'b.mp4']}, total_rounds = 1, simultaneous_limit = 2 where id = ${job.id}`;
  worker._relogio.esperar = async ms => {
    esperas.push(ms);
    agora += ms;
    if (esperas.length === 1) await sql`update jobs set status = 'paused' where id = ${job.id}`;
  };

  await worker.processarRodada({ jobId: job.id });

  expect(publicadas()).toEqual(['a']);
  expect(esperas).toEqual([30_000]);
});

test('pausar durante a espera impede as contas seguintes', async () => {
  const [a, b, c] = [await conta('a'), await conta('b'), await conta('c')];
  const job = await envio([a, b, c], 5);
  // Na primeira espera (depois da conta "a"), alguém pausa o envio.
  worker._relogio.esperar = async ms => {
    esperas.push(ms); agora += ms;
    if (esperas.length === 1) await sql`update jobs set status = 'paused' where id = ${job.id}`;
  };

  await worker.processarRodada({ jobId: job.id });

  expect(publicadas()).toEqual(['a']);
});

test('um teto diário antigo gravado na conta não barra as outras mídias do envio', async () => {
  const a = await conta('sem-limite', { dailyPostLimit: 1 });
  const job = await envio([a], 0);
  await sql`update jobs set media_files = ${['a.mp4', 'b.mp4']}, total_rounds = 1, simultaneous_limit = 2 where id = ${job.id}`;

  await worker.processarRodada({ jobId: job.id });

  expect(publicadas()).toEqual(['sem-limite', 'sem-limite']);
  const [atual] = await sql`select status, posts_errors from jobs where id = ${job.id}`;
  expect(atual.status).toBe('completed');
  expect(atual.postsErrors).toBe(0);
});

test('limite real da Meta pausa e retoma a mesma rodada em vez de virar erro', async () => {
  const a = await conta('meta-limit');
  const job = await envio([a], 0);
  await sql`update jobs set media_files = ${['a.mp4', 'b.mp4']}, total_rounds = 1, simultaneous_limit = 2 where id = ${job.id}`;
  publicar
    .mockResolvedValueOnce({ mediaId: 'ig-a' })
    .mockRejectedValueOnce(new Error('You have reached the maximum number of posts that can be published via the Content Publishing API'));

  await worker.processarRodada({ jobId: job.id });

  const [atual] = await sql`select status, current_round, posts_published, posts_errors from jobs where id = ${job.id}`;
  expect(atual.status).toBe('waiting_interval');
  expect(atual.currentRound).toBe(0);
  expect(atual.postsPublished).toBe(1);
  expect(atual.postsErrors).toBe(0);
  const linhas = await sql`select media, status, error from posts where job_id = ${job.id} order by media`;
  expect(linhas.map(p => p.status).sort()).toEqual(['concluido', 'pendente']);
  expect(linhas.every(p => !p.error)).toBe(true);
  const [naFila] = await sql`select count(*)::int as n from queue_jobs where name = 'job_round' and data->>'jobId' = ${job.id}`;
  expect(naFila.n).toBe(1);
});

test('verificação pendente fica registrada no post e não deixa a rodada em repetição', async () => {
  const c = await conta('challenge', { healthStatus: 'restrita', lastError: verificacao.MENSAGEM_DE_VERIFICACAO });
  const job = await envio([c], 0);

  await worker.processarRodada({ jobId: job.id });

  const linhas = await sql`select status, error from posts where job_id = ${job.id}`;
  expect(linhas).toHaveLength(1);
  expect(linhas[0].status).toBe('erro');
  expect(linhas[0].error).toMatch(/Instagram pediu verificação/);
  const [atual] = await sql`select status, posts_errors from jobs where id = ${job.id}`;
  expect(atual).toMatchObject({ status: 'completed', postsErrors: 1 });
  const [naFila] = await sql`select count(*)::int as n from queue_jobs where name = 'job_round' and data->>'jobId' = ${job.id}`;
  expect(naFila.n).toBe(0);
  expect(publicar).not.toHaveBeenCalled();
});

test('retry de post não reagenda sozinho uma conta que ainda pede verificação', async () => {
  const c = await conta('challenge', { healthStatus: 'restrita', lastError: verificacao.MENSAGEM_DE_VERIFICACAO });
  const post = await banco.criarPost({ accountIds: [c.id], status: 'pendente' });

  await worker._processarPost({ postId: post.id });

  const [atual] = await sql`select status, error from posts where id = ${post.id}`;
  expect(atual.status).toBe('erro');
  expect(atual.error).toMatch(/Instagram pediu verificação/);
  const [naFila] = await sql`select count(*)::int as n from queue_jobs where name = 'post' and data->>'postId' = ${post.id}`;
  expect(naFila.n).toBe(0);
  expect(publicar).not.toHaveBeenCalled();
});

describe('o que a tela Postar manda vira o envio', () => {
  const { createPost, _estimarDuracaoMinimaDoEnvio } = require('../src/controllers/postController');
  async function criar(body) {
    let corpo, code = 200;
    await createPost(await banco.req({ body, files: [] }), { status(c) { code = c; return this; }, json(c) { corpo = c; return this; } });
    return { code, corpo };
  }

  test('grava o intervalo entre contas pedido', async () => {
    const contas = [await conta('a'), await conta('b')];
    const midia = await banco.criarMidia();
    const r = await criar({ accounts: JSON.stringify(contas.map(c => c.id)), mediaIds: JSON.stringify([midia.id]), intervalMinutes: '30', intervaloEntreContas: '7' });
    expect(r.code).toBe(200);
    const [job] = await sql`select interval_minutes, intervalo_entre_contas from jobs where id = ${r.corpo.job.id}`;
    expect(job).toEqual({ intervalMinutes: 30, intervaloEntreContas: 7 });
  });

  test('limita posts por rodada ao número de mídias restantes', async () => {
    const contas = [await conta('a'), await conta('b')];
    const midia = await banco.criarMidia();
    const r = await criar({
      accounts: JSON.stringify(contas.map(c => c.id)),
      mediaIds: JSON.stringify([midia.id]),
      intervalMinutes: '30',
      simultaneousLimit: '50',
    });
    expect(r.code).toBe(200);
    const [job] = await sql`select simultaneous_limit from jobs where id = ${r.corpo.job.id}`;
    expect(job.simultaneousLimit).toBe(1);
  });

  test('estima todas as pausas entre posts, rodadas e contas na sequência', () => {
    const job = {
      accountIds: ['A', 'B'], mediaFiles: ['1', '2', '3'], contasPorMidia: null,
      simultaneousLimit: 2, totalRounds: 2, currentRound: 0,
      intervalMinutes: 10, intervaloEntreContas: 5, rodizioDeMidias: false,
    };
    expect(_estimarDuracaoMinimaDoEnvio(job)).toBe(15);
    expect(_estimarDuracaoMinimaDoEnvio({
      ...job, mediaFiles: ['1', '2', '3', '4', '5'], totalRounds: 3,
      rodizioDeMidias: true,
    })).toBe(26);
  });

  test('com uma conta só não se aplica; valor inválido vira 0', async () => {
    const midia = await banco.criarMidia();
    const uma = await criar({ accounts: JSON.stringify([(await conta('a')).id]), mediaIds: JSON.stringify([midia.id]), intervalMinutes: '30', intervaloEntreContas: '15' });
    const ruim = await criar({ accounts: JSON.stringify([(await conta('b')).id, (await conta('c')).id]), mediaIds: JSON.stringify([midia.id]), intervalMinutes: '30', intervaloEntreContas: 'abc' });
    const linhas = await sql`select id, intervalo_entre_contas from jobs`;
    const por = Object.fromEntries(linhas.map(l => [l.id, l.intervaloEntreContas]));
    expect(por[uma.corpo.job.id]).toBe(0);
    expect(por[ruim.corpo.job.id]).toBe(0);
  });
});
