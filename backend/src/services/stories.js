'use strict';

/**
 * Stories em massa (tela de Stories): uma ou mais mídias em várias contas.
 *
 * Como a tela descreve — "N stories em M contas, um a cada X min": cada mídia
 * sai em todas as contas escolhidas ao mesmo tempo, e o intervalo exato separa
 * uma mídia da próxima (como no Publicador). Cada mídia é um trabalho na fila,
 * então o lote continua se o servidor reiniciar no meio.
 *
 * Só o que a API oficial publica: imagem ou vídeo, com o texto da tela
 * queimado na mídia. Figurinha de link não existe na API de conteúdo.
 *
 * O progresso é por usuário: o lote de um não aparece na tela do outro.
 *
 * Cada mídia tem o seu registro em `posts`, criado já ao enfileirar: é ele que
 * aparece na Fila e nos Logs, e apagá-lo tira o story da fila.
 */

const crypto = require('crypto');
const { accounts, posts } = require('../repos');
const fila = require('../queue');
const { broadcast } = require('../events/broadcaster');
const traduzirErro = require('../utils/traduzirErro');

/* Como no Publicador: as contas publicam ao mesmo tempo, até este limite. */
const SIMULTANEAS = Math.max(1, Number(process.env.PUBLICACOES_SIMULTANEAS) || 5);

const VAZIO = Object.freeze({ id: null, running: false, total: 0, completed: 0, errors: 0, results: [], startedAt: null });
const _lotes = new Map(); // usuarioId → lote atual

function status(usuarioId) {
  return _lotes.get(String(usuarioId)) || VAZIO;
}

/** A conta, se for do usuário. */
async function contaDo(usuarioId, accountId) {
  return accounts.de(usuarioId).findById(accountId);
}

async function publicarNaConta(conta, media, textoLivre, postId = null) {
  const { publicarNaConta: publicar } = require('../worker');
  return publicar(conta, { id: postId, postType: 'story', media, textoLivre }, { respeitarRitmo: false });
}

/** O registro do story. Se falhar, o story sai assim mesmo, só sem registro. */
async function registrar(usuarioId, accountIds, media, textoLivre, campos) {
  try {
    const arquivo = /\/uploads\/([^?#]+)/.exec(media);
    const post = await posts.de(usuarioId).insert({
      media: arquivo ? decodeURIComponent(arquivo[1]) : media,
      mediaType: /\.(mp4|mov|webm|avi|mkv)([?#]|$)/i.test(media) ? 'video' : 'image',
      postType: 'story', jobName: 'Stories', accountIds, textoLivre: textoLivre || null, ...campos,
    });
    return post.id;
  } catch (err) {
    console.warn(`⚠️ [Story] publicação sem registro: ${err.message}`);
    return null;
  }
}

async function atualizarRegistro(usuarioId, postId, campos) {
  if (!postId) return;
  await posts.update(postId, campos).catch(err => console.warn(`⚠️ [Story] registro não atualizado: ${err.message}`));
  broadcast('posts', { action: 'updated', postId }, usuarioId);
}

/** Uma conta e uma mídia: publica na hora e devolve o resultado. */
async function publicarAgora(usuarioId, accountId, media, textoLivre) {
  const conta = await contaDo(usuarioId, accountId);
  if (!conta) throw Object.assign(new Error('Conta não encontrada'), { status: 404 });
  const postId = await registrar(usuarioId, [conta.id], media, textoLivre, { status: 'processando', scheduledAt: new Date() });
  try {
    await publicarNaConta(conta, media, textoLivre, postId);
  } catch (err) {
    await atualizarRegistro(usuarioId, postId, { status: 'erro', error: `@${conta.username}: ${traduzirErro(err)}` });
    throw err;
  }
  await atualizarRegistro(usuarioId, postId, { status: 'concluido' });
  broadcast('posts', { action: 'created' }, usuarioId);
  return { accountId: conta.id, username: conta.username, status: 'success', method: 'graph' };
}

/** Enfileira o lote (um trabalho por mídia) e devolve na hora. */
async function iniciarLote(usuarioId, accountIds, midias, textoLivre, intervalMinutes) {
  // Só as contas do usuário entram no lote.
  accountIds = (await accounts.de(usuarioId).porIds(accountIds)).map(c => c.id);
  const id = crypto.randomUUID();
  const intervaloMs = Math.max(0, Number(intervalMinutes) || 0) * 60_000;
  const total = midias.length * accountIds.length;
  if (!total) return { id, total };

  _lotes.set(String(usuarioId), { id, running: true, total, contas: accountIds.length, completed: 0, errors: 0, results: [], startedAt: new Date() });
  broadcast('stories', { action: 'started', total }, usuarioId);
  require('./smartActivity/eventosDePublicacao').notificarEnvio({
    usuarioId, origem: 'Stories', nome: 'Stories', contas: accountIds.length, publicacoes: total, postType: 'story',
  });

  for (const [i, media] of midias.entries()) {
    // O intervalo pedido, exato, entre uma mídia e a próxima.
    const atraso = i * intervaloMs;
    const postId = await registrar(usuarioId, accountIds, media, textoLivre, {
      status: atraso ? 'agendado' : 'pendente', scheduledAt: new Date(Date.now() + atraso),
    });
    await fila.enfileirar('story', { lote: id, usuarioId, accountIds, media, textoLivre, postId }, { atrasoMs: atraso });
  }
  return { id, total };
}

/** Handler da fila: publica uma mídia do lote em cada conta. */
async function processar({ lote, usuarioId, accountIds = [], media, textoLivre, postId = null }) {
  if (!usuarioId) return; // trabalho de antes do multiusuário: sem dono, não publica
  const atual = _lotes.get(String(usuarioId));
  const doLote = atual?.id === lote;
  const registrarResultado = r => {
    if (!doLote) return;
    atual.results.push(r);
    if (r.status === 'success') atual.completed++; else atual.errors++;
    if (r.status === 'success') {
      broadcast('stories', { action: 'progress', completed: atual.completed, total: atual.total, username: r.username }, usuarioId);
    } else {
      broadcast('stories', { action: 'error', username: r.username, error: r.error }, usuarioId);
    }
    if (atual.completed + atual.errors >= atual.total) {
      atual.running = false;
      require('./smartActivity/eventosDePublicacao').notificarEnvioConcluido({
        usuarioId, origem: 'Stories', nome: 'Stories',
        contas: atual.contas || 0, publicadas: atual.completed, falhas: atual.errors, postType: 'story',
      });
      broadcast('stories', { action: 'completed', results: atual.results }, usuarioId);
      broadcast('posts', { action: 'created' }, usuarioId);
    }
  };

  // Apagado ou cancelado na Fila antes da hora: não sai.
  const post = postId ? await posts.findById(postId) : null;
  if (postId && (!post || post.status === 'cancelado')) {
    for (const accountId of accountIds) registrarResultado({ accountId, status: 'error', error: 'Story retirado da fila' });
    return;
  }
  await atualizarRegistro(usuarioId, postId, { status: 'processando', error: '' });
  // Repetido depois de o servidor reiniciar: quem já recebeu não recebe de novo.
  const jaSaiu = new Set((post?.midiasPublicadas || []).map(m => String(m.accountId)));
  const falhas = [];
  let publicados = jaSaiu.size;

  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < accountIds.length) {
      const accountId = accountIds[proximo++];
      const conta = await contaDo(usuarioId, accountId);
      if (jaSaiu.has(String(accountId))) continue;
      if (!conta) { registrarResultado({ accountId, status: 'error', error: 'Conta não encontrada' }); continue; }
      try {
        await publicarNaConta(conta, media, textoLivre, postId);
        publicados++;
        registrarResultado({ accountId, username: conta.username, status: 'success', method: 'graph' });
      } catch (err) {
        console.error(`❌ [Story] @${conta.username}: ${err.message}`);
        falhas.push(`@${conta.username}: ${traduzirErro(err)}`);
        registrarResultado({ accountId, username: conta.username, status: 'error', error: err.message });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SIMULTANEAS, accountIds.length) }, trabalhador));
  await atualizarRegistro(usuarioId, postId, {
    status: publicados && !falhas.length ? 'concluido' : publicados ? 'parcial' : 'erro', error: falhas.join(' | '),
  });
}

module.exports = { status, publicarAgora, iniciarLote, processar };
