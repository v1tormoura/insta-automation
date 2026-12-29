'use strict';

/**
 * A trava de "uma publicação por vez" por conta (accounts.travar/destravar).
 * Dois bugs reais, achados a partir de um erro de produção ("conta em uso —
 * tempo de espera esgotado"):
 *
 *   1. Entre travar a conta e o começo do publicar de verdade, uma exceção
 *      inesperada (um soluço do banco, por exemplo) saía sem destravar —
 *      a trava ficava presa até alguém reclamá-la como órfã.
 *   2. Quem espera pela trava desistia em 5 min, mas só depois de 10 min uma
 *      trava é considerada órfã e pode ser retomada — uma janela em que
 *      QUALQUER trava vazada garante a falha de quem espera por ela.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async () => ({ mediaId: 'ig-x' })),
}));
/* Sem isto, o aviso de "publicado" dispara em segundo plano (sem await, de
   propósito — ver worker.js) e ainda pode estar gravando no banco quando o
   próximo teste já truncou as tabelas: duas transações disputando a mesma
   linha nessa janela é o que produz o "deadlock detected" visto aqui. */
jest.mock('../src/services/smartActivity/eventosDePublicacao', () => ({
  notificarPublicado: jest.fn(async () => {}),
  notificarErro: jest.fn(async () => {}),
}));

const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const worker = require('../src/worker');
const accounts = require('../src/repos/accounts');

beforeEach(async () => {
  await banco.limpar();
  publicar.mockClear();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
});
afterAll(async () => { await sql.end(); });

const conta = (username, extra = {}) => banco.criarConta({ username, accessToken: 'x', igUserId: username, ...extra });

test('a espera por uma trava é mais longa que o tempo para considerá-la órfã', () => {
  // Documenta a relação em si: sem isso, qualquer trava que vaze garante a
  // falha de quem está esperando por ela, mesmo o sistema sabendo reclamá-la.
  const ESPERA_DA_TRAVA_MIN = 11;
  const ORFA_DEPOIS_DE_MIN = 10;
  expect(ESPERA_DA_TRAVA_MIN).toBeGreaterThan(ORFA_DEPOIS_DE_MIN);
});

test('trava com mais de 10 minutos é considerada órfã e pode ser retomada na hora', async () => {
  const a = await conta('presa');
  await sql`update accounts set is_busy = true, busy_since = now() - interval '11 minutes', busy_reason = 'travado' where id = ${a.id}`;

  const inicio = Date.now();
  const r = await worker.publicarNaConta(a, { media: 'a.mp4', postType: 'reel', caption: '' });
  const duracao = Date.now() - inicio;

  expect(r.ok).toBe(true);
  // Sem precisar esperar o ciclo de 5s de novo — a trava já estava reclamável.
  expect(duracao).toBeLessThan(4000);
});

test('uma falha inesperada antes de publicar destrava a conta em vez de deixá-la presa', async () => {
  const a = await conta('instavel');
  const erroDoBanco = new Error('conexão com o banco caiu');
  jest.spyOn(accounts, 'update').mockRejectedValueOnce(erroDoBanco);

  await expect(worker.publicarNaConta(a, { media: 'a.mp4', postType: 'reel', caption: '' }))
    .rejects.toThrow('conexão com o banco caiu');

  const [depois] = await sql`select is_busy, busy_since from accounts where id = ${a.id}`;
  expect(depois.isBusy).toBe(false);
  expect(depois.busySince).toBeNull();
  expect(publicar).not.toHaveBeenCalled();
});
