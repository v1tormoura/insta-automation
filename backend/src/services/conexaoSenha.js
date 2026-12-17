'use strict';

/**
 * Conectar uma conta por senha (instagrapi) — ao lado da API oficial, nunca
 * no lugar dela. Fica mais exposta a bloqueio do Instagram do que o login
 * oficial (Facebook/BM ou Instagram Login): é a troca que a pessoa faz de
 * propósito ao escolher este caminho.
 *
 * O fluxo tem até três passos, o mesmo tanto para conectar quanto para
 * reconectar (senha trocada, sessão expirada):
 *
 *   1. POST /login            usuário + senha (+ proxy opcional)
 *   2. POST /codigo            só se a resposta pedir — o código de dois
 *                               fatores do app autenticador, OU o código que
 *                               o Instagram manda por e-mail/SMS
 *
 * A pessoa nunca manda o MESMO request duas vezes às cegas: o passo 2 lê do
 * próprio instagrapi-service (GET /session/status) qual dos dois está
 * pendente, então o painel só precisa saber "peça um código".
 *
 * A senha nunca é gravada: ela vai direto ao serviço Python e este módulo não
 * a guarda em lugar nenhum. O que fica é a SESSÃO (cookies/tokens do
 * instagrapi), cifrada como o token da API oficial.
 */

const accounts = require('../repos/accounts');
const instagrapi = require('./instagrapiAPI');
const avatarLocal = require('./avatarLocal');
const { broadcast } = require('../events/broadcaster');

const PROXY_RE = /^(https?|socks5h?):\/\/\S+$/i;

/**
 * Formatos "crus" sem esquema, do jeito que a maioria dos provedores de
 * proxy entrega: `host:porta` ou `host:porta:usuário:senha` (a ordem mais
 * comum). A posição com só dígitos é a porta — é o que distingue dos
 * provedores que invertem para `usuário:senha:host:porta`.
 */
function autoDetectarProxy(bruto) {
  const partes = bruto.split(':').map(p => p.trim());
  if (partes.length !== 2 && partes.length !== 4) return null;
  const numero = i => /^\d{2,5}$/.test(partes[i]);

  if (partes.length === 2) {
    if (!numero(1)) return null; // host:porta
    return `http://${partes[0]}:${partes[1]}`;
  }
  // 4 partes: descobre em qual posição está a porta.
  if (numero(1)) { // host:porta:usuário:senha
    const [host, porta, usuario, senha] = partes;
    return `http://${encodeURIComponent(usuario)}:${encodeURIComponent(senha)}@${host}:${porta}`;
  }
  if (numero(3)) { // usuário:senha:host:porta
    const [usuario, senha, host, porta] = partes;
    return `http://${encodeURIComponent(usuario)}:${encodeURIComponent(senha)}@${host}:${porta}`;
  }
  return null;
}

function proxyValido(proxy) {
  const v = String(proxy || '').trim();
  if (!v) return null;
  if (PROXY_RE.test(v)) return v;
  // Já tem usuário:senha mas faltou o esquema (`user:pass@host:porta`).
  if (v.includes('@')) {
    const comEsquema = `http://${v}`;
    if (PROXY_RE.test(comEsquema)) return comEsquema;
  }
  const detectado = autoDetectarProxy(v);
  if (detectado) return detectado;
  throw new Error('Proxy inválido — cole no formato host:porta, host:porta:usuário:senha, ou uma URL (http://, https:// ou socks5://).');
}

/** A mensagem amigável para cada código de erro que o instagrapi-service devolve. */
const MENSAGENS = {
  BAD_PASSWORD: 'Usuário ou senha incorretos.',
  TWO_FACTOR_REQUIRED: 'dois fatores pendente',
  CHALLENGE_REQUIRED: 'verificação pendente',
  SESSION_EXPIRED: 'A sessão expirou — conecte de novo com a senha.',
  RATE_LIMITED: 'O Instagram pediu para esperar um pouco antes de tentar de novo.',
  ACTION_BLOCKED: 'O Instagram bloqueou esta ação nesta conta.',
  NETWORK: 'Não deu para falar com o Instagram agora — tente de novo em instantes.',
  SERVICE_UNREACHABLE: 'O serviço de conexão por senha não está disponível neste servidor.',
  /* Não é a senha: a biblioteca usada aqui (instagrapi) declara ao Instagram
     qual "versão do app" está entrando, e esse valor pode ficar desatualizado
     antes de sair uma correção — aconteceu em dezembro/2026, sem previsão de
     correção publicada. Acontece com a conta certa e a senha certa. */
  NEEDS_UPGRADE: 'O Instagram recusou por uma versão desatualizada do aplicativo que esta conexão declara — não é a sua senha. É um problema atual da biblioteca usada aqui, sem correção publicada ainda; tente de novo mais tarde.',
  UNKNOWN: 'O Instagram recusou o login.',
};

/**
 * Para um código conhecido (BAD_PASSWORD, NEEDS_UPGRADE, ...) a explicação em
 * português daqui vence — é mais clara que o texto técnico da biblioteca.
 * Para UNKNOWN (nenhum código reconhecido bateu) é o oposto: o texto que o
 * Instagram devolveu é a informação mais específica que existe, então ele
 * vence; o texto genérico só aparece se nem isso vier.
 */
function mensagemDoErro(err) {
  if (err?.code && err.code !== 'UNKNOWN' && MENSAGENS[err.code]) return MENSAGENS[err.code];
  return err?.message || MENSAGENS.UNKNOWN;
}

/** Depois de um login bem-sucedido: grava a sessão, o perfil e o avatar. */
async function finalizarSucesso(conta, respostaDoServico, { proxy } = {}) {
  const perfil = respostaDoServico.profile || {};
  const igUserId = String(perfil.user_id || '');
  if (igUserId) {
    const outraConta = await accounts.findOne({ igUserId });
    if (outraConta && outraConta.id !== conta.id) {
      throw Object.assign(new Error(`@${perfil.username || igUserId} já está conectada por outro usuário da plataforma.`), { code: 'CONTA_DUPLICADA' });
    }
  }

  const campos = {
    provider: 'instagrapi',
    instagrapiSettings: respostaDoServico.settings || {},
    instagrapiProxy: proxy || '',
    igUserId: igUserId || conta.igUserId,
    username: perfil.username || conta.username,
    name: perfil.full_name || perfil.username || conta.name,
    accountType: perfil.account_type != null ? String(perfil.account_type) : conta.accountType,
    ...(perfil.followers != null ? { followers: perfil.followers } : {}),
    ...(perfil.following != null ? { following: perfil.following } : {}),
    ...(perfil.posts != null ? { postsCount: perfil.posts } : {}),
    status: 'ativa',
    healthStatus: 'ativa',
    lastError: '',
  };
  if (perfil.avatar && avatarLocal.fotoMudou(perfil.avatar, conta.avatarOrigem, conta.avatar)) {
    const local = await avatarLocal.baixarAvatar(perfil.avatar, campos.username).catch(() => null);
    if (local) Object.assign(campos, { avatar: local, avatarOrigem: avatarLocal.origemDaFoto(perfil.avatar) });
  }

  const salva = await accounts.update(conta.id, campos);

  console.log(`✅ [Senha] @${salva.username} conectada por senha (instagrapi)`);
  broadcast('accounts', { action: 'instagrapi_connected', username: salva.username, accountId: salva.id }, salva.usuarioId);
  return salva;
}

/** O que o painel faz com cada estado: segue a conta junto quando ela já existe. */
function resposta(estado, extra, conta) {
  return { status: estado, account: conta ? accounts.paraApi(conta) : undefined, ...extra };
}

/**
 * Começa (ou recomeça) o login. `accountId` identifica uma reconexão — sem
 * ele, acha pelo username ou cria uma conta nova (placeholder, só confirmada
 * se o login terminar bem).
 */
async function iniciarLogin({ usuarioId, username, password, proxy, accountId }) {
  const usuario = String(username || '').trim();
  const senha = String(password || '');
  if (!usuario || !senha) throw new Error('Usuário e senha são obrigatórios');
  const proxyOk = proxyValido(proxy);

  const minhas = accounts.de(usuarioId);
  let conta = accountId ? await minhas.findById(accountId) : null;
  if (conta && conta.provider !== 'instagrapi') throw new Error('Esta conta foi conectada pela API oficial — desconecte antes de usar senha.');
  if (!conta) conta = await minhas.findOne({ username: usuario, provider: 'instagrapi' });

  let criadaAgora = false;
  if (!conta) {
    conta = await minhas.insert({
      username: usuario, name: usuario, provider: 'instagrapi',
      status: 'ativa', healthStatus: 'token_invalido', lastError: 'Conectando…',
    });
    criadaAgora = true;
  }

  try {
    const r = await instagrapi.login(conta.id, usuario, senha, proxyOk);
    if (r.status === 'two_factor') return resposta('two_factor', {}, conta);
    if (r.status === 'challenge') return resposta('challenge', { via: r.via }, conta);
    const salva = await finalizarSucesso(conta, r, { proxy: proxyOk });
    return resposta('ok', {}, salva);
  } catch (err) {
    if (criadaAgora) await minhas.remove(conta.id).catch(() => {});
    else await minhas.update(conta.id, { healthStatus: 'token_invalido', lastError: mensagemDoErro(err) }).catch(() => {});
    throw Object.assign(new Error(mensagemDoErro(err)), { code: err.code });
  }
}

/**
 * O código do passo 2 — de dois fatores ou de verificação, tanto faz: lê do
 * próprio instagrapi-service qual dos dois está esperando.
 */
async function confirmarCodigo({ usuarioId, accountId, code }) {
  const codigo = String(code || '').replace(/\s+/g, '');
  if (!codigo) throw new Error('Código obrigatório');
  const conta = await accounts.de(usuarioId).findById(accountId);
  if (!conta) throw new Error('Conta não encontrada');

  const status = await instagrapi.statusDaSessao(conta.id).catch(() => null);
  const pendente = status?.pending;
  if (pendente !== 'dois_fatores' && pendente !== 'pede_codigo') {
    throw new Error('Não há login esperando um código nesta conta. Comece de novo.');
  }

  try {
    const r = pendente === 'dois_fatores'
      ? await instagrapi.verificarDoisFatores(conta.id, codigo)
      : await instagrapi.codigoDeVerificacao(conta.id, codigo);
    if (r.status === 'two_factor' || r.status === 'challenge') {
      return resposta(r.status, { via: r.via, codigoErrado: !!r.rejected }, conta);
    }
    const salva = await finalizarSucesso(conta, r, { proxy: conta.instagrapiProxy });
    return resposta('ok', {}, salva);
  } catch (err) {
    throw Object.assign(new Error(mensagemDoErro(err)), { code: err.code });
  }
}

/** Confere se a sessão guardada ainda vale — sem pedir senha de novo. */
async function conferirSessao(conta) {
  if (conta.provider !== 'instagrapi' || !conta.instagrapiSettings) return conta;
  try {
    const carregada = await instagrapi.statusDaSessao(conta.id);
    if (!carregada?.loaded) {
      await instagrapi.carregarSessao(conta.id, JSON.parse(conta.instagrapiSettings), conta.instagrapiProxy || undefined);
    }
    const r = await instagrapi.ping(conta.id);
    return accounts.update(conta.id, {
      healthStatus: 'ativa', lastError: '',
      ...(r.settings ? { instagrapiSettings: r.settings } : {}),
      ...(r.profile?.followers != null ? { followers: r.profile.followers } : {}),
      ...(r.profile?.following != null ? { following: r.profile.following } : {}),
    });
  } catch (err) {
    const msg = ['BAD_PASSWORD', 'SESSION_EXPIRED', 'CHALLENGE_REQUIRED'].includes(err?.code)
      ? 'A sessão expirou — conecte de novo com a senha em Contas.'
      : null;
    if (msg) return accounts.update(conta.id, { healthStatus: 'token_invalido', lastError: msg });
    console.log(`⚠️ [Senha] @${conta.username} — não deu para confirmar a sessão (transitório): ${err.message}`);
    return conta;
  }
}

/** Desconecta: esquece a sessão local (Python) e marca a conta como desconectada. */
async function desconectar(usuarioId, accountId) {
  const conta = await accounts.de(usuarioId).findById(accountId);
  if (!conta || conta.provider !== 'instagrapi') return null;
  await instagrapi.evict(conta.id);
  return accounts.update(conta.id, {
    instagrapiSettings: '', healthStatus: 'token_invalido', lastError: 'Desconectada no painel — conecte de novo com a senha',
  });
}

module.exports = { iniciarLogin, confirmarCodigo, conferirSessao, desconectar, mensagemDoErro, proxyValido };
