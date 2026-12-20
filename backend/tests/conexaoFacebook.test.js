'use strict';

/**
 * Conectar pelo Facebook / Business Manager: o token do Facebook enxerga as
 * Páginas (próprias e do BM), cada Página traz a sua conta do Instagram, e
 * cada conta vira uma linha em `accounts` falando com graph.facebook.com.
 *
 * A Meta é simulada por um `fetch` falso que responde pelo caminho da URL.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';
process.env.FRONTEND_URL = 'https://painel.exemplo.com';
process.env.JWT_SECRET = 'chave-de-teste-isolado-do-login-unificado';

jest.mock('../src/services/contas', () => ({ sincronizar: jest.fn(async () => null) }));
jest.mock('../src/services/insightSyncService', () => ({ syncAccountInsights: jest.fn(async () => null) }));

const banco = require('./helpers/banco');
const { chamarRota } = require('./helpers/rota');
const graph = require('../src/services/instagramAPI');
const metaApps = require('../src/repos/metaApps');
const conexoes = require('../src/repos/conexoesFacebook');
const fb = require('../src/services/conexaoFacebook');
const conexao = require('../src/services/conexao');
const { signState } = require('../src/services/csrfState');
const oauthRoutes = require('../src/routes/oauthRoutes');
const { sign } = require('jsonwebtoken');
const { jwtSecret } = require('../src/config');

function cabecalhoDoDono() {
  return { authorization: 'Bearer ' + sign({ sub: banco.DONO_ID }, jwtSecret) };
}

const ig = (id, username, extra = {}) => ({ id, username, name: username.toUpperCase(), followers_count: 100, follows_count: 5, media_count: 9, ...extra });

/** O que a Meta "tem": Páginas do perfil, BMs e as Páginas de cada BM. */
let meta;
function metaPadrao() {
  return {
    eu: { id: 'su-1', name: 'Robô do BM' },
    debug: { is_valid: true, type: 'SYSTEM_USER', expires_at: 0, scopes: fb.ESCOPOS },
    paginas: [
      { id: 'P1', name: 'Loja Um', instagram_business_account: ig('1784001', 'loja.um') },
      { id: 'P2', name: 'Página sem Instagram' },
    ],
    paginas2: [{ id: 'P3', name: 'Loja Três', instagram_business_account: ig('1784003', 'loja.tres') }],
    negocios: [{ id: 'B1', name: 'Meu BM' }],
    atribuidas: [ig('1784005', 'loja.cinco')],
    doBM: {
      B1: [
        { id: 'P4', name: 'Loja Quatro', instagram_business_account: ig('1784004', 'loja.quatro') },
        { id: 'P1', name: 'Loja Um', instagram_business_account: ig('1784001', 'loja.um') },
      ],
    },
    clientesFalham: true,
    negociosFalham: false,
  };
}

const chamadas = [];
function responder(corpo, status = 200) {
  return { ok: status < 400, status, headers: { get: () => null }, text: async () => JSON.stringify(corpo) };
}

beforeEach(async () => {
  await banco.limpar();
  meta = metaPadrao();
  chamadas.length = 0;
  global.fetch = jest.fn(async (endereco, opcoes = {}) => {
    const url = new URL(String(endereco));
    chamadas.push({ url, metodo: opcoes.method || 'GET' });
    const caminho = url.pathname.replace(/^\/v[\d.]+/, '');
    const token = url.searchParams.get('access_token');
    if (url.hostname !== 'graph.facebook.com') return responder({ error: { message: `host inesperado ${url.hostname}` } }, 400);
    if (caminho === '/oauth/access_token' && url.searchParams.get('code')) return responder({ access_token: 'EAAcurto' });
    if (caminho === '/oauth/access_token') return responder({ access_token: 'EAAlongo', expires_in: 5184000 });
    if (caminho === '/debug_token') return responder({ data: { ...meta.debug, app_id: '999' } });
    if (!/^EAA/.test(token || '')) return responder({ error: { message: 'Invalid OAuth access token', code: 190 } }, 400);
    if (caminho === '/me') return responder(meta.eu);
    if (caminho === '/me/accounts') {
      if (url.searchParams.get('after') === 'pg2') return responder({ data: meta.paginas2 });
      return responder({ data: meta.paginas, paging: { next: 'https://graph.facebook.com/v25.0/me/accounts?after=pg2&access_token=' + token } });
    }
    if (caminho === '/me/assigned_instagram_accounts') return responder({ data: meta.atribuidas });
    if (caminho === '/me/businesses') {
      return meta.negociosFalham ? responder({ error: { message: 'Requires business_management permission', code: 200 } }, 400) : responder({ data: meta.negocios });
    }
    const doBM = caminho.match(/^\/(\w+)\/(owned_pages|client_pages)$/);
    if (doBM) {
      if (doBM[2] === 'client_pages' && meta.clientesFalham) return responder({ error: { message: 'Unsupported get request', code: 100 } }, 400);
      return responder({ data: doBM[2] === 'owned_pages' ? meta.doBM[doBM[1]] || [] : [] });
    }
    const conta = caminho.match(/^\/(\d+)$/);
    if (conta) return responder({ ...ig(conta[1], 'perfil.' + conta[1]), profile_picture_url: 'https://cdn/x.jpg' });
    return responder({ error: { message: `caminho não simulado ${caminho}` } }, 400);
  });
});

async function appComFacebook(extra = {}) {
  return metaApps.criar({ name: 'App', appId: '999', appSecret: 'segredo-fb', instagramAppId: '777', instagramAppSecret: 'segredo-ig', ...extra }, banco.DONO_ID);
}

describe('cliente da API: o token escolhe o endereço', () => {
  test('token do Facebook vai para graph.facebook.com; o do Instagram, para graph.instagram.com', async () => {
    await graph.get('/me', {}, 'EAAabc');
    expect(chamadas.at(-1).url.hostname).toBe('graph.facebook.com');
    global.fetch = jest.fn(async () => responder({ id: '1' }));
    await graph.get('/me', {}, 'IGAAabc');
    expect(new URL(global.fetch.mock.calls[0][0]).hostname).toBe('graph.instagram.com');
  });

  test('perfil pelo Facebook lê a conta pelo id, não o /me (que seria o perfil do Facebook)', async () => {
    const p = await graph.perfil('EAAabc', '1784001');
    expect(chamadas.at(-1).url.pathname).toMatch(/\/1784001$/);
    expect(p).toMatchObject({ igUserId: '1784001', username: 'perfil.1784001', followers: 100, avatarUrl: 'https://cdn/x.jpg' });
    await expect(graph.perfil('EAAabc')).rejects.toThrow(/id da conta/);
  });
});

describe('URL do Login do Facebook', () => {
  test('usa o app da Meta (não o do Instagram), o redirect do painel e os escopos', async () => {
    await appComFacebook();
    const { url } = await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID });
    const u = new URL(url);
    expect(u.hostname).toBe('www.facebook.com');
    expect(u.pathname).toMatch(/\/dialog\/oauth$/);
    expect(u.searchParams.get('client_id')).toBe('999');
    expect(u.searchParams.get('redirect_uri')).toBe('https://painel.exemplo.com/oauth-callback');
    expect(u.searchParams.get('scope').split(',')).toEqual(expect.arrayContaining(['instagram_content_publish', 'pages_show_list', 'business_management']));
    expect(conexao.lerState(u.searchParams.get('state'))).toMatchObject({ alvo: 'facebook', usuarioId: banco.DONO_ID });
  });

  test('com a configuração do Login para Empresas, vai o config_id no lugar dos escopos', async () => {
    await appComFacebook({ fbLoginConfigId: 'cfg-123' });
    const u = new URL((await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID })).url);
    expect(u.searchParams.get('config_id')).toBe('cfg-123');
    expect(u.searchParams.get('scope')).toBeNull();
    expect(u.searchParams.get('prompt')).toBe('login');
  });

  test('com config_id, a URL sai SEM versão — igual à que a própria Meta mostra em Configurações; apps novos (só login unificado) recusam com "Invalid platform app" quando ela vem versionada', async () => {
    await appComFacebook({ fbLoginConfigId: 'cfg-123' });
    const { url } = await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID });
    expect(url).toMatch(/^https:\/\/www\.facebook\.com\/dialog\/oauth\?/);
  });

  test('sem config_id (app clássico, por escopo), a URL continua versionada', async () => {
    await appComFacebook();
    const { url } = await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID });
    expect(url).toMatch(new RegExp(`^https://www\\.facebook\\.com/${graph.VERSAO}/dialog/oauth\\?`));
    expect(new URL(url).searchParams.get('prompt')).toBeNull();
  });

  test('com a URL de Login Unificado colada, mostra a escolha de conta e mantém a configuração e o display', async () => {
    const colada = 'https://www.facebook.com/dialog/oauth?client_id=926948010507658&config_id=3373557296367084'
      + '&display=popup&override_default_response_type=true&redirect_uri=https%3A%2F%2Foutro.exemplo.com%2Fx'
      + '&response_type=code&state=PLACEHOLDER';
    await appComFacebook({ fbLoginConfigId: 'cfg-123', loginUrlTemplate: colada });
    const u = new URL((await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID })).url);
    expect(u.searchParams.get('client_id')).toBe('926948010507658');
    expect(u.searchParams.get('config_id')).toBe('3373557296367084');
    expect(u.searchParams.get('display')).toBe('popup');
    expect(u.searchParams.get('prompt')).toBe('login');
    expect(u.searchParams.get('redirect_uri')).toBe('https://painel.exemplo.com/oauth-callback');
    expect(conexao.lerState(u.searchParams.get('state'))).toMatchObject({ alvo: 'facebook' });
  });

  test('a configuração unificada cadastrada tem prioridade sobre um link clássico salvo', async () => {
    await appComFacebook({
      fbLoginConfigId: 'cfg-123',
      loginUrlTemplate: 'https://www.facebook.com/v25.0/dialog/oauth?client_id=999&scope=pages_show_list',
    });
    const u = new URL((await fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID })).url);
    expect(u.pathname).toBe('/dialog/oauth');
    expect(u.searchParams.get('config_id')).toBe('cfg-123');
    expect(u.searchParams.get('prompt')).toBe('login');
    expect(u.searchParams.get('scope')).toBeNull();
  });

  test('a rota do Login Unificado exige o Config ID da configuração do Facebook para Empresas', async () => {
    const app = await appComFacebook({ loginConfigId: '123456789012345' });
    const req = { headers: cabecalhoDoDono(), query: { metaAppId: app.id, modo: 'unificado' } };
    const bloqueada = await chamarRota(oauthRoutes, 'get', '/facebook/url', req);
    expect(bloqueada.code).toBe(400);
    expect(bloqueada.corpo).toEqual({ error: expect.stringContaining('Config ID do Login Unificado') });

    const classica = await chamarRota(oauthRoutes, 'get', '/facebook/url', {
      ...req, query: { metaAppId: app.id },
    });
    expect(classica.code).toBe(200);
    expect(new URL(classica.corpo.url).searchParams.has('scope')).toBe(true);
  });

  test('a rota do Login Unificado gera a URL oficial e pede a escolha entre Instagram e Facebook', async () => {
    const app = await appComFacebook({
      loginUrlTemplate: 'https://www.facebook.com/v25.0/dialog/oauth?client_id=999&config_id=123456789012345&response_type=token',
    });
    const r = await chamarRota(oauthRoutes, 'get', '/facebook/url', {
      headers: cabecalhoDoDono(), query: { metaAppId: app.id, modo: 'unificado' },
    });
    expect(r.code).toBe(200);
    const u = new URL(r.corpo.url);
    expect(u.origin + u.pathname).toBe('https://www.facebook.com/dialog/oauth');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: '999', config_id: '123456789012345',
      redirect_uri: 'https://painel.exemplo.com/oauth-callback',
      response_type: 'code', prompt: 'login', display: 'popup',
    });
    expect(u.searchParams.has('scope')).toBe(false);
    expect(conexao.lerState(u.searchParams.get('state'))).toMatchObject({ alvo: 'facebook', metaAppId: app.id });
  });

  test('a escolha explícita do Login Unificado rejeita um link de outro app', async () => {
    await appComFacebook({
      loginUrlTemplate: 'https://www.facebook.com/dialog/oauth?client_id=7777&config_id=123456789012345',
    });
    await expect(fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID, exigirUnificado: true }))
      .rejects.toThrow(/outro Meta App ID/);
  });

  test('URL de login colada inválida: erro claro em vez de travar', async () => {
    await appComFacebook({ loginUrlTemplate: 'não é uma url' });
    await expect(fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID })).rejects.toThrow(/URL de login salva/);
  });

  test('com dois apps, usa o escolhido — não o padrão — no login e na conexão guardada', async () => {
    await appComFacebook(); // o primeiro vira o padrão
    const outro = await metaApps.criar({ name: 'Automação', appId: '555', appSecret: 'segredo-555' }, banco.DONO_ID);
    const u = new URL((await fb.urlDeAutorizacao({ metaAppId: outro.id, usuarioId: banco.DONO_ID })).url);
    expect(u.searchParams.get('client_id')).toBe('555');
    expect(conexao.lerState(u.searchParams.get('state'))).toMatchObject({ alvo: 'facebook', metaAppId: outro.id });

    await fb.conectarPorToken('EAAsistema', banco.DONO_ID, { metaAppId: outro.id });
    const [c] = await conexoes.listar(banco.DONO_ID);
    expect(c).toMatchObject({ metaAppId: outro.id, appNome: 'Automação' });
    const contas = await banco.sql`select distinct meta_app_id from accounts`;
    expect(contas.map(x => x.metaAppId)).toEqual([outro.id]);
  });

  test('cadastro só com o par do Instagram: explica que falta o app da Meta', async () => {
    await metaApps.criar({ name: 'Só IG', appId: '777', appSecret: 's', instagramAppId: '777', instagramAppSecret: 's' }, banco.DONO_ID);
    await expect(fb.urlDeAutorizacao({ usuarioId: banco.DONO_ID })).rejects.toThrow(/APP DA META/);
  });
});

describe('descobrir as contas', () => {
  test('junta Páginas do perfil (com paginação) e do BM, sem repetir, e separa as sem Instagram', async () => {
    const r = await fb.descobrir('EAAtoken');
    expect(r.contas.map(c => c.username).sort()).toEqual(['loja.quatro', 'loja.tres', 'loja.um']);
    expect(r.contas.find(c => c.username === 'loja.quatro')).toMatchObject({ paginaNome: 'Loja Quatro', negocioNome: 'Meu BM' });
    expect(r.semInstagram).toEqual(['Página sem Instagram']);
    expect(r.avisos).toEqual([]); // client_pages falhando não é aviso
  });

  test('sem permissão de BM, segue com as Páginas do perfil e avisa', async () => {
    meta.negociosFalham = true;
    const r = await fb.descobrir('EAAtoken');
    expect(r.contas.map(c => c.username).sort()).toEqual(['loja.tres', 'loja.um']);
    expect(r.avisos[0]).toMatch(/Business Managers/);
  });
});

describe('conectar pelo token do usuário do sistema', () => {
  test('prévia lista as contas sem gravar nada', async () => {
    await appComFacebook();
    const r = await fb.previa('EAAsistema', banco.DONO_ID);
    expect(r.quem).toMatchObject({ nome: 'Robô do BM', tipo: 'sistema', expiraEm: null });
    expect(r.contas).toHaveLength(3);
    const [{ n }] = await banco.sql`select count(*)::int as n from accounts`;
    expect(n).toBe(0);
  });

  test('conecta todas: cada conta com o token do Facebook, a Página, o BM e a conexão guardada', async () => {
    await appComFacebook();
    const r = await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    expect(r.conectadas.sort()).toEqual(['loja.quatro', 'loja.tres', 'loja.um']);
    expect(r.semInstagram).toEqual(['Página sem Instagram']);

    const contas = await banco.sql`select * from accounts order by username`;
    expect(contas).toHaveLength(3);
    const quatro = contas.find(c => c.username === 'loja.quatro');
    expect(quatro).toMatchObject({ igUserId: '1784004', fbPageNome: 'Loja Quatro', negocioNome: 'Meu BM', healthStatus: 'ativa', tokenExpiresAt: null });
    expect(quatro.accessToken).toMatch(/^enc1:/); // cifrado em repouso
    const [lida] = await require('../src/repos/accounts').porIds([quatro.id]);
    expect(lida.accessToken).toBe('EAAsistema');

    const [c] = await conexoes.listar(banco.DONO_ID);
    expect(c).toMatchObject({ tipo: 'sistema', nome: 'Robô do BM', contas: 3, temToken: true });
    expect(JSON.stringify(c)).not.toContain('EAAsistema');
  });

  test('só as escolhidas na prévia', async () => {
    await appComFacebook();
    const r = await fb.conectarPorToken('EAAsistema', banco.DONO_ID, { igIds: ['1784003'] });
    expect(r.conectadas).toEqual(['loja.tres']);
  });

  test('não toma conta de outro usuário; a própria conta restrita continua restrita', async () => {
    await appComFacebook();
    const outro = await banco.criarUsuario();
    await banco.criarConta({ usuarioId: outro.id, username: 'loja.um', igUserId: '1784001' });
    await banco.criarConta({ username: 'loja.tres', igUserId: '1784003', healthStatus: 'restrita', lastError: 'verificação' });
    const r = await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    expect(r.ignoradas).toEqual([{ username: 'loja.um', motivo: expect.stringMatching(/outro usuário/) }]);
    expect(r.atualizadas).toEqual(['loja.tres']);
    const [tres] = await banco.sql`select * from accounts where ig_user_id = '1784003'`;
    expect(tres.healthStatus).toBe('restrita');
  });

  test('conta com token vencido volta a ativa com o token novo', async () => {
    await appComFacebook();
    await banco.criarConta({ username: 'loja.um', igUserId: '1784001', healthStatus: 'token_invalido', lastError: 'Token expirado' });
    await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    const [um] = await banco.sql`select * from accounts where ig_user_id = '1784001'`;
    expect(um).toMatchObject({ healthStatus: 'ativa', lastError: '' });
  });

  test('token que não é do Facebook é recusado com explicação', async () => {
    await expect(fb.previa('IGAAxyz', banco.DONO_ID)).rejects.toThrow(/EAA/);
  });

  test('buscar contas novas: uma Página nova no BM entra sem autorizar de novo', async () => {
    await appComFacebook();
    await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    meta.doBM.B1.push({ id: 'P5', name: 'Loja Cinco', instagram_business_account: ig('1784005', 'loja.cinco') });
    const r = await fb.buscarNovas(banco.DONO_ID);
    expect(r.conectadas).toEqual(['loja.cinco']);
    expect(r.atualizadas).toHaveLength(3);
  });
});

describe('Login do Facebook (retorno com código)', () => {
  test('troca o código, guarda o token de 60 dias e conecta as contas', async () => {
    const app = await appComFacebook();
    meta.debug = { is_valid: true, type: 'USER', expires_at: Math.floor(Date.now() / 1000) + 5184000, scopes: fb.ESCOPOS };
    meta.eu = { id: 'fb-pessoa', name: 'Pessoa' };
    const state = conexao.lerState(signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`));
    const r = await fb.conectarPorCodigo('codigo-x', state);
    expect(r.conectadas).toHaveLength(3);
    const troca = chamadas.find(c => c.url.searchParams.get('code') === 'codigo-x');
    expect(troca.url.searchParams.get('client_id')).toBe('999');
    expect(troca.url.searchParams.get('client_secret')).toBe('segredo-fb');
    const [c] = await conexoes.doUsuario(banco.DONO_ID);
    expect(c).toMatchObject({ tipo: 'login', nome: 'Pessoa', token: 'EAAlongo' });
    expect(new Date(c.expiraEm) - Date.now()).toBeGreaterThan(50 * 24 * 3600 * 1000);
  });

  test('a mesma pessoa autorizando de novo atualiza a conexão, não cria outra', async () => {
    const app = await appComFacebook();
    meta.debug = { is_valid: true, type: 'USER', expires_at: 0, scopes: fb.ESCOPOS };
    const state = conexao.lerState(signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`));
    await fb.conectarPorCodigo('a', state);
    await fb.conectarPorCodigo('b', state);
    expect(await conexoes.doUsuario(banco.DONO_ID)).toHaveLength(1);
  });

  test('a rota /connect/:state reconhece o retorno do Facebook', async () => {
    const app = await appComFacebook();
    const assinado = signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`);
    const { code, corpo } = await chamarRota(oauthRoutes, 'post', '/connect/:state', {
      params: { state: assinado },
      body: { pastedUrl: `https://painel.exemplo.com/oauth-callback?code=xyz&state=${encodeURIComponent(assinado)}` },
    });
    expect(code).toBe(200);
    expect(corpo).toMatchObject({ success: true, facebook: true, message: '3 contas novas' });
  });
});

describe('Login unificado (config_id): contas por /me/assigned_instagram_accounts, não por Página', () => {
  test('descobrirUnificado lê direto as contas atribuídas, sem Página nem Business Manager', async () => {
    const r = await fb.descobrirUnificado('EAAqualquer');
    expect(r).toEqual({ contas: [expect.objectContaining({ igUserId: '1784005', username: 'loja.cinco', paginaId: '', paginaNome: '', negocioNome: '' })], semInstagram: [], avisos: [] });
    expect(chamadas.some(c => c.url.pathname.includes('/me/accounts'))).toBe(false);
    expect(chamadas.some(c => c.url.pathname.includes('/me/businesses'))).toBe(false);
  });

  test('conectarPorCodigo com fbLoginConfigId usa o caminho unificado, não Páginas', async () => {
    const app = await appComFacebook({ fbLoginConfigId: 'cfg-123' });
    meta.debug = { is_valid: true, type: 'USER', expires_at: 0, scopes: ['instagram_basic', 'instagram_content_publish'] };
    const state = conexao.lerState(signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`));
    const r = await fb.conectarPorCodigo('codigo-unificado', state);
    expect(r.conectadas).toEqual(['loja.cinco']);
    expect(chamadas.some(c => c.url.pathname.includes('/me/accounts'))).toBe(false);
    expect(chamadas.some(c => c.url.pathname.includes('/me/assigned_instagram_accounts'))).toBe(true);
    const [conta] = await banco.sql`select fb_page_id, fb_page_nome from accounts where ig_user_id = '1784005'`;
    expect(conta).toEqual({ fbPageId: '', fbPageNome: '' });
    // pages_show_list nunca foi pedido nesse fluxo — não deve virar "permissão faltando".
    expect(r.avisos.join(' ')).not.toMatch(/pages_show_list/);
  });

  test('conectarPorCodigo com loginUrlTemplate colado também usa o caminho unificado', async () => {
    const app = await appComFacebook({ loginUrlTemplate: 'https://www.facebook.com/dialog/oauth?client_id=999&config_id=cfg-x&display=popup' });
    const state = conexao.lerState(signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`));
    const r = await fb.conectarPorCodigo('codigo-template', state);
    expect(r.conectadas).toEqual(['loja.cinco']);
    expect(chamadas.some(c => c.url.pathname.includes('/me/accounts'))).toBe(false);
  });

  test('zero contas atribuídas: aviso genérico, sem citar Páginas', async () => {
    meta.atribuidas = [];
    const app = await appComFacebook({ fbLoginConfigId: 'cfg-123' });
    const state = conexao.lerState(signState(`facebook__mapp_${app.id}__dono_${banco.DONO_ID}`));
    const r = await fb.conectarPorCodigo('sem-contas', state);
    expect(r.conectadas).toEqual([]);
    expect(fb.resumoEmTexto(r)).toBe('nenhuma conta do Instagram encontrada');
  });
});

describe('busca automática de contas novas', () => {
  test('conta nova ligada ao Facebook aparece sozinha; as que já estão no painel não são mexidas', async () => {
    await appComFacebook();
    await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    await banco.sql`update accounts set username = 'renomeada' where ig_user_id = '1784001'`;
    meta.paginas.push({ id: 'P9', name: 'Conta Nova', instagram_business_account: ig('1784009', 'conta.nova') });

    const r = await fb.buscarNovasDeTodos();
    expect(r).toEqual({ conexoes: 1, novas: 1 });
    const contas = await banco.sql`select username from accounts order by username`;
    expect(contas.map(c => c.username)).toEqual(['conta.nova', 'loja.quatro', 'loja.tres', 'renomeada']);
  });

  test('conexão vencida fica de fora (não chama a Meta)', async () => {
    await appComFacebook();
    await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    await banco.sql`update conexoes_facebook set expira_em = now() - interval '1 day'`;
    chamadas.length = 0;
    expect(await fb.buscarNovasDeTodos()).toEqual({ conexoes: 0, novas: 0 });
    expect(chamadas).toHaveLength(0);
  });
});

describe('Páginas sem Instagram: o porquê', () => {
  beforeEach(() => {
    meta.paginas = [{ id: 'P1', name: 'Ana' }, { id: 'P2', name: 'Mara' }];
    meta.paginas2 = [];
    meta.negocios = [];
  });

  test('autorização sem as contas do Instagram: diz para liberar em Integrações comerciais', async () => {
    await appComFacebook();
    meta.debug = { ...meta.debug, granular_scopes: [{ scope: 'pages_show_list', target_ids: ['P1', 'P2'] }, { scope: 'instagram_basic' }] };
    const r = await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    expect(r.conectadas).toEqual([]);
    expect(r.semInstagram).toEqual(['Ana', 'Mara']);
    expect(r.avisos[0]).toMatch(/liberou 2 Página\(s\), mas nenhuma conta do Instagram/);
    expect(r.avisos[0]).toMatch(/Integrações comerciais/);
  });

  test('sem a permissão instagram_basic: diz qual permissão faltou', async () => {
    await appComFacebook();
    meta.debug = { ...meta.debug, scopes: ['pages_show_list', 'business_management'] };
    const r = await fb.previa('EAAsistema', banco.DONO_ID);
    expect(r.avisos.join(' ')).toMatch(/instagram_basic/);
  });

  test('contas liberadas mas Páginas sem Instagram ligado: explica como ligar', async () => {
    await appComFacebook();
    meta.debug = { ...meta.debug, granular_scopes: [{ scope: 'instagram_basic', target_ids: ['1784001'] }] };
    const r = await fb.conectarPorToken('EAAsistema', banco.DONO_ID);
    expect(r.avisos[0]).toMatch(/Editar perfil → Página/);
  });
});

