require('dotenv').config();

const { Worker }   = require('bullmq');
const connection   = require('./connection');
const connectDB    = require('../config/db');
const Post         = require('../models/Post');
const Account      = require('../models/Account');
const { postReel: postReelPrivate } = require('../services/instagramPrivateService');
const { postReel: postReelGraph, prepareVideo } = require('../services/instagramAPI');
/* Um arquivo por conta no caminho mobile — ver o cabeçalho do módulo para o
   porquê: até aqui todas as contas subiam o MESMO arquivo, byte a byte. */
const { prepararParaConta, descartar } = require('../services/midiaPorConta');
/* Teto diário e janela de horário. O teto nascia 999999 — sem limite — e não
   havia janela: a conta publicava de madrugada como publica de tarde. */
const { podePublicar } = require('../services/ritmoDaConta');
const { writeAccountLog } = require('../utils/accountLogger');
const { broadcast }       = require('../events/broadcaster');
const { classifyError }   = require('../jobs/healthCheck');
const traduzirErro        = require('../utils/traduzirErro');
const { runPromoAfterPost } = require('../jobs/promoJob');
// Ordenação humanizada — as mesmas regras da campanha, para Postar e Loop não
// terem uma segunda implementação que divirja com o tempo.
const { criarRandom, embaralhar, espacarPorConta } = require('../services/publicationPlanner');

connectDB();

const delay = ms => new Promise(r => setTimeout(r, ms));

const busyRetryMap = new Map(); // para legacy posts

// ── Manutenção de locks ──────────────────────────────────────────────────────

async function unlockStuck() {
  const cutoff = new Date(Date.now() - 10 * 60 * 1000);
  await Account.updateMany(
    { isBusy: true, busySince: { $lt: cutoff } },
    { $set: { isBusy: false, busySince: null, busyReason: '' } }
  );
}

async function recoverStuckPosts() {
  const cutoff = new Date(Date.now() - 15 * 60 * 1000);
  const result = await Post.updateMany(
    { status: 'processando', updatedAt: { $lt: cutoff } },
    { $set: { status: 'erro', error: 'Processamento interrompido — worker reiniciado' } }
  );
  if (result.modifiedCount > 0) {
    console.log(`♻️  ${result.modifiedCount} post(s) travado(s) em 'processando' marcado(s) como erro`);
  }
}

// Jobs em 'running' ao reiniciar o worker indicam crash durante execução.
// Jobs em 'waiting_interval' com nextRoundAt expirado indicam Redis reiniciado (sem persistência).
// Ambos são re-enfileirados automaticamente.
/**
 * @param {{naPartida?: boolean}} [opts]
 *
 * ── Por que a partida não espera os 15 minutos
 *
 * A carência existe para o tique periódico: ali um job em `running` PODE estar
 * rodando de verdade neste instante, e re-enfileirá-lo criaria publicação
 * duplicada. Na PARTIDA é o contrário — o processo acabou de subir, então não
 * há execução nenhuma em curso e todo `running` no banco é, por definição,
 * órfão de um worker que morreu.
 *
 * Esperar a carência ali custava caro e sem ganho: um deploy no meio de uma
 * conversão de vídeo deixava o envio parado por até 20 minutos (15 de carência
 * mais o tique de 5), e da tela isso se via como "está processando e não sai
 * nada" — sem nenhum erro para explicar.
 */
async function recoverStuckJobs({ naPartida = false } = {}) {
  const Job      = require('../models/Job');
  const postQueue = require('./postQueue');
  const cutoff   = new Date(Date.now() - 15 * 60 * 1000);

  // 1. Jobs travados em 'running' (crash durante execução)
  const stuck = await Job.find(
    naPartida ? { status: 'running' } : { status: 'running', updatedAt: { $lt: cutoff } }
  );
  for (const job of stuck) {
    try {
      const bullJob = await postQueue.add('job_round', { jobId: String(job._id) }, { delay: 0 });
      await Job.findByIdAndUpdate(job._id, { status: 'queued', bullMqJobId: String(bullJob.id) });
      console.log(`♻️  [Job] "${job.name}" (${job._id}) re-enfileirado após restart`);
    } catch (e) {
      console.error(`[Job] Falha ao recuperar job ${job._id}:`, e.message);
    }
  }

  // 2. Jobs em 'waiting_interval' cujo delayed job foi perdido (Redis restart sem AOF)
  const now = new Date();
  const stuckWaiting = await Job.find({ status: 'waiting_interval', nextRoundAt: { $lt: now } });
  for (const job of stuckWaiting) {
    try {
      const bullJob = await postQueue.add('job_round', { jobId: String(job._id) }, { delay: 0 });
      await Job.findByIdAndUpdate(job._id, { status: 'queued', bullMqJobId: String(bullJob.id) });
      console.log(`♻️  [Job] "${job.name}" (${job._id}) re-enfileirado após perda de delayed job`);
    } catch (e) {
      console.error(`[Job] Falha ao recuperar waiting_interval job ${job._id}:`, e.message);
    }
  }
}

// Campanhas: mesmo desenho do recoverStuckJobs — o plano vive no Mongo, então
// jobs perdidos num restart do Redis são reenfileirados a partir dele.
async function recoverCampaigns() {
  const { recuperarCampanhas } = require('../jobs/campaignRecovery');
  return recuperarCampanhas();
}

unlockStuck();
recoverStuckPosts().catch(e => console.error('recoverStuckPosts:', e.message));
recoverStuckJobs({ naPartida: true }).catch(e => console.error('recoverStuckJobs:', e.message));
recoverCampaigns().catch(e => console.error('recoverCampaigns:', e.message));
setInterval(async () => { try { await unlockStuck(); } catch {} }, 60_000);
setInterval(async () => { try { await recoverStuckJobs(); } catch (e) { console.error('recoverStuckJobs interval:', e.message); } }, 5 * 60_000);
setInterval(async () => { try { await recoverCampaigns(); } catch (e) { console.error('recoverCampaigns interval:', e.message); } }, 5 * 60_000);

// ── Helpers de conta ────────────────────────────────────────────────────────

function isSameDay(date) {
  if (!date) return false;
  const d = new Date(date), now = new Date();
  return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
}

/**
 * A conta pode publicar agora?
 *
 * Era `postsToday < dailyPostLimit`, e `dailyPostLimit` nascia 999999 — na
 * prática, sem teto. Com o loop a cada 40 minutos, cada conta publicava umas
 * 36 vezes por dia, 24 horas por dia, sem parar de madrugada.
 *
 * Trinta e seis publicações distribuídas uniformemente pelas 24 horas é o
 * padrão mais característico de automação que existe: não depende de analisar
 * conteúdo, arquivo, IP ou dispositivo — basta contar publicações por hora.
 * Nenhuma humanização de pixel compensa isso.
 *
 * `ritmoDaConta` decide teto e janela; aqui fica só a virada do dia, que é
 * responsabilidade de quem tem o banco na mão.
 */
/**
 * Ritmo E cota da API, no mesmo veredito.
 *
 * O ritmo (teto/janela, hoje desligado por padrão) é escolha de quem opera. A
 * cota é do Meta: 50 publicações por conta em 24h pela API, e não há como
 * desligar. Os dois param a publicação do mesmo jeito, então saem pelo mesmo
 * `{ pode, motivo, ate }` — quem chama não precisa saber qual dos dois foi.
 *
 * Só consulta a cota se o ritmo já liberou: não gasta chamada na Graph para
 * uma conta que o ritmo ia barrar de qualquer jeito.
 */
async function podePublicarAgora(account, agora = new Date(), contaParaRitmo = account) {
  /* `contaParaRitmo` e a versao normalizada (postsToday zerado na virada do
     dia); `account` e o DOCUMENTO real — e dele que sai o token, via getter
     do schema. Espalhar um doc do Mongoose ({ ...doc }) copia $__ e _doc, nao
     os campos: foi assim que a cota passou em branco na primeira rodada. */
  const ritmo = podePublicar(contaParaRitmo, agora);
  if (!ritmo.pode) return ritmo;
  if (!account?.accessToken || !account?.igUserId) return ritmo; // cota é só da Graph
  const cotaDaApi = require('../services/cotaDaApi');
  const cota = await cotaDaApi.consultar(account);
  if (!cota?.cheia) return ritmo;
  const ate = await cotaDaApi.proximaLiberacao(account, agora);
  return { pode: false, motivo: cotaDaApi.motivo(cota, ate), ate, cotaCheia: true };
}

async function checkDailyLimit(account) {
  if (!isSameDay(account.lastPostDate)) {
    await Account.findByIdAndUpdate(account._id, { postsToday: 0, lastPostDate: new Date() });
    account.postsToday = 0;
  }
  return podePublicarAgora(account);
}

async function registerSuccess(account) {
  await Account.findByIdAndUpdate(account._id, {
    postsToday:   (account.postsToday || 0) + 1,
    lastPostDate: new Date(),
    lastPostAt:   new Date(),
    healthStatus: 'ativa',
    lastError:    '',
  });
}

/* Inclui o francês do app ("nombre maximal de publications…"): era a mensagem
   que chegava e não casava com nada, virando erro genérico 55 vezes num dia. */
function isGraphApiPublishLimit(err) {
  return require('../services/cotaDaApi').ehErroDeCota(err)
    || /application request limit/i.test(err?.message || '');
}

// ── Publicação instagrapi ─────────────────────────────────────────────────

// Mapeamento de erro instagrapi → healthStatus no MongoDB.
// Undefined = não altera healthStatus (erro de infraestrutura, não de sessão).
const _IG_HEALTH = {
  SESSION_EXPIRED:       'sessao_expirada',
  NO_INSTAGRAPI_SESSION: 'sessao_expirada',
  CHALLENGE_REQUIRED:    'restrita',
  FEEDBACK_REQUIRED:     'restrita',
  RATE_LIMITED:          'restrita',
  /* Faltava. Sem esta linha a suspensão caía em `classifyError`, que a lê
     como transitória, e a conta suspensa seguia recebendo tentativa de
     publicação a cada rodada — da mesma fila, pelo mesmo IP das outras. */
  ACCOUNT_SUSPENDED:     'banida',
};

// Exponential backoff with jitter for RATE_LIMITED responses.
const _IG_RATE_BACKOFF_BASE = 60_000;  // 1 min base
const _IG_RATE_BACKOFF_MAX  = 5 * 60_000;  // 5 min ceiling
const _IG_RATE_MAX_RETRIES  = 2;

async function publishViaInstagrapi(account, post) {
  const { getProvider }       = require('../providers/ProviderFactory');
  const { getSessionManager } = require('../services/instagrapi/SessionManager');
  const provider = getProvider(account);
  const sm       = getSessionManager();

  const postType = post.postType || 'reel';
  if (postType === 'story') {
    // Story é desviado antes daqui. Se chegou, o desvio quebrou — e a mensagem
    // precisa dizer isso, não culpar o instagrapi, que publica story sem
    // problema pelo `storyService`.
    throw Object.assign(
      new Error('story chegou ao caminho de reel — o desvio em publishOneAccount não foi aplicado'),
      { code: 'STORY_MAL_ROTEADO' }
    );
  }

  /* ── A mídia desta conta ────────────────────────────────────────────────

     Este caminho mandava `post.media` cru para o `clip_upload`: o arquivo que
     a pessoa subiu, sem conversão, sem limpeza de metadados, e o MESMO para
     todas as contas. Todo o pipeline de vídeo vivia no ramo do Graph API, e
     estas contas não passam por lá.

     Agora cada conta recebe um arquivo próprio, ÚNICO POR PUBLICAÇÃO: em spec
     de Reels, sem metadados de origem, e com as micro-variações do humanizador
     semeadas por um token de publicação. Não só a conta A difere da B — a mesma
     conta repostando o mesmo reel (o caso do loop) sai com bytes diferentes a
     cada vez. Ver o comentário sobre a semente em midiaPorConta.js.

     A conversão fica FORA do laço de tentativas de propósito: o token é sorteado
     UMA vez aqui, então os retries de 429 reusam o mesmo arquivo (não re-encodam
     à toa). Só uma nova execução do job gera um arquivo novo — que é o certo,
     é outra publicação. */
  const midia = await prepararParaConta(post, account);
  /* Legenda variada POR CONTA (spintax `{a|b}`), resolvida aqui porque é aqui
     que se sabe QUAL conta publica — a mesma semente estável (post+conta) do
     arquivo, então a legenda também é fixa por conta e sobrevive a retry. Sem
     `{…}` na legenda, `resolverLegenda` devolve o texto intacto (no-op). Cópia
     sempre, nunca o doc do Mongoose: mutar `post.caption` no laço vazaria a
     legenda de uma conta para a próxima. */
  const { resolverLegenda } = require('../services/variarLegenda');
  const legendaFinal = resolverLegenda(post.caption, `${post._id}:${account._id}`);
  const postParaPublicar = {
    ...(post.toObject ? post.toObject() : post),
    media:   midia.caminho,
    caption: legendaFinal,
  };

  let attempt = 0;
  try {
  while (true) {
    try {
      writeAccountLog(account.username, `Publicando via instagrapi (${postType})${attempt > 0 ? ` — tentativa ${attempt + 1}` : ''}...`);
      const r = postType === 'reel'
        ? await provider.publishReel(account, postParaPublicar)
        : await provider.publishPost(account, postParaPublicar);
      await sm.recordSuccess(String(account._id));
      writeAccountLog(account.username, 'Publicado com sucesso via instagrapi');
      if (r?.caption_status === 'unconfirmed') {
        writeAccountLog(account.username, 'Reel publicado, mas não foi possível confirmar a legenda no Instagram.');
      }
      // Devolve o id da mídia recém-criada. A campanha o guarda para comentar
      // exatamente nesta publicação, em vez de procurar a mais recente da conta.
      // Prefere a forma "pk_userid": com o pk puro, media_comment() gasta uma
      // requisição extra só para descobrir o dono da mídia.
      /* E o IP por onde ESTA publicação saiu, medido pelo serviço na hora.
         Gravado na conta para o cartão comparar com o IP do login: sessão
         fixa de fornecedor expira, e quando expira o mesmo identificador
         recebe outro endereço — a conta que logou de um IP e publica de
         outro é o padrão de conta invadida. Sem gravar, isso acontece em
         silêncio. `null` quando o ipify não respondeu: não toca no campo. */
      if (r?.ip_de_saida) {
        Account.updateOne({ _id: account._id }, {
          $set: { publishIp: String(r.ip_de_saida).slice(0, 45), publishIpEm: new Date() },
        }).catch(() => {});
      }
      return { mediaId: String(r?.media_full_id || r?.media_id || '') };
    } catch (igErr) {
      if (igErr.code === 'RATE_LIMITED' && attempt < _IG_RATE_MAX_RETRIES) {
        attempt++;
        const jitter    = Math.random() * 30_000;
        const backoffMs = Math.min(_IG_RATE_BACKOFF_BASE * Math.pow(2, attempt) + jitter, _IG_RATE_BACKOFF_MAX);
        writeAccountLog(account.username, `Rate limited — aguardando ${Math.round(backoffMs / 1000)}s antes de tentar novamente`);
        await delay(backoffMs);
        continue;
      }
      await sm.recordFailure(String(account._id), igErr).catch(() => {});
      throw igErr;
    }
  }
  } finally {
    /* O arquivo desta conta já cumpriu o papel, tenha subido ou não.

       Sem esta limpeza, cada volta do loop deixa um arquivo de dezenas de MB
       por conta. Um loop de 44 reels em 5 contas gera 220 arquivos por ciclo:
       o disco enche em dias, e o sintoma aparece como falha de publicação sem
       relação aparente com disco.

       No `finally` e não depois do `return`: o caminho de erro é justamente o
       que mais repete. */
    descartar(midia.caminho, midia.proprio);
  }
}

// ── Story ────────────────────────────────────────────────────────────────
// Delega ao serviço que a página de Stories usa, em vez de repetir a escolha
// de provedor aqui. Duas implementações da mesma decisão divergem, e foi assim
// que o caminho agendado ficou sem saber publicar story.

async function publicarStoryAgendado(account, post) {
  const { postStory } = require('../services/storyService');
  writeAccountLog(account.username, 'Publicando story...');

  const info = await postStory(account, {
    imageUrl: post.media,
    caption:  post.caption || '',
    linkUrl:  post.storyLink || null,
    linkText: post.storyLinkText || null,
  });

  writeAccountLog(account.username, `Story publicado via ${info.method}`);
  return { mediaId: String(info.id || '') };
}

// ── Publicação (Graph API → Private API fallback) ─────────────────────────

async function publishWithRetry(post, account, preProcessedVideoUrl) {
  const fs   = require('fs');
  const path = require('path');

  if (account.accessToken && account.igUserId) {
    writeAccountLog(account.username, 'Publicando via Graph API (Meta)...');
    try {
      const id = await postReelGraph(account, post, preProcessedVideoUrl || null);
      writeAccountLog(account.username, 'Publicado com sucesso via Graph API');
      return { mediaId: id ? String(id) : '' };
    } catch (err) {
      writeAccountLog(account.username, `Graph API: ${err.message}`);
      if (!isGraphApiPublishLimit(err)) throw err;
      /* O Meta disse que a cota encheu — vale mais que a consulta com cache.
         Gravar aqui faz a PRÓXIMA rodada adiar em vez de tentar de novo. */
      require('../services/cotaDaApi').marcarCheia(account);
      writeAccountLog(account.username, 'Cota da API do Instagram cheia (50/24h) — tentando Private API como fallback...');
    }
  }

  const hasCookies = fs.existsSync(path.join(__dirname, '../../sessions', account.username, 'cookies.json'));
  const hasMethod  = hasCookies || !!(account.password) || !!(account.igSession);

  /* Conta só de API oficial com a cota cheia: não há fallback. A mensagem em
     francês virava "erro" na fila; agora diz o que é e quando libera. */
  if (!hasMethod && account.accessToken && account.igUserId) {
    const cotaDaApi = require('../services/cotaDaApi');
    const ate = await cotaDaApi.proximaLiberacao(account);
    const msg = cotaDaApi.motivo({ usage: cotaDaApi.LIMITE, limite: cotaDaApi.LIMITE }, ate);
    writeAccountLog(account.username, msg);
    const erro = new Error(`@${account.username}: ${msg}`);
    erro.code = 'API_QUOTA';
    erro.retryAt = ate;
    throw erro;
  }

  if (!hasMethod) {
    const msg = 'Sem sessão/senha e sem token de API — conecte via Meta API ou importe cookies (🍪)';
    writeAccountLog(account.username, msg);
    throw new Error(`@${account.username}: ${msg}`);
  }

  writeAccountLog(account.username, 'Publicando via Private API...');
  try {
    await postReelPrivate(account, post);
    writeAccountLog(account.username, 'Publicado com sucesso via Private API');
    // A Private API não expõe o id de forma confiável — sem id, a campanha
    // marca o comentário como não suportado em vez de comentar no post errado.
    return { mediaId: '' };
  } catch (err) {
    writeAccountLog(account.username, `Private API: ${err.message}`);
    throw err;
  }
}

// ── Publicar para uma conta (helper compartilhado por legacy e Job) ─────────
// Retorna true em sucesso, lança erro em falha.

async function publishOneAccount(acc, post, preProcessedVideoUrl) {
  // Verifica se conta ainda existe e está em condições de publicar
  const accountCheck = await Account.findById(acc._id).lean();
  if (!accountCheck) throw new Error(`Conta não encontrada`);
  if (accountCheck.healthStatus === 'banida') {
    throw new Error(`Conta @${accountCheck.username} está banida — publicação cancelada`);
  }

  // Lock atômico: tenta adquirir isBusy em operação única.
  // Elimina race condition onde dois workers veem isBusy=false e ambos publicam.
  const MAX_WAIT  = 5 * 60 * 1000;
  const POLL      = 5_000;
  const startWait = Date.now();
  let account     = null;

  while (Date.now() - startWait <= MAX_WAIT) {
    // Libera locks expirados (>10min) de forma preemptiva
    const cutoff = new Date(Date.now() - 10 * 60 * 1000);
    await Account.updateOne(
      { _id: acc._id, isBusy: true, busySince: { $lt: cutoff } },
      { $set: { isBusy: false, busySince: null, busyReason: '' } }
    );

    // Tenta adquirir o lock atomicamente — só sucede se isBusy === false
    account = await Account.findOneAndUpdate(
      { _id: acc._id, isBusy: false },
      { $set: { isBusy: true, busySince: new Date(), busyReason: 'Publicando' } },
      { new: true }
    );

    if (account) break;

    if (Date.now() - startWait < MAX_WAIT) {
      writeAccountLog(acc.username, 'Conta em uso por outro processo, aguardando...');
      await delay(POLL);
    }
  }

  if (!account) throw new Error(`conta em uso — tempo de espera esgotado (5min)`);

  broadcast('accounts', { action: 'busy', accountId: account._id });
  writeAccountLog(acc.username, 'Iniciando publicação');

  const ritmo = await checkDailyLimit(account);
  if (!ritmo.pode) {
    /* A mensagem diz o motivo REAL: teto atingido e fora da janela param a
       publicação do mesmo jeito, e consertam de formas diferentes.

       `retryAt` carrega o mesmo horário em forma de `Date`, para quem lida com
       o erro programaticamente (a campanha) reagendar sem reabrir a conta e
       recalcular — só o worker.js, que já tem `ritmoDaConta` na mão, sabe
       decidir esse horário; o resto só recebe o resultado. */
    const msg = ritmo.motivo || 'Aguardando janela de publicação';
    writeAccountLog(acc.username, msg);
    await Account.findByIdAndUpdate(account._id, { isBusy: false, busySince: null, busyReason: '' });
    const erro = new Error(msg);
    erro.code = 'RHYTHM_WAIT';
    erro.retryAt = ritmo.ate;
    throw erro;
  }

  try {
    // `resultado` carrega o id da mídia publicada. Postar e Loop ignoram o
    // retorno (usam Promise.allSettled e só olham fulfilled/rejected); a
    // campanha o consome para amarrar o comentário à publicação certa.
    /* Story tem caminho próprio, antes da bifurcação por provedor.

       `publishWithRetry` e `publishViaInstagrapi` publicam REEL e POST; nenhum
       dos dois sabe fazer story, e o segundo recusava dizendo que "instagrapi
       não suporta stories" — afirmação falsa, porque o provider implementa
       `publishStory` e o serviço Python expõe `/publish/story`. O resultado era
       o story agendado nunca sair, com uma mensagem que mandava procurar no
       lugar errado.

       `storyService.postStory` é o caminho que a página de Stories já usa: ele
       escolhe entre instagrapi, Graph API, sessão privada e navegador conforme
       a conta, e cuida da figurinha de link. Usá-lo aqui faz o story agendado
       funcionar para TODO tipo de conta, não só para uma. */
    const ehStory = (post.postType || 'reel') === 'story';

    /* ── A mídia desta conta, também no caminho oficial ──────────────────

       `prepareVideo(post)` era chamada UMA vez por post, antes do laço de
       contas, e a MESMA URL ia para todas as contas Graph. A correção do
       arquivo por conta cobriu só o caminho mobile — conta conectada pela API
       oficial continuava subindo bytes idênticos aos das outras.

       Aqui a URL é gerada por conta, com a mesma semente (post, conta) do
       caminho mobile. Sem PUBLIC_URL, ou se a conversão falhar, cai na URL
       pré-processada de antes: perder a variação é ruim, não publicar é pior.

       Vale a nota sobre o que isto NÃO muda: o Graph API é servidor-a-servidor
       e a Meta espera tráfego de servidor — não há aparelho, sessão nem IP a
       isolar ali. O arquivo é o único eixo que fazia diferença, e é este. */
    let urlDaConta = null;
    let midiaGraph = null;
    if (!ehStory && account.provider !== 'instagrapi') {
      midiaGraph = await require('../services/midiaPorConta')
        .urlParaConta(post, account)
        .catch(() => null);
      urlDaConta = midiaGraph?.url || null;
    }

    /* A capa DESTA conta, se ela tem uma própria — senão o mesmo `post`,
       intacto. Cópia e não mutação: o Post é publicado em N contas em
       paralelo (ver capaPorConta.js). Story não tem capa. */
    const postDaConta = ehStory ? post : require('../services/capaPorConta').aplicar(post, account);
    if (postDaConta !== post) writeAccountLog(account.username, `Capa própria deste perfil: ${postDaConta.cover}`);

    const resultado = ehStory
      ? await publicarStoryAgendado(account, post)
      : account.provider === 'instagrapi'
        ? await publishViaInstagrapi(account, postDaConta)
        : await publishWithRetry(postDaConta, account, urlDaConta || preProcessedVideoUrl);

    /* O arquivo desta conta já cumpriu o papel.

       Diferente do caminho mobile, aqui a limpeza vem DEPOIS da publicação e
       não num `finally`: o Meta BAIXA o vídeo da nossa URL, então apagar antes
       de a publicação concluir deixaria o container do Meta pedindo um arquivo
       que não existe mais. */
    if (midiaGraph?.proprio) {
      require('../services/midiaPorConta').descartar(midiaGraph.caminho, true);
    }
    await registerSuccess(account);
    await Account.findByIdAndUpdate(account._id, { isBusy: false, busySince: null, busyReason: '' });
    broadcast('accounts', { action: 'synced' });

    runPromoAfterPost(account._id).catch(e => console.log('[Promo] erro:', e.message));

    /* Sem `await`: a notificação é um extra, e uma lentidão dela não pode
       atrasar o retorno de uma publicação que já saiu com sucesso. */
    require('../services/smartActivity/eventosDePublicacao')
      .notificarPublicado({ conta: account, contentType: ehStory ? 'story' : (post.postType || 'reel') })
      .catch(e => console.log('[SmartActivity] aviso de publicação falhou:', e.message));

    /* ── O comentário fixado ──────────────────────────────────────────────

       Agendado na FILA, com o `mediaId` que esta publicação acabou de
       devolver. Antes era um `await delay(120_000)` guardado na memória deste
       processo, e o comentário ia para "a mídia mais recente da conta",
       descoberta por consulta depois da espera. Três consequências: restart
       na janela perdia o comentário; conta que publicasse outra coisa no meio
       recebia o comentário no post errado; e conta mobile não recebia nada,
       porque o caminho antigo exigia token da API oficial.

       É o mesmo desenho que a campanha usa desde a fase 8 — não uma segunda
       arquitetura para a mesma tarefa. */
    const idDaMidia = String(resultado?.mediaId || '');

    /* O id da mídia, gravado no Post.
       É o elo que liga uma linha da fila às métricas: `Insight` guarda
       `igMediaId` e `videoViews`, e sem isto os dois lados existiam sem nada no
       meio. `updateOne` e não `post.save()` porque o mesmo documento é
       publicado em várias contas em paralelo — dois `save()` concorrentes num
       doc carregado sobrescreveriam campos um do outro. */
    if (idDaMidia) {
      await Post.updateOne(
        { _id: post._id },
        {
          $set: { igMediaId: idDaMidia },
          /* Por conta, além do "último": é o elo que a tela de alcance por
             envio usa para não perder as outras N-1 contas do mesmo Post. */
          $push: { midiasPublicadas: { accountId: account._id, igMediaId: idDaMidia, em: new Date() } },
        },
      ).catch(e => console.log('[Post] não deu para gravar o igMediaId:', e.message));
    }

    await agendarComentarioFixado(account, post, idDaMidia);

    return { ok: true, mediaId: idDaMidia };
  } catch (err) {
    writeAccountLog(acc.username, `Erro: ${err.message}`);
    const healthUpdate = {
      isBusy: false, busySince: null, busyReason: '',
      lastError: traduzirErro(err.message),
    };
    const provider = account?.provider || acc.provider;
    const classificado = provider === 'instagrapi'
      ? (_IG_HEALTH[err?.code || ''] || classifyError(err))
      : classifyError(err);

    /* Só mexe na saúde da conta quando o erro foi RECONHECIDO como problema
       de sessão, de bloqueio ou de banimento. `classifyError` devolve null de
       propósito para o que é transitório — e o comentário dela diz isso com
       todas as letras.
       
       Antes existia um `|| 'sessao_expirada'` aqui, que descartava essa
       decisão: qualquer erro não mapeado — timeout de rede, ffmpeg falhando,
       arquivo grande demais, o serviço Python reiniciando — marcava a conta
       como sessão expirada. Bastava um tropeço para a conta ser dada como
       morta logo depois de conectar, que é exatamente o "conecto e já cai".
       
       Falha de publicação e saúde de conta são coisas diferentes: a
       publicação falha e é reprocessada; a conta só muda de estado quando o
       Instagram diz alguma coisa sobre ELA. */
    if (classificado) healthUpdate.healthStatus = classificado;
    if (classificado === 'banida') {
      /* `status` e não só `healthStatus`: é `status` que os jobs filtram.
         E o trabalho pendente da conta sai da fila agora — deixar as outras
         rodadas descobrirem sozinhas custaria uma tentativa por rodada, cada
         uma saindo pelo IP compartilhado com as contas que ainda vivem. */
      healthUpdate.status = 'banida';
      require('../utils/cancelAccountWork')(acc._id, `Conta @${acc.username} suspensa pelo Instagram`).catch(() => {});
    }
    if (!classificado) {
      console.log(
        `[worker] erro não classificado em @${acc.username} — saúde preservada. code=${err?.code || '-'} msg=${String(err?.message || '').slice(0, 120)}`
      );
    }
    /* O aviso de "conta caiu" sai do gancho do modelo (Account.js →
       saudeDaConta.js) quando este update muda `healthStatus` para um estado
       ruim — o mesmo gancho que cobre o QuickCheck e os syncs, que antes não
       avisavam. Só na transição: um lote de 20 mídias na mesma conta caída
       continua sendo UM aviso. */
    await Account.findByIdAndUpdate(acc._id, healthUpdate);
    broadcast('accounts', { action: 'health_update', accountId: String(acc._id), username: acc.username, healthStatus: healthUpdate.healthStatus || acc.healthStatus });

    /* Só chega aqui erro DE VERDADE: RHYTHM_WAIT e "conta em uso" (ambos
       benignos, um reagendamento e não uma falha) lançam mais acima, antes
       do `try` que este `catch` fecha — nunca passam por aqui. */
    require('../services/smartActivity/eventosDePublicacao')
      .notificarErro({ conta: acc, contentType: post.postType || 'reel', erro: healthUpdate.lastError || err.message })
      .catch(e => console.log('[SmartActivity] aviso de erro falhou:', e.message));

    throw err;
  }
}

// ── Processamento legado (postId) ─────────────────────────────────────────

async function processLegacyPost(postId) {
  const post = await Post.findById(postId).populate('accounts');
  if (!post) { console.log('Post não encontrado:', postId); return; }

  post.status = 'processando';
  post.error  = '';
  await post.save();

  let successCount = 0;
  let errorCount   = 0;
  const errors     = [];

  // Pré-processamento de vídeo para Graph API
  let preProcessedVideoUrl = null;
  const graphAccs = post.accounts.filter(a => a.accessToken && a.igUserId);
  if (graphAccs.length > 0) {
    try {
      preProcessedVideoUrl = await prepareVideo(post);
      console.log('Vídeo pré-processado:', preProcessedVideoUrl);
    } catch (e) {
      console.log('Aviso: pré-processamento falhou:', e.message);
    }
  }

  console.log(`[Legacy] Publicando para ${post.accounts.length} conta(s)...`);
  // Ordem sorteada, como nas rodadas do Job Engine: publicar sempre na ordem
  // gravada repete a mesma sequência de contas a cada post.
  const contasEmbaralhadas = embaralhar(post.accounts, criarRandom(`legacy:${post._id}`));
  const results = [];
  for (let i = 0; i < contasEmbaralhadas.length; i++) {
    const acc = contasEmbaralhadas[i];
    if (i > 0) {
      // Fase 16: Intercalação orgânica real de 3 a 7 minutos (180s a 420s)
      const humanDelayMs = Math.floor(Math.random() * 240000) + 180000;
      console.log(`[Legacy] Intervalo humanizado de ${(humanDelayMs / 1000).toFixed(1)}s antes de postar em @${acc.username}...`);
      await delay(humanDelayMs);
    }
    try {
      const res = await publishOneAccount(acc, post, preProcessedVideoUrl);
      results.push({ status: 'fulfilled', value: res });
    } catch (err) {
      results.push({ status: 'rejected', reason: err });
    }
  }

  results.forEach((r, i) => {
    if (r.status === 'fulfilled') successCount++;
    else {
      errorCount++;
      errors.push(`@${contasEmbaralhadas[i].username}: ${r.reason?.message || 'Erro'}`);
    }
  });

  // Reagenda se todas as contas estavam ocupadas
  const pid        = String(post._id);
  const allBusy    = successCount === 0 && errors.length > 0 && errors.every(e => /conta em uso/i.test(e));
  const busyRetries = busyRetryMap.get(pid) || 0;

  if (allBusy && busyRetries < 3) {
    busyRetryMap.set(pid, busyRetries + 1);
    post.status = 'pendente';
    post.error  = '';
    await post.save();
    const postQueue = require('./postQueue');
    await postQueue.add('post', { postId: pid }, { delay: 30_000 });
    console.log(`[Legacy] Post ${pid} reagendado em 30s (tentativa ${busyRetries + 1}/3)`);
    return;
  }
  busyRetryMap.delete(pid);

  post.status = successCount > 0 && errorCount === 0 ? 'concluido'
              : successCount > 0                      ? 'parcial'
              :                                         'erro';
  post.error  = errors.join(' | ') || '';
  await post.save();

  broadcast('posts', { action: 'created' });
  console.log(`[Legacy] Finalizado — sucesso: ${successCount}, erro: ${errorCount}`);
}

// ── Processamento por Job (nova arquitetura) ──────────────────────────────

async function processJobRound(jobId) {
  const Job    = require('../models/Job');
  const postQueue = require('./postQueue');

  const jobDoc = await Job.findById(jobId).populate('accounts');
  if (!jobDoc) { console.log('[Job] não encontrado:', jobId); return; }

  if (['cancelled', 'completed', 'paused'].includes(jobDoc.status)) {
    console.log(`[Job] "${jobDoc.name}" está ${jobDoc.status} — rodada ignorada`);
    return;
  }

  // Se loop chegou ao final das mídias, reinicia do índice 0
  const totalMedia   = jobDoc.mediaFiles.length;
  let round          = jobDoc.currentRound;
  let startIdx       = round * jobDoc.simultaneousLimit;

  if (startIdx >= totalMedia) {
    if (jobDoc.type === 'loop') {
      round    = 0;
      startIdx = 0;
      jobDoc.currentRound    = 0;
      jobDoc.roundsCompleted = 0;
      console.log(`[Job] Loop "${jobDoc.name}" — ciclo completo, reiniciando`);
      broadcast('posts', { action: 'loop_cycled', jobId: String(jobDoc._id) });
    } else {
      jobDoc.status      = 'completed';
      jobDoc.completedAt = new Date();
      await jobDoc.save();
      broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });
      console.log(`[Job] "${jobDoc.name}" — concluído (sem mais mídias)`);
      return;
    }
  }

  /* O que cada conta publica nesta rodada — ver services/rodizioDeMidias.js.
     Sem rodízio, `distintas` é a mesma fatia de antes e `porConta` dá a
     mesma lista para todas: nada muda para quem não ligou a opção. */
  const { midiasDaRodada } = require('../services/rodizioDeMidias');
  const plano = midiasDaRodada({
    midias:    jobDoc.mediaFiles,
    contas:    jobDoc.accounts,
    rodada:    round,
    porRodada: jobDoc.simultaneousLimit,
    rodizio:   !!jobDoc.rodizioDeMidias,
  });
  const roundMedia = plano.distintas;
  if (jobDoc.rodizioDeMidias) {
    console.log(`[Job] "${jobDoc.name}" — rodízio: ${roundMedia.length} mídia(s) distinta(s) nesta rodada, uma por conta`);
  }

  // Update condicional: não sobrescreve pause/cancel emitido concorrentemente
  const activated = await Job.findOneAndUpdate(
    { _id: jobDoc._id, status: { $nin: ['paused', 'cancelled', 'completed'] } },
    { $set: { status: 'running', ...(!jobDoc.startedAt ? { startedAt: new Date() } : {}) } },
    { new: true }
  );
  if (!activated) {
    const fresh = await Job.findById(jobDoc._id).select('status').lean();
    console.log(`[Job] "${jobDoc.name}" foi ${fresh?.status || 'modificado'} antes de iniciar — rodada ignorada`);
    return;
  }
  jobDoc.startedAt = activated.startedAt;
  broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });

  console.log(`[Job] "${jobDoc.name}" — rodada ${round + 1}/${jobDoc.totalRounds} (${roundMedia.length} mídia(s), ${jobDoc.accounts.length} conta(s))`);

  let roundSuccess = 0;
  let roundErrors  = 0;

  // ── Sequência da rodada ────────────────────────────────────────────────
  //
  // Antes: as mídias da rodada rodavam em paralelo e cada uma percorria as
  // contas com intervalo humano. O intervalo só existia ENTRE contas de uma
  // mesma mídia — a mesma conta recebia as N mídias do lote emendadas, sem
  // pausa nenhuma, serializadas só pela disputa do lock isBusy. Era o padrão
  // mais robotizado do sistema, e ainda arriscava estourar os 5 min de espera
  // do lock quando várias mídias caíam na mesma conta.
  //
  // Agora a rodada é uma sequência ÚNICA de (mídia × conta): ordem das contas
  // sorteada por rodada, espaçada para a mesma conta não aparecer duas vezes
  // seguidas, e intervalo humano entre TODAS as publicações.
  //
  // A seed é `jobId:rodada` — muda a cada rodada (a ordem não se repete) e é
  // reproduzível quando se precisa investigar o que saiu em que ordem.
  const rand           = criarRandom(`${jobDoc._id}:${round}`);
  const contasDaRodada = embaralhar(jobDoc.accounts, rand);

  /* ── Quem já pode publicar agora ──────────────────────────────────────
     `ritmoDaConta` (o mesmo motor que `publishOneAccount` usa lá na frente)
     decide teto diário e janela de silêncio. Filtrar AQUI, antes de criar
     Post nenhum, evita duas coisas que aconteciam juntas a noite inteira
     numa conta que dorme: um Post novo por rodada, morto na hora com "fora
     da janela" — e a rodada seguinte, 20 a 50 minutos depois, repetindo o
     mesmo Post morto até o sol nascer. Nenhuma das duas tentativas batia
     numa conta de verdade; só acumulava erro que não ia embora sozinho.

     `postsToday` só é zerado quando a publicação roda de verdade — é
     `checkDailyLimit`, lá na frente, quem grava a virada do dia no Mongo.
     Aqui a conta só é CONSULTADA; sem esta correção, uma conta que bateu o
     teto ONTEM e ainda não publicou hoje pareceria travada num teto que já
     não existe. */
  const agoraRitmo = new Date();
  const paraRitmo = conta => (isSameDay(conta.lastPostDate)
    ? conta
    : { _id: conta._id, dailyPostLimit: conta.dailyPostLimit, postsToday: 0, lastPostDate: conta.lastPostDate });
  /* Um veredito por conta, calculado UMA vez: `.pode` filtra e `.motivo`
     explica. Antes eram duas passadas e o motivo era jogado fora. */
  const vereditos = await Promise.all(contasDaRodada.map(async c => ({
    conta: c,
    ritmo: await podePublicarAgora(c, agoraRitmo, paraRitmo(c)),
  })));
  const contasDisponiveis = vereditos.filter(v => v.ritmo.pode).map(v => v.conta);

  /* Cota cheia é coisa que a pessoa precisa saber — o envio para por horas
     sem erro nenhum na fila. Um aviso por conta por janela; o dedupe está no
     próprio notificador. */
  for (const v of vereditos) {
    if (v.ritmo.cotaCheia) {
      require('../services/smartActivity/eventosDePublicacao')
        .notificarCotaDaApi({ conta: v.conta, motivo: v.ritmo.motivo, ate: v.ritmo.ate })
        .catch(e => console.log('[Aviso] cota da API falhou:', e.message));
    }
  }

  if (contasDaRodada.length > 0 && contasDisponiveis.length === 0) {
    const aberturas = vereditos.map(v => v.ritmo.ate).filter(Boolean);
    const proximaAbertura = aberturas.length ? new Date(Math.min(...aberturas.map(d => d.getTime()))) : null;
    /* O motivo de CADA conta, em vez do genérico "teto diário ou janela de
       silêncio". Os dois param a rodada do mesmo jeito e se consertam de formas
       diferentes — o genérico mandava investigar a coisa errada, e do lado de
       fora a publicação simplesmente não acontecia sem explicação. */
    const motivos = vereditos
      .map(v => `${v.conta.username || v.conta._id}: ${v.ritmo.motivo}`)
      .join(' | ');
    console.log(`[Job] "${jobDoc.name}" — nenhuma conta disponível agora — ${motivos}`
      + (proximaAbertura ? ` — a primeira reabre ${proximaAbertura.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '')
      + '. Rodada adiada, sem criar publicação.');

    const PISO_INTERVALO_MS = 60_000;
    const rawIntervalMs = Math.max(PISO_INTERVALO_MS, (jobDoc.intervalMinutes || 0) * 60 * 1000);
    const jitterFactor  = 1 + ((Math.random() * 0.24) - 0.12);
    const intervaloDoJob = Math.max(PISO_INTERVALO_MS, Math.round(rawIntervalMs * jitterFactor));

    /* Espera até a primeira conta liberar — não só o intervalo do job. Com
       cota cheia e intervalo de 10 min, isso eram 144 tentativas em 24h, cada
       uma virando erro na fila. Teto de 6h: a estimativa da liberação vem das
       nossas gravações e pode estar incompleta; errar para menos custa uma
       checagem barata, errar para mais custaria um dia de fila parada. */
    const TETO_ESPERA_MS = 6 * 60 * 60 * 1000;
    const ateLiberar = proximaAbertura ? proximaAbertura.getTime() - Date.now() : 0;
    const intervalMs = Math.min(TETO_ESPERA_MS, Math.max(intervaloDoJob, ateLiberar));

    const bullJob = await postQueue.add('job_round', { jobId: String(jobDoc._id) }, { delay: intervalMs });
    await Job.findByIdAndUpdate(jobDoc._id, {
      status:      'waiting_interval',
      nextRoundAt: new Date(Date.now() + intervalMs),
      bullMqJobId: String(bullJob.id),
    });
    broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });
    return;
  }

  /* O preparo (documento Post e pré-processamento de vídeo) não fala com o
     Instagram — segue em paralelo, antes de qualquer publicação.

     `allSettled` e não `all`: com `all`, UMA mídia que falhasse no preparo
     (validação do Post, disco cheio, tropeço do banco) rejeitava a promessa
     inteira e a rodada morria sem publicar NADA — inclusive as mídias que
     estavam boas. Isso contradizia o resto do motor, onde cada publicação é
     isolada e o erro de uma não para as outras. Agora a mídia problemática é
     registrada e pulada, e a rodada segue com as que deram certo. */
  /* ── Legenda sorteada POR MÍDIA ──────────────────────────────────────

     Decidida para a rodada inteira ANTES do preparo, que corre em paralelo:
     sortear dentro do `map` deixaria duas mídias com a mesma legenda por
     corrida no histórico. Biblioteca vazia cai na legenda da caixa, e um
     sorteio que falhe (banco) também — a rodada nunca para por causa de
     legenda. `null` = o envio não pediu. */
  const sorteioDeLegenda = await require('../services/legendaAleatoria')
    .sortearParaRodada(jobDoc, roundMedia.length)
    .catch(e => { console.log(`[Job] "${jobDoc.name}" — sorteio de legenda falhou: ${e.message} — usando a legenda do envio`); return null; });
  if (sorteioDeLegenda?.vazia) {
    const cat = jobDoc.legendaAleatoria?.categoria;
    console.log(`[Job] "${jobDoc.name}" — legenda aleatória ligada, mas não há legenda ativa${cat ? ` na categoria "${cat}"` : ' na biblioteca'} — usando a legenda do envio`);
  }

  const preparosBrutos = await Promise.allSettled(roundMedia.map(async (mediaFile, indiceNaRodada) => {
    const isVideo   = /\.(mp4|mov|webm|avi|mkv)$/i.test(mediaFile);
    const mediaType = isVideo ? 'video' : 'image';
    let   postType  = jobDoc.postType || 'reel';
    if (postType === 'reel' && !isVideo) postType = 'post';

    // Pré-processa vídeo para contas Graph API
    let preProcessedVideoUrl = null;
    const graphAccs = jobDoc.accounts.filter(a => a.accessToken && a.igUserId);
    if (graphAccs.length > 0) {
      try {
        preProcessedVideoUrl = await prepareVideo({ media: mediaFile, mediaType, postType });
      } catch (e) {
        console.log('[Job] pré-processamento falhou:', e.message);
      }
    }

    const legendaSorteada = sorteioDeLegenda?.legendas?.[indiceNaRodada] || null;
    if (legendaSorteada) {
      console.log(`[Job] "${jobDoc.name}" — ${mediaFile}: legenda sorteada «${legendaSorteada.titulo || legendaSorteada.id}»`);
    }

    /* `findOneAndUpdate` com upsert, e não `create`: a MESMA rodada pode
       rodar duas vezes (ver `jobRound` em models/Post.js). Com `create`, a
       segunda vez criava um Post novo para a mesma mídia e republicava tudo;
       com a chave (envio, mídia, rodada), ela reencontra o Post da primeira e
       continua de onde parou. `$setOnInsert`: nada é reescrito na segunda
       passagem — inclusive a legenda sorteada, que seria outra. */
    const post = await Post.findOneAndUpdate(
      { jobId: jobDoc._id, media: mediaFile, jobRound: round },
      { $setOnInsert: {
      mediaType,
      postType,
      cover:         jobDoc.cover         || '',
      caption:       legendaSorteada ? legendaSorteada.texto : (jobDoc.caption || ''),
      ctaComment:    jobDoc.ctaComment    || '',
      engageComment: jobDoc.engageComment || '',
      location:      jobDoc.location      || '',
      processMode:   jobDoc.processMode   || 'limpeza_leve',
      /* De onde esta publicação veio. O Job tem o nome em mãos aqui — buscá-lo
         depois, por linha da fila, seria uma consulta por linha. */
      /* `jobId` NÃO entra aqui: ele já está no filtro do upsert, e o Mongo
         recusa a gravação quando o mesmo campo aparece nos dois lugares
         ("would create a conflict"). O upsert grava os campos do filtro
         sozinho. */
      jobName:       jobDoc.name || '',
      etiquetaDoConteudo: jobDoc.etiquetaDoConteudo || '',
      /* A marca desce do job para o post porque é o post que a mídia por conta
         recebe. Sem esta linha o campo existiria nos dois schemas e nunca
         chegaria a quem desenha — o defeito mais barato de cometer aqui. */
      ...(jobDoc.marcaDagua?.ativa ? { marcaDagua: jobDoc.marcaDagua } : {}),
      /* Mesma razão da marca: é o Post que a mídia por conta recebe, então sem
         esta linha o campo existiria nos dois schemas e nunca chegaria a quem
         desenha. */
      ...(jobDoc.variacaoEdicao?.ativa ? { variacaoEdicao: jobDoc.variacaoEdicao } : {}),
      /* Idem para a trilha: é na conversão por conta que ela entra. */
      ...(jobDoc.trilha?.modo && jobDoc.trilha.modo !== 'nenhuma' && jobDoc.trilha.ids?.length
        ? { trilha: jobDoc.trilha } : {}),
      /* E para a capa por perfil: é em publishOneAccount que se sabe a conta. */
      ...(jobDoc.capasPorConta?.length ? { capasPorConta: jobDoc.capasPorConta } : {}),
      accounts:      jobDoc.accounts.map(a => a._id),
      status:        'processando',
      scheduledAt:   new Date(),
      } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    return { mediaFile, post, preProcessedVideoUrl, sucessos: 0, erros: [] };
  }));

  const preparadas = [];
  preparosBrutos.forEach((r, i) => {
    if (r.status === 'fulfilled') { preparadas.push(r.value); return; }
    console.log(`⚠️  [Job] "${jobDoc.name}" — preparo de ${roundMedia[i]} falhou: `
      + `${r.reason?.message || r.reason} — as outras mídias da rodada seguem`);
  });

  /* Nenhuma mídia preparou: não há o que publicar nesta rodada. Sai sem criar
     sequência (evita laço vazio) e sem marcar o job como concluído — a próxima
     rodada é agendada normalmente lá embaixo pelo fluxo de sempre. */
  if (!preparadas.length) {
    console.log(`⚠️  [Job] "${jobDoc.name}" — nenhuma mídia da rodada pôde ser preparada`);
  }

  // `contasDisponiveis`, não `contasDaRodada`: uma conta bloqueada por teto
  // ou janela não deve nem ser tentada — ver o filtro logo acima.
  /* O que esta rodada JÁ publicou — quando ela é repetida (ver `jobRound`),
     as contas que já receberam não podem receber de novo. `midiasPublicadas`
     é gravado por publicação bem-sucedida, então ele é o registro do que de
     fato saiu. Numa rodada nova o conjunto está vazio e nada muda. */
  const jaPublicado = new Set();
  for (const p of preparadas) {
    for (const m of (p.post.midiasPublicadas || [])) {
      jaPublicado.add(`${p.post._id}:${m.accountId}`);
    }
  }
  if (jaPublicado.size) {
    console.log(`[Job] "${jobDoc.name}" — rodada ${round + 1} repetida: ${jaPublicado.size} publicação(ões) já feita(s) serão puladas`);
  }

  /* Os pares vêm do PLANO da rodada, não do produto conta × mídia: com
     rodízio, cada conta tem a sua mídia, e o produto mandaria todas as
     mídias para todas as contas — exatamente o que a opção existe para
     evitar. Sem rodízio o plano devolve a mesma lista para todas e o
     resultado é o de antes, par a par. */
  const porMidia = new Map(preparadas.map(p => [p.mediaFile, p]));
  const pares = [];
  for (const conta of contasDisponiveis) {
    const daConta = plano.porConta.get(String(conta._id)) || [];
    for (const nome of daConta) {
      const preparada = porMidia.get(nome);
      if (!preparada) continue;   // mídia que não pôde ser preparada — já registrada acima
      if (jaPublicado.has(`${preparada.post._id}:${conta._id}`)) continue;
      pares.push({ accountId: String(conta._id), conta, preparada });
    }
  }
  const sequencia = espacarPorConta(embaralhar(pares, rand));

  for (let indice = 0; indice < sequencia.length; indice++) {
    const { conta, preparada } = sequencia[indice];

    if (indice > 0) {
      const humanDelayMs = Math.floor(Math.random() * 180000) + 120000;  // 2 a 5 min
      console.log(`[Job] Intervalo humanizado de ${(humanDelayMs / 1000).toFixed(1)}s antes de postar em @${conta.username}...`);
      await delay(humanDelayMs);
    }

    // Pause e cancel emitidos durante a rodada param a sequência: sem esta
    // checagem o job continuaria publicando por mais dezenas de minutos.
    /* Lê o status E dá o sinal de vida, numa ida só ao banco.

       ── O defeito que isto conserta

       `recoverStuckJobs` roda a cada 5 min e trata como travado o envio cujo
       `updatedAt` tem mais de 15 minutos. Uma rodada de 10 contas com o
       intervalo humanizado (2 a 5 min por conta) leva de 20 a 50 minutos — e
       NADA tocava no envio durante ela. Resultado: toda rodada longa era
       re-enfileirada enquanto ainda publicava, criava um segundo Post da
       mesma mídia e mandava tudo de novo. Medido em produção em 23/09/2026:
       três Posts da mesma mídia na rodada 6, dois na rodada 5.

       Não era o restart do worker: era um laço que se alimentava sozinho a
       cada cinco minutos. Com o sinal de vida a cada publicação, "travado"
       volta a significar travado. */
    const statusAtual = (await Job.findOneAndUpdate(
      { _id: jobDoc._id },
      { $currentDate: { updatedAt: true } },
      { new: true, projection: { status: 1 } },
    ).lean())?.status;
    if (['paused', 'cancelled'].includes(statusAtual)) {
      console.log(`[Job] "${jobDoc.name}" foi ${statusAtual} — sequência interrompida em ${indice}/${sequencia.length}`);
      break;
    }

    try {
      await publishOneAccount(conta, preparada.post, preparada.preProcessedVideoUrl);
      preparada.sucessos++;
      roundSuccess++;
    } catch (err) {
      preparada.erros.push(`@${conta.username}: ${err?.message || 'Erro'}`);
      roundErrors++;
    }
  }

  for (const preparada of preparadas) {
    const publicadas = preparada.sucessos + preparada.erros.length;
    preparada.post.status = publicadas === 0                     ? 'erro'
                          : preparada.sucessos === publicadas    ? 'concluido'
                          : preparada.sucessos > 0               ? 'parcial'
                          :                                        'erro';
    preparada.post.error  = preparada.erros.join(' | ');
    await preparada.post.save();

    // Registra post no Job (push atômico para evitar conflito)
    await Job.findByIdAndUpdate(jobDoc._id, { $push: { postIds: preparada.post._id } });
  }

  // Atualiza contadores
  const nextRound     = round + 1;
  const nextStartIdx  = nextRound * jobDoc.simultaneousLimit;
  const hasMoreRounds = nextStartIdx < totalMedia || jobDoc.type === 'loop';

  await Job.findByIdAndUpdate(jobDoc._id, {
    $inc: {
      postsPublished:  roundSuccess,
      postsErrors:     roundErrors,
      roundsCompleted: 1,
    },
    currentRound: nextRound,
  });

  broadcast('posts', { action: 'created' });

  /* Não há aviso por rodada. Existiu ("Envio concluído", com o placar) e saiu
     a pedido: com uma mídia por rodada a cada 10 min, eram 124 avisos iguais
     num envio só — ruído, não informação. O placar continua na tela de Jobs. */

  if (!hasMoreRounds) {
    await Job.findByIdAndUpdate(jobDoc._id, { status: 'completed', completedAt: new Date() });
    broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });
    console.log(`[Job] "${jobDoc.name}" — concluído`);
    return;
  }

  // Re-lê o status atual do DB antes de agendar a próxima rodada.
  // Garante que um Pause ou Cancel emitido durante a rodada seja respeitado.
  const freshStatus = (await Job.findById(jobDoc._id).select('status').lean())?.status;
  if (['paused', 'cancelled'].includes(freshStatus)) {
    console.log(`[Job] "${jobDoc.name}" — rodada ${round + 1} concluída mas job foi ${freshStatus}. Próxima rodada não agendada.`);
    broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });
    return;
  }

  // Agenda a próxima rodada com jitter simétrico de ±12%, para as rodadas não
  // caírem sempre no mesmo minuto do relógio.
  //
  // Piso de 1 minuto mesmo com intervalMinutes = 0: jobs antigos (e o caminho
  // de repost dos insights) foram criados com 0 e emendavam uma rodada na
  // outra sem pausa nenhuma. O controller já recusa 0 na criação; este piso
  // cobre o que já está gravado no banco.
  const PISO_INTERVALO_MS = 60_000;
  const rawIntervalMs = Math.max(PISO_INTERVALO_MS, (jobDoc.intervalMinutes || 0) * 60 * 1000);
  const jitterFactor  = 1 + ((Math.random() * 0.24) - 0.12);
  const intervalMs    = Math.max(PISO_INTERVALO_MS, Math.round(rawIntervalMs * jitterFactor));

  const isLoopCycling = jobDoc.type === 'loop' && nextStartIdx >= totalMedia;

  if (isLoopCycling) {
    console.log(`[Job] Loop "${jobDoc.name}" — ciclo completo, próximo em ${(intervalMs / 60000).toFixed(1)}min`);
    broadcast('posts', { action: 'loop_cycled', jobId: String(jobDoc._id) });
  }

  const bullJob = await postQueue.add(
    'job_round',
    { jobId: String(jobDoc._id) },
    { delay: intervalMs }
  );

  await Job.findByIdAndUpdate(jobDoc._id, {
    status:       'waiting_interval',
    nextRoundAt:  new Date(Date.now() + intervalMs),
    bullMqJobId:  String(bullJob.id),
    ...(isLoopCycling ? { currentRound: 0, roundsCompleted: 0 } : {}),
  });

  broadcast('jobs', { action: 'job_updated', jobId: String(jobDoc._id) });
  console.log(`[Job] "${jobDoc.name}" — rodada ${round + 1} concluída (✓${roundSuccess} ✗${roundErrors}). Próxima em ${(intervalMs / 60000).toFixed(1)}min (jitter humanizado)`);
}

// ── Processamento de campanha (fase 8) ────────────────────────────────────
//
// A regra de execução vive em services/campaignExecutor.js — aqui fica só a
// ligação. O executor recebe `publicarNaConta` por injeção porque o único
// caminho seguro de publicação é o publishOneAccount deste arquivo, com o lock
// atômico de isBusy e a checagem de limite diário. Importar o executor e deixá-lo
// chamar direto exigiria mover publishOneAccount para fora daqui (mexendo no que
// Postar e Loop usam) ou reescrevê-lo lá (dois locks de conta concorrendo pela
// mesma conta). Injetar mantém um caminho só.

async function processCampaignPublication(publicationId) {
  const executor = require('../services/campaignExecutor');
  return executor.processarPublicacao(publicationId, {
    publicarNaConta: (account, post) => publishOneAccount(account, post, null),
    broadcast,
  });
}

async function processCampaignComment(publicationId) {
  const executor = require('../services/campaignExecutor');
  return executor.processarComentario(publicationId, {
    comentarNaConta: publicarComentarioCampanha,
    broadcast,
  });
}

/**
 * Põe na fila o comentário fixado desta publicação.
 *
 * Nunca lança: um comentário que não pôde ser agendado não pode derrubar uma
 * publicação que já deu certo.
 *
 * A decisão de comentar ou não mora em `comentarioDoPost.js`, com testes — ela
 * tem quatro saídas e três são "não comentar", que é exatamente o que passava
 * calado antes. Aqui fica só o enfileiramento.
 */
async function agendarComentarioFixado(account, post, mediaId) {
  try {
    const { decidirComentario, ATRASO_MS } = require('../services/comentarioDoPost');
    const decisao = decidirComentario({ modelo: post.ctaComment, account, mediaId });

    if (!decisao.comentar) {
      /* O motivo VAI para o log. Antes a função saía calada em três casos, e o
         sintoma na tela era "liguei o comentário e não aconteceu nada". */
      if (decisao.motivo !== 'sem_texto') {
        writeAccountLog(account.username, `Comentário fixado não enviado: ${decisao.motivo}`);
      }
      return;
    }

    const postQueue = require('./postQueue');
    const bull = await postQueue.add(
      'comentario_fixado',
      { accountId: String(account._id), mediaId, texto: decisao.texto },
      { delay: ATRASO_MS },
    );
    console.log(`💬 [Comentário] @${account.username} — agendado para ${(ATRASO_MS / 60000).toFixed(0)}min (job ${bull.id})`);
  } catch (err) {
    console.log(`⚠️ [Comentário] não deu para agendar: ${err.message}`);
  }
}

/**
 * Publica o comentário fixado quando a fila chama.
 *
 * Despacha pelo `ProviderFactory`, igual à campanha: conta mobile comenta pelo
 * serviço Python, conta oficial pela Graph API. É esta linha que faz o
 * comentário funcionar em conta conectada por senha — o caminho antigo
 * desistia antes, sem dizer nada.
 */
async function processarComentarioFixado({ accountId, mediaId, texto }) {
  const conta = await Account.findById(accountId);
  if (!conta) { console.log(`[Comentário] conta ${accountId} não existe mais`); return; }

  try {
    const { getProvider } = require('../providers/ProviderFactory');
    await getProvider(conta).comment(conta, { mediaId, text: texto });
    writeAccountLog(conta.username, `Comentário fixado publicado: "${texto.slice(0, 60)}"`);
  } catch (err) {
    /* Não relança: o post já está no ar e o comentário é um extra. Relançar
       faria o BullMQ tentar de novo e comentar duas vezes no mesmo post. */
    writeAccountLog(conta.username, `Comentário fixado falhou: ${err.message}`);
    console.log(`⚠️ [Comentário] @${conta.username}: ${err.message}`);
  }
}

/**
 * Publica o comentário de uma publicação de campanha.
 *
 * Despacha pelo mesmo ProviderFactory da publicação: conta instagrapi comenta
 * pelo serviço Python (Client.media_comment), conta oficial pela Graph API. Os
 * dois caminhos não se misturam.
 *
 * O comentário vai para `mediaId` — o id que a própria publicação devolveu.
 * Nenhuma das vias procura "a mídia mais recente da conta".
 */
async function publicarComentarioCampanha(account, { mediaId, text }) {
  const { getProvider } = require('../providers/ProviderFactory');
  return getProvider(account).comment(account, { mediaId, text });
}

// ── Worker BullMQ ─────────────────────────────────────────────────────────

const worker = new Worker(
  'posts',
  async (job) => {
    if (job.data.campaignPublicationId) {
      // Campanha — uma publicação por job (fase 8)
      await processCampaignPublication(job.data.campaignPublicationId);
    } else if (job.data.campaignCommentId) {
      // Campanha — comentário agendado como tarefa própria
      await processCampaignComment(job.data.campaignCommentId);
    } else if (job.name === 'comentario_fixado') {
      // Postar e Loop — comentário fixado, agendado na fila em vez de na memória
      await processarComentarioFixado(job.data);
    } else if (job.data.jobId) {
      // Nova arquitetura — Job-based
      await processJobRound(job.data.jobId);
    } else if (job.data.postId) {
      // Arquitetura legada — Post direto
      await processLegacyPost(job.data.postId);
    } else {
      console.log('[Worker] job sem postId nem jobId:', job.data);
    }
  },
  { connection, concurrency: 5, lockDuration: 1_200_000, stalledInterval: 60_000 }
);

worker.on('completed', job => console.log('[Worker] job concluído:', job.id));
worker.on('failed',    (job, err) => console.log('[Worker] job falhou:', err.message));

console.log('[Worker] rodando — suporte a Job-based e legado');
