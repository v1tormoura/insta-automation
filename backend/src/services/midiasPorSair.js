'use strict';

/**
 * O que ainda vai sair de cada envio em andamento.
 *
 * O post só nasce quando a rodada dele começa: até lá a mídia existe apenas
 * dentro do envio (`jobs.media_files`), e quem lê só `posts` acha que não há
 * nada na fila. Aqui as rodadas que faltam são projetadas com o MESMO plano
 * que o worker usa para publicar, então mídia, contas e ordem batem.
 *
 * Os horários são previsão: não contam conversão, upload nem espera de cota.
 */

const { sql } = require('../db');
const { totalDeRodadas } = require('./distribuicao');
const { midiasDaRodada } = require('./rodizioDeMidias');

const EM_ANDAMENTO = ['queued', 'running', 'waiting_interval', 'paused'];
const MINUTO = 60_000;

/** O formato que o worker grava no post: imagem num envio de Reels sai como Post. */
function formatoDaMidia(job, media) {
  const tipo = job.postType || 'reel';
  return tipo === 'reel' && !/\.(mp4|mov|webm|avi|mkv)$/i.test(media) ? 'post' : tipo;
}

/** As contas que o envio usa, na ordem dele (o rodízio depende da ordem). */
function contasDoEnvio(job, contas) {
  const porId = new Map(contas.map(c => [String(c.id), c]));
  return [...new Set((job.accountIds || []).map(String))]
    .map(id => porId.get(id))
    .filter(c => c && c.status !== 'banida' && c.usuarioId === job.usuarioId);
}

/** Quanto dura a rodada, em ms: 1 min entre posts da mesma conta e o intervalo entre contas. */
function duracaoDaRodada(porConta, job) {
  const quantidades = [...porConta.values()].map(l => l.length).filter(Boolean);
  if (!quantidades.length) return 0;
  const passo = Math.max(0, Number(job.intervaloEntreContas) || 0);
  return ((quantidades.length - 1) * passo + Math.max(...quantidades) - 1) * MINUTO;
}

/**
 * As mídias das rodadas que faltam, uma linha por mídia e rodada.
 * @param {number} [opcoes.maisRodadas] quantas projetar; o loop dá a volta.
 *   Sem isso, vai até o fim do envio (ou da volta atual do loop).
 */
function projetar(job, contas, { maisRodadas, agora = Date.now() } = {}) {
  if (!job.mediaFiles?.length || !contas.length) return [];
  const plano = {
    midias: job.mediaFiles, contas, porRodada: job.simultaneousLimit,
    rodizio: !!job.rodizioDeMidias, contasPorMidia: Array.isArray(job.contasPorMidia) ? job.contasPorMidia : null,
  };
  const rodadas = totalDeRodadas(plano);
  const inicio = job.currentRound || 0;
  const fim = maisRodadas ? inicio + maisRodadas : rodadas;
  const marcado = job.status === 'running' ? null : job.proxima || job.nextRoundAt;
  let quando = Math.max(agora, marcado ? new Date(marcado).getTime() : agora);

  const itens = [];
  for (let rodada = inicio; rodada < fim; rodada++) {
    const { distintas, porConta } = midiasDaRodada({ ...plano, rodada: rodada % rodadas });
    for (const media of distintas) {
      itens.push({
        media, rodada, formato: formatoDaMidia(job, media),
        quando: job.status === 'paused' ? null : new Date(quando),
        contas: contas.filter(c => porConta.get(String(c.id))?.includes(media)),
      });
    }
    quando += Math.max(duracaoDaRodada(porConta, job) + MINUTO, (job.intervalMinutes || 0) * MINUTO);
  }
  return itens;
}

/**
 * Os envios em andamento do usuário, cada um com `porSair`: o que falta sair e
 * ainda não virou post (a rodada em curso já tem os posts dela).
 */
async function enviosEmAndamento(usuarioId, contas) {
  const [envios, comPost] = await Promise.all([
    sql`select j.*, (select min(coalesce((q.data->>'hora')::timestamptz, q.run_at)) from queue_jobs q where q.name = 'job_round'
          and q.status = 'queued' and q.data->>'jobId' = j.id::text) as proxima
        from jobs j where j.usuario_id = ${usuarioId} and j.status = any(${EM_ANDAMENTO})`,
    sql`select p.job_id, p.job_round, p.media from posts p join jobs j on j.id = p.job_id and j.ciclo = p.job_ciclo
        where j.usuario_id = ${usuarioId} and j.status = any(${EM_ANDAMENTO}) and p.job_round >= j.current_round`,
  ]);
  const nasceram = new Set(comPost.map(p => `${p.jobId}|${p.jobRound}|${p.media}`));
  const lista = await contas;
  return envios.map(job => ({
    ...job,
    porSair: projetar(job, contasDoEnvio(job, lista)).filter(i => !nasceram.has(`${job.id}|${i.rodada}|${i.media}`)),
  }));
}

module.exports = { EM_ANDAMENTO, contasDoEnvio, projetar, enviosEmAndamento };
