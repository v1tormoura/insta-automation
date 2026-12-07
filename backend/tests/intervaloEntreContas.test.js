'use strict';

/**
 * Intervalo entre contas (como no Nexora antigo): o mesmo post sai numa conta
 * e, X minutos depois, na próxima — na ordem em que as contas foram escolhidas.
 *
 *   ordem do banco       → as contas vinham na ordem da consulta, não na escolhida
 *   espera muda          → minutos parada sem sinal de vida pareceria rodada travada
 *   pausar não pausa     → pausar no meio da espera precisa impedir as contas seguintes
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async () => ({ mediaId: `ig-${Math.random().toString(36).slice(2)}` })),
}));

const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const worker = require('../src/worker');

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
const conta = username => banco.criarConta({ username, accessToken: 'x', igUserId: username });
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

describe('o que a tela Postar manda vira o envio', () => {
  const { createPost } = require('../src/controllers/postController');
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
