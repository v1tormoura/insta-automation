'use strict';

/**
 * O dia de cada conta: quantas publicações saíram hoje, a que horas foi a
 * última e quantas ainda estão na fila para hoje. É o que evita repetir a
 * publicação numa conta que já recebeu a do dia.
 */

const { sql } = require('../db');
const { enviosEmAndamento } = require('./midiasPorSair');

function inicioDoDia() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** O contador da conta. `posts_today` só zera na próxima publicação ou à meia-noite. */
function hojeDaConta(a) {
  return a.lastPostDate && new Date(a.lastPostDate) >= inicioDoDia() ? Number(a.postsToday) || 0 : 0;
}

/** @returns {Promise<Map<string, {publicadas: number, ultima: Date|null, naFila: number}>>} por conta */
async function doDia(usuarioId) {
  const hoje = inicioDoDia();
  const amanha = new Date(hoje);
  amanha.setDate(amanha.getDate() + 1);

  // Todas as contas, e não só as da página pedida: o rodízio do envio depende da ordem delas.
  const todas = sql`select id, usuario_id, status, posts_today, last_post_date, last_post_at
    from accounts where usuario_id = ${usuarioId}`;
  const [contas, publicadas, agendadas, envios] = await Promise.all([
    todas,
    sql`select m->>'accountId' as conta, count(*) as n, max((m->>'em')::timestamptz) as ultima
        from posts p, jsonb_array_elements(p.midias_publicadas) m
        where p.usuario_id = ${usuarioId} and p.updated_at >= ${hoje} and (m->>'em')::timestamptz >= ${hoje}
        group by 1`,
    // Posts que já existem e ainda não saíram: avulsos agendados e a rodada em curso.
    sql`select conta::text as conta, count(*) as n
        from posts p, unnest(p.account_ids) as conta
        where p.usuario_id = ${usuarioId} and p.status in ('agendado', 'pendente', 'processando')
          and coalesce(p.scheduled_at, now()) < ${amanha}
          and not exists (select 1 from jsonb_array_elements(p.midias_publicadas) m where m->>'accountId' = conta::text)
        group by 1`,
    enviosEmAndamento(usuarioId, todas),
  ]);

  const dia = new Map(contas.map(c => {
    const n = hojeDaConta(c);
    return [String(c.id), { publicadas: n, ultima: n ? c.lastPostAt : null, naFila: 0 }];
  }));
  for (const { conta, n, ultima } of publicadas) {
    const d = dia.get(conta);
    if (!d) continue;
    // O contador da conta e os posts contam as mesmas publicações: vale o maior, não a soma.
    d.publicadas = Math.max(d.publicadas, n);
    if (!d.ultima || new Date(ultima) > new Date(d.ultima)) d.ultima = ultima;
  }
  for (const { conta, n } of agendadas) if (dia.has(conta)) dia.get(conta).naFila += n;
  for (const envio of envios) {
    for (const item of envio.porSair) {
      if (!item.quando || item.quando >= amanha) continue;
      for (const c of item.contas) dia.get(String(c.id)).naFila += 1;
    }
  }
  return dia;
}

module.exports = { inicioDoDia, hojeDaConta, doDia };
