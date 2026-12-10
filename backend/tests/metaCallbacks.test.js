'use strict';

/** Desautorização e exclusão de dados: só com signed_request válido. */

const crypto = require('crypto');
const { _abrir } = require('../src/routes/metaCallbacksRoutes');

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function assinar(payload, segredo) {
  const p = b64u(JSON.stringify(payload));
  return `${b64u(crypto.createHmac('sha256', segredo).update(p).digest())}.${p}`;
}

test('abre o pedido assinado por um dos apps', () => {
  const sr = assinar({ user_id: '1784', algorithm: 'HMAC-SHA256' }, 'segredo-2');
  expect(_abrir(sr, ['segredo-1', 'segredo-2'])).toMatchObject({ user_id: '1784' });
});

test('recusa assinatura errada ou pedido malformado', () => {
  expect(_abrir(assinar({ user_id: '1' }, 'outro'), ['segredo'])).toBeNull();
  expect(_abrir('lixo', ['segredo'])).toBeNull();
  expect(_abrir('', ['segredo'])).toBeNull();
});

test('o segredo de um app privado só pode desautorizar contas desse app', async () => {
  process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';
  const banco = require('./helpers/banco');
  const apps = require('../src/repos/metaApps');
  const { chamarRota } = require('./helpers/rota');
  const rotas = require('../src/routes/metaCallbacksRoutes');
  await banco.limpar();
  const usuario = await banco.criarUsuario();
  const appPrivado = await apps.criar({ name: 'Privado', appId: '10', appSecret: 'privado' }, usuario.id);
  const compartilhado = await apps.criar({ name: 'Compartilhado', appId: '20', appSecret: 'compartilhado' });
  const conta = await banco.criarConta({ igUserId: '1784', metaAppId: compartilhado.id, accessToken: 'token' });
  const desautorizar = segredo => chamarRota(rotas, 'post', '/deauthorize', {
    body: { signed_request: assinar({ user_id: conta.igUserId }, segredo) },
  });
  expect(appPrivado.usuarioId).toBe(usuario.id);
  expect((await desautorizar('privado')).code).toBe(200);
  const [depoisDoAppErrado] = await banco.sql`select access_token from accounts where id = ${conta.id}`;
  expect(depoisDoAppErrado.accessToken).toBe('token');
  expect((await desautorizar('compartilhado')).code).toBe(200);
  const [depoisDoAppCerto] = await banco.sql`select access_token from accounts where id = ${conta.id}`;
  expect(depoisDoAppCerto.accessToken).toBe('');
});
