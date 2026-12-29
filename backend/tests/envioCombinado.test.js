'use strict';

/**
 * Investigação: "muitos posts configurados não saem" ao combinar intervalo
 * entre posts, intervalo entre contas e mídias embaralhadas, num envio de
 * várias rodadas. Roda o envio inteiro (como o worker faria, rodada após
 * rodada) e confere que TODA publicação prevista (mídia × conta) realmente
 * acontece — nenhuma fica pra trás silenciosamente.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async () => ({ mediaId: `ig-${Math.random().toString(36).slice(2)}` })),
}));

const banco = require('./helpers/banco');
const { sql } = banco;
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const worker = require('../src/worker');
const { ordenar } = require('../src/services/ordemDasMidias');
const { totalDeRodadas, totalDePublicacoes } = require('../src/services/distribuicao');

const relogioOriginal = { ...worker._relogio };
let agora = 0;
beforeEach(async () => {
  await banco.limpar();
  publicar.mockClear();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
  agora = 1_000_000;
  worker._relogio.agora = () => agora;
  worker._relogio.esperar = async ms => { agora += ms; };
});
afterAll(async () => { Object.assign(worker._relogio, relogioOriginal); await sql.end(); });

const conta = (username, extra = {}) => banco.criarConta({ username, accessToken: 'x', igUserId: username, ...extra });

/** Roda o envio até completar (ou um teto de rodadas, pra não travar o teste se algo ficar preso). */
async function rodarAteCompletar(jobId, tetoDeRodadas = 50) {
  for (let i = 0; i < tetoDeRodadas; i++) {
    const [job] = await sql`select status from jobs where id = ${jobId}`;
    if (!job || job.status === 'completed') return job;
    await worker.processarRodada({ jobId });
  }
  throw new Error(`Envio não completou em ${tetoDeRodadas} rodadas`);
}

test('intervalo entre posts + intervalo entre contas + mídias embaralhadas: toda publicação prevista acontece', async () => {
  const contas = [await conta('a'), await conta('b'), await conta('c')];
  const mediaFilesCrus = ['m1.mp4', 'm2.mp4', 'm3.mp4', 'm4.mp4', 'm5.mp4'];
  const mediaFiles = ordenar(mediaFilesCrus.map(filename => ({ filename })), { aleatoria: true, semente: 'teste-fixo' }).map(f => f.filename);

  const simultaneousLimit = 2; // posts por rodada, por conta
  const totalRounds = totalDeRodadas({ midias: mediaFiles, contasPorMidia: null, porRodada: simultaneousLimit });
  const postsTotal = totalDePublicacoes({ midias: mediaFiles, contas: contas.map(c => c.id), contasPorMidia: null });

  const [job] = await sql`insert into jobs ${sql({
    usuarioId: banco.DONO_ID, name: 'Envio combinado', type: 'post', status: 'queued',
    accountIds: contas.map(c => c.id), mediaFiles, midiasAleatorias: true,
    distribuicao: 'todas', contasPorMidia: null,
    simultaneousLimit, totalRounds, postsTotal,
    intervalMinutes: 15, intervaloEntreContas: 5,
  })} returning *`;

  await rodarAteCompletar(job.id);

  const [final] = await sql`select status, posts_published, posts_errors, current_round, rounds_completed from jobs where id = ${job.id}`;
  expect(final.status).toBe('completed');
  expect(final.postsErrors).toBe(0);
  expect(final.postsPublished).toBe(postsTotal);

  // Toda mídia deve ter uma linha em `posts`, concluída, com todas as contas esperadas.
  const linhas = await sql`select media, status, account_ids, midias_publicadas from posts where job_id = ${job.id} order by media`;
  expect(linhas).toHaveLength(mediaFiles.length);
  for (const l of linhas) {
    expect(l.status).toBe('concluido');
    const publicadasEm = new Set((l.midiasPublicadas || []).map(m => String(m.accountId)));
    const esperadas = (l.accountIds || []).map(String);
    expect([...publicadasEm].sort()).toEqual(esperadas.slice().sort());
  }

  // Nenhuma mídia ficou de fora do conjunto original.
  expect(linhas.map(l => l.media).sort()).toEqual([...mediaFiles].sort());
});
