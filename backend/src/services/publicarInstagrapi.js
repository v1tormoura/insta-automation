'use strict';

/**
 * Publica UM post em UMA conta conectada por senha (instagrapi) — o mesmo
 * contrato de services/publicar.js (`publicar(conta, post)` →
 * `{mediaId, permalink}`), para o worker chamar um ou outro sem saber qual é.
 *
 * As diferenças do caminho oficial:
 *   - a mídia vai por CAMINHO de arquivo (o instagrapi-service lê do mesmo
 *     volume de uploads), nunca por URL;
 *   - a sessão (cookies/tokens do instagrapi) é carregada sob demanda se o
 *     serviço Python tiver reiniciado, e a versão mais nova dela é salva de
 *     volta depois de cada chamada — ela muda com o tempo;
 *   - erro de sessão marca a conta para reconectar com a senha (nunca tenta
 *     renovar sozinho: não há como, sem a senha guardada).
 *
 * A legenda e o preparo de mídia (metadados limpos, formato de Reel) são os
 * MESMOS do caminho oficial — reaproveitados daqui, não reinventados.
 */

const fs = require('fs');
const path = require('path');
const accounts = require('../repos/accounts');
const instagrapi = require('./instagrapiAPI');
const { midiaLocal } = require('./publicar');
const reelPronto = require('./reelPronto');
const { jpegParaInstagram, isVideo } = require('./videoProcessor');
const { legendaDaConta } = require('./variarLegenda');
const { filtroDaMarca } = require('./marcaDagua');
const { marcaDaConta } = require('./logoDoUsuario');
const { prepararParaConta } = require('./midiaPorConta');

const RAIZ_UPLOADS = path.resolve(__dirname, '../../uploads');

function absoluto(caminho) {
  return path.isAbsolute(caminho) ? caminho : path.join(RAIZ_UPLOADS, caminho);
}

function apagar(arquivos) {
  for (const a of arquivos) { try { fs.unlinkSync(absoluto(a)); } catch { /* já saiu */ } }
}

function sessaoDaConta(conta) {
  try { return JSON.parse(conta.instagrapiSettings || '{}'); } catch { return {}; }
}

/** Garante a sessão carregada no serviço Python antes de usar; nunca refaz o login sozinho. */
async function garantirSessao(conta) {
  if (!conta.instagrapiSettings) {
    throw Object.assign(new Error(`@${conta.username} não está conectada por senha — conecte de novo em Contas`), { code: 'SEM_SESSAO' });
  }
  const status = await instagrapi.statusDaSessao(conta.id).catch(() => null);
  if (!status?.loaded) {
    await instagrapi.carregarSessao(conta.id, sessaoDaConta(conta), conta.instagrapiProxy || undefined);
  }
}

/** Guarda a sessão atualizada que cada chamada devolve — ela muda com o tempo. */
async function salvarSessao(conta, settings) {
  if (!settings) return;
  await accounts.update(conta.id, { instagrapiSettings: settings }).catch(() => {});
}

/** Erro do serviço → o que a conta precisa mostrar, e se marca a conta para reconectar. */
async function tratarErro(conta, err, acao) {
  const mensagens = {
    SESSION_EXPIRED: 'A sessão expirou — conecte de novo com a senha em Contas.',
    CHALLENGE_REQUIRED: 'O Instagram pediu verificação nesta conta — conecte de novo com a senha em Contas.',
    BAD_PASSWORD: 'O Instagram não reconhece mais esta sessão — conecte de novo com a senha em Contas.',
    ACTION_BLOCKED: 'O Instagram bloqueou esta ação nesta conta.',
    RATE_LIMITED: 'O Instagram pediu para esperar antes de publicar de novo nesta conta.',
  };
  const msg = mensagens[err?.code];
  if (msg && err.code !== 'ACTION_BLOCKED' && err.code !== 'RATE_LIMITED') {
    await accounts.update(conta.id, { healthStatus: 'token_invalido', lastError: msg }).catch(() => {});
  }
  // O código original (RATE_LIMITED, NETWORK, ...) segue no erro — é o que
  // decide, em quem chama (worker.js), se vale tentar de novo mais tarde.
  throw Object.assign(new Error(msg || err?.message || `Não foi possível ${acao} (instagrapi)`), { code: err?.code });
}

/** O vídeo no formato de Reel, metadados limpos e com o logo do envio — como no caminho oficial. */
async function videoPreparado(media, marcaDagua, conta, { usados }) {
  const pronto = await reelPronto.pegar(absoluto(media), filtroDaMarca(marcaDagua, conta.username));
  usados.push(pronto);
  return absoluto(pronto.arquivo);
}

/** A foto com o logo do envio, quando houver. */
async function fotoDaConta(post, conta, gerados) {
  if (!post.marcaDagua) return post.media;
  const midia = await prepararParaConta(post, conta);
  if (midia.proprio) gerados.push(midia.caminho);
  return midia.caminho;
}

async function reel(conta, post, legenda, preparo) {
  if (legenda.length > 2200) {
    throw new Error('A legenda do Reel ultrapassa o limite de 2.200 caracteres. Reduza o texto ou o sufixo antes de enviar.');
  }
  let capaAbs = null;
  if (post.cover && fs.existsSync(absoluto(post.cover))) {
    try {
      const capa = await jpegParaInstagram(absoluto(post.cover), 'story', { limparMetadados: true });
      preparo.gerados.push(capa);
      capaAbs = absoluto(capa);
    } catch { /* capa é só um enfeite — sem ela, publica mesmo assim */ }
  }
  const videoAbs = await videoPreparado(post.media, post.marcaDagua, conta, preparo);
  await garantirSessao(conta);
  await preparo.antesDePublicar?.();
  try {
    const r = await instagrapi.publicarReel(conta.id, videoAbs, legenda, capaAbs);
    await salvarSessao(conta, r.settings);
    return { mediaId: r.media_id, permalink: null };
  } catch (err) {
    await tratarErro(conta, err, 'publicar o Reel');
  }
}

async function imagem(conta, post, legenda, { gerados, antesDePublicar }) {
  const jpeg = await jpegParaInstagram(absoluto(await fotoDaConta(post, conta, gerados)), 'feed', { limparMetadados: true });
  gerados.push(jpeg);
  await garantirSessao(conta);
  await antesDePublicar?.();
  try {
    const r = await instagrapi.publicarPost(conta.id, absoluto(jpeg), legenda);
    await salvarSessao(conta, r.settings);
    return { mediaId: r.media_id, permalink: null };
  } catch (err) {
    await tratarErro(conta, err, 'publicar a foto');
  }
}

async function story(conta, s, preparo) {
  const { gerados } = preparo;
  const origem = await midiaLocal(s.media);
  if (origem.temporario) gerados.push(origem.caminho);
  let arquivo = origem.caminho;
  if (s.textoLivre) {
    const { queimarTexto } = require('./textoNoStory');
    const r = await queimarTexto(absoluto(arquivo), s.textoLivre);
    if (r.queimado) { arquivo = r.caminho; gerados.push(arquivo); }
  }
  const emVideo = isVideo(arquivo);
  const preparado = emVideo
    ? await videoPreparado(arquivo, s.marcaDagua, conta, preparo)
    : await jpegParaInstagram(absoluto(await fotoDaConta({ id: s.id || arquivo, media: arquivo, marcaDagua: s.marcaDagua }, conta, gerados)), 'story', { limparMetadados: true });
  if (!emVideo) gerados.push(preparado);
  await garantirSessao(conta);
  await preparo.antesDePublicar?.();
  try {
    const r = await instagrapi.publicarStory(conta.id, absoluto(preparado));
    await salvarSessao(conta, r.settings);
    return { mediaId: r.media_id, permalink: null };
  } catch (err) {
    await tratarErro(conta, err, 'publicar o story');
  }
}

/**
 * Publica o post nesta conta.
 * @returns {Promise<{mediaId: string|null, permalink: string|null}>}
 */
async function publicar(conta, original, { antesDePublicar } = {}) {
  const post = { ...original, marcaDagua: await marcaDaConta(original.marcaDagua, conta.usuarioId) };
  const local = String(post.media || '');
  if (local && !/^https?:\/\//i.test(local) && !fs.existsSync(absoluto(local))) {
    throw Object.assign(new Error('O arquivo desta mídia foi apagado do servidor (Biblioteca) antes de esta conta publicar — envie de novo'), { code: 'MIDIA_APAGADA' });
  }
  const preparo = { gerados: [], usados: [], antesDePublicar };
  try {
    const tipo = post.postType || 'reel';
    if (tipo === 'story') return await story(conta, { media: post.media, id: post.id, textoLivre: post.textoLivre, marcaDagua: post.marcaDagua }, preparo);

    const { legenda, total, cortadas } = legendaDaConta(post, conta);
    console.log(`📝 [Publicar/senha] @${conta.username} — legenda: ${legenda.length} caracteres, ${total} hashtag(s)${cortadas ? ` (${cortadas} cortada(s))` : ''}`);
    const r = isVideo(post.media)
      ? await reel(conta, post, legenda, preparo)
      : await imagem(conta, post, legenda, preparo);
    return cortadas ? { ...r, hashtagsCortadas: cortadas } : r;
  } finally {
    apagar(preparo.gerados);
    preparo.usados.forEach(p => p.soltar());
  }
}

/** Comentário fixado após a publicação, no mesmo lugar que o caminho oficial usa. */
async function comentar(conta, mediaId, texto) {
  await garantirSessao(conta);
  try {
    const r = await instagrapi.comentar(conta.id, mediaId, texto);
    await salvarSessao(conta, r.settings);
    return r.comment_id || '';
  } catch (err) {
    await tratarErro(conta, err, 'comentar');
  }
}

module.exports = { publicar, comentar, _garantirSessao: garantirSessao };
