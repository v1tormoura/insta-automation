'use strict';

/**
 * Até onde cada publicação chegou na Meta (container criado, publicação
 * pedida), guardado fora da memória. É o que permite continuar depois de um
 * reinício, ou num "tentar de novo", sem publicar duas vezes.
 */

const { sql, ehUuid } = require('../db');

/* A Meta guarda o container por 24 h. */
const VALIDADE_MS = 23 * 60 * 60_000;
const ms = data => (data ? new Date(data).getTime() : 0);

async function ler(postId, accountId) {
  if (!ehUuid(postId) || !ehUuid(accountId)) return null;
  const [r] = await sql`select * from publicacoes_em_curso where post_id = ${postId} and account_id = ${accountId}`;
  // Vencido e sem publicação pedida: não há o que continuar nem o que conferir.
  if (!r || (!r.publicandoEm && Date.now() - ms(r.criadoEm) > VALIDADE_MS)) return null;
  return { containerId: r.containerId, legenda: r.legenda, inicio: ms(r.inicio), criadoEm: ms(r.criadoEm), publicandoEm: ms(r.publicandoEm) };
}

/** Falhar aqui não impede a publicação: só a deixa sem a rede de segurança. */
async function anotar(postId, accountId, { containerId, legenda = '', inicio, criadoEm, publicandoEm }) {
  if (!ehUuid(postId) || !ehUuid(accountId) || !containerId) return;
  const linha = {
    postId, accountId, containerId, legenda,
    inicio: new Date(inicio), criadoEm: new Date(criadoEm), publicandoEm: publicandoEm ? new Date(publicandoEm) : null,
  };
  await sql`
    insert into publicacoes_em_curso ${sql(linha)}
    on conflict (post_id, account_id) do update set ${sql(linha, 'containerId', 'legenda', 'inicio', 'criadoEm', 'publicandoEm')}`
    .catch(err => console.warn(`⚠️ [Publicação] andamento não guardado: ${err.message}`));
}

module.exports = { ler, anotar };
