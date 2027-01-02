'use strict';

/**
 * O motor de publicação de ponta a ponta, com a Meta de mentira:
 *
 *   na hora marcada  → a mídia é preparada antes e só vai ao ar na hora
 *   uma vez só       → reinício, banco fora do ar e "tentar de novo" não repetem
 *   uma conta não prende as outras → cota cheia ou Meta instável só adia a dela
 *   um vídeo, uma conversão → o arquivo pronto serve para todas as contas
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({ publicar: jest.fn() }));
jest.mock('../src/services/videoProcessor', () => ({
  ...jest.requireActual('../src/services/videoProcessor'), convertToReelFormat: jest.fn(),
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const { publicar: publicarDeVerdade } = jest.requireActual('../src/services/publicar');
const { convertToReelFormat } = require('../src/services/videoProcessor');
const publicacao = require('../src/services/publicacao');
const reelPronto = require('../src/services/reelPronto');
const accounts = require('../src/repos/accounts');
const jobController = require('../src/controllers/jobController');
const fila = require('../src/queue');
const worker = require('../src/worker');

const MIN = 60_000;
const relogioOriginal = { ...worker._relogio };
const tempoOriginal = { ...publicacao._tempo };
let passou = 0;

beforeEach(async () => {
  await banco.limpar();
  passou = 0;
  worker._relogio.agora = () => Date.now() + passou;
  worker._relogio.esperar = async ms => { passou += ms; };
  publicacao._tempo.esperar = async () => {};
  jest.spyOn(cotaDaApi, 'consultar').mockReset().mockResolvedValue(null);
  jest.spyOn(cotaDaApi, 'proximaLiberacao').mockResolvedValue(new Date(Date.now() + 60 * MIN));
  publicar.mockReset().mockImplementation(async (_c, _p, { antesDePublicar } = {}) => { await antesDePublicar?.(); return { mediaId: `ig-${Math.random()}` }; });
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => { Object.assign(worker._relogio, relogioOriginal); Object.assign(publicacao._tempo, tempoOriginal); await sql.end(); });

const conta = (username, extra = {}) => banco.criarConta({ username, accessToken: 'x', igUserId: username, ...extra });
const envio = (contas, campos = {}) => banco.criarJob({
  name: 'Envio', type: 'post', status: 'queued', accountIds: contas.map(c => c.id), mediaFiles: ['a.mp4'],
  simultaneousLimit: 1, intervalMinutes: 30, totalRounds: (campos.mediaFiles || ['a.mp4']).length, ...campos,
});
const naFila = (nome = 'job_round') => sql`select * from queue_jobs where name = ${nome} order by run_at`;
const [job1, posts1] = [async id => (await sql`select * from jobs where id = ${id}`)[0], id => sql`select * from posts where job_id = ${id} order by job_round`];
const daqui = min => new Date(Date.now() + min * MIN).toISOString();

describe('na hora marcada', () => {
  test('prepara antes, aparece como "na fila" e só vai ao ar na hora', async () => {
    const job = await envio([await conta('a')]);
    const hora = daqui(6);
    let antes, depois, saiu;
    publicar.mockImplementation(async (_c, _p, { antesDePublicar }) => {
      antes = [(await job1(job.id)).status, (await posts1(job.id))[0].status, (await sql`select is_busy from accounts`)[0].isBusy];
      await antesDePublicar();
      saiu = worker._relogio.agora();
      depois = [(await job1(job.id)).status, (await posts1(job.id))[0].status, (await sql`select is_busy from accounts`)[0].isBusy];
      return { mediaId: 'ig' };
    });
    await worker.processarRodada({ jobId: job.id, hora });

    expect(antes).toEqual(['queued', 'agendado', false]);
    expect(depois).toEqual(['running', 'processando', true]);
    expect(Math.abs(saiu - new Date(hora))).toBeLessThan(2000);
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'concluido', scheduledAt: new Date(hora) });
  });

  test('as rodadas não vão escorregando: a próxima conta da hora marcada', async () => {
    const job = await envio([await conta('a')], { mediaFiles: ['a.mp4', 'b.mp4'] });
    const hora = new Date(Date.now() - 4 * MIN);
    await worker.processarRodada({ jobId: job.id, hora: hora.toISOString() });
    const [q] = await naFila();
    expect(Math.abs(new Date(q.data.hora) - (hora.getTime() + 30 * MIN))).toBeLessThan(2000);
  });

  test('servidor parado por horas não faz as rodadas saírem emendadas', async () => {
    const job = await envio([await conta('a')], { mediaFiles: ['a.mp4', 'b.mp4'] });
    await worker.processarRodada({ jobId: job.id, hora: daqui(-300) });
    const [q] = await naFila();
    expect(Math.round((new Date(q.data.hora) - Date.now()) / MIN)).toBe(30);
  });

  test('pausar enquanto prepara não publica, e retomar volta para a mesma hora', async () => {
    const job = await envio([await conta('a')]);
    const hora = daqui(6);
    worker._relogio.esperar = async ms => {
      if (!passou) {
        await fila.enfileirar('job_round', { jobId: job.id, hora });
        await sql`update queue_jobs set status = 'running'`;
        await jobController.pause(await banco.req({ params: { id: job.id } }), { json() {}, status() { return this; } });
        await sql`delete from queue_jobs`;
      }
      passou += ms;
    };
    let saiu = false;
    publicar.mockImplementation(async (_c, _p, { antesDePublicar }) => { await antesDePublicar(); saiu = true; return { mediaId: 'ig' }; });
    await worker.processarRodada({ jobId: job.id, hora });

    expect(saiu).toBe(false);
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'pendente', error: '' });
    expect((await sql`select is_busy, last_error from accounts`)[0]).toMatchObject({ isBusy: false, lastError: '' });
    await jobController.resume(await banco.req({ params: { id: job.id } }), { json() {}, status() { return this; } });
    const [q] = await naFila();
    expect(Math.abs(new Date(q.data.hora) - new Date(hora))).toBeLessThan(2000);
  });
});

describe('uma conta não prende as outras', () => {
  test('cota cheia numa conta: as outras terminam, e só a mídia dela fica para depois', async () => {
    const [a, b] = [await conta('cheia'), await conta('boa')];
    cotaDaApi.consultar.mockImplementation(async c => (c.username === 'cheia' ? { cheia: true, usage: 50, limite: 50 } : null));
    const job = await envio([a, b], { mediaFiles: ['a.mp4', 'b.mp4'] });
    await worker.processarRodada({ jobId: job.id });

    expect(publicar.mock.calls.map(([c]) => c.username)).toEqual(['boa']);
    expect(await job1(job.id)).toMatchObject({ currentRound: 1, postsPublished: 1, postsErrors: 0 });
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'pendente', error: '' });
    const [adiada] = await naFila('post');
    expect(adiada.data.contas).toEqual([a.id]);
    expect(Math.round((adiada.runAt - Date.now()) / MIN)).toBe(60);

    // Última rodada: o envio só conclui quando a mídia adiada sair.
    await worker.processarRodada({ jobId: job.id });
    expect((await job1(job.id)).status).toBe('waiting_interval');
    cotaDaApi.consultar.mockResolvedValue(null);
    for (const q of await naFila('post')) { await sql`delete from queue_jobs where id = ${q.id}`; await worker._processarPost(q.data); }
    await worker.processarRodada({ jobId: job.id });
    expect(await job1(job.id)).toMatchObject({ status: 'completed', postsPublished: 4, postsErrors: 0 });
    expect((await posts1(job.id)).map(p => p.status)).toEqual(['concluido', 'concluido']);
  });

  test('instabilidade da Meta vira nova tentativa sozinha; depois de três, vira erro', async () => {
    const [a, b] = [await conta('azar'), await conta('boa')];
    publicar.mockImplementation(async c => {
      if (c.username === 'azar') throw new publicacao.ErroPassageiro('PROCESSAMENTO_LENTO', 'lento');
      return { mediaId: 'ig' };
    });
    const job = await envio([a, b]);
    await worker.processarRodada({ jobId: job.id });
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'pendente', error: '' });
    expect((await sql`select last_error, is_busy from accounts where id = ${a.id}`)[0]).toEqual({ lastError: '', isBusy: false });

    const esperas = [];
    for (let i = 0; i < 3; i++) {
      const [q] = await naFila('post');
      esperas.push(Math.round((q.runAt - Date.now()) / MIN));
      await sql`delete from queue_jobs where id = ${q.id}`;
      await worker._processarPost(q.data);
    }
    expect(esperas).toEqual([10, 30, 90]);
    expect(await naFila('post')).toHaveLength(0);
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'parcial', error: '@azar: lento' });
    expect(await job1(job.id)).toMatchObject({ postsPublished: 1, postsErrors: 1 });
  });

  test('erro de outra conta continua registrado quando a adiada sai', async () => {
    const [a, b] = [await conta('ruim'), await conta('boa')];
    const post = await banco.criarPost({ accountIds: [a.id, b.id], status: 'pendente', error: '@ruim: legenda proibida' });
    await worker._processarPost({ postId: post.id, contas: [b.id] });
    expect((await sql`select status, error from posts`)[0]).toEqual({ status: 'parcial', error: '@ruim: legenda proibida' });
    expect(publicar).toHaveBeenCalledTimes(1);
  });

  test('a conta pausada com o envio não publica o que ficou para depois', async () => {
    const a = await conta('a');
    const job = await envio([a], { status: 'paused' });
    const post = await banco.criarPost({ jobId: job.id, accountIds: [a.id], status: 'pendente' });
    await worker._processarPost({ postId: post.id, contas: [a.id], tentativa: 1 });
    expect(publicar).not.toHaveBeenCalled();
    expect((await naFila('post'))[0].data).toEqual({ postId: post.id, contas: [a.id], tentativa: 1 });
  });

  test('rodadas longas não tiram a vez dos stories e dos comentários', async () => {
    let liberar;
    const presa = new Promise(r => { liberar = r; });
    for (let i = 0; i < 3; i++) await fila.enfileirar('job_round', { i });
    await fila.enfileirar('story', {});
    const story = jest.fn();
    await fila.iniciar({ job_round: () => presa, story }, { concorrencia: 1, faixas: { job_round: 2 } });
    for (let i = 0; i < 60 && !story.mock.calls.length; i++) await new Promise(r => setTimeout(r, 50));
    expect(story).toHaveBeenCalledTimes(1);
    expect(await sql`select 1 from queue_jobs where status = 'running'`).toHaveLength(2);
    fila.parar();
    liberar();
    await new Promise(r => setTimeout(r, 100));
  });
});

describe('cada mídia sai uma vez só', () => {
  test('banco fora do ar depois de publicar: grava quando voltar, sem virar erro', async () => {
    const a = await conta('a');
    const job = await envio([a]);
    const original = sql.begin;
    let falhas = 0;
    jest.spyOn(sql, 'begin').mockImplementation((...args) => (falhas++ ? original.apply(sql, args) : Promise.reject(new Error('banco caiu'))));
    await worker.processarRodada({ jobId: job.id });
    expect(publicar).toHaveBeenCalledTimes(1);
    expect((await posts1(job.id))[0]).toMatchObject({ status: 'concluido', error: '' });
    expect((await posts1(job.id))[0].midiasPublicadas).toHaveLength(1);
  }, 15_000);

  test('publicada sem a Meta devolver o id: fica registrada e não repete', async () => {
    const a = await conta('a');
    const job = await envio([a]);
    publicar.mockResolvedValue({ mediaId: null });
    await worker.processarRodada({ jobId: job.id });
    await sql`update jobs set status = 'queued', current_round = 0 where id = ${job.id}`;
    await worker.processarRodada({ jobId: job.id });
    expect(publicar).toHaveBeenCalledTimes(1);
    expect((await posts1(job.id))[0].midiasPublicadas).toMatchObject([{ accountId: a.id, igMediaId: null }]);
  });

  describe('o servidor reinicia no meio', () => {
    const { GraphError } = require('../src/services/instagramAPI');
    let meta, dona, post;
    beforeEach(async () => {
      dona = { ...(await accounts.porIds([(await conta('loja', { igUserId: '1784' })).id]))[0], accessToken: 'IGTOKEN' };
      post = await banco.criarPost({ media: 'https://x/foto.jpg', postType: 'story', accountIds: [dona.id] });
      meta = { status: 'FINISHED', perfil: [], criados: 0, publicados: 0 };
      global.fetch = jest.fn(async (url, opcoes = {}) => {
        const u = String(url), ok = corpo => ({ ok: true, status: 200, text: async () => JSON.stringify(corpo) });
        if (u.includes('media_publish')) { meta.publicados++; return ok({ id: 'NOVA' }); }
        if (/\/1784\/media\?/.test(u)) return ok({ data: meta.perfil });
        if (u.includes('/1784/media')) { meta.criados++; return ok({ id: 'C2' }); }
        if (/\/C\d\?/.test(u)) return ok({ status_code: meta.status });
        if (u.includes('/me')) return ok({ user_id: '1784' });
        return ok({ permalink: 'https://instagram.com/p/x', opcoes: opcoes.method });
      });
    });
    const anotar = (campos = {}) => sql`insert into publicacoes_em_curso ${sql({
      postId: post.id, accountId: dona.id, containerId: 'C1', inicio: new Date(), criadoEm: new Date(), ...campos,
    })}`;

    test('container pronto: publica o que já estava lá, sem criar outro', async () => {
      await anotar();
      expect(await publicarDeVerdade(dona, post)).toMatchObject({ mediaId: 'NOVA' });
      expect(meta).toMatchObject({ criados: 0, publicados: 1 });
    });

    test('já tinha ido ao ar: acha a publicação em vez de repetir', async () => {
      await anotar({ publicandoEm: new Date() });
      Object.assign(meta, { status: 'PUBLISHED', perfil: [{ id: 'NO_AR', timestamp: new Date().toISOString() }] });
      expect(await publicarDeVerdade(dona, post)).toMatchObject({ mediaId: 'NO_AR' });
      expect(meta).toMatchObject({ criados: 0, publicados: 0 });
    });

    test('container vencido sem ter publicado: começa de novo, mesmo com outra mídia parecida no perfil', async () => {
      const ontem = Date.now() - 26 * 60 * MIN;
      Object.assign(meta, { status: 'EXPIRED', perfil: [{ id: 'OUTRA', timestamp: new Date().toISOString() }] });
      const salvo = { containerId: 'C1', inicio: ontem, criadoEm: ontem, publicandoEm: ontem };
      expect(await publicacao.retomar(dona, { tipo: 'STORY', midia: { kind: 'image' } }, salvo)).toBeNull();
      expect(meta.publicados).toBe(0);
    });

    test('recusa definitiva da Meta não deixa a mídia marcada como "talvez publicada"', async () => {
      await anotar();
      const original = global.fetch;
      global.fetch = jest.fn(async (url, o) => (String(url).includes('media_publish')
        ? { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'Limite', code: 9, error_subcode: 2207042 } }) } : original(url, o)));
      await expect(publicarDeVerdade(dona, post)).rejects.toThrow(GraphError);
      expect((await sql`select publicando_em from publicacoes_em_curso`)[0].publicandoEm).toBeNull();
    });
  });
});

test('vinte contas com o mesmo vídeo convertem uma vez só; marca diferente converte de novo', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-pronto-'));
  const original = path.join(pasta, 'v.mp4');
  fs.writeFileSync(original, 'video');
  let n = 0;
  convertToReelFormat.mockImplementation(async () => { const f = path.join(pasta, `p${n++}.mp4`); fs.writeFileSync(f, 'pronto'); return f; });

  const usos = await Promise.all(Array.from({ length: 20 }, () => reelPronto.pegar(original)));
  const comMarca = await reelPronto.pegar(original, 'drawtext=@loja');
  expect(convertToReelFormat).toHaveBeenCalledTimes(2);
  expect(new Set(usos.map(u => u.arquivo)).size).toBe(1);

  usos.slice(1).forEach(u => u.soltar());
  await reelPronto.esvaziar();
  expect(fs.existsSync(usos[0].arquivo)).toBe(true); // ainda há uma conta usando
  usos[0].soltar(); comMarca.soltar();
  await reelPronto.esvaziar();
  expect([fs.existsSync(usos[0].arquivo), fs.existsSync(comMarca.arquivo), fs.existsSync(original)]).toEqual([false, false, true]);
  fs.rmSync(pasta, { recursive: true });
});
