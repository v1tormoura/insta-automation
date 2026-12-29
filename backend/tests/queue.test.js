'use strict';

/**
 * A fila (queue/index.js): um handler que lança não pode perder o trabalho
 * para sempre — antes, a entrada saía da fila de qualquer jeito (ver o
 * `finally` que existia) e só a recuperação de órfãos no próximo reinício do
 * servidor trazia de volta. Um envio parado no meio, por um soluço de rede
 * ou de banco, ficava assim indefinidamente.
 */

const banco = require('./helpers/banco');
const { sql } = banco;
const fila = require('../src/queue');

afterAll(async () => { await sql.end(); });

async function esperarFilaVazia(timeoutMs = 4000) {
  const fim = Date.now() + timeoutMs;
  while (Date.now() < fim) {
    const [{ n }] = await sql`select count(*)::int as n from queue_jobs`;
    if (n === 0) return;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('fila não esvaziou a tempo');
}

test('handler que falha é tentado de novo, em vez de sumir da fila', async () => {
  await banco.limpar();
  let chamadas = 0;
  const handler = jest.fn(async () => {
    chamadas++;
    if (chamadas < 2) throw new Error('falha passageira');
  });
  await fila.enfileirar('tarefa_teste', { x: 1 });

  await fila.iniciar({ tarefa_teste: handler }, { concorrencia: 5, pausaEntreTentativasMs: 50 });
  await esperarFilaVazia();
  fila.parar();

  expect(chamadas).toBe(2);
});

test('depois de esgotar as tentativas, desiste e some da fila', async () => {
  await banco.limpar();
  const handler = jest.fn(async () => { throw new Error('sempre falha'); });
  await fila.enfileirar('tarefa_quebrada', { x: 1 });

  await fila.iniciar({ tarefa_quebrada: handler }, { concorrencia: 5, tentativasMaximas: 3, pausaEntreTentativasMs: 50 });
  await esperarFilaVazia();
  fila.parar();

  // 3 tentativas e desiste — não fica martelando para sempre.
  expect(handler).toHaveBeenCalledTimes(3);
});

test('handler que não lança some da fila normalmente', async () => {
  await banco.limpar();
  const handler = jest.fn(async () => {});
  await fila.enfileirar('tarefa_ok', { x: 1 });

  await fila.iniciar({ tarefa_ok: handler }, { concorrencia: 5 });
  await esperarFilaVazia();
  fila.parar();

  expect(handler).toHaveBeenCalledTimes(1);
});
