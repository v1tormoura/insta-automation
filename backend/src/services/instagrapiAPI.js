'use strict';

/**
 * Cliente do serviço instagrapi (instagrapi-service/, Python/FastAPI) — a
 * conexão por senha, ao lado da API oficial (instagramAPI.js). Fala só com o
 * serviço interno, nunca direto com o Instagram.
 *
 * Por que um serviço à parte: instagrapi é uma biblioteca Python, e o login
 * por senha, o código de verificação e a sessão (cookies/tokens do app
 * Android simulado) precisam viver num processo que a biblioteca entenda.
 * Este módulo só traduz chamada HTTP ⇄ função JS.
 *
 * A URL e o token vêm do ambiente (INSTAGRAPI_SERVICE_URL,
 * INSTAGRAPI_TOKEN) — sem a URL configurada, toda chamada aqui falha com uma
 * mensagem clara, em vez de tentar adivinhar um endereço.
 */

const TIMEOUT_MS = 30_000;
const TIMEOUT_PUBLICACAO_MS = 10 * 60_000; // upload de vídeo demora

function base() {
  const url = String(process.env.INSTAGRAPI_SERVICE_URL || '').replace(/\/$/, '');
  if (!url) throw new Error('INSTAGRAPI_SERVICE_URL não está configurado — conectar por senha não está disponível neste servidor.');
  return url;
}

class InstagrapiError extends Error {
  constructor(detalhe, status) {
    super(detalhe?.message || `instagrapi-service respondeu ${status}`);
    this.name = 'InstagrapiError';
    this.code = detalhe?.code || 'UNKNOWN';
    this.status = status;
  }
}

async function chamar(caminho, corpo, { timeoutMs = TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await fetch(`${base()}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-internal-token': process.env.INSTAGRAPI_TOKEN || '' },
      body: JSON.stringify(corpo || {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw Object.assign(new Error(`instagrapi-service não respondeu: ${err.message}`), { code: 'SERVICE_UNREACHABLE' });
  }
  const texto = await res.text();
  let dados;
  try { dados = texto ? JSON.parse(texto) : {}; } catch { dados = {}; }
  if (!res.ok) throw new InstagrapiError(dados?.detail, res.status);
  return dados;
}

async function chamarGet(caminho, params) {
  const qs = new URLSearchParams(params || {}).toString();
  let res;
  try {
    res = await fetch(`${base()}${caminho}${qs ? `?${qs}` : ''}`, {
      headers: { 'x-internal-token': process.env.INSTAGRAPI_TOKEN || '' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw Object.assign(new Error(`instagrapi-service não respondeu: ${err.message}`), { code: 'SERVICE_UNREACHABLE' });
  }
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) throw new InstagrapiError(dados?.detail, res.status);
  return dados;
}

// ── Sessão ───────────────────────────────────────────────────────────────────

const login = (accountId, username, password, proxy) =>
  chamar('/session/login', { account_id: accountId, username, password, proxy: proxy || undefined }, { timeoutMs: 120_000 });

const verificarDoisFatores = (accountId, code) =>
  chamar('/session/verify-2fa', { account_id: accountId, code }, { timeoutMs: 60_000 });

const codigoDeVerificacao = (accountId, code) =>
  chamar('/session/challenge-code', { account_id: accountId, code }, { timeoutMs: 60_000 });

const carregarSessao = (accountId, settings, proxy) =>
  chamar('/session/load', { account_id: accountId, settings, proxy: proxy || undefined });

const statusDaSessao = accountId => chamarGet('/session/status', { account_id: accountId });

const ping = accountId => chamar('/session/ping', { account_id: accountId }, { timeoutMs: 60_000 });

const evict = accountId => chamar('/session/evict', { account_id: accountId }).catch(() => null);

// ── Publicação ───────────────────────────────────────────────────────────────

const publicarReel = (accountId, mediaPath, caption, coverPath) =>
  chamar('/publish/reel', { account_id: accountId, media_path: mediaPath, caption, cover_path: coverPath || undefined },
    { timeoutMs: TIMEOUT_PUBLICACAO_MS });

const publicarPost = (accountId, mediaPath, caption) =>
  chamar('/publish/post', { account_id: accountId, media_path: mediaPath, caption }, { timeoutMs: TIMEOUT_PUBLICACAO_MS });

const publicarStory = (accountId, mediaPath) =>
  chamar('/publish/story', { account_id: accountId, media_path: mediaPath }, { timeoutMs: TIMEOUT_PUBLICACAO_MS });

const comentar = (accountId, mediaId, text) =>
  chamar('/publish/comment', { account_id: accountId, media_id: mediaId, text }, { timeoutMs: 60_000 });

module.exports = {
  InstagrapiError,
  login, verificarDoisFatores, codigoDeVerificacao, carregarSessao, statusDaSessao, ping, evict,
  publicarReel, publicarPost, publicarStory, comentar,
};
