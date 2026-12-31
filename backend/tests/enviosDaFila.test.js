'use strict';

/** A fila agrupada por envio: progresso, views somadas, motivos e filtros. */

const { sql, limpar, dono, criarUsuario, criarConta, criarJob, criarPost, req } = require('./helpers/banco');
const { lerMotivos, montarLinha, montarEnvio, semPosts, imagemDaMidia } = require('../src/services/filaDePostagens');
const { enviosDaFila, filaDePostagens, retryAllErrors } = require('../src/controllers/postController');

beforeEach(limpar);
afterAll(() => sql.end());

const res = () => {
  const r = { codigo: 200, status: c => { r.codigo = c; return r; }, json: corpo => { r.corpo = corpo; return r; } };
  return r;
};
const chamar = async (rota, extra = {}, usuario) => {
  const r = res();
  await rota(await req(extra, usuario), r);
  return r;
};
const saiuEm = (conta, igMediaId) => ({ accountId: conta.id, igMediaId, permalink: `https://instagram.com/p/${igMediaId}`, em: new Date().toISOString() });
const insight = (conta, igMediaId, campos) => sql`insert into insights ${sql({ accountId: conta.id, igMediaId, ...campos })}`;

describe('o texto do erro volta a ser um motivo por conta', () => {
  test('separa por conta e reconhece o aviso', () => {
    expect(lerMotivos('@ana: Token inválido | @bia: publicado, mas o comentário falhou | hashtags: limite')).toEqual([
      { username: 'ana', mensagem: 'Token inválido', tipo: 'erro' },
      { username: 'bia', mensagem: 'publicado, mas o comentário falhou', tipo: 'aviso' },
      { username: null, mensagem: 'hashtags: limite', tipo: 'aviso' },
    ]);
  });

  test('barra dentro da própria frase não vira outra conta', () => {
    expect(lerMotivos('@ana: use jpg | png')).toEqual([{ username: 'ana', mensagem: 'use jpg | png', tipo: 'erro' }]);
    expect(lerMotivos('')).toEqual([]);
  });
});

describe('a linha mostra o que aconteceu em cada conta', () => {
  const contas = [{ id: 'a', username: 'ana' }, { id: 'b', username: 'bia' }, { id: 'c', username: 'caio' }];
  const post = campos => ({ id: 'p', accounts: contas, accountIds: ['a', 'b', 'c'], midiasPublicadas: [], error: '', ...campos });
  const situacoes = linha => Object.fromEntries(linha.resultados.map(r => [r.username, r.situacao]));

  test('publicado, com aviso e com erro ficam separados', () => {
    const linha = montarLinha(post({
      status: 'parcial', error: '@bia: publicado, mas sem capa | @caio: Token inválido',
      midiasPublicadas: [{ accountId: 'a', igMediaId: '1', permalink: 'x' }, { accountId: 'b', igMediaId: '2' }],
    }), new Map([['1', 10], ['2', 5]]));
    expect(situacoes(linha)).toEqual({ ana: 'publicado', bia: 'aviso', caio: 'erro' });
    expect(linha.views).toBe(15);
    expect(linha.resultados[0]).toMatchObject({ views: 10, permalink: 'x', motivo: '' });
    expect(linha.resultados[2]).toMatchObject({ views: null, motivo: 'Token inválido' });
  });

  test('antes de publicar, todas aguardam', () => {
    expect(situacoes(montarLinha(post({ status: 'pendente' }), new Map()))).toEqual({ ana: 'aguardando', bia: 'aguardando', caio: 'aguardando' });
  });

  test('conta removida: aparece pelo @ do motivo, e o resto é contado', () => {
    const linha = montarLinha(post({ status: 'erro', accountIds: ['a', 'b', 'c', 'x', 'y'], error: '@sumiu: Token inválido' }), new Map());
    expect(linha.resultados.find(r => r.username === 'sumiu')).toMatchObject({ removida: true, situacao: 'erro' });
    expect(linha.removidas).toBe(1);
    expect(linha.resultados.length + linha.removidas).toBe(5);
  });
});

describe('a imagem da mídia', () => {
  test('miniatura do vídeo, a própria foto, e a capa da Meta quando o arquivo já foi apagado', () => {
    expect(imagemDaMidia({ media: 'a.mp4', mediaType: 'video' }, () => true)).toBe('/uploads/a.thumb.jpg');
    expect(imagemDaMidia({ media: 'a.jpg', mediaType: 'image' }, () => true)).toBe('/uploads/a.jpg');
    expect(imagemDaMidia({ media: 'a.mp4', mediaType: 'video', capaDaMeta: 'https://cdn/x.jpg' }, () => false)).toBe('https://cdn/x.jpg');
    expect(imagemDaMidia({ media: 'a.mp4', mediaType: 'video' }, () => false)).toBeNull();
  });

  test('nunca aponta para fora de uploads', () => {
    expect(imagemDaMidia({ media: '../.env', mediaType: 'image' }, () => true)).toBeNull();
  });
});

describe('a situação do envio', () => {
  const g = campos => ({ ...semPosts({ id: 'k', name: 'k' }), midias: 1, formatos: ['reel'], arquivos: ['a.mp4'], esperadas: 4, ...campos });
  const porSair = (media, contas) => ({ media, formato: 'reel', quando: new Date('2030-01-01T10:00:00Z'), contas: Array(contas).fill({}) });

  test.each([
    ['concluido', { publicadas: 4 }, null],
    ['parcial', { publicadas: 3, falhas: 1 }, { status: 'completed' }],
    ['erro', { falhas: 4 }, { status: 'failed' }],
    ['cancelado', { canceladas: 4 }, { status: 'cancelled' }],
    ['processando', { processando: 1 }, { status: 'running' }],
    ['pausado', { publicadas: 1 }, { status: 'paused' }],
    ['pendente', { publicadas: 4 }, { status: 'waiting_interval', porSair: [] }],
  ])('%s', (situacao, campos, job) => {
    expect(montarEnvio(g(campos), job).situacao).toBe(situacao);
  });

  test('o que ainda não virou post entra no total, na contagem de mídias e no horário', () => {
    const envio = montarEnvio(g({ publicadas: 4 }), { status: 'waiting_interval', porSair: [porSair('b.mp4', 4), porSair('c.mp4', 2)] });
    expect(envio).toMatchObject({ total: 10, restantes: 6, midias: 3, linhas: 3, controle: 'ativo', emAndamento: true });
    expect(envio.proxima.toISOString()).toBe('2030-01-01T10:00:00.000Z');
  });

  test('no loop a mídia que volta a sair é a mesma mídia', () => {
    const envio = montarEnvio(g({ midias: 5, publicadas: 4 }), { type: 'loop', status: 'waiting_interval', porSair: [porSair('a.mp4', 4)] });
    expect(envio).toMatchObject({ midias: 1, linhas: 6, restantes: 4, loop: true });
  });

  test('cancelado antes do fim: o que não chegou a sair conta como cancelado', () => {
    expect(montarEnvio(g({ publicadas: 4 }), { status: 'cancelled', postsTotal: 10 }))
      .toMatchObject({ situacao: 'parcial', total: 10, publicadas: 4, canceladas: 6, restantes: 0, controle: null });
  });
});

describe('GET /posts/fila/envios', () => {
  test('as mídias do mesmo envio viram um cartão, com views de todas as contas', async () => {
    const [ana, bia] = [await criarConta({ username: 'ana' }), await criarConta({ username: 'bia' })];
    const job = await criarJob({ name: 'Lançamento', status: 'completed' });
    const base = { jobId: job.id, jobName: 'Lançamento', accountIds: [ana.id, bia.id] };
    await criarPost({ ...base, status: 'concluido', igMediaId: '2', midiasPublicadas: sql.json([saiuEm(ana, '1'), saiuEm(bia, '2')]) });
    await criarPost({ ...base, media: 'b.mp4', status: 'parcial', igMediaId: '3', midiasPublicadas: sql.json([saiuEm(ana, '3')]), error: '@bia: Token inválido' });
    await criarPost({ status: 'erro', accountIds: [bia.id], error: '@bia: Token inválido' });
    await insight(ana, '1', { videoViews: 100 });
    await insight(bia, '2', { videoViews: 50 });
    await insight(ana, '3', { reach: 7 });

    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.paginacao.total).toBe(2);
    expect(corpo.contagens).toMatchObject({ concluido: 1, parcial: 1, erro: 1, pendente: 0 });
    const envio = corpo.envios.find(e => e.jobId === job.id);
    expect(envio).toMatchObject({
      nome: 'Lançamento', midias: 2, situacao: 'parcial', total: 4, publicadas: 3, falhas: 1, restantes: 0,
      views: 157, totalDeContas: 2, contasRemovidas: 0, podeRepetir: true,
      motivos: [{ mensagem: 'Token inválido', vezes: 1, contas: ['bia'], tipo: 'erro' }],
    });
    expect(corpo.envios.find(e => !e.jobId)).toMatchObject({ situacao: 'erro', views: null, midias: 1 });
  });

  test('o mesmo motivo em várias contas é um só, com a lista de contas', async () => {
    const contas = await Promise.all(['ana', 'bia', 'caio'].map(username => criarConta({ username })));
    const post = await criarPost({ status: 'erro', accountIds: contas.map(c => c.id), error: contas.map(c => `@${c.username}: Token inválido`).join(' | ') });
    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.envios[0].id).toBe(post.id);
    expect(corpo.envios[0].motivos).toHaveLength(1);
    expect(corpo.envios[0].motivos[0]).toMatchObject({ vezes: 3, contas: ['ana', 'bia', 'caio'] });
  });

  test('conta removida depois do envio é contada, não some', async () => {
    const [ana, bia] = [await criarConta({ username: 'ana' }), await criarConta({ username: 'bia' })];
    await criarPost({ status: 'concluido', accountIds: [ana.id, bia.id] });
    await sql`delete from accounts where id = ${bia.id}`;
    const { corpo } = await chamar(enviosDaFila);
    expect(corpo.envios[0].contas.map(c => c.username)).toEqual(['ana']);
    expect(corpo.envios[0].totalDeContas - corpo.envios[0].contasRemovidas).toBe(1);
  });

  test('situação filtra os envios, mas as contagens seguem inteiras', async () => {
    const ana = await criarConta({ username: 'ana' });
    await criarPost({ status: 'erro', accountIds: [ana.id] });
    await criarPost({ status: 'concluido', accountIds: [ana.id] });
    const { corpo } = await chamar(enviosDaFila, { query: { status: 'erro' } });
    expect(corpo.envios).toHaveLength(1);
    expect(corpo.paginacao.total).toBe(1);
    expect(corpo.contagens).toMatchObject({ erro: 1, concluido: 1 });
  });

  test('a busca acha pelo @ da conta e pelo nome, e % não é curinga', async () => {
    const [ana, bia] = [await criarConta({ username: 'ana.silva' }), await criarConta({ username: 'bia' })];
    await criarPost({ jobName: 'Verão', accountIds: [ana.id] });
    await criarPost({ jobName: 'Inverno', accountIds: [bia.id] });
    const nomes = async busca => (await chamar(enviosDaFila, { query: { busca } })).corpo.envios.map(e => e.nome);
    expect(await nomes('@ana.s')).toEqual(['Verão']);
    expect(await nomes('inver')).toEqual(['Inverno']);
    expect(await nomes('%')).toEqual([]);
  });

  test('pagina por envio, não por mídia', async () => {
    const ana = await criarConta({ username: 'ana' });
    for (const name of ['um', 'dois']) {
      const job = await criarJob({ name, status: 'completed' });
      for (let i = 0; i < 3; i++) await criarPost({ media: `${i}.mp4`, jobId: job.id, jobName: name, accountIds: [ana.id], status: 'concluido' });
    }
    const { corpo } = await chamar(enviosDaFila, { query: { limit: 1, page: 2 } });
    expect(corpo.envios).toHaveLength(1);
    expect(corpo.envios[0].midias).toBe(3);
    expect(corpo.paginacao).toMatchObject({ total: 2, paginas: 2, de: 2, ate: 2 });
  });

  test('fila vazia e a de outro usuário', async () => {
    await criarPost({ status: 'erro' });
    const outro = await criarUsuario();
    const { corpo } = await chamar(enviosDaFila, {}, outro);
    expect(corpo.envios).toEqual([]);
    expect(corpo.contagens.erro).toBe(0);
  });
});

test('GET /posts/fila soma as views de todas as contas da mídia', async () => {
  const [ana, bia] = [await criarConta({ username: 'ana' }), await criarConta({ username: 'bia' })];
  await criarPost({ status: 'concluido', accountIds: [ana.id, bia.id], igMediaId: '2', midiasPublicadas: sql.json([saiuEm(ana, '1'), saiuEm(bia, '2')]) });
  await insight(ana, '1', { videoViews: 100 });
  await insight(bia, '2', { videoViews: 50 });
  const { corpo } = await chamar(filaDePostagens);
  expect(corpo.itens[0].views).toBe(150);
  expect(corpo.itens[0].resultados.map(r => r.views)).toEqual([100, 50]);
});

test('reenviar com envio inválido é recusado em vez de reenviar tudo', async () => {
  const post = await criarPost({ status: 'erro' });
  const r = await chamar(retryAllErrors, { body: { job: 'lixo' } });
  expect(r.codigo).toBe(400);
  const [{ status }] = await sql`select status from posts where id = ${post.id}`;
  expect(status).toBe('erro');
  expect((await dono()).id).toBeTruthy();
});
