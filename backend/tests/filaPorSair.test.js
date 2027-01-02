'use strict';

/**
 * O que ainda vai sair: as mídias dos envios em andamento que não viraram post.
 *
 * Antes, a Fila e os Logs liam só `posts`, e um envio com dezenas de Reels à
 * espera aparecia como "0 na fila".
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

const fs = require('fs');
const path = require('path');

jest.mock('../src/services/publicar', () => ({
  publicar: jest.fn(async () => ({ mediaId: `ig-${Math.random().toString(36).slice(2)}` })),
}));

const { sql, limpar, criarUsuario, criarConta, criarJob, criarPost, req, DONO_ID } = require('./helpers/banco');
const cotaDaApi = require('../src/services/cotaDaApi');
const { publicar } = require('../src/services/publicar');
const { projetar, contasDoEnvio } = require('../src/services/midiasPorSair');
const { enviosDaFila, filaDePostagens, logs, deletePost, retryPost } = require('../src/controllers/postController');
const jobController = require('../src/controllers/jobController');
const stories = require('../src/services/stories');
const worker = require('../src/worker');

const relogioOriginal = { ...worker._relogio };
beforeEach(async () => {
  await limpar();
  publicar.mockClear();
  jest.spyOn(cotaDaApi, 'consultar').mockResolvedValue(null);
});
afterEach(() => Object.assign(worker._relogio, relogioOriginal));
afterAll(() => sql.end());

const chamar = async (rota, extra = {}, usuario) => {
  const r = { codigo: 200, status: c => { r.codigo = c; return r; }, json: corpo => { r.corpo = corpo; return r; } };
  await rota(await req(extra, usuario), r);
  return r;
};
const conta = username => criarConta({ username, accessToken: 'x', igUserId: username });
const envio = (contas, campos = {}) => criarJob({
  name: 'Lançamento', type: 'post', status: 'queued', accountIds: contas.map(c => c.id), mediaFiles: ['a.mp4', 'b.mp4', 'c.mp4'],
  simultaneousLimit: 1, intervalMinutes: 60, postsTotal: 3 * contas.length, postType: 'reel', ...campos,
});
const daqui = minutos => new Date(Date.now() + minutos * 60_000);
const minutosAte = data => Math.round((new Date(data) - Date.now()) / 60_000);

describe('a projeção das rodadas que faltam', () => {
  const contas = ['a', 'b'].map(id => ({ id, username: id, usuarioId: 'u' }));
  const job = { mediaFiles: ['1.mp4', '2.jpg', '3.mp4'], simultaneousLimit: 1, intervalMinutes: 30, status: 'waiting_interval', postType: 'reel' };
  const agora = new Date('2030-01-01T10:00:00Z').getTime();
  const hora = d => d.toISOString().slice(11, 16);

  test('uma rodada depois da outra, a partir da hora marcada; imagem sai como post', () => {
    const itens = projetar({ ...job, currentRound: 1, proxima: '2030-01-01T10:20:00Z' }, contas, { agora });
    expect(itens.map(i => [i.media, i.formato, hora(i.quando), i.contas.length])).toEqual([['2.jpg', 'post', '10:20', 2], ['3.mp4', 'reel', '10:50', 2]]);
  });

  test('as rodadas contam de começo a começo; só a que passa do intervalo empurra a seguinte', () => {
    const horas = entre => projetar({ ...job, intervaloEntreContas: entre }, contas, { agora }).map(i => hora(i.quando));
    expect(horas(15)).toEqual(['10:00', '10:30', '11:00']);
    expect(horas(40)).toEqual(['10:00', '10:41', '11:22']);
  });

  test('com distribuição, cada mídia só tem as contas dela', () => {
    const itens = projetar({ ...job, contasPorMidia: [['a'], ['b'], ['a']] }, contas, { agora });
    expect(itens.map(i => [i.media, i.rodada, i.contas.map(c => c.id)])).toEqual([['1.mp4', 0, ['a']], ['2.jpg', 0, ['b']], ['3.mp4', 1, ['a']]]);
  });

  test('pausado não tem hora; sem conta não há o que sair; o loop dá a volta quando pedem mais rodadas', () => {
    expect(projetar({ ...job, status: 'paused' }, contas, { agora })[0].quando).toBeNull();
    expect(projetar(job, [], { agora })).toEqual([]);
    expect(projetar({ ...job, type: 'loop', currentRound: 2 }, contas, { agora, maisRodadas: 2 }).map(i => i.media)).toEqual(['3.mp4', '1.mp4']);
  });

  test('as contas seguem a ordem do envio, sem banidas nem de outro usuário', () => {
    const lista = [...contas, { id: 'x', usuarioId: 'u', status: 'banida' }, { id: 'y', usuarioId: 'outro' }];
    expect(contasDoEnvio({ usuarioId: 'u', accountIds: ['y', 'b', 'x', 'a', 'sumiu'] }, lista).map(c => c.id)).toEqual(['b', 'a']);
  });
});

describe('a Fila mostra o que ainda não virou post', () => {
  test('envio que nem começou aparece, com as contas, a hora marcada e as mídias', async () => {
    const contas = [await conta('ana'), await conta('bia')];
    const job = await envio(contas);
    await worker.agendarRodada(job.id, 90 * 60_000);

    const { corpo } = await chamar(enviosDaFila, { query: { status: 'pendente' } });
    expect(corpo.contagens.pendente).toBe(3);
    expect(corpo.paginacao.total).toBe(1);
    expect(corpo.envios[0]).toMatchObject({
      id: job.id, jobId: job.id, nome: 'Lançamento', situacao: 'pendente', formatos: ['reel'], midias: 3, comecou: false,
      total: 6, publicadas: 0, restantes: 6, totalDeContas: 2, controle: 'ativo', emAndamento: true,
    });
    expect(minutosAte(corpo.envios[0].proxima)).toBe(90);

    const { corpo: midias } = await chamar(filaDePostagens, { query: { job: job.id, status: 'andamento', limit: 2 } });
    expect(midias.paginacao.total).toBe(3);
    expect(midias.itens.map(i => [i.status, i.porSair, minutosAte(i.quando)])).toEqual([['pendente', true, 90], ['pendente', true, 150]]);
    expect(midias.itens[0].resultados.map(r => [r.username, r.situacao])).toEqual([['ana', 'aguardando'], ['bia', 'aguardando']]);
    const { corpo: segunda } = await chamar(filaDePostagens, { query: { job: job.id, status: 'andamento', limit: 2, page: 2 } });
    expect(segunda.itens).toHaveLength(1);
  });

  test('a mídia que já virou post não é contada duas vezes', async () => {
    const ana = await conta('ana');
    const job = await envio([ana], { status: 'running' });
    await criarPost({ media: 'a.mp4', jobId: job.id, jobRound: 0, accountIds: [ana.id], status: 'processando', scheduledAt: new Date() });
    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.contagens).toMatchObject({ processando: 1, pendente: 2 });
    expect(corpo.envios[0]).toMatchObject({ situacao: 'processando', midias: 3, total: 3, restantes: 3 });
    const { corpo: midias } = await chamar(filaDePostagens, { query: { job: job.id, status: 'andamento' } });
    expect(midias.itens.map(i => i.status)).toEqual(['processando', 'pendente', 'pendente']);
  });

  test('o que está em andamento vem primeiro, o próximo a sair na frente', async () => {
    const ana = await conta('ana');
    await criarPost({ status: 'concluido', jobName: 'antigo', accountIds: [ana.id], scheduledAt: new Date() });
    const depois = await envio([ana], { name: 'depois' }), antes = await envio([ana], { name: 'antes' });
    await worker.agendarRodada(depois.id, 5 * 3_600_000);
    await worker.agendarRodada(antes.id, 60_000);
    const nomes = async query => (await chamar(enviosDaFila, { query })).corpo.envios.map(e => e.nome);
    expect(await nomes({})).toEqual(['antes', 'depois', 'antigo']);
    expect(await nomes({ limit: 1, page: 2 })).toEqual(['depois']);
    expect(await nomes({ status: 'concluido' })).toEqual(['antigo']);
  });

  test('formato e busca valem para o que está à espera, inclusive nas contagens', async () => {
    const [ana, bia] = [await conta('ana'), await conta('bia')];
    await envio([ana], { name: 'Verão' });
    await envio([bia], { name: 'Inverno', postType: 'story', mediaFiles: ['z.jpg'] });
    const buscar = async query => {
      const { corpo } = await chamar(enviosDaFila, { query });
      return [corpo.envios.map(e => e.nome), corpo.contagens.pendente];
    };
    expect(await buscar({ busca: '@ANA' })).toEqual([['Verão'], 3]);
    expect(await buscar({ busca: 'inver' })).toEqual([['Inverno'], 1]);
    expect(await buscar({ formato: 'story' })).toEqual([['Inverno'], 1]);
    expect(await buscar({ busca: 'nada' })).toEqual([[], 0]);
  });

  test('repostagem agendada conta como na fila, e a fila de outro usuário não vaza', async () => {
    const ana = await conta('ana');
    await criarPost({ status: 'agendado', accountIds: [ana.id], scheduledAt: daqui(30) });
    await envio([ana]);
    const { corpo } = await chamar(enviosDaFila, { query: { status: 'pendente' } });
    expect(corpo.contagens.pendente).toBe(4);
    expect(corpo.envios.find(e => !e.jobId)).toMatchObject({ situacao: 'pendente', restantes: 1, controle: null });
    const { corpo: dele } = await chamar(enviosDaFila, {}, await criarUsuario());
    expect(dele).toMatchObject({ envios: [], contagens: { pendente: 0 } });
  });
});

describe('pausar, retomar e cancelar', () => {
  /** Pausa (ou cancela) na primeira espera entre contas. */
  const pararNoMeio = (job, status) => {
    let agora = 1_000_000, parou = false;
    worker._relogio.agora = () => agora;
    worker._relogio.esperar = async ms => {
      agora += ms;
      if (!parou) { parou = true; await sql`update jobs set status = ${status} where id = ${job.id}`; }
    };
  };
  const saiuEm = () => publicar.mock.calls.map(([c, p]) => `${c.username}:${p.media}`);

  test('pausado no meio da rodada, retoma nas contas que faltaram', async () => {
    const contas = [await conta('ana'), await conta('bia')];
    const job = await envio(contas, { mediaFiles: ['a.mp4'], intervaloEntreContas: 5, postsTotal: 2 });
    pararNoMeio(job, 'paused');
    await worker.processarRodada({ jobId: job.id });

    const [post] = await sql`select status, error from posts where job_id = ${job.id}`;
    expect(post).toEqual({ status: 'pendente', error: '' });
    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.envios[0]).toMatchObject({ situacao: 'pausado', controle: 'pausado', proxima: null, publicadas: 1, restantes: 1, falhas: 0 });

    await chamar(jobController.resume, { params: { id: job.id } });
    await worker.processarRodada({ jobId: job.id });
    expect(saiuEm()).toEqual(['ana:a.mp4', 'bia:a.mp4']);
    const [[depois], [feito]] = await Promise.all([sql`select status from posts where job_id = ${job.id}`, sql`select status from jobs where id = ${job.id}`]);
    expect([depois.status, feito.status]).toEqual(['concluido', 'completed']);
  });

  test('pausar e retomar um envio agendado não adianta a hora dele', async () => {
    const job = await envio([await conta('ana')]);
    const horaNaFila = async () => (await sql`select data->>'hora' as hora from queue_jobs where data->>'jobId' = ${job.id}`).map(q => minutosAte(q.hora));
    await worker.agendarRodada(job.id, 24 * 60 * 60_000);
    await chamar(jobController.pause, { params: { id: job.id } });
    expect(await horaNaFila()).toEqual([]);
    await chamar(jobController.resume, { params: { id: job.id } });
    expect(await horaNaFila()).toEqual([24 * 60]);
  });

  test('retomado depois da hora, sai logo', async () => {
    const job = await envio([await conta('ana')], { status: 'paused', nextRoundAt: daqui(-30) });
    await chamar(jobController.resume, { params: { id: job.id } });
    const [{ runAt }] = await sql`select run_at from queue_jobs where data->>'jobId' = ${job.id}`;
    expect(Math.abs(minutosAte(runAt))).toBe(0);
  });

  test('cancelado no meio da rodada não deixa nada "na fila" para sempre', async () => {
    const contas = [await conta('ana'), await conta('bia')];
    const job = await envio(contas, { intervaloEntreContas: 5, postsTotal: 6 });
    pararNoMeio(job, 'cancelled');
    await worker.processarRodada({ jobId: job.id });

    const [post] = await sql`select status, error from posts where job_id = ${job.id}`;
    expect(post).toEqual({ status: 'parcial', error: '@bia: envio cancelado antes de publicar nesta conta' });
    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.contagens.pendente).toBe(0);
    expect(corpo.envios[0]).toMatchObject({ controle: null, emAndamento: false, publicadas: 1, restantes: 0 });
  });

  test('cancelar encerra as mídias que esperavam a liberação da conta', async () => {
    const ana = await conta('ana');
    const job = await envio([ana], { status: 'waiting_interval' });
    const post = await criarPost({ media: 'a.mp4', jobId: job.id, jobRound: 0, accountIds: [ana.id], status: 'pendente' });
    await chamar(jobController.cancel, { params: { id: job.id } });
    const [{ status }] = await sql`select status from posts where id = ${post.id}`;
    expect(status).toBe('cancelado');
  });

  test('falha reenviada de um envio que já terminou também sai da fila; sem nada à espera, avisa', async () => {
    const ana = await conta('ana');
    const job = await envio([ana], { status: 'completed' });
    const post = await criarPost({ media: 'a.mp4', jobId: job.id, jobRound: 0, accountIds: [ana.id], status: 'erro', error: '@ana: caiu' });
    await chamar(retryPost, { params: { id: post.id } });
    expect((await chamar(jobController.cancel, { params: { id: job.id } })).codigo).toBe(200);
    expect((await sql`select status from posts`)[0].status).toBe('cancelado');
    expect(await sql`select 1 from queue_jobs where name = 'post'`).toHaveLength(0);
    expect((await sql`select status from jobs`)[0].status).toBe('completed');
    expect((await chamar(jobController.cancel, { params: { id: job.id } })).codigo).toBe(400);
  });

  test('retomar com a rodada anterior ainda terminando espera por ela', async () => {
    const job = await envio([await conta('ana')]);
    const rodando = { name: 'job_round', data: sql.json({ jobId: job.id }), status: 'running' };
    await sql`insert into queue_jobs ${sql([rodando, rodando], 'name', 'data', 'status')}`;
    await worker.processarRodada({ jobId: job.id });
    expect(publicar).not.toHaveBeenCalled();
    const [naFila] = await sql`select count(*) as n from queue_jobs where status = 'queued' and data->>'jobId' = ${job.id} and run_at > now()`;
    expect(naFila.n).toBe(1);
  });
});

describe('apagar um registro com o envio ainda em andamento', () => {
  const capa = path.resolve(__dirname, '../uploads/teste-capa-da-fila.jpg');
  afterEach(() => fs.rmSync(capa, { force: true }));

  test('o de uma rodada que já passou sai, sem levar a capa que o envio ainda usa', async () => {
    const ana = await conta('ana');
    fs.mkdirSync(path.dirname(capa), { recursive: true });
    fs.writeFileSync(capa, 'x');
    const job = await envio([ana], { status: 'waiting_interval', currentRound: 1, cover: path.basename(capa) });
    const campos = { jobId: job.id, status: 'concluido', accountIds: [ana.id], cover: path.basename(capa) };
    const passada = await criarPost({ ...campos, media: 'a.mp4', jobRound: 0 });
    expect((await chamar(deletePost, { params: { id: passada.id } })).codigo).toBe(200);
    expect(fs.existsSync(capa)).toBe(true);
  });

  test('o da rodada atual não, porque a mídia sairia de novo', async () => {
    const ana = await conta('ana');
    const job = await envio([ana], { status: 'running' });
    const atual = await criarPost({ media: 'a.mp4', jobId: job.id, jobRound: 0, status: 'processando', accountIds: [ana.id] });
    const { codigo, corpo } = await chamar(deletePost, { params: { id: atual.id } });
    expect([codigo, corpo.error]).toEqual([400, expect.stringContaining('rodada atual')]);
    expect(await sql`select 1 from posts`).toHaveLength(1);
  });

  test('uma publicação avulsa sai mesmo com o arquivo dela em outro envio', async () => {
    const ana = await conta('ana');
    await envio([ana]);
    const avulsa = await criarPost({ media: 'a.mp4', status: 'agendado', accountIds: [ana.id], scheduledAt: daqui(30) });
    expect((await chamar(deletePost, { params: { id: avulsa.id } })).codigo).toBe(200);
  });
});

describe('GET /posts/logs', () => {
  test('cada aba traz o que diz, e as contagens batem com as listas', async () => {
    const ana = await conta('ana');
    for (const status of ['concluido', 'erro', 'parcial', 'processando', 'cancelado', 'pendente']) {
      await criarPost({ media: `${status}.mp4`, status, accountIds: [ana.id], scheduledAt: daqui(-5) });
    }
    await criarPost({ media: 'agendado.mp4', status: 'agendado', accountIds: [ana.id], scheduledAt: daqui(30) });
    const marcado = await envio([ana]);
    await worker.agendarRodada(marcado.id, 3_600_000);
    await envio([ana], { name: 'Parado', status: 'paused', mediaFiles: ['p.mp4'] });

    const esperado = { atividade: 5, todos: 11, concluido: 1, erro: 2, processando: 1, agendado: 4, pendente: 2 };
    for (const [filtro, n] of Object.entries(esperado)) {
      const { corpo } = await chamar(logs, { query: { filtro, limit: 50 } });
      expect([filtro, corpo.itens.length, corpo.paginacao.total]).toEqual([filtro, n, n]);
      expect(corpo.contagens).toEqual(esperado);
    }
    const { corpo } = await chamar(logs, { query: { filtro: 'agendado', limit: 50 } });
    expect(corpo.itens.map(i => minutosAte(i.quando))).toEqual([30, 60, 120, 180]);
    const { corpo: pendentes } = await chamar(logs, { query: { filtro: 'pendente' } });
    expect(pendentes.itens.find(i => i.porSair)).toMatchObject({ envio: 'Parado', pausado: true, quando: null });
  });

  test('o que espera sai em ordem de hora, venha de post ou de envio, também de página em página', async () => {
    const ana = await conta('ana');
    await criarPost({ media: 'feito.mp4', status: 'concluido', accountIds: [ana.id] });
    await criarPost({ media: 'story.mp4', status: 'agendado', accountIds: [ana.id], scheduledAt: daqui(90) });
    const marcado = await envio([ana]);
    await worker.agendarRodada(marcado.id, 3_600_000);
    const pagina = async (filtro, page) => (await chamar(logs, { query: { filtro, limit: 2, page } })).corpo.itens.map(i => i.quando && minutosAte(i.quando));
    expect([await pagina('agendado', 1), await pagina('agendado', 2)]).toEqual([[60, 90], [120, 180]]);
    expect([(await pagina('todos', 1))[1], await pagina('todos', 2), await pagina('todos', 3)]).toEqual([60, [90, 120], [180]]);
  });

  test('a busca acha conta, envio e texto do erro; aba inventada cai em Atividade; páginas seguem', async () => {
    const [ana, bia] = [await conta('ana'), await conta('bia')];
    await criarPost({ status: 'erro', accountIds: [ana.id], error: '@ana: Token inválido' });
    await criarPost({ media: 'b.mp4', status: 'concluido', accountIds: [bia.id], jobName: 'Verão' });
    const total = async query => (await chamar(logs, { query })).corpo.paginacao.total;
    expect(await total({ busca: 'token inv' })).toBe(1);
    expect(await total({ busca: '@bia' })).toBe(1);
    expect(await total({ busca: 'verão' })).toBe(1);
    expect((await chamar(logs, { query: { filtro: 'constructor' } })).corpo.filtro).toBe('atividade');
    const { corpo } = await chamar(logs, { query: { limit: 1, page: 2 } });
    expect([corpo.itens.length, corpo.paginacao.paginas]).toEqual([1, 2]);
  });

  test('só os do usuário', async () => {
    await criarPost({ status: 'erro' });
    const { corpo } = await chamar(logs, { query: { filtro: 'todos' } }, await criarUsuario());
    expect(corpo).toMatchObject({ itens: [], contagens: { todos: 0, erro: 0 } });
  });
});

describe('os stories da tela Stories têm registro', () => {
  const url = nome => `https://x.com/uploads/stories/${nome}`;
  const trabalhos = () => sql`select data, run_at from queue_jobs where name = 'story' order by run_at`;

  test('esperam na Fila com a hora de cada um, e publicados viram log', async () => {
    const [ana, bia] = [await conta('ana'), await conta('bia')];
    publicar.mockImplementation(async c => { if (c.username === 'bia') throw new Error('falhou'); return { mediaId: 'ig-1' }; });
    await stories.iniciarLote(DONO_ID, [ana.id, bia.id], [url('um.jpg'), url('dois.mp4')], { texto: 'oi' }, 20);

    const { corpo } = await chamar(logs, { query: { filtro: 'agendado' } });
    expect(corpo.itens.map(i => [i.formato, i.envio, minutosAte(i.quando)])).toEqual([['story', 'Stories', 20]]);
    const [primeiro] = await trabalhos();
    await stories.processar(primeiro.data);
    const [post] = await sql`select media, media_type, status, error, texto_livre, midias_publicadas from posts where id = ${primeiro.data.postId}`;
    expect(post).toMatchObject({ media: 'stories/um.jpg', mediaType: 'image', status: 'parcial', error: '@bia: falhou', textoLivre: { texto: 'oi' } });
    expect(post.midiasPublicadas.map(m => m.igMediaId)).toEqual(['ig-1']);

    // Repetido (servidor reiniciado no meio): só a conta que faltou.
    publicar.mockReset().mockResolvedValue({ mediaId: 'ig-2' });
    await stories.processar(primeiro.data);
    expect(publicar.mock.calls.map(([c]) => c.username)).toEqual(['bia']);
  });

  test('apagado na Fila antes da hora não sai', async () => {
    const ana = await conta('ana');
    await stories.iniciarLote(DONO_ID, [ana.id], [url('um.jpg'), url('dois.jpg')], null, 20);
    const [, segundo] = await trabalhos();
    await chamar(deletePost, { params: { id: segundo.data.postId } });
    expect(await trabalhos()).toHaveLength(1);
    await stories.processar(segundo.data);
    expect(publicar).not.toHaveBeenCalled();
  });
});
