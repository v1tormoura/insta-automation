'use strict';

/**
 * O worker publica cada conta pelo caminho certo: API oficial para contas
 * `provider: 'oficial'` (o padrão), instagrapi para `provider: 'instagrapi'`
 * — nunca os dois para a mesma conta, nunca a oficial tentando publicar numa
 * conta conectada por senha.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({ publicar: jest.fn(async () => ({ mediaId: 'oficial-1' })) }));
jest.mock('../src/services/publicarInstagrapi', () => ({
  publicar: jest.fn(async () => ({ mediaId: 'senha-1' })),
  comentar: jest.fn(async () => 'c1'),
}));
// Efeito colateral de publicar com sucesso, sem relação com o que este
// arquivo testa (qual publicador cada provider usa): sem isto, a notificação
// roda em segundo plano sem await e pode terminar já no beforeEach do teste
// seguinte, disputando lock com o TRUNCATE de banco.limpar() (deadlock real,
// visto rodando a suíte inteira).
jest.mock('../src/services/smartActivity/eventosDePublicacao', () => ({ notificarPublicado: jest.fn(async () => {}) }));

const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const publicarInstagrapi = require('../src/services/publicarInstagrapi');
const worker = require('../src/worker');

beforeEach(async () => {
  await banco.limpar();
  jest.clearAllMocks();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
});
afterAll(() => sql.end());

test('conta oficial publica pelo caminho oficial, nunca pelo de senha', async () => {
  const conta = await banco.criarConta({ username: 'a', accessToken: 'x', igUserId: '1', provider: 'oficial' });
  const r = await worker.publicarNaConta(conta, { postType: 'reel', media: 'a.mp4', caption: 'oi' });
  expect(r).toMatchObject({ ok: true, mediaId: 'oficial-1' });
  expect(publicar).toHaveBeenCalledTimes(1);
  expect(publicarInstagrapi.publicar).not.toHaveBeenCalled();
});

test('conta por senha publica pelo instagrapi, nunca pelo oficial', async () => {
  const conta = await banco.criarConta({ username: 'b', igUserId: '2', provider: 'instagrapi' });
  const r = await worker.publicarNaConta(conta, { postType: 'reel', media: 'a.mp4', caption: 'oi' });
  expect(r).toMatchObject({ ok: true, mediaId: 'senha-1' });
  expect(publicarInstagrapi.publicar).toHaveBeenCalledTimes(1);
  expect(publicar).not.toHaveBeenCalled();
});

test('conta sem provider gravado (padrão da coluna) cai no caminho oficial', async () => {
  const conta = await banco.criarConta({ username: 'c', accessToken: 'x', igUserId: '3' });
  expect(conta.provider).toBe('oficial');
  await worker.publicarNaConta(conta, { postType: 'reel', media: 'a.mp4' });
  expect(publicar).toHaveBeenCalledTimes(1);
  expect(publicarInstagrapi.publicar).not.toHaveBeenCalled();
});
