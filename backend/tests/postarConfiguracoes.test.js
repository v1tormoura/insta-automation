'use strict';

/**
 * O que a pessoa configura no Postar chega na publicação: logo no vídeo e na
 * foto, variáveis na legenda, o intervalo pedido e o aviso de post sem legenda.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

jest.mock('../src/services/publicacao', () => ({ publicarNoInstagram: jest.fn() }));

const banco = require('./helpers/banco');
const { sql } = banco;
const { FFMPEG_BIN } = require('../src/services/ffmpegBin');
const { publicarNoInstagram } = require('../src/services/publicacao');
const { publicar } = require('../src/services/publicar');
const cotaDaApi = require('../src/services/cotaDaApi');
const { lerMotivos } = require('../src/services/filaDePostagens');
const reelPronto = require('../src/services/reelPronto');
const worker = require('../src/worker');

const uploads = path.resolve(__dirname, '../uploads');
const relogioOriginal = { ...worker._relogio };
const logoDe = codigo => `logos/${banco.DONO_ID}-${codigo}.png`;
const LOGO = logoDe('0a0a0a0a'), LOGO_NOVO = logoDe('0b0b0b0b');
const ffmpeg = (...args) => execFileSync(FFMPEG_BIN, ['-hide_banner', '-v', 'error', '-y', ...args]);
let pasta, rel;

beforeAll(() => {
  fs.mkdirSync(path.join(uploads, 'logos'), { recursive: true });
  pasta = fs.mkdtempSync(path.join(uploads, 'teste-postar-'));
  rel = n => path.relative(uploads, path.join(pasta, n));
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=270x480:r=10:d=0.4', '-pix_fmt', 'yuv420p', path.join(pasta, 'v.mp4'));
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=400x500', '-frames:v', '1', path.join(pasta, 'f.jpg'));
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=540x960', '-frames:v', '1', path.join(pasta, 'alta.jpg'));
  ffmpeg('-f', 'lavfi', '-i', 'color=c=red:s=200x200', '-frames:v', '1', path.join(uploads, LOGO_NOVO));
});
beforeEach(async () => {
  await banco.limpar();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
  publicarNoInstagram.mockReset().mockResolvedValue({ mediaId: 'ig-1' });
  fs.copyFileSync(path.join(uploads, LOGO_NOVO), path.join(uploads, LOGO));
});
afterEach(() => Object.assign(worker._relogio, relogioOriginal));
afterAll(async () => {
  fs.rmSync(pasta, { recursive: true, force: true });
  for (const l of [LOGO, LOGO_NOVO]) fs.rmSync(path.join(uploads, l), { force: true });
  await sql.end();
});

const conta = (username, extra = {}) => banco.criarConta({ username, igUserId: username, ...extra });
const marca = (logoArquivo = LOGO) => ({ ativa: true, arroba: false, logo: true, logoCanto: 'sup-dir', logoTamanho: 'grande', opacidade: 100, logoArquivo });

describe('o logo do envio', () => {
  /** A cor no meio do logo (canto superior direito) do arquivo que foi para a Meta. */
  function corNoCanto() {
    publicarNoInstagram.mockImplementation(async (_c, { midia }) => {
      const arquivo = midia.arquivo || path.join(uploads, decodeURIComponent(midia.url.split('/uploads/')[1]));
      const [r, g, b] = ffmpeg('-i', arquivo, '-vf', 'crop=iw*0.05:ih*0.03:iw*0.8:ih*0.12,scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
      publicarNoInstagram.cor = r > 150 && b < 100 ? 'logo' : b > 150 && r < 100 && g < 100 ? 'video' : `${r},${g},${b}`;
      return { mediaId: 'ig-1' };
    });
    return () => publicarNoInstagram.cor;
  }

  test.each([['reel', 'v.mp4'], ['story', 'v.mp4'], ['post', 'f.jpg'], ['story', 'alta.jpg']])('aparece no %s de %s', async (postType, arquivo) => {
    const cor = corNoCanto();
    const c = await conta('loja');
    const post = { id: 'p1', media: rel(arquivo), postType };
    await publicar(c, { ...post, marcaDagua: marca() });
    expect(cor()).toBe('logo');
    await publicar(c, post);
    expect(cor()).toBe('video');
  }, 60_000);

  test('logo trocado depois de agendar: o envio usa o atual, não fica sem', async () => {
    const cor = corNoCanto();
    fs.rmSync(path.join(uploads, LOGO));
    await sql`update usuarios set preferencias = ${sql.json({ logo: LOGO_NOVO })} where id = ${banco.DONO_ID}`;
    require('../src/repos/usuario').esquecer();
    await publicar(await conta('loja'), { id: 'p1', media: rel('v.mp4'), postType: 'reel', marcaDagua: marca() });
    expect(cor()).toBe('logo');
  }, 60_000);
});

test('o arquivo gerado existe enquanto a Meta lê e some depois, mesmo se ela recusar', async () => {
  const vistos = [];
  publicarNoInstagram.mockImplementation(async (_c, { midia }) => {
    vistos.push(midia.arquivo, fs.existsSync(midia.arquivo));
    throw new Error('recusou');
  });
  const post = { id: 'p1', media: rel('v.mp4'), postType: 'reel' };
  await expect(publicar(await conta('loja'), post)).rejects.toThrow('recusou');
  expect(vistos).toEqual([expect.any(String), true]);
  expect(vistos[0]).not.toBe(path.join(pasta, 'v.mp4'));
  await reelPronto.esvaziar();
  expect([fs.existsSync(vistos[0]), fs.existsSync(path.join(pasta, 'v.mp4'))]).toEqual([false, true]);
}, 60_000);

test('as variáveis da legenda são trocadas para cada conta', async () => {
  const post = { id: 'p1', media: rel('f.jpg'), postType: 'post', caption: 'Segue @{username} ({nome}) em {data} {Oi|Oi} #a' };
  await publicar(await conta('loja', { name: 'Loja da Ana' }), post);
  await publicar(await conta('outra'), post);
  const legendas = publicarNoInstagram.mock.calls.map(([, e]) => e.legenda);
  const hoje = new Date().toLocaleDateString('pt-BR');
  expect(legendas).toEqual([`Segue @loja (Loja da Ana) em ${hoje} Oi #a`, `Segue @outra (@outra) em ${hoje} Oi #a`]);
});

describe('no envio', () => {
  const envio = (contas, campos = {}) => banco.criarJob({
    name: 'Envio', type: 'post', status: 'queued', accountIds: contas.map(c => c.id), mediaFiles: [rel('f.jpg'), `${rel('f.jpg')}x`],
    simultaneousLimit: 1, intervalMinutes: 30, totalRounds: 2, postType: 'post', caption: 'oi', ...campos,
  });
  const proxima = async job => {
    const [q] = await sql`select data->>'hora' as hora from queue_jobs where name = 'job_round' and data->>'jobId' = ${job.id}`;
    return Math.round((new Date(q.hora) - Date.now()) / 60_000);
  };

  test('o intervalo conta do começo da rodada, e não depois que a última conta termina', async () => {
    let passou = 0;
    worker._relogio.agora = () => Date.now() + passou;
    publicarNoInstagram.mockImplementation(async () => { passou += 4 * 60_000; return { mediaId: 'ig' }; });
    const contas = [await conta('a'), await conta('b')];
    const curto = await envio(contas);
    await worker.processarRodada({ jobId: curto.id });
    expect(await proxima(curto)).toBe(22);

    const estourou = await envio(contas, { intervalMinutes: 5 });
    await worker.processarRodada({ jobId: estourou.id });
    expect(await proxima(estourou)).toBe(1);
  });

  const avisosDo = async job => lerMotivos((await sql`select error from posts where job_id = ${job.id}`)[0].error);

  test('legenda recusada pelo Instagram vira aviso da conta, com o que fazer', async () => {
    publicarNoInstagram.mockResolvedValue({ mediaId: 'ig', semLegenda: true, legendaRecusada: true });
    const job = await envio([await conta('a')]);
    await worker.processarRodada({ jobId: job.id });
    expect(await avisosDo(job)).toEqual([{ username: 'a', tipo: 'aviso', mensagem: expect.stringMatching(/^publicado sem a legenda: o Instagram recusou/) }]);
  });

  test('sorteio sem legenda para sortear: usa a da caixa; sem ela, o post avisa', async () => {
    const legendaAleatoria = { ativa: true, categoria: 'Promo' };
    const comCaixa = await envio([await conta('a')], { legendaAleatoria });
    await worker.processarRodada({ jobId: comCaixa.id });
    expect(publicarNoInstagram.mock.calls[0][1].legenda).toBe('oi');
    expect(await avisosDo(comCaixa)).toEqual([]);

    const vazio = await envio([await conta('b')], { legendaAleatoria, caption: '' });
    await worker.processarRodada({ jobId: vazio.id });
    expect(await avisosDo(vazio)).toEqual([{ username: null, tipo: 'aviso', mensagem: expect.stringContaining('nenhuma legenda ativa em "Promo"') }]);
  });
});
