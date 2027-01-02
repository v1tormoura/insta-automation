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
 * Interrompida no meio (reinício, "tentar de novo"), continua do container que
 * a Meta já tem em vez de publicar outra vez (publicacaoEmCurso.js).
 *
 * A legenda vai como foi escrita; só as opções `{a|b}` (semente estável no par
 * post+conta) e as variáveis (`{username}`, `{data}`…) são resolvidas.
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const graph = require('./instagramAPI');
const publicacao = require('./publicacao');
const midiaPorConta = require('./midiaPorConta');
const emCurso = require('./publicacaoEmCurso');
const reelPronto = require('./reelPronto');
const { jpegParaInstagram, isVideo, convertToReelFormat } = require('./videoProcessor');
const { filtroDaMarca } = require('./marcaDagua');
const { legendaDaConta } = require('./variarLegenda');
const { marcaDaConta } = require('./logoDoUsuario');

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

/** A mídia como foi enviada; refeita só se o formato não for aceito ou se houver logo/marca a desenhar. */
async function midiaParaAConta(post, conta, gerados) {
  const midia = await midiaPorConta.prepararParaConta({ id: post.id, media: post.media, marcaDagua: post.marcaDagua || null }, conta);
  if (midia.proprio) gerados.push(midia.caminho);
  return midia.caminho;
}

/** Reel: o vídeo limpo, com capa (imagem própria ou quadro) e legenda. */
async function reel(conta, post, legenda, { gerados, usados, etapas }) {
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
    ...etapas,
  });

  if (somenteOriginal) {
    console.info(`[Publicar] @${conta.username} — teste do Reel: original sem conversão`);
    return enviar(post.media);
  }

  if (preparoAntigo) {
    const video = await midiaParaAConta(post, conta, gerados);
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

  let pronto;
  try {
    pronto = await reelPronto.pegar(absoluto(post.media), filtroDaMarca(post.marcaDagua, conta.username));
  } catch (err) {
    throw new Error('Não foi possível gerar o Reel com os metadados limpos.', { cause: err });
  }
  usados.push(pronto);
  return enviar(pronto.arquivo);
}

/** Foto no feed: JPEG na proporção do feed (a API só aceita JPEG). */
async function imagem(conta, post, legenda, { gerados, etapas }) {
  const jpeg = await jpegParaInstagram(absoluto(await midiaParaAConta(post, conta, gerados)), 'feed', { limparMetadados: true });
  gerados.push(jpeg);
  return publicacao.publicarNoInstagram(conta, { tipo: 'IMAGE', midia: { kind: 'image', url: urlPublica(jpeg) }, legenda, ...etapas });
}

/** Story de imagem ou vídeo, com o texto livre da tela de Stories queimado. */
async function story(conta, s, { gerados, usados, etapas }) {
  const origem = await midiaLocal(s.media);
  const limparMetadados = require('./arquivosDoEnvio').pertenceAoEnvio(conta.usuarioId, origem.caminho);
  if (origem.temporario) gerados.push(origem.caminho);

  let arquivo = origem.caminho;
  if (s.textoLivre) {
    const { queimarTexto } = require('./textoNoStory');
    const r = await queimarTexto(absoluto(arquivo), s.textoLivre);
    if (r.queimado) { arquivo = r.caminho; gerados.push(arquivo); }
  }

  const daConta = { id: s.id || arquivo, media: arquivo, marcaDagua: s.marcaDagua };
  if (isVideo(arquivo)) {
    let video;
    if (limparMetadados) {
      const pronto = await reelPronto.pegar(absoluto(arquivo), filtroDaMarca(s.marcaDagua, conta.username));
      usados.push(pronto);
      video = pronto.arquivo;
    } else video = await midiaParaAConta(daConta, conta, gerados);
    return publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'video', url: urlPublica(video), arquivo: absoluto(video) }, ...etapas });
  }
  const jpeg = await jpegParaInstagram(absoluto(await midiaParaAConta(daConta, conta, gerados)), 'story', { limparMetadados });
  gerados.push(jpeg);
  return publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'image', url: urlPublica(jpeg) }, ...etapas });
}

/** Uma tentativa anterior já deixou a mídia na Meta: termina dali. Null = começar do zero. */
async function continuar(conta, post, tipo, antesDePublicar) {
  const salvo = await emCurso.ler(post.id, conta.id);
  if (!salvo) return null;
  // `{data}` e `{hora}` mudam com o tempo: o que ainda não foi publicado sai com a legenda de agora.
  if (!salvo.publicandoEm && tipo !== 'STORY' && legendaDaConta(post, conta).legenda !== salvo.legenda) return null;
  console.log(`↪️ [Publicar] @${conta.username} — continuando a publicação interrompida (container ${salvo.containerId})`);
  return publicacao.retomar(conta, {
    tipo, midia: { kind: isVideo(post.media) ? 'video' : 'image' }, legenda: salvo.legenda, antesDePublicar,
    aoMudar: estado => emCurso.anotar(post.id, conta.id, { ...estado, legenda: salvo.legenda }),
  }, salvo);
}

/**
 * Publica o post nesta conta.
 * @param {{antesDePublicar?: () => Promise<void>}} [opcoes] chamado com tudo pronto na Meta,
 *   logo antes de a mídia ir ao ar (é onde um envio com hora marcada espera a hora)
 * @returns {Promise<{mediaId: string|null, permalink: string|null}>}
 */
async function publicar(conta, original, { antesDePublicar } = {}) {
  const tipo = original.postType || 'reel';
  await conferirId(conta);
  const retomada = await continuar(conta, original, tipo === 'story' ? 'STORY' : isVideo(original.media) ? 'REEL' : 'IMAGE', antesDePublicar);
  if (retomada) return retomada;

  const post = { ...original, marcaDagua: await marcaDaConta(original.marcaDagua, conta.usuarioId) };
  const local = String(post.media || '');
  if (local && !/^https?:\/\//i.test(local) && !fs.existsSync(absoluto(local))) {
    throw Object.assign(new Error('O arquivo desta mídia foi apagado do servidor (Biblioteca) antes de esta conta publicar — envie de novo'), { code: 'MIDIA_APAGADA' });
  }
  /* O que foi gerado para esta publicação sai DEPOIS de a Meta terminar:
     ela baixa daqui até o container ficar pronto. */
  const preparo = { gerados: [], usados: [], etapas: { antesDePublicar, aoMudar: estado => emCurso.anotar(post.id, conta.id, estado) } };
  try {
    if (tipo === 'story') {
      return await story(conta, { media: post.media, id: post.id, textoLivre: post.textoLivre, marcaDagua: post.marcaDagua }, preparo);
    }
    const { legenda, total, cortadas } = legendaDaConta(post, conta);
    preparo.etapas.aoMudar = estado => emCurso.anotar(post.id, conta.id, { ...estado, legenda });
    console.log(`📝 [Publicar] @${conta.username} — legenda: ${legenda.length} caracteres, ${total} hashtag(s)${cortadas ? ` (${cortadas} cortada(s): o Instagram aceita 5)` : ''}`);
    const r = isVideo(post.media)
      ? await reel(conta, post, legenda, preparo)
      : await imagem(conta, post, legenda, preparo);
    return cortadas ? { ...r, hashtagsCortadas: cortadas } : r;
  } finally {
    apagar(preparo.gerados);
    preparo.usados.forEach(p => p.soltar());
  }
}

module.exports = { publicar, urlPublica, midiaLocal, _conferirId: conferirId };
