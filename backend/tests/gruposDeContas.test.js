'use strict';

/** Contas: grupos, e o que cada conta já publicou (ou ainda vai publicar) hoje. */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const express = require('express');
const banco = require('./helpers/banco');
const { sql } = banco;
const { enfileirar } = require('../src/queue');

let servidor, base, usuario;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.user = { id: usuario.id }; next(); });
  app.use('/accounts', require('../src/routes/accountRoutes'));
  servidor = app.listen(0);
  await new Promise(r => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}/accounts`;
});
beforeEach(async () => { await banco.limpar(); usuario = await banco.dono(); });
afterAll(async () => { await new Promise(r => servidor.close(r)); await sql.end(); });

async function pedir(metodo, caminho = '', corpo) {
  const r = await fetch(base + caminho, {
    method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, ...(await r.json()) };
}
/** { usuario: nome do grupo } como a tela recebe. */
async function separacao() {
  const { accounts, grupos } = await pedir('GET');
  const nome = Object.fromEntries(grupos.map(g => [g.id, g.nome]));
  return Object.fromEntries(accounts.map(a => [a.username, nome[a.grupoId] || null]));
}

describe('grupos', () => {
  test('cria com contas, edita a lista, move e apaga sem perder as contas', async () => {
    const [a, b, c] = [await banco.criarConta({ username: 'a' }), await banco.criarConta({ username: 'b' }), await banco.criarConta({ username: 'c' })];
    const loja = await pedir('POST', '/grupos', { nome: '  Loja   da Ana ', cor: 'rosa', contas: [a.id, b.id] });
    expect(loja).toMatchObject({ status: 200, nome: 'Loja da Ana', cor: 'rosa' });
    expect(await separacao()).toEqual({ a: 'Loja da Ana', b: 'Loja da Ana', c: null });

    await pedir('PUT', `/grupos/${loja.id}`, { nome: 'Loja', cor: 'azul', contas: [b.id, c.id] });
    expect(await separacao()).toEqual({ a: null, b: 'Loja', c: 'Loja' });
    await pedir('PUT', `/grupos/${loja.id}`, { nome: 'Loja 2', cor: 'azul' });
    expect(await separacao()).toEqual({ a: null, b: 'Loja 2', c: 'Loja 2' });

    expect(await pedir('PUT', '/grupo', { contas: [a.id, b.id], grupoId: null })).toMatchObject({ movidas: 2 });
    expect(await pedir('PUT', '/grupo', { contas: [a.id], grupoId: loja.id })).toMatchObject({ movidas: 1 });
    expect(await separacao()).toEqual({ a: 'Loja 2', b: null, c: 'Loja 2' });

    expect((await pedir('DELETE', `/grupos/${loja.id}`)).status).toBe(200);
    expect(await separacao()).toEqual({ a: null, b: null, c: null });
  });

  test('nome vazio, longo ou repetido volta com a mensagem; a repetição não mexe nas contas', async () => {
    const a = await banco.criarConta({ username: 'a' });
    await pedir('POST', '/grupos', { nome: 'Loja' });
    expect(await pedir('POST', '/grupos', { nome: ' ' })).toMatchObject({ status: 400, error: 'Dê um nome ao grupo' });
    expect((await pedir('POST', '/grupos', { nome: 'x'.repeat(41) })).status).toBe(400);
    expect(await pedir('POST', '/grupos', { nome: 'LOJA', contas: [a.id] })).toMatchObject({ status: 409, error: expect.stringContaining('LOJA') });
    expect(await separacao()).toEqual({ a: null });
  });

  test('de outra pessoa é como se não existisse', async () => {
    const minha = await banco.criarConta({ username: 'minha' });
    const dela = await banco.criarUsuario();
    const contaDela = await banco.criarConta({ username: 'dela', usuarioId: dela.id });
    usuario = dela;
    const grupoDela = await pedir('POST', '/grupos', { nome: 'Dela', contas: [contaDela.id, minha.id] });
    usuario = await banco.dono();
    expect((await pedir('PUT', `/grupos/${grupoDela.id}`, { nome: 'Meu' })).status).toBe(404);
    expect((await pedir('DELETE', `/grupos/${grupoDela.id}`)).status).toBe(404);
    expect((await pedir('PUT', '/grupo', { contas: [minha.id], grupoId: grupoDela.id })).status).toBe(404);
    expect(await pedir('PUT', '/grupo', { contas: [contaDela.id], grupoId: null })).toMatchObject({ movidas: 0 });
    expect(await separacao()).toEqual({ minha: null });
    const [{ grupoId }] = await sql`select grupo_id from accounts where id = ${contaDela.id}`;
    expect(grupoId).toBe(grupoDela.id);
  });
});

describe('o dia de cada conta', () => {
  const hojeDe = async () => Object.fromEntries((await pedir('GET')).accounts.map(a => [a.username, a.hoje]));
  const agora = new Date();
  const ontem = new Date(Date.now() - 86_400_000);
  const cedo = new Date(); cedo.setHours(0, 0, 1, 0);

  test('conta o que saiu hoje, com a hora da última; ontem não conta', async () => {
    const a = await banco.criarConta({ username: 'a', postsToday: 1, lastPostDate: agora, lastPostAt: cedo });
    const b = await banco.criarConta({ username: 'b', postsToday: 4, lastPostDate: ontem, lastPostAt: ontem });
    await banco.criarConta({ username: 'nova' });
    await banco.criarPost({
      status: 'concluido', accountIds: [a.id, b.id], midiasPublicadas: sql.json([
        { accountId: a.id, igMediaId: '1', em: agora.toISOString() }, { accountId: a.id, igMediaId: '2', em: agora.toISOString() },
        { accountId: b.id, igMediaId: '3', em: ontem.toISOString() },
      ]),
    });
    expect(await hojeDe()).toEqual({
      a: { publicadas: 2, ultima: agora.toISOString(), naFila: 0 },
      b: { publicadas: 0, ultima: null, naFila: 0 },
      nova: { publicadas: 0, ultima: null, naFila: 0 },
    });
  });

  test('na fila de hoje: agendado, rodada em curso e rodadas que faltam, sem contar o que já saiu nem o de amanhã', async () => {
    const a = await banco.criarConta({ username: 'a' });
    const b = await banco.criarConta({ username: 'b' });
    await banco.criarPost({ status: 'agendado', accountIds: [a.id], scheduledAt: agora });
    await banco.criarPost({ status: 'agendado', accountIds: [a.id], scheduledAt: new Date(Date.now() + 2 * 86_400_000) });
    await banco.criarPost({
      status: 'processando', accountIds: [a.id, b.id], scheduledAt: agora,
      midiasPublicadas: sql.json([{ accountId: a.id, igMediaId: '1', em: agora.toISOString() }]),
    });
    const job = await banco.criarJob({
      type: 'post', status: 'queued', accountIds: [b.id], mediaFiles: ['x.mp4', 'y.mp4'], simultaneousLimit: 1, intervalMinutes: 3000, totalRounds: 2, postType: 'reel',
    });
    await enfileirar('job_round', { jobId: job.id }, { atrasoMs: 0 });
    const dia = await hojeDe();
    expect([dia.a.naFila, dia.b.naFila]).toEqual([1, 2]);

    await sql`update jobs set status = 'paused' where id = ${job.id}`;
    expect((await hojeDe()).b.naFila).toBe(1);
  });

  test('a página pedida não muda o cálculo', async () => {
    for (const username of ['a', 'b', 'c']) await banco.criarConta({ username, postsToday: 1, lastPostDate: agora, lastPostAt: agora });
    const r = await pedir('GET', '?limit=1&page=2');
    expect(r.accounts).toHaveLength(1);
    expect(r.accounts[0].hoje.publicadas).toBe(1);
    expect(r.pagination).toMatchObject({ total: 3, pages: 3 });
  });
});
