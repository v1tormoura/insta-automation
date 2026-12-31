'use strict';

/**
 * O App Meta: segredo cifrado em repouso, nunca devolvido pela API, e o par
 * id × segredo sempre do MESMO app (misturar faz a Meta recusar a troca).
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const banco = require('./helpers/banco');
const metaApps = require('../src/repos/metaApps');

beforeEach(() => banco.limpar());

test('o App Secret é gravado cifrado e volta em claro só para o OAuth', async () => {
  const app = await metaApps.criar({ name: 'A', appId: '111', appSecret: 'segredo-a' });
  const [linha] = await banco.sql`select app_secret from meta_apps where id = ${app.id}`;
  expect(linha.appSecret).toMatch(/^enc1:/);
  expect(linha.appSecret).not.toContain('segredo-a');
  expect((await metaApps.credenciais(app.id)).appSecret).toBe('segredo-a');
});

test('a API nunca devolve o segredo — nem um pedaço', async () => {
  const criado = await metaApps.criar({ name: 'A', appId: '111', appSecret: 'segredo-a', instagramAppId: '222', instagramAppSecret: 'segredo-ig' });
  expect(criado.appSecret).toBe('••••••••');
  expect(criado.instagramAppSecret).toBe('••••••••');
  const [listado] = await metaApps.listar();
  expect(JSON.stringify(listado)).not.toMatch(/segredo|enc1:/);
});

test('com sub-app do Instagram, id e segredo saem dele — juntos', async () => {
  const app = await metaApps.criar({ name: 'A', appId: '111', appSecret: 's-fb', instagramAppId: '222', instagramAppSecret: 's-ig' });
  expect(await metaApps.credenciais(app.id)).toMatchObject({ appId: '222', appSecret: 's-ig' });
  const simples = await metaApps.criar({ name: 'B', appId: '333', appSecret: 's-b' });
  expect(await metaApps.credenciais(simples.id)).toMatchObject({ appId: '333', appSecret: 's-b' });
});

test('o primeiro app vira o padrão; remover o padrão promove o mais antigo', async () => {
  const a = await metaApps.criar({ name: 'A', appId: '1', appSecret: 'x' });
  const b = await metaApps.criar({ name: 'B', appId: '2', appSecret: 'y' });
  expect((await metaApps.credenciais(null)).id).toBe(a.id);
  await metaApps.definirPadrao(b.id);
  expect((await metaApps.credenciais(null)).id).toBe(b.id);
  await metaApps.remover(b.id);
  expect((await metaApps.credenciais(null)).id).toBe(a.id);
});

test('editar sem mandar segredo mantém o que estava; mandando, cifra o novo', async () => {
  const a = await metaApps.criar({ name: 'A', appId: '1', appSecret: 'velho' });
  await metaApps.atualizar(a.id, { name: 'A2', appSecret: '' });
  expect((await metaApps.credenciais(a.id)).appSecret).toBe('velho');
  await metaApps.atualizar(a.id, { appSecret: 'novo' });
  expect((await metaApps.credenciais(a.id)).appSecret).toBe('novo');
  const [linha] = await banco.sql`select app_secret from meta_apps where id = ${a.id}`;
  expect(linha.appSecret).toMatch(/^enc1:/);
});

test('a lista diz quantas contas cada app carrega e quantas estão com problema', async () => {
  const a = await metaApps.criar({ name: 'A', appId: '1', appSecret: 'x' });
  await banco.criarConta({ username: 'ok', metaAppId: a.id });
  await banco.criarConta({ username: 'ruim', metaAppId: a.id, healthStatus: 'token_invalido' });
  const [listado] = await metaApps.listar();
  expect(listado).toMatchObject({ contas: 2, comProblema: 1 });
});

/* ── O cadastro pela tela: só o app do Instagram ─────────────────────────────
   A tela pede o ID e a chave secreta do app do Instagram (Meta Developers →
   Instagram → "Configuração da API com login do Instagram"), nada da Meta. */
describe('a rota de cadastro', () => {
  const { chamarRota } = require('./helpers/rota');
  const rotas = require('../src/routes/metaAppRoutes');
  const chamar = (metodo, caminho, req = {}) => chamarRota(rotas, metodo, caminho, { user: { id: banco.DONO_ID, papel: 'admin' }, ...req });

  test('só com ID e chave do Instagram: o login usa os dois', async () => {
    const r = await chamar('post', '/', { body: { name: 'Nexora', instagramAppId: '1359535689293103', instagramAppSecret: 'chave-ig' } });
    expect(r.code).toBe(201);
    expect(r.corpo).toMatchObject({ instagramAppId: '1359535689293103', clientIdDoLogin: '1359535689293103', igSemSegredo: false });
    expect(await metaApps.credenciais(r.corpo.id)).toMatchObject({ appId: '1359535689293103', appSecret: 'chave-ig' });
  });

  test('cadastra o app principal e mantém as credenciais do Instagram separadas no OAuth', async () => {
    const { code, corpo: app } = await chamar('post', '/', {
      body: { name: 'A', appId: '10', appSecret: 'meta', instagramAppId: '20', instagramAppSecret: 'ig', loginConfigId: '30' },
    });
    expect(code).toBe(201);
    expect(app).toMatchObject({ appId: '10', instagramAppId: '20', clientIdDoLogin: '20' });
    expect(await metaApps.credenciais(app.id)).toMatchObject({ appId: '20', appSecret: 'ig', loginConfigId: '30' });

    const somenteMeta = await chamar('post', '/', { body: { name: 'B', appId: '40', appSecret: 'meta-b' } });
    expect(somenteMeta.code).toBe(201);
    expect(somenteMeta.corpo.instagramAppId).toBe('');
    expect(await metaApps.credenciais(somenteMeta.corpo.id)).toMatchObject({ appId: '40', appSecret: 'meta-b' });
  });

  test('sem ID ou sem chave do Instagram, recusa dizendo qual falta', async () => {
    expect((await chamar('post', '/', { body: { name: 'X', instagramAppSecret: 's' } })).corpo.error).toMatch(/ID do app do Instagram/);
    expect((await chamar('post', '/', { body: { name: 'X', instagramAppId: '1' } })).corpo.error).toMatch(/Chave secreta do app do Instagram/);
  });

  test('URL de login: aceita colar, recusa texto que não é URL, aceita apagar', async () => {
    const colada = 'https://www.facebook.com/dialog/oauth?client_id=1&config_id=2&display=popup';
    const { code, corpo: app } = await chamar('post', '/', { body: { name: 'A', appId: '1', appSecret: 's', loginUrlTemplate: colada } });
    expect(code).toBe(201);
    expect(app.loginUrlTemplate).toBe(colada);
    expect((await metaApps.credenciaisDoFacebook(app.id, banco.DONO_ID)).loginUrlTemplate).toBe(colada);

    const invalida = await chamar('patch', '/:id', { params: { id: app.id }, body: { loginUrlTemplate: 'isso não é url' } });
    expect(invalida.code).toBe(400);
    expect(invalida.corpo.error).toMatch(/URL de login inválida/);

    const apagada = await chamar('patch', '/:id', { params: { id: app.id }, body: { loginUrlTemplate: '' } });
    expect(apagada.code).toBe(200);
    expect(apagada.corpo.loginUrlTemplate).toBe('');
  });

  test.each(['loginConfigId', 'fbLoginConfigId'])('%s com cara de chave secreta é recusado sem repetir o valor', async campo => {
    const chave = 'abcdef0123456789abcdef0123456789';
    const base = { name: 'A', appId: '1', appSecret: 's' };
    const criado = await chamar('post', '/', { body: { ...base, [campo]: chave } });
    expect(criado.code).toBe(400);
    expect(criado.corpo.error).toMatch(/só tem números/);
    expect(criado.corpo.error).not.toContain(chave);

    const { corpo: app } = await chamar('post', '/', { body: { ...base, [campo]: ' 123 ' } });
    expect((await chamar('patch', '/:id', { params: { id: app.id }, body: { [campo]: chave } })).code).toBe(400);
    expect((await chamar('patch', '/:id', { params: { id: app.id }, body: { [campo]: '' } })).corpo[campo]).toBe('');
  });

  test('editar o ID do Instagram leva junto a coluna antiga', async () => {
    const { corpo: app } = await chamar('post', '/', { body: { name: 'A', instagramAppId: '1', instagramAppSecret: 's1' } });
    await chamar('patch', '/:id', { params: { id: app.id }, body: { instagramAppId: '2', instagramAppSecret: 's2' } });
    const [linha] = await banco.sql`select app_id, instagram_app_id from meta_apps where id = ${app.id}`;
    expect(linha).toEqual({ appId: '2', instagramAppId: '2' });
    expect(await metaApps.credenciais(app.id)).toMatchObject({ appId: '2', appSecret: 's2' });
  });

  test('usuário cadastra seu app e só ele consegue gerenciar e autorizar por ele', async () => {
    const dono = await banco.criarUsuario();
    const outro = await banco.criarUsuario();
    const compartilhado = await metaApps.criar({ name: 'Compartilhado', appId: '1', appSecret: 'segredo' });
    const body = { name: 'Privado', instagramAppId: '2', instagramAppSecret: 'chave-privada' };
    const { code, corpo: app } = await chamar('post', '/', { user: dono, body });
    expect(code).toBe(201);
    expect(app.instagramAppSecret).toBe('••••••••');

    const meus = await chamar('get', '/', { user: dono, query: { gerenciar: '1' } });
    expect(meus.corpo.map(a => a.id)).toEqual([app.id]);
    const disponiveis = await chamar('get', '/', { user: outro });
    expect(disponiveis.corpo.map(a => a.id)).toEqual([compartilhado.id]);

    const conexao = require('../src/services/conexao');
    const autorizacao = await conexao.urlDeAutorizacao({ usuarioId: dono.id });
    expect(new URL(autorizacao.url).searchParams.get('client_id')).toBe('2');
    expect(await conexao.urlDeAutorizacao({ usuarioId: outro.id, metaAppId: app.id })).toBeNull();
    expect((await metaApps.credenciais(null, outro.id)).id).toBe(compartilhado.id);

    for (const [metodo, caminho] of [['patch', '/:id'], ['post', '/:id/set-default'], ['delete', '/:id']]) {
      const resultado = await chamar(metodo, caminho, { user: outro, params: { id: app.id }, body });
      expect(resultado.code).toBe(404);
    }
  });

  test('quem não é admin vê o ID do Instagram, que é o que o login usa', async () => {
    await metaApps.criar({ name: 'Antigo', appId: '111', appSecret: 's', instagramAppId: '222', instagramAppSecret: 'si' });
    const r = await chamarRota(rotas, 'get', '/', { user: { id: banco.DONO_ID, papel: 'usuario' } });
    expect(r.corpo[0]).toEqual({
      id: expect.any(String), name: 'Antigo', appId: '222', clientIdDoLogin: '222', isDefault: true,
      // Conectar pelo Facebook/BM sai pelo app da Meta (111), não pelo do Instagram.
      temAppDoFacebook: true, fbAppId: '111',
    });
  });
});
