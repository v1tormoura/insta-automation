'use strict';

/**
 * Publicação no Instagram pela API oficial — o mesmo fluxo do Publicador
 * (publicador-saas: integrations/meta/publishing.ts + publishExecutor.ts),
 * portado em 28/09/2026.
 *
 *   1. POST /{ig-user-id}/media           cria o container
 *        reel  → media_type=REELS, video_url, caption, cover_url | thumb_offset, share_to_feed
 *        foto  → image_url, caption
 *        story → media_type=STORIES, image_url | video_url
 *   2. GET  /{container}?fields=status_code,status   até FINISHED
 *        vídeo: consulta a cada 8s no 1º minuto, 20s até 5 min, 45s depois
 *        foto:  a cada 3s
 *        limite de 45 min; EXPIRED descarta o container e cria outro
 *   3. POST /{ig-user-id}/media_publish creation_id={container}
 *        "ainda não pronto" → volta a consultar o status
 *        resposta perdida   → confere se o container virou PUBLISHED antes de
 *                             tentar de novo: publicar duas vezes é o pior erro
 *   4. GET  /{media-id}?fields=permalink
 *
 * Vídeo (Reel e story em vídeo): o arquivo vai DIRETO para a Meta (upload
 * "resumable": container com upload_type=resumable + POST do arquivo em
 * rupload.facebook.com). Antes a Meta baixava pela URL deste servidor — e
 * quando ela não alcança o domínio, todo Reel voltava ERROR sem motivo. Se o
 * envio direto falhar, a mesma tentativa cai para a URL. Foto: sempre pela URL
 * (a API não aceita upload direto de imagem).
 *
 * Plano B das URLs: se a Meta não conseguir baixar pelo domínio (container
 * ERROR), a mesma tentativa troca https://DOMINIO/api/uploads/… por
 * http://<IP da VPS>/api/uploads/… (enderecoReserva.js) — foto, capa e vídeo.
 * Funcionando pelo IP, as próximas publicações já começam por ele (6 h).
 *
 * Erros: tentativas até 5, com espera dobrando a partir de 1 min (teto de
 * 30 min) — só para o que é passageiro (rede, 5xx, limite de chamadas,
 * container expirado ou lento). Erro da conta ou da mídia falha na hora.
 */

const api = require('./instagramAPI');
const { reservaDe } = require('./enderecoReserva');
const { get, post, GraphError } = api;

/* Vídeo enviado direto à Meta (upload resumable) em vez de ela baixar daqui.
   PUBLICAR_POR_URL=1 volta ao jeito antigo (a Meta baixa pela URL). */
const UPLOAD_DIRETO = process.env.PUBLICAR_POR_URL !== '1';

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;
const MAX_TENTATIVAS = 5;
const LIMITE_DO_CONTAINER = 45 * MINUTO;

/* Os tempos passam por aqui para os testes poderem encurtá-los. */
const tempo = {
  esperar: ms => new Promise(r => setTimeout(r, ms)),
  agora: () => Date.now(),
};

/** Erro que outra tentativa pode resolver (o Publicador chama de RetryableJobError). */
class ErroPassageiro extends Error {
  constructor(code, message, esperaMs = MINUTO) {
    super(message);
    this.name = 'ErroPassageiro';
    this.code = code;
    this.esperaMs = esperaMs;
  }
}

function exigirConexao(conta) {
  if (!conta?.igUserId || !conta?.accessToken) {
    throw Object.assign(
      new Error(`@${conta?.username || '?'} não está conectada pela API oficial — reconecte em Contas`),
      { code: 'SEM_TOKEN' });
  }
}

/* ── Chamadas da Content Publishing API (publishing.ts) ─────────────────── */

/* `diretoSemLegenda`: quando o envio direto publicou sem a legenda (fica no
   log e nos testes; Reel com legenda já não vai direto primeiro). */
/* A Meta baixou pelo IP depois de falhar pelo domínio: por 6 h, IP primeiro. */
const PREFERIR_IP_MS = 6 * 60 * MINUTO;
const memoria = { diretoSemLegenda: 0, ipFuncionou: 0 };
const temLegenda = entrada => !!String(entrada.legenda || '').trim();

/** Envio direto vale para vídeo com o arquivo local em mãos (Reel e story em vídeo). */
const cabeEnvioDireto = entrada => UPLOAD_DIRETO
  && entrada.midia.kind === 'video' && !!entrada.midia.arquivo && (entrada.tipo === 'REEL' || entrada.tipo === 'STORY');
/* Reel COM legenda vai pela URL, como no Nexora antigo: pelo envio direto a
   Meta publicou Reels sem a legenda mandada. O direto fica para quando a URL
   falhar pelo domínio E pelo IP (estado.forcarDireto). Sem legenda (ou story),
   o direto vai primeiro: não há legenda a perder. */
const podeEnviarDireto = (entrada, estado = {}) => cabeEnvioDireto(entrada) && !estado.porUrl
  && (estado.forcarDireto || !(entrada.tipo === 'REEL' && temLegenda(entrada)));

/**
 * As URLs que a Meta vai baixar nesta tentativa: as do domínio, ou as de
 * reserva pelo IP (estado.viaIp). A reserva é calculada uma vez por publicação.
 */
async function enderecos(entrada, estado) {
  if (!estado.reservas) {
    const [url, capaUrl] = await Promise.all([reservaDe(entrada.midia.url), reservaDe(entrada.capaUrl)]);
    estado.reservas = { url, capaUrl };
    if (estado.viaIp === undefined) {
      estado.viaIp = !!(url || capaUrl) && !!memoria.ipFuncionou && tempo.agora() - memoria.ipFuncionou < PREFERIR_IP_MS;
    }
  }
  const ip = !!estado.viaIp;
  return {
    url: (ip && estado.reservas.url) || entrada.midia.url,
    capaUrl: entrada.capaUrl ? (ip && estado.reservas.capaUrl) || entrada.capaUrl : undefined,
  };
}

/** Container pronto: guarda se o IP (ou o domínio) funcionou para as próximas. */
function lembrarEndereco(entrada, estado) {
  const baixouDaqui = !estado.direto || !!entrada.capaUrl; // a Meta baixou algo deste servidor
  if (!baixouDaqui || !estado.reservas || !(estado.reservas.url || estado.reservas.capaUrl)) return;
  if (estado.viaIp) memoria.ipFuncionou = tempo.agora();
  else memoria.ipFuncionou = 0;
}

async function criarContainer(conta, entrada, estado = {}) {
  const end = await enderecos(entrada, estado);
  if (podeEnviarDireto(entrada, estado)) {
    let etapa = 'container';
    try {
      const campos = entrada.tipo === 'REEL'
        ? {
          media_type: 'REELS', upload_type: 'resumable',
          caption: entrada.legenda || undefined,
          cover_url: end.capaUrl || undefined,
          thumb_offset: entrada.capaUrl ? undefined : entrada.thumbOffsetMs ?? undefined,
          share_to_feed: entrada.noFeed === false ? 'false' : 'true',
        }
        : { media_type: 'STORIES', upload_type: 'resumable' };
      estado.tentouDireto = true;
      const d = await api.postJson(`/${conta.igUserId}/media`, campos, conta.accessToken);
      if (!d?.id) throw new ErroPassageiro('SEM_CONTAINER', 'A Meta não devolveu o id do container');
      etapa = 'upload';
      await api.enviarVideo(String(d.id), entrada.midia.arquivo, conta.accessToken);
      estado.direto = true;
      return String(d.id);
    } catch (err) {
      // Conta com problema, ou instabilidade/limite ao criar o container: a próxima tentativa tenta direto de novo.
      if (ehErroDaConta(err) || (etapa === 'container' && passageiro(err))) throw err;
      // Envio direto recusado: esta publicação segue pelo jeito antigo (a Meta baixa pela URL).
      console.log(`↪️ [Publicação] @${conta.username} — envio direto do vídeo falhou (${err.message}); indo pela URL`);
      estado.porUrl = true;
    }
  }
  estado.direto = false;
  let campos;
  if (entrada.tipo === 'IMAGE') {
    campos = { image_url: end.url, caption: entrada.legenda || undefined };
  } else if (entrada.tipo === 'REEL') {
    campos = {
      media_type: 'REELS',
      video_url: end.url,
      caption: entrada.legenda || undefined,
      cover_url: end.capaUrl || undefined,
      thumb_offset: entrada.capaUrl ? undefined : entrada.thumbOffsetMs ?? undefined,
      share_to_feed: entrada.noFeed === false ? 'false' : 'true',
    };
  } else {
    campos = {
      media_type: 'STORIES',
      ...(entrada.midia.kind === 'image' ? { image_url: end.url } : { video_url: end.url }),
    };
  }
  const d = await post(`/${conta.igUserId}/media`, campos, conta.accessToken);
  if (!d?.id) throw new ErroPassageiro('SEM_CONTAINER', 'A Meta não devolveu o id do container');
  return String(d.id);
}

/* O que cada código de recusa da Meta quer dizer (status do container). */
const MOTIVOS = {
  2207004: 'imagem maior que 8 MB',
  2207005: 'formato de imagem não aceito',
  2207009: 'proporção não aceita',
  2207010: 'legenda longa demais',
  2207026: 'formato de vídeo não aceito (resolução, fps, codec ou duração)',
  2207052: 'a Meta não conseguiu baixar o arquivo do servidor',
  2207053: 'falha temporária no envio da Meta',
  2207006: 'mídia não encontrada',
  2207008: 'o container expirou',
};
function motivoDoErro(sub, status) {
  return MOTIVOS[sub] ? `${MOTIVOS[sub]} (${sub})` : (status || 'ERROR');
}

async function statusDoContainer(conta, id) {
  const d = await get(`/${id}`, { fields: 'status_code,status' }, conta.accessToken);
  return { statusCode: d.status_code, status: d.status || null };
}

async function publicarContainer(conta, id) {
  const d = await post(`/${conta.igUserId}/media_publish`, { creation_id: id }, conta.accessToken);
  if (!d?.id) throw new ErroPassageiro('SEM_MIDIA', 'A Meta não devolveu o id da publicação');
  return String(d.id);
}

async function linkDaMidia(conta, mediaId) {
  try {
    return (await get(`/${mediaId}`, { fields: 'permalink' }, conta.accessToken)).permalink || null;
  } catch {
    return null; // opcional; stories às vezes não têm
  }
}

/** Resposta do media_publish perdida: acha a mídia pela data e pela legenda. */
async function acharPublicada(conta, entrada, desde) {
  try {
    const d = await get(`/${conta.igUserId}/media`, { fields: 'id,caption,timestamp', limit: 10 }, conta.accessToken);
    const achada = (d.data || []).find(m => m.timestamp && new Date(m.timestamp).getTime() >= desde - MINUTO
      && (entrada.tipo === 'STORY' || (m.caption || '') === (entrada.legenda || '')));
    return achada?.id || null;
  } catch {
    return null;
  }
}

/* ── Classificação de erro (errors.ts + decideFailure) ──────────────────── */

/** "Ainda processando" na hora do media_publish (9007 / 2207027). */
function naoPronto(err) {
  return Number(err?.code) === 9007 || Number(err?.subcode) === 2207027
    || /not ready|isn't ready|não está pronta/i.test(String(err?.message || ''));
}

function passageiro(err) {
  if (err instanceof ErroPassageiro) return true;
  if (!(err instanceof GraphError)) return true;                 // rede, timeout
  const code = Number(err.code);
  if (err.status >= 500) return true;
  if ([1, 2, 4, 17, 32, 613, -1].includes(code)) return true;    // instabilidade e limite de chamadas
  if (err.subcode && [2207001, 2207003, 2207020, 2207032, 2207053].includes(Number(err.subcode))) return true;
  // "Failed to create media" sem subcódigo (a mensagem da conta pode vir em outro idioma).
  if (/failed to create media|re-?create (the )?media/i.test(`${err.tecnica || ''} ${err.message || ''}`)) return true;
  return false;
}

function ehErroDaConta(err) {
  return err?.code === 'SEM_TOKEN' || !!require('./contas').classificarErro(err);
}

/* ── A execução de UMA publicação numa conta ─────────────────────────────── */

function intervaloDeConsulta(entrada, idadeMs) {
  const video = entrada.midia.kind === 'video';
  if (!video) return 3 * SEGUNDO;
  return idadeMs < MINUTO ? 8 * SEGUNDO : idadeMs < 5 * MINUTO ? 20 * SEGUNDO : 45 * SEGUNDO;
}

async function uma(conta, entrada, estado) {
  if (!estado.containerId) {
    estado.containerId = await criarContainer(conta, entrada, estado);
    estado.criadoEm = tempo.agora();
  }

  for (;;) {
    const idade = tempo.agora() - estado.criadoEm;
    const st = await statusDoContainer(conta, estado.containerId);
    if (st.statusCode === 'FINISHED') { lembrarEndereco(entrada, estado); break; }
    if (st.statusCode === 'PUBLISHED') {
      const id = await acharPublicada(conta, entrada, estado.inicio);
      return { mediaId: id, permalink: id ? await linkDaMidia(conta, id) : null };
    }
    if (st.statusCode === 'EXPIRED') {
      estado.containerId = null;
      throw new ErroPassageiro('CONTAINER_EXPIRADO', 'O container de mídia expirou; um novo será criado.');
    }
    if (st.statusCode === 'ERROR') {
      const sub = Number(String(st.status || '').match(/(2207\d{3})/)?.[1]);
      const caminho = estado.direto ? 'envio direto' : estado.viaIp ? 'URL pelo IP' : 'URL do domínio';
      console.log(`⚠️ [Publicação] @${conta.username} container ${estado.containerId} (${caminho}) ERROR: ${st.status || '(sem detalhe)'}`);
      (estado.tentados ||= []).push(caminho);
      estado.containerId = null;
      if (estado.direto) {
        // Recusado pelo envio direto: tenta na hora o jeito antigo (a Meta baixa pela URL).
        estado.porUrl = true;
        return uma(conta, entrada, estado);
      }
      if (!estado.trocouEndereco && estado.reservas && (estado.reservas.url || estado.reservas.capaUrl)) {
        // A Meta não baixou pelo domínio (ou pelo IP): tenta na hora pelo outro endereço.
        estado.trocouEndereco = true;
        estado.viaIp = !estado.viaIp;
        estado.porUrl = true;
        if (!estado.viaIp) memoria.ipFuncionou = 0;
        console.log(`↪️ [Publicação] @${conta.username} — tentando ${estado.viaIp ? 'pelo IP da VPS (plano B)' : 'pelo domínio'}`);
        return uma(conta, entrada, estado);
      }
      if (!estado.tentouDireto && cabeEnvioDireto(entrada)) {
        // A URL falhou pelos dois endereços: último recurso, o vídeo vai direto para a Meta.
        console.log(`↪️ [Publicação] @${conta.username} — URL recusada; enviando o vídeo direto${temLegenda(entrada) ? ' (a legenda será conferida)' : ''}`);
        estado.forcarDireto = true;
        estado.porUrl = false;
        return uma(conta, entrada, estado);
      }
      const tentados = estado.tentados.length > 1 ? ` — tentado: ${estado.tentados.join(', ')}` : '';
      throw new GraphError({ message: `A Meta não conseguiu processar a mídia: ${motivoDoErro(sub, st.status)}${tentados}`, code: 9, error_subcode: Number.isFinite(sub) ? sub : undefined }, 400);
    }
    if (idade > LIMITE_DO_CONTAINER) {
      estado.containerId = null;
      throw new ErroPassageiro('PROCESSAMENTO_LENTO', 'O Instagram não terminou de processar a mídia a tempo.', 2 * MINUTO);
    }
    await tempo.esperar(intervaloDeConsulta(entrada, idade));
  }

  // Uma tentativa anterior pode ter chamado media_publish e perdido a resposta.
  if (estado.publishChamado) {
    const st = await statusDoContainer(conta, estado.containerId).catch(() => null);
    if (st?.statusCode === 'PUBLISHED') {
      const id = await acharPublicada(conta, entrada, estado.inicio);
      return { mediaId: id, permalink: id ? await linkDaMidia(conta, id) : null };
    }
  }
  estado.publishChamado = true;
  let mediaId;
  try {
    mediaId = await publicarContainer(conta, estado.containerId);
  } catch (err) {
    if (naoPronto(err)) {
      estado.publishChamado = false;
      await tempo.esperar(20 * SEGUNDO);
      return uma(conta, entrada, estado);
    }
    if (passageiro(err)) {
      const st = await statusDoContainer(conta, estado.containerId).catch(() => null);
      if (st?.statusCode === 'PUBLISHED') {
        const id = await acharPublicada(conta, entrada, estado.inicio);
        return { mediaId: id, permalink: id ? await linkDaMidia(conta, id) : null };
      }
    }
    throw err;
  }
  return conferirPublicada(conta, entrada, estado, mediaId);
}

/**
 * O link da publicação e a conferência da legenda: a Meta já publicou Reel
 * do envio direto sem a legenda mandada. Sem legenda lá, o resultado avisa e
 * os próximos Reels com legenda vão primeiro pela URL.
 */
async function conferirPublicada(conta, entrada, estado, mediaId) {
  let info = null;
  try { info = await get(`/${mediaId}`, { fields: 'permalink,caption' }, conta.accessToken); } catch { /* opcional */ }
  const semLegenda = !!info && entrada.tipo !== 'STORY' && temLegenda(entrada) && !String(info.caption || '').trim();
  if (semLegenda) {
    console.log(`⚠️ [Publicação] @${conta.username} — a Meta publicou SEM a legenda (${estado.direto ? 'envio direto' : 'pela URL'})`);
    if (estado.direto) memoria.diretoSemLegenda = tempo.agora();
  }
  return { mediaId, permalink: info?.permalink || null, ...(semLegenda ? { semLegenda: true } : {}) };
}

/**
 * Publica uma mídia numa conta.
 *
 * @param {object} conta — `igUserId`, `accessToken`, `username`
 * @param {{ tipo: 'REEL'|'IMAGE'|'STORY', midia: {kind: 'video'|'image', url: string},
 *           legenda?: string, capaUrl?: string, thumbOffsetMs?: number, noFeed?: boolean }} entrada
 * @returns {Promise<{mediaId: string|null, permalink: string|null}>}
 */
async function publicarNoInstagram(conta, entrada) {
  exigirConexao(conta);
  const estado = { containerId: null, criadoEm: 0, publishChamado: false, inicio: tempo.agora() };
  for (let tentativa = 1; ; tentativa++) {
    try {
      const r = await uma(conta, entrada, estado);
      console.log(`✅ [Publicação] @${conta.username} — ${entrada.tipo} publicado (${r.mediaId || 'id não confirmado'})`);
      return r;
    } catch (err) {
      if (ehErroDaConta(err) || !passageiro(err) || tentativa >= MAX_TENTATIVAS) throw err;
      const base = err instanceof ErroPassageiro ? err.esperaMs : MINUTO;
      const espera = Math.min(30 * MINUTO, base * 2 ** (tentativa - 1));
      console.log(`↻ [Publicação] @${conta.username} — tentativa ${tentativa} falhou (${err.message}); nova em ${Math.round(espera / 1000)}s`);
      await tempo.esperar(espera);
    }
  }
}

module.exports = { publicarNoInstagram, ErroPassageiro, MAX_TENTATIVAS, _tempo: tempo, _podeEnviarDireto: podeEnviarDireto, _memoria: memoria };
