'use strict';

/**
 * Publica UM post em UMA conta — o fluxo do Publicador (publicacao.js).
 *
 *   1. confere o id da conta (o `user_id` do /me)
 *   2. gera uma cópia limpa para Reels, foto em JPEG, story com o texto
 *      livre queimado quando houver
 *   3. vídeo enviado direto à Meta (foto: ela baixa pela URL pública),
 *      processado e publicado (publicacao.js)
 *   4. apaga o que foi gerado para a publicação (nunca o original)
 *
 * A legenda vai como foi escrita; só a sintaxe `{a|b}`, quando usada, é
 * resolvida (semente estável no par post+conta).
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const graph = require('./instagramAPI');
const publicacao = require('./publicacao');
const midiaPorConta = require('./midiaPorConta');
const { jpegParaInstagram, isVideo, convertToReelFormat } = require('./videoProcessor');
const { resolverLegenda } = require('./variarLegenda');
const { limitarHashtags } = require('./limiteDeHashtags');

const RAIZ_UPLOADS = path.resolve(__dirname, '../../uploads');

function absoluto(caminho) {
  return path.isAbsolute(caminho) ? caminho : path.join(RAIZ_UPLOADS, caminho);
}

/** URL pública de um arquivo dentro de uploads/ (imagens, capa e o plano B do vídeo). */
function urlPublica(caminho) {
  const rel = path.relative(RAIZ_UPLOADS, absoluto(caminho)).split(path.sep).map(encodeURIComponent).join('/');
  if (rel.startsWith('..')) throw new Error(`Arquivo fora de uploads/ não pode ser publicado: ${caminho}`);
  return `${config.publicUrl}/uploads/${rel}`;
}

function apagar(arquivos) {
  for (const a of arquivos) { try { fs.unlinkSync(absoluto(a)); } catch { /* já saiu */ } }
}

/**
 * Endereço de mídia (URL deste servidor, caminho em uploads/ ou URL externa)
 * → arquivo local. URL externa é baixada para uploads/tmp/.
 * @returns {Promise<{caminho: string, temporario: boolean}>}
 */
async function midiaLocal(endereco) {
  const bruto = String(endereco || '').trim();
  if (!bruto) throw new Error('Publicação sem mídia');
  const doServidor = bruto.match(/\/uploads\/(.+?)(\?.*)?$/);
  if (doServidor) return { caminho: decodeURIComponent(doServidor[1]), temporario: false };
  if (!/^https?:\/\//i.test(bruto)) return { caminho: bruto, temporario: false };

  const res = await fetch(bruto, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Não foi possível baixar a mídia: HTTP ${res.status}`);
  const ext = (bruto.split('?')[0].match(/\.(jpe?g|png|webp|mp4|mov)$/i) || [, 'jpg'])[1];
  const nome = `tmp/remota_${Date.now()}.${ext}`;
  fs.mkdirSync(path.join(RAIZ_UPLOADS, 'tmp'), { recursive: true });
  fs.writeFileSync(absoluto(nome), Buffer.from(await res.arrayBuffer()));
  return { caminho: nome, temporario: true };
}

/* Contas já conferidas neste processo: uma leitura de /me por conta, não por post. */
const _conferidas = new Set();

/**
 * Garante que `conta.igUserId` é o id da conta profissional (o `user_id` do
 * /me). Contas conectadas antes guardaram o id do app, e com ele a Meta recusa
 * /{id}/media com "Object with ID ... does not exist". Conserta e grava.
 */
async function conferirId(conta) {
  if (!conta?.id || _conferidas.has(conta.id) || !conta.accessToken) return;
  const p = await graph.perfil(conta.accessToken, conta.igUserId).catch(() => null);
  if (!p) return;
  _conferidas.add(conta.id);
  if (p.igUserId && p.igUserId !== conta.igUserId) {
    console.log(`🔧 [Publicar] @${conta.username} — id da conta corrigido (${conta.igUserId} → ${p.igUserId})`);
    conta.igUserId = p.igUserId;
    await require('../repos/accounts').update(conta.id, { igUserId: p.igUserId })
      .catch(e => console.log(`⚠️ [Publicar] não gravou o id novo: ${e.message}`));
  }
}

/** O vídeo como foi enviado; convertido só se o formato não for aceito pela API. */
async function videoParaAConta(post, conta, gerados) {
  const midia = await midiaPorConta.prepararParaConta({ id: post.id, media: post.media, marcaDagua: null }, conta);
  if (midia.proprio) gerados.push(midia.caminho);
  return midia.caminho;
}

/** Reel: o vídeo limpo, com capa (imagem própria ou quadro) e legenda. */
async function reel(conta, post, legenda, gerados) {
  if (legenda.length > 2200) {
    throw new Error('A legenda do Reel ultrapassa o limite de 2.200 caracteres. Reduza o texto ou o sufixo antes de enviar.');
  }
  let capaUrl = null;
  if (post.cover) {
    if (!fs.existsSync(absoluto(post.cover))) throw new Error('A capa selecionada não está disponível. Escolha o arquivo novamente.');
    try {
      const capa = await jpegParaInstagram(absoluto(post.cover), 'story', { limparMetadados: true });
      gerados.push(capa);
      capaUrl = urlPublica(capa);
    } catch (err) {
      throw new Error('Não foi possível preparar a capa selecionada. Envie uma imagem válida.', { cause: err });
    }
  }

  const modoPreparo = process.env.REEL_PREPARO_ANTIGO;
  const somenteOriginal = modoPreparo === 'original';
  const preparoAntigo = modoPreparo === '1';
  const enviar = arquivo => publicacao.publicarNoInstagram(conta, {
    tipo: 'REEL',
    midia: {
      kind: 'video', url: urlPublica(arquivo),
      ...(preparoAntigo || somenteOriginal ? {} : { arquivo: absoluto(arquivo) }),
    },
    legenda,
    capaUrl,
    thumbOffsetMs: Number.isFinite(post.thumbOffsetMs) ? post.thumbOffsetMs : undefined,
    noFeed: post.shareToFeed !== false,
  });

  if (somenteOriginal) {
    console.info(`[Publicar] @${conta.username} — teste do Reel: original sem conversão`);
    return enviar(post.media);
  }

  if (preparoAntigo) {
    const video = await videoParaAConta(post, conta, gerados);
    console.info(`[Publicar] @${conta.username} — preparo antigo do Reel: ${video === post.media ? 'original' : 'convertido para compatibilidade'}`);
    try {
      return await enviar(video);
    } catch (err) {
      if (video !== post.media || !/não conseguiu processar a mídia/i.test(err.message)) throw err;
      console.info(`[Publicar] @${conta.username} — preparo antigo do Reel: recusado, convertendo para nova tentativa`);
      const refeito = await convertToReelFormat(absoluto(post.media), {
        quality: 'high', sufixo: `r${midiaPorConta.marcaDe(String(post.id), String(conta.id))}`,
      });
      gerados.push(refeito);
      return enviar(refeito);
    }
  }

  let video;
  try {
    /* qualidade 'high' (não 'max'): Reel com legenda SEMPRE sobe pela URL (a
       Meta baixa daqui, nunca por upload direto — ver cabeEnvioDireto em
       publicacao.js). Um arquivo bem maior demora mais pra Meta baixar, e
       demorar demais nessa etapa é exatamente quando a Meta processa o vídeo
       mas não prende a legenda nele (CAPTION_NOT_ATTACHED) — visto de verdade
       com 'max' em produção. 'high' é o nível testado e confiável aqui; mais
       qualidade pode ser pedida sob demanda pelo Preparo de Mídia (que não
       entra automático em toda publicação). */
    video = await convertToReelFormat(absoluto(post.media), { limparMetadados: true, quality: 'high' });
  } catch (err) {
    throw new Error('Não foi possível gerar o Reel com os metadados limpos.', { cause: err });
  }
  gerados.push(video);
  return enviar(video);
}

/** Foto no feed: JPEG na proporção do feed (a API só aceita JPEG). */
async function imagem(conta, post, legenda, gerados) {
  const jpeg = await jpegParaInstagram(absoluto(post.media), 'feed', { limparMetadados: true });
  gerados.push(jpeg);
  return publicacao.publicarNoInstagram(conta, { tipo: 'IMAGE', midia: { kind: 'image', url: urlPublica(jpeg) }, legenda });
}

/** Story de imagem ou vídeo, com o texto livre da tela de Stories queimado. */
async function story(conta, s, gerados) {
  const origem = await midiaLocal(s.media);
  const limparMetadados = require('./arquivosDoEnvio').pertenceAoEnvio(conta.usuarioId, origem.caminho);
  if (origem.temporario) gerados.push(origem.caminho);

  let arquivo = origem.caminho;
  if (s.textoLivre) {
    const { queimarTexto } = require('./textoNoStory');
    const r = await queimarTexto(absoluto(arquivo), s.textoLivre);
    if (r.queimado) { arquivo = r.caminho; gerados.push(arquivo); }
  }

  if (isVideo(arquivo)) {
    const video = limparMetadados
      ? await convertToReelFormat(absoluto(arquivo), { limparMetadados: true, quality: 'high' })
      : await videoParaAConta({ id: s.id || arquivo, media: arquivo }, conta, gerados);
    if (limparMetadados) gerados.push(video);
    return publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'video', url: urlPublica(video), arquivo: absoluto(video) } });
  }
  const jpeg = await jpegParaInstagram(absoluto(arquivo), 'story', { limparMetadados });
  gerados.push(jpeg);
  return publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'image', url: urlPublica(jpeg) } });
}

/**
 * Publica o post nesta conta.
 * @returns {Promise<{mediaId: string|null, permalink: string|null}>}
 */
async function publicar(conta, post) {
  const local = String(post.media || '');
  if (local && !/^https?:\/\//i.test(local) && !fs.existsSync(absoluto(local))) {
    throw Object.assign(new Error('O arquivo desta mídia foi apagado do servidor (Biblioteca) antes de esta conta publicar — envie de novo'), { code: 'MIDIA_APAGADA' });
  }
  await conferirId(conta);
  /* O que foi gerado para esta publicação sai DEPOIS de a Meta terminar:
     ela baixa daqui até o container ficar pronto. */
  const gerados = [];
  try {
    const tipo = post.postType || 'reel';
    if (tipo === 'story') {
      return await story(conta, { media: post.media, id: post.id, textoLivre: post.textoLivre }, gerados);
    }
    const { legenda, total, cortadas } = limitarHashtags(resolverLegenda(post.caption || '', `${post.id}:${conta.id}`));
    console.log(`📝 [Publicar] @${conta.username} — legenda: ${legenda.length} caracteres, ${total} hashtag(s)${cortadas ? ` (${cortadas} cortada(s): o Instagram aceita 5)` : ''}`);
    const r = isVideo(post.media)
      ? await reel(conta, post, legenda, gerados)
      : await imagem(conta, post, legenda, gerados);
    return cortadas ? { ...r, hashtagsCortadas: cortadas } : r;
  } finally {
    apagar(gerados);
  }
}

module.exports = { publicar, urlPublica, midiaLocal, _conferirId: conferirId };
