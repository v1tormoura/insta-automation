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
 * Reinício no meio: cada passo é anotado (`entrada.aoMudar`), e `retomar`
 * continua do container que já existe. Publicação com hora marcada: o container
 * fica pronto antes e `entrada.antesDePublicar` segura só o media_publish.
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
/* Entre pedir a publicação e a mídia aparecer no perfil. */
const JANELA_DA_PUBLICACAO = 15 * MINUTO;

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

/** Não há o que retomar: o container sumiu, venceu ou foi recusado. */
class SemRetomada extends Error {}

function exigirConexao(conta) {
  if (!conta?.igUserId || !conta?.accessToken) {
    throw Object.assign(
      new Error(`@${conta?.username || '?'} não está conectada pela API oficial — reconecte em Contas`),
      { code: 'SEM_TOKEN' });
  }
}

/* ── Chamadas da Content Publishing API (publishing.ts) ─────────────────── */

/* A Meta baixou pelo IP depois de falhar pelo domínio: por 6 h, IP primeiro. */
const PREFERIR_IP_MS = 6 * 60 * MINUTO;
const memoria = { ipFuncionou: 0 };
const temLegenda = entrada => !!String(entrada.legenda || '').trim();

/* O upload resumable (rupload.facebook.com) só existe pra quem entrou pelo
   Login do Facebook/Unified Login — a documentação da Meta não lista esse
   host pro Login do Instagram puro (token "IG…", graph.instagram.com). Pra
   essas contas a tentativa de envio direto falhava com uma mensagem que
   parecia "token inválido", mesmo o token tendo acabado de funcionar na
   criação do container — não era a conta, era o host errado pro tipo de
   token dela. */
const cabeEnvioDireto = (conta, entrada) => UPLOAD_DIRETO && api.ehTokenDoFacebook(conta.accessToken) && entrada.midia.kind === 'video'
  && !!entrada.midia.arquivo && (entrada.tipo === 'STORY' || (entrada.tipo === 'REEL' && !temLegenda(entrada) && !entrada.capaUrl && entrada.thumbOffsetMs == null));
const podeEnviarDireto = (conta, entrada, estado = {}) => cabeEnvioDireto(conta, entrada) && !estado.porUrl;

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
  if (podeEnviarDireto(conta, entrada, estado)) {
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
      /* A conta só prova problema de verdade (token, banimento) na CRIAÇÃO do
         container — foi aí que o token acabou de ser usado com sucesso ou
         não. Uma falha no ENVIO DOS BYTES (rede, vídeo recusado, o que for)
         não é prova de conta ruim — o token já funcionou segundos antes, ali
         mesmo. Achar o contrário e desistir na hora, sem tentar a URL (que
         costuma funcionar), foi visto em produção: o aviso de "token
         inválido — reconecte a conta" disparava para uma conta saudável, só
         porque a MENSAGEM do erro de upload parecia a de um token vencido. */
      if (etapa === 'container' && (ehErroDaConta(err) || passageiro(err))) throw err;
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
  if (entrada.tipo === 'REEL') {
    console.log(`[Publicação] @${conta.username} — criando Reel por URL: ${[...String(campos.caption || '')].length} caracteres na legenda, capa ${campos.cover_url ? 'presente' : 'ausente'}`);
  }
  estado.criacaoMeta = {};
  const d = await post(`/${conta.igUserId}/media`, campos, conta.accessToken, estado.criacaoMeta);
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

async function publicarContainer(conta, id, diagnostico) {
  const d = await post(`/${conta.igUserId}/media_publish`, { creation_id: id }, conta.accessToken, diagnostico);
  if (!d?.id) throw new ErroPassageiro('SEM_MIDIA', 'A Meta não devolveu o id da publicação');
  return { mediaId: String(d.id), problemaDaMeta: d.config_issue };
}

/** Resposta do media_publish perdida: acha a mídia pela data e pela legenda (que o Instagram pode ter recusado). */
async function procurarPublicada(conta, entrada, desde, ate = Infinity) {
  const d = await get(`/${conta.igUserId}/media`, { fields: 'id,caption,timestamp', limit: 25 }, conta.accessToken);
  const recentes = (d.data || []).filter(m => {
    const quando = new Date(m.timestamp || NaN).getTime();
    return quando >= desde - MINUTO && quando <= ate;
  });
  const achada = recentes.find(m => entrada.tipo === 'STORY' || (m.caption || '') === (entrada.legenda || ''))
    || recentes.find(m => !m.caption);
  return achada?.id || null;
}
const acharPublicada = (...args) => procurarPublicada(...args).catch(() => null);

/** O container já foi publicado: devolve a mídia, ou o aviso de que não deu para identificá-la. */
async function jaPublicada(conta, entrada, estado) {
  const id = await acharPublicada(conta, entrada, estado.inicio);
  return id ? conferirPublicada(conta, entrada, estado, id)
    : { mediaId: null, permalink: null, ...(temLegenda(entrada) ? { legendaNaoVerificada: true } : {}) };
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

/** Instabilidade da Meta ou da rede que sobrou depois das tentativas: vale insistir mais tarde. */
function valeTentarDepois(err) {
  if (err instanceof ErroPassageiro) return true;
  if (err instanceof GraphError) return passageiro(err) && !ehErroDaConta(err);
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(`${err?.message} ${err?.cause?.code}`);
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
    if (estado.soRetomar) throw new SemRetomada();
    estado.containerId = await criarContainer(conta, entrada, estado);
    estado.criadoEm = tempo.agora();
    await entrada.aoMudar?.(estado);
  }

  for (;;) {
    const idade = tempo.agora() - estado.criadoEm;
    const st = await statusDoContainer(conta, estado.containerId);
    if (st.statusCode === 'FINISHED') { lembrarEndereco(entrada, estado); break; }
    if (st.statusCode === 'PUBLISHED') return jaPublicada(conta, entrada, estado);
    if (estado.soRetomar && ['EXPIRED', 'ERROR'].includes(st.statusCode)) throw new SemRetomada();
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
      if (!estado.tentouDireto && cabeEnvioDireto(conta, entrada)) {
        // A URL falhou pelos dois endereços: último recurso, o vídeo vai direto para a Meta.
        console.log(`↪️ [Publicação] @${conta.username} — URL recusada; enviando o vídeo direto`);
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
  if (estado.publicandoEm) {
    const st = await statusDoContainer(conta, estado.containerId).catch(() => null);
    if (st?.statusCode === 'PUBLISHED') return jaPublicada(conta, entrada, estado);
  }
  await entrada.antesDePublicar?.();
  estado.publicandoEm ||= tempo.agora();
  await entrada.aoMudar?.(estado);
  let publicada;
  try {
    estado.publicacaoMeta = {};
    publicada = await publicarContainer(conta, estado.containerId, estado.publicacaoMeta);
  } catch (err) {
    if (naoPronto(err)) {
      estado.publicandoEm = 0;
      await tempo.esperar(20 * SEGUNDO);
      return uma(conta, entrada, estado);
    }
    if (passageiro(err)) {
      const st = await statusDoContainer(conta, estado.containerId).catch(() => null);
      if (st?.statusCode === 'PUBLISHED') return jaPublicada(conta, entrada, estado);
      throw err; // pode ter saído: a próxima tentativa confere antes de publicar
    }
    estado.publicandoEm = 0;
    await entrada.aoMudar?.(estado);
    throw err;
  }
  return conferirPublicada(conta, entrada, estado, publicada.mediaId, publicada.problemaDaMeta);
}

/**
 * O link da publicação e a conferência da legenda. `CAPTION_NOT_ATTACHED` é a
 * Meta avisando que publicou sem a legenda porque o texto não passou na
 * verificação dela (changelog da API, out/2026). Não dá para corrigir depois:
 * a API não edita legenda de post publicado.
 */
async function conferirPublicada(conta, entrada, estado, mediaId, problemaDaMeta) {
  let info = null;
  const legendaEsperada = entrada.tipo !== 'STORY' && temLegenda(entrada);
  const recusouLegenda = legendaEsperada && problemaDaMeta === 'CAPTION_NOT_ATTACHED';
  const normalizarLegenda = texto => String(texto || '').replace(/\r\n/g, '\n').normalize('NFC').trim();
  const bate = publicada => normalizarLegenda(publicada?.caption) === normalizarLegenda(entrada.legenda);
  /* 7s (0+2+5) dava muito falso positivo: a Meta nem sempre reflete a legenda
     na leitura tão rápido quanto isso, sobretudo com várias contas publicando
     juntas — o post saía com legenda, mas a conferência via vazia e avisava
     "sem legenda confirmada" à toa. Agora vai até 35s de chances. */
  const pausas = legendaEsperada && !recusouLegenda ? [0, 2 * SEGUNDO, 3 * SEGUNDO, 5 * SEGUNDO, 10 * SEGUNDO, 15 * SEGUNDO] : [0];
  for (const pausa of pausas) {
    if (pausa) await tempo.esperar(pausa);
    try {
      info = await get(`/${mediaId}`, { fields: 'permalink,caption' }, conta.accessToken);
      if (!legendaEsperada || bate(info)) break;
    } catch { /* mantém a última resposta válida */ }
  }
  const semLegenda = recusouLegenda || (legendaEsperada && !!info && !normalizarLegenda(info.caption));
  if (semLegenda) {
    console.log(`⚠️ [Publicação] @${conta.username} — legenda ausente após a conferência (${estado.direto ? 'envio direto' : 'pela URL'})`);
    if (entrada.tipo === 'REEL') {
      console.warn('[Publicação] rastreio de legenda', {
        mediaId,
        containerId: estado.containerId,
        criarRequestId: estado.criacaoMeta?.requestId,
        publicarRequestId: estado.publicacaoMeta?.requestId,
        leituraDaLegenda: info && Object.hasOwn(info, 'caption') ? 'campo presente' : info ? 'campo omitido' : 'sem resposta',
      });
    }
  }
  if (recusouLegenda) console.warn(`[Publicação] @${conta.username} — Meta respondeu CAPTION_NOT_ATTACHED para ${mediaId}`);
  return { mediaId, permalink: info?.permalink || null, ...(semLegenda ? { semLegenda: true } : {}), ...(recusouLegenda ? { legendaRecusada: true } : {}),
    ...(legendaEsperada && !semLegenda && !bate(info) ? { legendaNaoVerificada: true } : {}) };
}

/**
 * Publica uma mídia numa conta.
 *
 * @param {object} conta — `igUserId`, `accessToken`, `username`
 * @param {{ tipo: 'REEL'|'IMAGE'|'STORY', midia: {kind: 'video'|'image', url: string},
 *           legenda?: string, capaUrl?: string, thumbOffsetMs?: number, noFeed?: boolean,
 *           aoMudar?: (estado: object) => Promise<void>, antesDePublicar?: () => Promise<void> }} entrada
 * @returns {Promise<{mediaId: string|null, permalink: string|null}>}
 */
async function publicarNoInstagram(conta, entrada) {
  exigirConexao(conta);
  return comTentativas(conta, entrada, { containerId: null, criadoEm: 0, publicandoEm: 0, inicio: tempo.agora() });
}

/**
 * Continua uma publicação interrompida, a partir do que foi anotado dela.
 * @param {{containerId: string, criadoEm: number, publicandoEm: number, inicio: number}} salvo
 * @returns {Promise<object|null>} null = não há o que aproveitar, e nada foi publicado: comece de novo
 */
async function retomar(conta, entrada, salvo) {
  exigirConexao(conta);
  try {
    return await comTentativas(conta, entrada, { ...salvo, soRetomar: true });
  } catch (err) {
    const containerSumiu = err instanceof GraphError && !passageiro(err) && !ehErroDaConta(err) && Number(err.code) === 100;
    if (!(err instanceof SemRetomada) && !containerSumiu) throw err;
    if (!salvo.publicandoEm) return null;
    /* A publicação chegou a ser pedida. Sem conseguir ler o perfil não dá para
       saber se saiu, e aí o erro sobe: repetir às cegas publicaria duas vezes. */
    const id = await procurarPublicada(conta, entrada, salvo.publicandoEm, salvo.publicandoEm + JANELA_DA_PUBLICACAO);
    return id ? conferirPublicada(conta, entrada, { ...salvo }, id) : null;
  }
}

async function comTentativas(conta, entrada, estado) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const r = await uma(conta, entrada, estado);
      console.log(`✅ [Publicação] @${conta.username} — ${entrada.tipo} publicado (${r.mediaId || 'id não confirmado'})`);
      return r;
    } catch (err) {
      if (err instanceof SemRetomada || err?.parar || ehErroDaConta(err) || !passageiro(err) || tentativa >= MAX_TENTATIVAS) throw err;
      const base = err instanceof ErroPassageiro ? err.esperaMs : MINUTO;
      const espera = Math.min(30 * MINUTO, base * 2 ** (tentativa - 1));
      console.log(`↻ [Publicação] @${conta.username} — tentativa ${tentativa} falhou (${err.message}); nova em ${Math.round(espera / 1000)}s`);
      await tempo.esperar(espera);
    }
  }
}

module.exports = { publicarNoInstagram, retomar, valeTentarDepois, ErroPassageiro, MAX_TENTATIVAS, _tempo: tempo, _podeEnviarDireto: podeEnviarDireto, _memoria: memoria };
