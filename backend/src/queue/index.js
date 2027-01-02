'use strict';

/**
 * Fila de trabalhos no próprio Postgres.
 *
 * Substitui BullMQ + Redis: um serviço a menos para subir, pagar e vigiar. O
 * volume aqui é de dezenas de trabalhos por hora, e `FOR UPDATE SKIP LOCKED` é
 * o mecanismo padrão do Postgres para exatamente isto.
 *
 *   enfileirar(nome, dados, { atrasoMs, chave })
 *     `chave` torna o enfileiramento idempotente: a segunda chamada com a mesma
 *     chave não cria outro trabalho. Serve de id estável para cancelar.
 *   cancelar(chave)   — tira da fila o que ainda não começou.
 *   iniciar(handlers) — processa em segundo plano, até `concorrencia` por vez.
 *     `faixas` dá a um tipo de trabalho as próprias vagas: uma rodada de envio
 *     passa horas esperando entre uma conta e outra, e cinco delas paravam os
 *     stories, os comentários e os outros envios.
 *
 * Trabalho concluído (ou que falhou) sai da tabela: o histórico que importa já
 * está em posts e jobs. Na subida, o que ficou em 'running' é órfão
 * de um processo que morreu, e volta para a fila.
 */

const { sql } = require('../db');

const INTERVALO_MS = 1000;
/* Um handler que lança (rede, banco, qualquer exceção não prevista) perdia o
   trabalho para sempre: a entrada saía da fila de qualquer jeito (ver
   `executar`, no `finally`) e nada a repunha — só a recuperação de órfãos no
   próximo reinício do servidor trazia de volta. Poucas tentativas, com uma
   pausa curta entre elas, cobre o caso comum (um soluço passageiro) sem
   martelar um trabalho genuinamente quebrado para sempre. */
const TENTATIVAS_MAXIMAS_PADRAO = 3;
const PAUSA_ENTRE_TENTATIVAS_MS_PADRAO = 15_000;

async function enfileirar(nome, dados = {}, { atrasoMs = 0, chave = null } = {}) {
  const runAt = new Date(Date.now() + Math.max(0, Number(atrasoMs) || 0));
  const [row] = await sql`
    insert into queue_jobs (name, data, key, run_at)
    values (${nome}, ${sql.json(dados)}, ${chave}, ${runAt})
    on conflict (key) do nothing
    returning id`;
  if (row) return row.id;
  const [existente] = await sql`select id from queue_jobs where key = ${chave}`;
  return existente ? existente.id : null;
}

/** Remove da fila pelo `chave` ou pelo id. Não interrompe o que já está rodando. */
async function cancelar(chaveOuId) {
  if (!chaveOuId) return 0;
  const r = await sql`
    delete from queue_jobs
    where status = 'queued' and (key = ${String(chaveOuId)} or id::text = ${String(chaveOuId)})`;
  return r.count;
}

/** Remove da fila os trabalhos `nome` ainda não iniciados cujo `dados[campo]` é `valor`. */
async function cancelarPorDados(nome, campo, valor) {
  const r = await sql`
    delete from queue_jobs
    where status = 'queued' and name = ${nome} and data->>${campo} = ${String(valor)}`;
  return r.count;
}

async function existe(chave) {
  const [row] = await sql`select 1 from queue_jobs where key = ${chave}`;
  return !!row;
}

/** Os próximos trabalhos; `so` = apenas destes nomes, `menos` = todos menos estes. */
async function reservar(quantos, { so = null, menos = [] } = {}) {
  return sql`
    update queue_jobs set status = 'running', locked_at = now(), attempts = attempts + 1
    where id in (
      select id from queue_jobs
      where status = 'queued' and run_at <= now()
        and ${so ? sql`name = any(${so})` : sql`name <> all(${menos})`}
      order by run_at
      limit ${quantos}
      for update skip locked
    )
    returning *`;
}

let _rodando = false;
let _timer = null;

/**
 * @param {Record<string, (dados: object) => Promise<void>>} handlers
 * @param {{concorrencia?: number, faixas?: Record<string, number>, tentativasMaximas?: number, pausaEntreTentativasMs?: number}} [opts]
 */
async function iniciar(handlers, {
  concorrencia = 5, faixas = {}, tentativasMaximas = TENTATIVAS_MAXIMAS_PADRAO, pausaEntreTentativasMs = PAUSA_ENTRE_TENTATIVAS_MS_PADRAO,
} = {}) {
  if (_rodando) return;
  _rodando = true;

  const orfaos = await sql`update queue_jobs set status = 'queued', locked_at = null where status = 'running'`;
  if (orfaos.count) console.log(`♻️  [Fila] ${orfaos.count} trabalho(s) interrompido(s) voltaram para a fila`);

  const nomes = Object.keys(faixas);
  const pistas = [
    ...nomes.map(nome => ({ vagas: faixas[nome], ativos: 0, quais: { so: [nome] } })),
    { vagas: concorrencia, ativos: 0, quais: { menos: nomes } },
  ];

  const executar = async (job, pista) => {
    const handler = handlers[job.name];
    try {
      if (!handler) { console.warn(`[Fila] trabalho sem handler: ${job.name}`); return; }
      await handler(job.data || {});
      await sql`delete from queue_jobs where id = ${job.id}`.catch(() => {});
    } catch (err) {
      console.error(`[Fila] "${job.name}" falhou (tentativa ${job.attempts}): ${err?.message || err}`);
      if (job.attempts < tentativasMaximas) {
        await sql`update queue_jobs set status = 'queued', locked_at = null, run_at = now() + ${`${pausaEntreTentativasMs} milliseconds`}::interval where id = ${job.id}`.catch(() => {});
      } else {
        console.error(`[Fila] "${job.name}" desistiu após ${job.attempts} tentativas: ${job.id}`);
        await sql`delete from queue_jobs where id = ${job.id}`.catch(() => {});
      }
    } finally {
      pista.ativos--;
    }
  };

  const ciclo = async () => {
    if (!_rodando) return;
    try {
      for (const pista of pistas) {
        const livres = pista.vagas - pista.ativos;
        if (livres <= 0) continue;
        for (const job of await reservar(livres, pista.quais)) {
          pista.ativos++;
          executar(job, pista);
        }
      }
    } catch (err) {
      console.error('[Fila] leitura falhou:', err.message);
    }
    _timer = setTimeout(ciclo, INTERVALO_MS);
  };
  ciclo();
  console.log(`[Fila] processando (até ${concorrencia} trabalhos ao mesmo tempo${nomes.map(n => ` e ${faixas[n]} de ${n}`).join('')})`);
}

function parar() {
  _rodando = false;
  if (_timer) clearTimeout(_timer);
}

module.exports = { enfileirar, cancelar, cancelarPorDados, existe, iniciar, parar };
