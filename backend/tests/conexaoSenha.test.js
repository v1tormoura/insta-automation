'use strict';

/**
 * Conectar por senha (instagrapi): login, dois fatores, código de
 * verificação, reconexão e desconexão — com o serviço Python simulado
 * (jest.mock), nunca falando com o Instagram de verdade.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/instagrapiAPI');
jest.mock('../src/services/contas', () => ({ sincronizar: jest.fn(async () => null) }));
jest.mock('../src/services/insightSyncService', () => ({ syncAccountInsights: jest.fn(async () => null) }));
jest.mock('../src/services/avatarLocal', () => ({
  fotoMudou: () => false, baixarAvatar: jest.fn(), origemDaFoto: () => '',
}));

const banco = require('./helpers/banco');
const { chamarRota } = require('./helpers/rota');
const instagrapi = require('../src/services/instagrapiAPI');
const accounts = require('../src/repos/accounts');
const conexaoSenha = require('../src/services/conexaoSenha');
const instagrapiRoutes = require('../src/routes/instagrapiRoutes');

const PERFIL = { user_id: '7777777', username: 'fulana', full_name: 'Fulana', followers: 120, following: 30, posts: 7 };
const SETTINGS = { uuids: { a: '1' }, authorization_data: { ds_user_id: '7777777' } };

beforeEach(async () => {
  await banco.limpar();
  jest.clearAllMocks();
});

describe('login', () => {
  test('sucesso direto: cria a conta, grava a sessão cifrada e o perfil', async () => {
    instagrapi.login.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    const r = await conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: ' Fulana ', password: 's3nha' });
    expect(r.status).toBe('ok');
    expect(r.account.username).toBe('fulana');
    expect(r.account.hasApiToken).toBe(true);
    expect(r.account.instagrapiSettings).toBeUndefined(); // nunca sai na API

    const [linha] = await banco.sql`select * from accounts where username = 'fulana'`;
    expect(linha.provider).toBe('instagrapi');
    expect(linha.igUserId).toBe('7777777');
    expect(linha.instagrapiSettings).toMatch(/^enc1:/); // cifrado em repouso
    const [lida] = await accounts.porIds([linha.id]);
    expect(JSON.parse(lida.instagrapiSettings)).toEqual(SETTINGS);

    // a senha foi passada ao serviço, nunca gravada em lugar nenhum
    expect(instagrapi.login).toHaveBeenCalledWith(linha.id, 'Fulana', 's3nha', null);
  });

  test('senha errada: não cria a conta, devolve mensagem em português', async () => {
    instagrapi.login.mockRejectedValue(Object.assign(new Error('bad password'), { code: 'BAD_PASSWORD' }));
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 'errada' }))
      .rejects.toThrow('Usuário ou senha incorretos.');
    const [{ n }] = await banco.sql`select count(*)::int as n from accounts`;
    expect(n).toBe(0);
  });

  test('dois fatores: fica pendente, depois completa com o código', async () => {
    instagrapi.login.mockResolvedValue({ status: 'two_factor' });
    const r1 = await conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 's3nha' });
    expect(r1.status).toBe('two_factor');
    expect(r1.account.healthStatus).toBe('token_invalido'); // ainda não confirmada

    instagrapi.statusDaSessao.mockResolvedValue({ loaded: false, pending: 'dois_fatores' });
    instagrapi.verificarDoisFatores.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    const r2 = await conexaoSenha.confirmarCodigo({ usuarioId: banco.DONO_ID, accountId: r1.account.id, code: '123 456' });
    expect(r2.status).toBe('ok');
    expect(instagrapi.verificarDoisFatores).toHaveBeenCalledWith(r1.account.id, '123456'); // sem espaço
    expect(instagrapi.codigoDeVerificacao).not.toHaveBeenCalled();
  });

  test('código de verificação (e-mail/SMS): a mesma rota chama o endpoint certo', async () => {
    instagrapi.login.mockResolvedValue({ status: 'challenge', via: 'EMAIL' });
    const r1 = await conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 's3nha' });
    expect(r1).toMatchObject({ status: 'challenge', via: 'EMAIL' });

    instagrapi.statusDaSessao.mockResolvedValue({ loaded: false, pending: 'pede_codigo' });
    instagrapi.codigoDeVerificacao.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    const r2 = await conexaoSenha.confirmarCodigo({ usuarioId: banco.DONO_ID, accountId: r1.account.id, code: '999999' });
    expect(r2.status).toBe('ok');
    expect(instagrapi.verificarDoisFatores).not.toHaveBeenCalled();
  });

  test('sem login pendente: recusa com mensagem clara', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi' });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: false, pending: null });
    await expect(conexaoSenha.confirmarCodigo({ usuarioId: banco.DONO_ID, accountId: conta.id, code: '123456' }))
      .rejects.toThrow(/Comece de novo/);
  });

  test('a mesma conta (mesmo username) reconecta em vez de duplicar', async () => {
    instagrapi.login.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    await conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 's3nha' });
    await conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 'nova-senha' });
    const [{ n }] = await banco.sql`select count(*)::int as n from accounts`;
    expect(n).toBe(1);
  });

  test('conta já conectada por outro usuário: recusa e não some a tentativa anterior', async () => {
    await banco.criarConta({ usuarioId: (await banco.criarUsuario()).id, igUserId: '7777777', provider: 'instagrapi' });
    instagrapi.login.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'fulana', password: 's3nha' }))
      .rejects.toThrow(/outro usuário/);
    const [{ n }] = await banco.sql`select count(*)::int as n from accounts where usuario_id = ${banco.DONO_ID}`;
    expect(n).toBe(0); // a tentativa (criada agora) foi descartada
  });

  test('proxy inválido é recusado antes de chamar o serviço', async () => {
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'f', password: 's', proxy: 'não é url' }))
      .rejects.toThrow(/Proxy inválido/);
    expect(instagrapi.login).not.toHaveBeenCalled();
  });

  test('proxy "cru" (sem http://) é reconhecido sozinho: host:porta:usuário:senha', async () => {
    instagrapi.login.mockResolvedValue({ status: 'ok', settings: SETTINGS, profile: PERFIL });
    await conexaoSenha.iniciarLogin({
      usuarioId: banco.DONO_ID, username: 'fulana', password: 's3nha',
      proxy: 'proxy.exemplo.com:11099:usuario-exemplo:senha-exemplo',
    });
    expect(instagrapi.login).toHaveBeenCalledWith(
      expect.any(String), 'fulana', 's3nha',
      'http://usuario-exemplo:senha-exemplo@proxy.exemplo.com:11099',
    );
  });

  test('proxy "cru" só host:porta, sem usuário/senha', () => {
    expect(conexaoSenha.proxyValido('proxy.exemplo.com:8080')).toBe('http://proxy.exemplo.com:8080');
  });

  test('proxy "cru" na ordem usuário:senha:host:porta (porta na última posição)', () => {
    expect(conexaoSenha.proxyValido('usuario:senha:proxy.exemplo.com:8080'))
      .toBe('http://usuario:senha@proxy.exemplo.com:8080');
  });

  test('proxy com usuário:senha@host:porta, só faltando o esquema', () => {
    expect(conexaoSenha.proxyValido('usuario:senha@proxy.exemplo.com:8080'))
      .toBe('http://usuario:senha@proxy.exemplo.com:8080');
  });

  test('versão do app desatualizada (instagrapi): mensagem explica que não é a senha', async () => {
    instagrapi.login.mockRejectedValue(Object.assign(new Error('x'), { code: 'NEEDS_UPGRADE' }));
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'f', password: 's' }))
      .rejects.toThrow(/não é a sua senha/);
  });

  test('código não reconhecido (UNKNOWN): mostra o texto real que o Instagram devolveu, não um genérico', async () => {
    instagrapi.login.mockRejectedValue(Object.assign(
      new Error('Suspicious login attempt blocked'), { code: 'UNKNOWN' },
    ));
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'f', password: 's' }))
      .rejects.toThrow('Suspicious login attempt blocked');
  });

  test('código não reconhecido sem nenhuma mensagem: só aí cai no texto genérico', async () => {
    instagrapi.login.mockRejectedValue(Object.assign(new Error(''), { code: 'UNKNOWN' }));
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'f', password: 's' }))
      .rejects.toThrow('O Instagram recusou o login.');
  });

  test('conta conectada pela API oficial não aceita reconectar com senha', async () => {
    const conta = await banco.criarConta({ accessToken: 'tok', igUserId: '1', provider: 'oficial' });
    await expect(conexaoSenha.iniciarLogin({ usuarioId: banco.DONO_ID, username: 'f', password: 's', accountId: conta.id }))
      .rejects.toThrow(/API oficial/);
  });
});

describe('desconectar', () => {
  test('esquece a sessão local e marca para reconectar', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS) });
    await conexaoSenha.desconectar(banco.DONO_ID, conta.id);
    expect(instagrapi.evict).toHaveBeenCalledWith(conta.id);
    const [salva] = await accounts.porIds([conta.id]);
    expect(salva).toMatchObject({ instagrapiSettings: '', healthStatus: 'token_invalido' });
  });

  test('não mexe em conta de outro provider', async () => {
    const conta = await banco.criarConta({ provider: 'oficial' });
    expect(await conexaoSenha.desconectar(banco.DONO_ID, conta.id)).toBeNull();
  });
});

describe('conferir sessão (testar conexão)', () => {
  test('sessão viva: atualiza seguidores e mantém ativa', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS), followers: 10 });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: true, pending: null });
    instagrapi.ping.mockResolvedValue({ ok: true, profile: { followers: 999, following: 5 }, settings: SETTINGS });
    const [lida] = await accounts.porIds([conta.id]);
    const r = await conexaoSenha.conferirSessao(lida);
    expect(r).toMatchObject({ healthStatus: 'ativa', followers: 999 });
    expect(instagrapi.carregarSessao).not.toHaveBeenCalled(); // já estava carregada
  });

  test('sessão descarregada (serviço reiniciou): carrega antes de confirmar', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS) });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: false, pending: null });
    instagrapi.ping.mockResolvedValue({ ok: true, profile: {}, settings: SETTINGS });
    const [lida] = await accounts.porIds([conta.id]);
    await conexaoSenha.conferirSessao(lida);
    expect(instagrapi.carregarSessao).toHaveBeenCalledWith(conta.id, SETTINGS, undefined);
  });

  test('sessão expirada: marca para reconectar, não apaga a conta', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS) });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: true, pending: null });
    instagrapi.ping.mockRejectedValue(Object.assign(new Error('expirou'), { code: 'SESSION_EXPIRED' }));
    const [lida] = await accounts.porIds([conta.id]);
    const r = await conexaoSenha.conferirSessao(lida);
    expect(r.healthStatus).toBe('token_invalido');
    expect(r.lastError).toMatch(/conecte de novo/);
  });

  test('erro transitório (rede): não mexe na saúde da conta', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS), healthStatus: 'ativa' });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: true, pending: null });
    instagrapi.ping.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'NETWORK' }));
    const [lida] = await accounts.porIds([conta.id]);
    const r = await conexaoSenha.conferirSessao(lida);
    expect(r.healthStatus).toBe('ativa');
  });
});

describe('rotas', () => {
  test('POST /login devolve 400 com a mensagem em caso de erro', async () => {
    instagrapi.login.mockRejectedValue(Object.assign(new Error('x'), { code: 'BAD_PASSWORD' }));
    const { code, corpo } = await chamarRota(instagrapiRoutes, 'post', '/login', {
      user: { id: banco.DONO_ID }, body: { username: 'f', password: 'errada' },
    });
    expect(code).toBe(400);
    expect(corpo.error).toBe('Usuário ou senha incorretos.');
  });

  test('DELETE /:accountId desconecta pela rota', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi' });
    const { code, corpo } = await chamarRota(instagrapiRoutes, 'delete', '/:accountId', {
      user: { id: banco.DONO_ID }, params: { accountId: conta.id },
    });
    expect(code).toBe(200);
    expect(corpo).toEqual({ success: true });
    expect(instagrapi.evict).toHaveBeenCalledWith(conta.id);
  });

  test('POST /:accountId/testar devolve a conta atualizada', async () => {
    const conta = await banco.criarConta({ provider: 'instagrapi', instagrapiSettings: JSON.stringify(SETTINGS) });
    instagrapi.statusDaSessao.mockResolvedValue({ loaded: true, pending: null });
    instagrapi.ping.mockResolvedValue({ ok: true, profile: {}, settings: SETTINGS });
    const { code, corpo } = await chamarRota(instagrapiRoutes, 'post', '/:accountId/testar', {
      user: { id: banco.DONO_ID }, params: { accountId: conta.id },
    });
    expect(code).toBe(200);
    expect(corpo).toMatchObject({ success: true });
  });
});
