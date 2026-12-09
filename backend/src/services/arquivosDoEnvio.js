'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { sql } = require('../db');

const UPLOADS = path.resolve(__dirname, '../../uploads');
const NOME = /^envio-([a-f0-9-]{36})-[a-f0-9-]{36}(?:\.[a-z0-9]{1,8})?$/;

function nomeTemporario(uid, ext) {
  return `envio-${uid}-${randomUUID()}${ext}`;
}

function pertenceAoEnvio(uid, nome) {
  return typeof nome === 'string' && nome.match(NOME)?.[1] === uid;
}

function nomesDoEnvio(job) {
  return [...new Set([...(job.mediaFiles || []), job.cover, ...(job.capasPorConta || []).map(c => c.arquivo)])]
    .filter(nome => pertenceAoEnvio(job.usuarioId, nome));
}

async function aindaEmUso(nome, exceto = null) {
  const [uso] = await sql`
    select 1 from jobs
    where (${nome} = any(media_files) or cover = ${nome} or
      exists (select 1 from jsonb_array_elements(coalesce(capas_por_conta, '[]'::jsonb)) c where c->>'arquivo' = ${nome}))
      and (${exceto}::uuid is null or id <> ${exceto}::uuid)
      and (status in ('queued', 'running', 'waiting_interval', 'paused') or
        (status = 'completed' and exists (
          select 1 from posts where posts.job_id = jobs.id and posts.status in ('erro', 'parcial')
        )))
    union all
    select 1 from posts where (media = ${nome} or cover = ${nome}) and
      status in ('pendente', 'agendado', 'processando')
    union all
    select 1 from media where filename = ${nome}
    limit 1`;
  return !!uso;
}

async function apagarDoEnvio(job) {
  for (const nome of nomesDoEnvio(job)) {
    if (!(await aindaEmUso(nome, job.id))) {
      await fs.rm(path.join(UPLOADS, nome), { force: true });
    }
  }
}

/** Upload abandonado, cancelado ou concluído sem referência ativa. */
async function limparOrfaos(agora = Date.now()) {
  const nomes = await fs.readdir(UPLOADS).catch(err => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  for (const nome of nomes) {
    if (!NOME.test(nome)) continue;
    const arquivo = path.join(UPLOADS, nome);
    const stat = await fs.stat(arquivo).catch(err => {
      if (err.code !== 'ENOENT') throw err;
      return null;
    });
    if (stat?.isFile() && agora - stat.mtimeMs > 48 * 60 * 60 * 1000 && !(await aindaEmUso(nome))) {
      await fs.rm(arquivo, { force: true });
    }
  }
}

module.exports = { nomeTemporario, pertenceAoEnvio, apagarDoEnvio, limparOrfaos };
