'use strict';

/**
 * O motor de publicação: os trabalhos da fila e o caminho único para publicar
 * numa conta.
 *
 *   job_round ............ uma rodada de um envio (Postar e Loop)
 *   post ................. reprocessar um post avulso (botão "tentar de novo")
 *   comentario_fixado .... o comentário 2 min depois da publicação
 *
 * Toda publicação passa por `publicarNaConta`: trava a conta (uma publicação
 * por vez), respeita ritmo e cota da API, grava o resultado e decide a saúde
 * da conta a partir do erro.
 */

const { sql } = require('./db');
const { accounts, jobs, posts } = require('./repos');
const fila = require('./queue');
const { broadcast } = require('./events/broadcaster');
const { publicar } = require('./services/publicar');
const publicarInstagrapi = require('./services/publicarInstagrapi');
const graph = require('./services/instagramAPI');
const contas = require('./services/contas');
const cotaDaApi = require('./services/cotaDaApi');
const { podePublicar } = require('./services/ritmoDaConta');
const traduzirErro = require('./utils/traduzirErro');
const avisos = require('./services/smartActivity/eventosDePublicacao');
const { contasDoEnvio } = require('./services/midiasPorSair');

const { emParalelo } = require('./utils/emParalelo');

const delay = ms => new Promise(r => setTimeout(r, ms));
/* Tinha 5 min — menos que os 10 min que `accounts.travar`/`destravarVencidas`
   esperam para considerar uma trava órfã e tomá-la de volta (repos/accounts.js).
   Uma trava que vazou (processo morto, ou qualquer exceção inesperada entre
   travar e publicar) nunca era retomada dentro da janela de espera: quem
   esperava sempre desistia primeiro e lançava "conta em uso", mesmo a trava
   já estando a poucos segundos de poder ser retomada. Com a espera mais longa
   que o limite de "órfã", a retomada automática acontece ANTES de quem
   espera desistir. */
const ESPERA_DA_TRAVA_MS = 11 * 60 * 1000;
const PISO_INTERVALO_MS = 60_000;
const TETO_ESPERA_MS = 6 * 60 * 60 * 1000;
const ESTADOS_ATIVOS = ['queued', 'running', 'waiting_interval'];

/* Como no Publicador: contas diferentes publicam ao mesmo tempo (até este
   limite), e a MESMA conta espera ao menos 1 min entre uma publicação e outra. */
const PUBLICACOES_SIMULTANEAS = Math.max(1, Number(process.env.PUBLICACOES_SIMULTANEAS) || 5);
const INTERVALO_MINIMO_DA_CONTA_MS = 60_000;

/* O relógio do envio, trocável nos testes (que não esperam minutos de verdade). */
const relogio = { agora: () => Date.now(), esperar: ms => delay(ms) };
const PULSO_MS = 30_000;
const ESPERA_DA_RODADA_ANTERIOR_MS = 15_000;

/**
 * Espera `ms` no meio de uma rodada sem parecer travada: a cada 30 s dá sinal
 * de vida no envio e confere se ele foi pausado ou cancelado. Devolve false
 * quando o envio parou (quem chamou não publica mais nada).
 */
async function esperarNoEnvio(jobId, ms) {
  const fim = relogio.agora() + ms;
  while (relogio.agora() < fim) {
    await relogio.esperar(Math.min(PULSO_MS, fim - relogio.agora()));
    const [{ status } = {}] = await sql`update jobs set updated_at = now() where id = ${jobId} returning status`;
    if (['paused', 'cancelled'].includes(status)) return false;
  }
  return true;
}


function mesmoDia(data) {
  if (!data) return false;
  const d = new Date(data), hoje = new Date();
  return d.toDateString() === hoje.toDateString();
}

/**
 * Ritmo (teto/janela, escolha de quem opera) e cota da API (regra da Meta)
 * num veredito só: `{ pode, motivo, ate, cotaCheia? }`.
 */
async function podePublicarAgora(conta, agora = new Date()) {
  /* Instagram pediu verificação: publicar só gera erro (e insiste numa conta
     travada). A conta é pulada até a pessoa concluir em instagram.com — a
     sincronização das contas (a cada 5 min) a devolve para "ativa" sozinha. */
  const verificacao = require('./services/verificacaoDoInstagram');
  if (conta.healthStatus === 'restrita' && (conta.lastError === verificacao.MENSAGEM_DE_VERIFICACAO || verificacao.ehVerificacaoPendente(conta.lastError || ''))) {
    return { pode: false, motivo: 'Instagram pediu verificação — entre em instagram.com com a conta e conclua', ate: null, verificacao: true };
  }
  const paraRitmo = mesmoDia(conta.lastPostDate) ? conta : { ...conta, postsToday: 0 };
  const ritmo = podePublicar(paraRitmo, agora);
  if (!ritmo.pode) return ritmo;
  const cota = await cotaDaApi.consultar(conta);
  if (!cota?.cheia) return ritmo;
  const ate = await cotaDaApi.proximaLiberacao(conta, agora);
  return { pode: false, motivo: cotaDaApi.motivo(cota, ate), ate, cotaCheia: true };
}

function erroComCodigo(mensagem, code, extra = {}) {
  return Object.assign(new Error(mensagem), { code }, extra);
}

/** Uma conta por vez: espera pela trava antes de desistir. */
async function travarConta(id, username) {
  const inicio = Date.now();
  for (;;) {
    const conta = await accounts.travar(id);
    if (conta) return conta;
    if (Date.now() - inicio > ESPERA_DA_TRAVA_MS) throw erroComCodigo(`conta em uso — tempo de espera esgotado (${Math.round(ESPERA_DA_TRAVA_MS / 60_000)}min)`, 'ACCOUNT_BUSY');
    console.log(`[Publicar] @${username} em uso por outra publicação, aguardando…`);
    await delay(5000);
  }
}

/** Agenda o comentário fixado desta publicação. Nunca lança. */
async function agendarComentarioFixado(conta, post, mediaId) {
  try {
    const { decidirComentario, ATRASO_MS } = require('./services/comentarioDoPost');
    const decisao = decidirComentario({ modelo: post.ctaComment, account: conta, mediaId });
    if (!decisao.comentar) {
      if (decisao.motivo !== 'sem_texto') console.log(`[Comentário] @${conta.username}: não enviado (${decisao.motivo})`);
      return;
    }
    await fila.enfileirar('comentario_fixado', { accountId: conta.id, mediaId, texto: decisao.texto, postId: post.id || null, tentativa: 1 }, { atrasoMs: ATRASO_MS });
  } catch (err) {
    console.log(`⚠️ [Comentário] não deu para agendar: ${err.message}`);
  }
}

/**
 * Publica `post` na conta. Lança em falha — com `code: 'RHYTHM_WAIT'` e
 * `retryAt` quando é só "agora não" (ritmo ou cota), para quem chama reagendar.
 * @returns {Promise<{ok: true, mediaId: string}>}
 */
async function publicarNaConta(contaAlvo, post, { respeitarRitmo = true } = {}) {
  const atual = await accounts.findById(contaAlvo.id);
  if (!atual) throw erroComCodigo('Conta não encontrada', 'ACCOUNT_UNAVAILABLE');
  if (atual.healthStatus === 'banida') throw erroComCodigo(`Conta @${atual.username} está banida — publicação cancelada`, 'ACCOUNT_UNAVAILABLE');

  let conta = await travarConta(atual.id, atual.username);
  broadcast('accounts', { action: 'busy', accountId: conta.id }, conta.usuarioId);

  /* Daqui até o início do try de publicar: qualquer exceção nesta faixa
     (um soluço do banco no update, uma falha inesperada dentro do próprio
     cálculo de ritmo/cota) saía sem destravar a conta — a trava ficava presa
     até `destravarVencidas` ou a própria `travar` reclamá-la como órfã,
     minutos depois. Quem tentasse publicar nessa conta enquanto isso via
     exatamente "conta em uso — tempo de espera esgotado", sem a conta estar
     de fato publicando nada. */
  let ritmo;
  try {
    if (!mesmoDia(conta.lastPostDate)) {
      conta = await accounts.update(conta.id, { postsToday: 0, lastPostDate: new Date() });
    }
    // Story manual (tela de Stories) sai na hora: quem clicou está esperando.
    ritmo = respeitarRitmo ? await podePublicarAgora(conta) : { pode: true };
  } catch (err) {
    await accounts.destravar(conta.id).catch(() => {});
    throw err;
  }
  if (!ritmo.pode) {
    await accounts.destravar(conta.id);
    if (ritmo.verificacao) {
      throw erroComCodigo(ritmo.motivo || 'Instagram pediu verificação nesta conta', 'ACCOUNT_VERIFICATION_REQUIRED');
    }
    throw erroComCodigo(ritmo.motivo || 'Aguardando janela de publicação', 'RHYTHM_WAIT', { retryAt: ritmo.ate });
  }

  const tipo = post.postType || 'reel';
  try {
    const postDaConta = tipo === 'story' ? post : require('./services/capaPorConta').aplicar(post, conta);
    console.log(`[Publicar] @${conta.username} — ${tipo} ${post.media}`);
    const publicarNesteProvider = conta.provider === 'instagrapi' ? publicarInstagrapi.publicar : publicar;
    const { mediaId, permalink, ...resultado } = await publicarNesteProvider(conta, postDaConta);

    await accounts.update(conta.id, {
      postsToday: (conta.postsToday || 0) + 1, lastPostDate: new Date(), lastPostAt: new Date(),
      healthStatus: 'ativa', lastError: '', isBusy: false, busySince: null, busyReason: '',
    });
    if (mediaId && post.id) {
      await sql`
        update posts set ig_media_id = ${mediaId},
          midias_publicadas = midias_publicadas || ${sql.json([{ accountId: conta.id, igMediaId: mediaId, permalink: permalink || null, em: new Date().toISOString() }])}
        where id = ${post.id}`;
    }
    console.log(`✅ [Publicar] @${conta.username} — publicado (${mediaId})`);
    broadcast('accounts', { action: 'synced' }, conta.usuarioId);
    avisos.notificarPublicado({ conta, contentType: tipo }).catch(e => console.log('[Aviso]', e.message));
    await agendarComentarioFixado(conta, post, mediaId);
    return { ok: true, mediaId, ...resultado };
  } catch (err) {
    console.log(`❌ [Publicar] @${conta.username}: ${err.message}`);
    const update = { isBusy: false, busySince: null, busyReason: '' };

    if (cotaDaApi.ehErroDeCota(err)) {
      cotaDaApi.marcarCheia(conta);
      await accounts.update(conta.id, update);
      const ate = await cotaDaApi.proximaLiberacao(conta);
      throw erroComCodigo(`@${conta.username}: ${cotaDaApi.motivo({ usage: cotaDaApi.LIMITE, limite: cotaDaApi.LIMITE }, ate)}`, 'RHYTHM_WAIT', { retryAt: ate });
    }

    // Só muda a saúde quando o Instagram disse algo sobre a CONTA.
    const c = contas.classificarErro(err);
    update.lastError = c?.mensagem || traduzirErro(err);
    if (c) update.healthStatus = c.status;
    if (c?.status === 'banida') {
      update.status = 'banida';
      contas.cancelarTrabalho(conta.id, `Conta @${conta.username} suspensa pelo Instagram`).catch(() => {});
    }
    await accounts.update(conta.id, update);
    broadcast('accounts', { action: 'health_update', accountId: conta.id, username: conta.username, healthStatus: update.healthStatus || conta.healthStatus }, conta.usuarioId);
    avisos.notificarErro({ conta, contentType: tipo, erro: update.lastError }).catch(e => console.log('[Aviso]', e.message));
    throw err;
  }
}

/** O que dizer quando a publicação saiu mas a legenda não (ou não deu para confirmar). */
function avisoDaLegenda(r) {
  if (r?.legendaRecusada) return 'publicado sem a legenda: o Instagram recusou o texto na verificação dele. Coloque outra pelo app e mude a dos próximos envios.';
  if (r?.semLegenda) return 'publicado, mas a legenda não apareceu na conferência. Confira no Instagram.';
  if (r?.legendaNaoVerificada) return 'publicado, mas não deu para confirmar a legenda. Confira no Instagram.';
  return '';
}

// ── Envios (Postar e Loop) ───────────────────────────────────────────────────

/** O envio (Postar) terminou: marca e avisa o placar. */
async function concluirEnvio(job) {
  const [fim] = await sql`
    update jobs set status = 'completed', completed_at = now()
    where id = ${job.id} and status <> 'completed' returning *`;
  broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);
  if (!fim) return;
  await require('./services/arquivosDoEnvio').apagarSeConcluido(fim)
    .catch(err => console.warn('[Envio] limpeza de arquivos temporários:', err.message));
  await avisos.notificarEnvioConcluido({
    usuarioId: fim.usuarioId, origem: 'Postar', nome: fim.name,
    contas: (fim.accountIds || []).length, publicadas: fim.postsPublished, falhas: fim.postsErrors, postType: fim.postType,
  });
}

async function agendarRodada(jobId, atrasoMs = 0) {
  await fila.cancelarPorDados('job_round', 'jobId', jobId);
  await fila.enfileirar('job_round', { jobId }, { atrasoMs });
}

/* A hora de um envio agendado só existe na fila, que a pausa esvazia: sem
   guardá-la, retomar publicaria na hora o que era para amanhã. */
async function pausarEnvio(job) {
  const [{ proxima }] = await sql`select min(run_at) as proxima from queue_jobs
    where name = 'job_round' and status = 'queued' and data->>'jobId' = ${String(job.id)}`;
  const atualizado = await jobs.update(job.id, { status: 'paused', nextRoundAt: proxima || null });
  await fila.cancelarPorDados('job_round', 'jobId', job.id);
  return atualizado;
}

/** Volta na hora em que ia sair; se ela já passou, sai agora. */
async function retomarEnvio(job) {
  const espera = Math.max(0, new Date(job.nextRoundAt || 0).getTime() - Date.now());
  const atualizado = await jobs.update(job.id, { status: 'queued', nextRoundAt: new Date(Date.now() + espera), lastError: '' });
  await agendarRodada(job.id, espera);
  return atualizado;
}

/** Duração do vídeo em ms (para a retenção em %); null se não deu para ler. */
async function duracaoDoVideo(media) {
  try {
    const caminho = require('path').resolve(__dirname, '../uploads', media);
    const p = await require('./services/videoProcessor').probeVideo(caminho);
    const s = Number(p?.format?.duration);
    return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : null;
  } catch { return null; }
}

/** O post desta mídia nesta rodada — o mesmo, se a rodada rodar de novo. */
async function postDaRodada(job, media, rodada, legenda, contasDoPost = null) {
  const video = /\.(mp4|mov|webm|avi|mkv)$/i.test(media);
  let postType = job.postType || 'reel';
  if (postType === 'reel' && !video) postType = 'post';
  const duracaoMs = video ? await duracaoDoVideo(media) : null;
  const [novo] = await sql`
    insert into posts ${sql({
      media, duracaoMs, jobId: job.id, jobRound: rodada, jobCiclo: job.ciclo || 0, jobName: job.name || '', usuarioId: job.usuarioId,
      mediaType: video ? 'video' : 'image', postType,
      cover: job.cover || '', caption: legenda ?? (job.caption || ''), ctaComment: job.ctaComment || '',
      marcaDagua: job.marcaDagua?.ativa ? job.marcaDagua : null,
      capasPorConta: job.capasPorConta?.length ? job.capasPorConta : null,
      accountIds: contasDoPost?.length ? contasDoPost : job.accountIds, status: 'processando', scheduledAt: new Date(),
    })}
    on conflict (job_id, job_ciclo, media, job_round) where job_id is not null do nothing
    returning *`;
  if (novo) return novo;
  const [existente] = await sql`
    select * from posts where job_id = ${job.id} and job_ciclo = ${job.ciclo || 0} and media = ${media} and job_round = ${rodada}`;
  return existente;
}

/** Motivo gravado nas contas em que a mídia não saiu porque o envio foi cancelado. */
const CANCELADO_ANTES = 'envio cancelado antes de publicar nesta conta';

/**
 * Envio cancelado: a mídia que esperava a vez não sai mais. Sem isto ela
 * ficaria "na fila" para sempre, porque a rodada que a publicaria não existe.
 * @returns {Promise<number>} quantas saíram da fila
 */
async function encerrarPendentes(jobId) {
  const lista = await sql`select * from posts where job_id = ${jobId} and status in ('pendente', 'agendado')`;
  if (!lista.length) return 0;
  const nomes = new Map((await accounts.porIds(lista.flatMap(p => p.accountIds))).map(c => [String(c.id), c.username]));
  for (const post of lista) {
    const saiu = new Set((post.midiasPublicadas || []).map(m => String(m.accountId)));
    const faltam = (post.accountIds || []).map(String).filter(id => !saiu.has(id) && nomes.has(id));
    await posts.update(post.id, saiu.size
      ? { status: 'parcial', error: faltam.map(id => `@${nomes.get(id)}: ${CANCELADO_ANTES}`).join(' | ') }
      : { status: 'cancelado', error: '' });
    await fila.cancelarPorDados('post', 'postId', post.id);
  }
  return lista.length;
}

async function processarRodada({ jobId }) {
  const job = await jobs.findById(jobId);
  if (!job || ['cancelled', 'completed', 'paused'].includes(job.status)) return;

  /* Pausar e retomar logo em seguida: a rodada anterior ainda está terminando
     o que começou. Duas ao mesmo tempo publicariam a mesma mídia duas vezes. */
  const [{ rodando }] = await sql`
    select count(*) as rodando from queue_jobs where name = 'job_round' and status = 'running' and data->>'jobId' = ${String(jobId)}`;
  if (rodando > 1) {
    await agendarRodada(jobId, ESPERA_DA_RODADA_ANTERIOR_MS);
    return;
  }

  // Rodadas do envio: com distribuição, a fila da conta mais longa (distribuicao.js).
  const rodadasDoEnvio = require('./services/distribuicao').totalDeRodadas({
    midias: job.mediaFiles, contasPorMidia: job.contasPorMidia, porRodada: job.simultaneousLimit,
  });
  let rodada = job.currentRound;
  if (rodada >= rodadasDoEnvio) {
    if (job.type !== 'loop') {
      await concluirEnvio(job);
      return;
    }
    rodada = 0;
    const [{ ciclo }] = await sql`
      update jobs set current_round = 0, rounds_completed = 0, ciclo = ciclo + 1 where id = ${job.id} returning ciclo`;
    job.ciclo = ciclo;
    broadcast('posts', { action: 'loop_cycled', jobId: job.id }, job.usuarioId);
  }

  const [ativado] = await sql`
    update jobs set status = 'running', started_at = coalesce(started_at, now())
    where id = ${job.id} and status not in ('paused', 'cancelled', 'completed')
    returning *`;
  if (!ativado) return;
  broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);

  // Só contas do dono do envio — o painel já garante, e o worker confere de novo.
  // Na ordem do envio: a do banco muda sozinha, e o rodízio depende dela.
  const contasDoJob = contasDoEnvio(job, await accounts.porIds(job.accountIds));
  const { midiasDaRodada } = require('./services/rodizioDeMidias');
  const plano = midiasDaRodada({
    midias: job.mediaFiles, contas: contasDoJob, rodada, porRodada: job.simultaneousLimit, rodizio: !!job.rodizioDeMidias,
    contasPorMidia: Array.isArray(job.contasPorMidia) ? job.contasPorMidia : null,
  });
  // Com distribuição, o post de cada mídia é só das contas que a recebem nesta rodada.
  const contasDaMidia = Array.isArray(job.contasPorMidia)
    ? media => [...plano.porConta].filter(([, l]) => l.includes(media)).map(([id]) => id)
    : () => null;
  const contasDaRodada = contasDoJob;

  // Quem pode publicar agora (ritmo e cota) — decidido ANTES de criar posts.
  const vereditos = await Promise.all(contasDaRodada.map(async conta => ({ conta, ritmo: await podePublicarAgora(conta) })));
  for (const v of vereditos) {
    if (v.ritmo.cotaCheia) avisos.notificarCotaDaApi({ conta: v.conta, motivo: v.ritmo.motivo, ate: v.ritmo.ate }).catch(() => {});
  }
  const disponiveis = vereditos.filter(v => v.ritmo.pode).map(v => v.conta);

  const inicioDaRodada = relogio.agora();
  const intervaloDoJob = () => Math.max(PISO_INTERVALO_MS, (job.intervalMinutes || 0) * 60_000);

  /* Uma espera de cota/janela tem hora para tentar de novo. Verificação do
     Instagram não tem: repetir automaticamente só cria o mesmo erro e mantém
     o envio preso. Deixe o fluxo registrar a falha em cada mídia e avançar. */
  if (contasDaRodada.length && !disponiveis.length && vereditos.some(v => !v.ritmo.verificacao)) {
    const aberturas = vereditos.map(v => v.ritmo.ate).filter(Boolean).map(d => new Date(d).getTime());
    const ateLiberar = aberturas.length ? Math.min(...aberturas) - Date.now() : 0;
    const espera = Math.min(TETO_ESPERA_MS, Math.max(intervaloDoJob(), ateLiberar));
    console.log(`[Envio] "${job.name}" — nenhuma conta disponível agora: ${vereditos.map(v => `${v.conta.username}: ${v.ritmo.motivo}`).join(' | ')}`);
    await jobs.update(job.id, { status: 'waiting_interval', nextRoundAt: new Date(Date.now() + espera) });
    await agendarRodada(job.id, espera);
    broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);
    return;
  }

  /* Se algumas contas da rodada já estão aguardando a Meta/uma janela, as
     outras podem publicar agora. A rodada, porém, só avança depois que as
     bloqueadas também forem tentadas; do contrário o restante virava erro ou
     sumia da fila. */
  let adiadoAte = null;
  const bloqueadas = vereditos.filter(v => !v.ritmo.pode && !v.ritmo.verificacao);
  if (bloqueadas.length) {
    const datas = bloqueadas.map(v => new Date(v.ritmo.ate || Date.now() + 5 * 60_000).getTime()).filter(Number.isFinite);
    if (datas.length) adiadoAte = Math.max(...datas);
  }

  const sorteio = await require('./services/legendaAleatoria').sortearParaRodada(job, plano.distintas.length)
    .catch(e => { console.log(`[Envio] sorteio de legenda falhou: ${e.message}`); return null; });

  const semLegendaNoSorteio = sorteio?.vazia && !String(job.caption || '').trim();
  const avisoDoSorteio = `legenda: nenhuma legenda ativa${sorteio?.categoria ? ` em "${sorteio.categoria}"` : ' na biblioteca'} para sortear, e a caixa de legenda estava vazia`;

  const preparadas = [];
  for (const [i, media] of plano.distintas.entries()) {
    try {
      const post = await postDaRodada(job, media, rodada, sorteio?.legendas?.[i]?.texto, contasDaMidia(media));
      preparadas.push({ media, post, sucessos: 0, sucessoIds: [], erros: [], avisos: semLegendaNoSorteio ? [avisoDoSorteio] : [] });
    } catch (err) {
      console.log(`⚠️ [Envio] "${job.name}" — preparo de ${media} falhou: ${err.message}`);
    }
  }

  let sucessos = 0, erros = 0, parado = false;

  // Conta bloqueada por verificação: registrar como falha acionável, sem
  // reagendamento automático. Depois de concluir o desafio, o Retry funciona.
  for (const v of vereditos.filter(x => x.ritmo.verificacao)) {
    for (const nome of plano.porConta.get(String(v.conta.id)) || []) {
      const preparada = preparadas.find(p => p.media === nome);
      const jaSaiu = new Set((preparada?.post.midiasPublicadas || []).map(m => String(m.accountId)));
      if (preparada && !jaSaiu.has(String(v.conta.id))) {
        preparada.erros.push(`@${v.conta.username}: ${v.ritmo.motivo}`);
        erros++;
      }
    }
  }

  // Rodada repetida (restart no meio): quem já recebeu não recebe de novo.
  const jaPublicado = new Set(preparadas.flatMap(p => (p.post.midiasPublicadas || []).map(m => `${p.post.id}:${m.accountId}`)));
  const porMidia = new Map(preparadas.map(p => [p.media, p]));
  const pares = [];
  for (const conta of disponiveis) {
    for (const nome of plano.porConta.get(String(conta.id)) || []) {
      const p = porMidia.get(nome);
      if (p && !jaPublicado.has(`${p.post.id}:${conta.id}`)) pares.push({ accountId: conta.id, conta, preparada: p });
    }
  }
  // Uma fila por conta; as contas publicam ao mesmo tempo, cada uma na sua ordem.
  const porContaNaRodada = new Map();
  for (const par of pares) {
    if (!porContaNaRodada.has(par.accountId)) porContaNaRodada.set(par.accountId, []);
    porContaNaRodada.get(par.accountId).push(par);
  }

  const publicarLista = async lista => {
    for (const [i, { conta, preparada }] of lista.entries()) {
      if (i > 0 && !(await esperarNoEnvio(job.id, INTERVALO_MINIMO_DA_CONTA_MS))) {
        parado = true;
        return;
      }
      // Sinal de vida + leitura do status: pausar/cancelar vale no meio da rodada.
      const [{ status } = {}] = await sql`update jobs set updated_at = now() where id = ${job.id} returning status`;
      if (parado || ['paused', 'cancelled'].includes(status)) { parado = true; return; }
      try {
        const r = await publicarNaConta(conta, preparada.post);
        preparada.sucessos++; preparada.sucessoIds.push(String(conta.id)); sucessos++;
        const aviso = avisoDaLegenda(r);
        if (aviso) preparada.avisos.push(`@${conta.username}: ${aviso}`);
        if (r?.hashtagsCortadas && !preparada.avisos.some(x => x.startsWith('hashtags:'))) {
          preparada.avisos.push(`hashtags: ${r.hashtagsCortadas} retirada(s) da legenda — o Instagram aceita até 5 por post`);
        }
      } catch (err) {
        if (err?.code === 'RHYTHM_WAIT') {
          const data = new Date(err.retryAt || Date.now() + 5 * 60_000).getTime();
          adiadoAte = Math.max(adiadoAte || 0, Number.isFinite(data) ? data : Date.now() + 5 * 60_000);
          console.log(`⏳ [Envio] @${conta.username} — publicação adiada; retomará após a liberação da conta/API`);
          return;
        }
        preparada.erros.push(`@${conta.username}: ${traduzirErro(err)}`); erros++;
      }
    }
  };

  /* Intervalo entre contas (como no Nexora antigo): uma conta de cada vez, na
     ordem escolhida, a k-ésima começando k × intervalo depois da primeira.
     Sem ele, as contas publicam juntas (até PUBLICACOES_SIMULTANEAS). Numa
     rodada retomada depois de reiniciar, quem já publicou não está em
     `porContaNaRodada` — o espaçamento recomeça pelas que faltam. */
  const listas = [...porContaNaRodada.values()];
  const passoEntreContas = Math.max(0, Number(job.intervaloEntreContas) || 0) * 60_000;
  if (passoEntreContas > 0 && listas.length > 1) {
    const ordem = new Map((job.accountIds || []).map((id, i) => [String(id), i]));
    listas.sort((a, b) => (ordem.get(String(a[0].accountId)) ?? 0) - (ordem.get(String(b[0].accountId)) ?? 0));
    const inicio = relogio.agora();
    for (const [k, lista] of listas.entries()) {
      const falta = inicio + k * passoEntreContas - relogio.agora();
      if (falta > 0 && !(await esperarNoEnvio(job.id, falta))) parado = true;
      if (parado) break;
      await publicarLista(lista);
    }
  } else {
    await emParalelo(listas, PUBLICACOES_SIMULTANEAS, publicarLista);
  }

  for (const p of preparadas) {
    const publicadas = new Set([
      ...(p.post.midiasPublicadas || []).map(m => String(m.accountId)),
      ...p.sucessoIds,
    ]);
    const esperadas = (p.post.accountIds || job.accountIds || []).map(String);
    const todasPublicadas = esperadas.every(id => publicadas.has(id));
    const status = p.erros.length
      ? (publicadas.size ? 'parcial' : 'erro')
      : todasPublicadas ? 'concluido'
        : adiadoAte || parado ? 'pendente'
          : publicadas.size ? 'parcial' : 'erro';
    await posts.update(p.post.id, { status, error: [...p.erros, ...p.avisos].join(' | ') });
  }

  const proxima = rodada + 1;
  const temMais = proxima < rodadasDoEnvio || job.type === 'loop';
  await sql`
    update jobs set posts_published = posts_published + ${sucessos}, posts_errors = posts_errors + ${erros},
      rounds_completed = rounds_completed + ${adiadoAte || parado ? 0 : 1}, current_round = ${adiadoAte || parado ? rodada : proxima}
    where id = ${job.id}`;
  broadcast('posts', { action: 'created' }, job.usuarioId);

  /* Pausado no meio: a rodada fica guardada e, ao retomar, continua nas contas
     que faltaram. Quem retoma já agendou a rodada; aqui não se agenda nada. */
  if (parado) {
    if ((await jobs.findById(job.id))?.status === 'cancelled') await encerrarPendentes(job.id);
    broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);
    return;
  }

  if (adiadoAte) {
    const atual = await jobs.findById(job.id);
    if (atual?.status === 'cancelled') await encerrarPendentes(job.id);
    if (!atual || ['paused', 'cancelled'].includes(atual.status)) return;
    const espera = Math.min(TETO_ESPERA_MS, Math.max(PISO_INTERVALO_MS, adiadoAte - Date.now()));
    await jobs.update(job.id, { status: 'waiting_interval', nextRoundAt: new Date(Date.now() + espera) });
    await agendarRodada(job.id, espera);
    broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);
    console.log(`[Envio] "${job.name}" — rodada ${rodada + 1} preservada; retomada agendada em ${(espera / 60_000).toFixed(1)} min`);
    return;
  }

  if (!temMais) {
    await concluirEnvio(job);
    return;
  }

  const atual = await jobs.findById(job.id);
  if (!atual || ['paused', 'cancelled'].includes(atual.status)) return;

  /* De começo a começo: "a cada 30 min" é uma publicação às 10:00 e outra às
     10:30, não 30 min depois de a última conta terminar. Rodada mais longa que
     o intervalo: a próxima sai 1 min depois dela. */
  const espera = Math.max(PISO_INTERVALO_MS, inicioDaRodada + intervaloDoJob() - relogio.agora());
  const cicloDoLoop = job.type === 'loop' && proxima >= rodadasDoEnvio;
  await jobs.update(job.id, {
    status: 'waiting_interval', nextRoundAt: new Date(Date.now() + espera),
    ...(cicloDoLoop ? { currentRound: 0, roundsCompleted: 0 } : {}),
  });
  // Nova volta, posts novos: sem isto a volta seguinte acharia os desta.
  if (cicloDoLoop) await sql`update jobs set ciclo = ciclo + 1 where id = ${job.id}`;
  await agendarRodada(job.id, espera);
  broadcast('jobs', { action: 'job_updated', jobId: job.id }, job.usuarioId);
  console.log(`[Envio] "${job.name}" — rodada ${rodada + 1} (✓${sucessos} ✗${erros}). Próxima em ${(espera / 60000).toFixed(1)} min`);
}

/** Reprocessa um post avulso nas contas dele, uma de cada vez. */
async function processarPost({ postId }) {
  const post = await posts.findById(postId);
  if (!post) return;
  await posts.update(post.id, { status: 'processando', error: '' });

  // Retentar um post parcial não pode publicar de novo onde ele já saiu.
  const jaSaiu = new Set((post.midiasPublicadas || []).map(m => m.accountId));
  const pendentes = (await accounts.porIds(post.accountIds)).filter(c => !jaSaiu.has(c.id) && c.usuarioId === post.usuarioId);
  let ok = jaSaiu.size;
  const erros = [];
  const avisosDaLegenda = [];
  let adiadoAte = null;
  await emParalelo(pendentes, PUBLICACOES_SIMULTANEAS, async conta => {
    try {
      const resultado = await publicarNaConta(conta, post);
      ok++;
      const aviso = avisoDaLegenda(resultado);
      if (aviso) avisosDaLegenda.push(`@${conta.username}: ${aviso}`);
    }
    catch (err) {
      if (err?.code === 'RHYTHM_WAIT') {
        const data = new Date(err.retryAt || Date.now() + 5 * 60_000).getTime();
        adiadoAte = Math.max(adiadoAte || 0, Number.isFinite(data) ? data : Date.now() + 5 * 60_000);
      } else erros.push(`@${conta.username}: ${traduzirErro(err)}`);
    }
  });
  const status = adiadoAte ? 'pendente' : ok && !erros.length ? 'concluido' : ok ? 'parcial' : 'erro';
  await posts.update(post.id, { status, error: [...erros, ...avisosDaLegenda].join(' | ') });
  if (adiadoAte) {
    const espera = Math.min(TETO_ESPERA_MS, Math.max(PISO_INTERVALO_MS, adiadoAte - Date.now()));
    await fila.enfileirar('post', { postId }, { atrasoMs: espera });
    console.log(`[Post] ${post.id} — pendente até a liberação; nova tentativa em ${(espera / 60_000).toFixed(1)} min`);
    broadcast('posts', { action: 'created' }, post.usuarioId);
    return;
  }
  if (status === 'concluido' && post.jobId) {
    await require('./services/arquivosDoEnvio').apagarSeConcluido(await jobs.findById(post.jobId))
      .catch(err => console.warn('[Envio] limpeza de arquivos temporários:', err.message));
  }
  broadcast('posts', { action: 'created' }, post.usuarioId);
}

/* Tentativas do comentário: a mídia às vezes ainda não aceita comentário
   logo depois de publicar, e a Meta oscila. Só o que a Meta RESPONDEU com
   erro é tentado de novo (sem resposta, o comentário pode ter saído). */
const TENTATIVAS_DO_COMENTARIO = 3;

/** Anota no post o que aconteceu com o comentário (só quando não saiu). */
async function anotarNoPost(postId, texto) {
  if (!postId) return;
  await sql`
    update posts set error = case when coalesce(error, '') = '' then ${texto} else error || ' | ' || ${texto} end
    where id = ${postId}`.catch(() => {});
  const [p] = await sql`select usuario_id from posts where id = ${postId}`.catch(() => []);
  if (p) broadcast('posts', { action: 'updated', postId }, p.usuarioId);
}

async function processarComentarioFixado({ accountId, mediaId, texto, postId = null, tentativa = 1 }) {
  const conta = await accounts.findById(accountId);
  if (!conta) return;
  const viaSenha = conta.provider === 'instagrapi';
  try {
    if (viaSenha) await publicarInstagrapi.comentar(conta, mediaId, texto);
    else await graph.comentar(conta, mediaId, texto);
    console.log(`💬 [Comentário] @${conta.username}: publicado${tentativa > 1 ? ` (tentativa ${tentativa})` : ''}`);
  } catch (err) {
    // Instagrapi: só tenta de novo em erro claramente passageiro (rede, "espere
    // um pouco") — os outros (sessão expirada, ação bloqueada, sem sessão) não
    // se resolvem tentando de novo. Oficial: tenta de novo quando a Meta
    // respondeu com algo que não é da saúde da conta (classificarErro
    // devolveria null).
    const podeTentarDeNovo = viaSenha
      ? ['RATE_LIMITED', 'NETWORK'].includes(err?.code)
      : (err instanceof graph.GraphError) && !contas.classificarErro(err);
    if (podeTentarDeNovo && tentativa < TENTATIVAS_DO_COMENTARIO) {
      console.log(`↻ [Comentário] @${conta.username}: ${err.message} — nova tentativa em ${2 * tentativa} min`);
      await fila.enfileirar('comentario_fixado', { accountId, mediaId, texto, postId, tentativa: tentativa + 1 }, { atrasoMs: 2 * tentativa * 60_000 });
      return;
    }
    // Não relança: o post já está no ar, e repetir às cegas comentaria duas vezes.
    console.log(`⚠️ [Comentário] @${conta.username}: ${err.message}`);
    await anotarNoPost(postId, `@${conta.username}: comentário não saiu — ${traduzirErro(err)}`);
  }
}

function handlers() {
  return {
    job_round: processarRodada,
    post: processarPost,
    comentario_fixado: processarComentarioFixado,
    story: dados => require('./services/stories').processar(dados),
    preparo_midia: dados => require('./services/preparoDeMidia').processar(dados),
  };
}

/**
 * Consistência na subida: travas órfãs soltas, e envio ativo sem rodada na
 * fila ganha a rodada de volta (o que estava em 'running' já volta sozinho
 * pela recuperação da própria fila).
 */
async function recuperar() {
  await accounts.destravarVencidas();
  await sql`update posts set status = 'erro', error = 'Processamento interrompido — servidor reiniciado'
            where status = 'processando' and updated_at < now() - interval '30 minutes'
              and (job_id is null or job_id not in (select id from jobs where status = 'running'))`;
  const orfaos = await sql`
    select id from jobs j where status = any(${ESTADOS_ATIVOS})
      and not exists (select 1 from queue_jobs q where q.name = 'job_round' and q.data->>'jobId' = j.id::text)`;
  for (const { id } of orfaos) {
    await jobs.update(id, { status: 'queued' });
    await agendarRodada(id, 0);
    console.log(`♻️  [Envio] ${id} sem rodada na fila — reagendado`);
  }
}

/* `recuperar()` só rodava uma vez, na subida. Um erro não tratado no meio de
   `processarRodada` (uma falha de rede, um soluço do banco, qualquer exceção
   que nenhuma das chamadas ali dentro previu) sai pela `fila`: o handler
   lança, a entrada na fila é apagada mesmo assim (ver queue/index.js,
   `finally`), e nada a repõe — sem outro reinício do servidor, o envio fica
   com rodadas por fazer e nenhuma rodada agendada, parado para sempre e sem
   aviso nenhum. Rodar `recuperar()` também aqui, de tempos em tempos,
   fecha essa brecha enquanto o processo continua de pé. */
const INTERVALO_DE_RECUPERACAO_MS = 5 * 60 * 1000;

async function iniciarWorker() {
  await recuperar();
  setInterval(() => accounts.destravarVencidas().catch(() => {}), 60_000);
  setInterval(() => recuperar().catch(err => console.error('[Envio] recuperação periódica falhou:', err.message)), INTERVALO_DE_RECUPERACAO_MS);
  await fila.iniciar(handlers(), { concorrencia: Number(process.env.WORKER_CONCURRENCY) || 5 });
}

module.exports = { iniciarWorker, publicarNaConta, podePublicarAgora, agendarRodada, pausarEnvio, retomarEnvio, encerrarPendentes, processarRodada, recuperar, _processarPost: processarPost, _relogio: relogio };
