'use strict';

/**
 * A sincronização de uma conta que veio pelo Facebook / BM: lê o perfil pelo
 * id da conta em graph.facebook.com, nunca tenta renovar o token pelo
 * Instagram (o do BM não vence; o do perfil volta autorizando de novo) e,
 * com o token recusado, diz para reconectar pelo BM.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const banco = require('./helpers/banco');
const { sql } = banco;
const graph = require('../src/services/instagramAPI');
const accounts = require('../src/repos/accounts');
const contas = require('../src/services/contas');

beforeEach(async () => {
  await banco.limpar();
  jest.restoreAllMocks();
  jest.spyOn(require('../src/services/serieDeSeguidores'), 'registrar').mockResolvedValue(null);
});
afterAll(() => sql.end());

async function contaDoFacebook(extra = {}) {
  const [linha] = await sql`insert into accounts ${sql({ usuarioId: banco.DONO_ID, username: 'loja', igUserId: '1784001', ...extra })} returning id`;
  return accounts.update(linha.id, { accessToken: 'EAAtokenDoBM' });
}

test('lê o perfil pelo id da conta e não chama a renovação do Instagram, mesmo perto de vencer', async () => {
  const conta = await contaDoFacebook({ tokenExpiresAt: new Date(Date.now() + 2 * 86_400_000) });
  const perfil = jest.spyOn(graph, 'perfil').mockResolvedValue({ igUserId: '1784001', username: 'loja', name: 'Loja', accountType: '', avatarUrl: '', followers: 10, following: 1, postsCount: 3 });
  const renovar = jest.spyOn(graph, 'renovarToken');
  const salva = await contas.sincronizar(conta);
  expect(perfil).toHaveBeenCalledWith('EAAtokenDoBM', '1784001');
  expect(renovar).not.toHaveBeenCalled();
  expect(salva).toMatchObject({ healthStatus: 'ativa', followers: 10 });
});

test('token recusado: pede para conectar pelo BM de novo', async () => {
  const conta = await contaDoFacebook();
  const erro = new graph.GraphError({ message: 'Error validating access token: Session has expired', code: 190, error_subcode: 463 }, 400);
  jest.spyOn(graph, 'perfil').mockRejectedValue(erro);
  const renovar = jest.spyOn(graph, 'renovarToken');
  const salva = await contas.sincronizar(conta);
  expect(renovar).not.toHaveBeenCalled();
  expect(salva.healthStatus).toBe('token_invalido');
  expect(salva.lastError).toMatch(/Conectar pelo BM/);
});
