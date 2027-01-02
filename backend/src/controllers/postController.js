'use strict';

/** Postar: cria o envio, lista as publicações, a fila e o reprocessamento. */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sql, ehUuid } = require('../db');
const { jobs, posts, comContas, anexarContas, accounts } = require('../repos');
const fila = require('../queue');
const arquivosDoEnvio = require('../services/arquivosDoEnvio');
const filaDePostagens = require('../services/filaDePostagens');
const { EM_ANDAMENTO, enviosEmAndamento } = require('../services/midiasPorSair');
const { midiaEmUso } = require('../services/midiaEmUso');
const { agendarRodada } = require('../worker');
const { broadcast } = require('../events/broadcaster');
const { ordenar, naOrdemDosIds, ORDENS, ORDEM_PADRAO } = require('../services/ordemDasMidias');
const { lerDoCorpo: lerMarcaDagua } = require('../services/marcaDagua');
const { lerDoCorpo: lerLegendaAleatoria } = require('../services/legendaAleatoria');
const { lerDoCorpo: lerCapasPorConta } = require('../services/capaPorConta');
const { conferirMidias } = require('../services/conferirMidias');
const { legendaDaConta } = require('../services/variarLegenda');
const { normalizarModo, contasPorMidiaDoEnvio, totalDeRodadas, totalDePublicacoes } = require('../services/distribuicao');

const UPLOADS = path.resolve(__dirname, '../../uploads');
const ehVideo = nome => /\.(mp4|mov|webm|avi|mkv)$/i.test(nome || '');
const sim = v => v === true || v === 'true';

function lerJson(valor, padrao) {
  if (Array.isArray(valor)) return valor;
  try { return JSON.parse(valor || ''); } catch { return padrao; }
}

exports.createPost = async (req, res) => {
  const uid = req.user.id;
  const arquivos = req.files || [];
  const enviados = arquivos.filter(f => f.fieldname === 'media');
  const temporarios = lerJson(req.body.arquivosTemporarios, []);
  if (!Array.isArray(temporarios) || temporarios.some(nome =>
    !arquivosDoEnvio.pertenceAoEnvio(uid, nome) || !fs.existsSync(path.join(UPLOADS, nome)))) {
    return res.status(400).json({ error: 'Arquivo temporário inválido ou expirado. Envie novamente.' });
  }
  const midiasEmLotes = [...new Set(temporarios)].map(filename => ({ filename }));

  const capa = arquivos.find(f => f.fieldname === 'cover') || null;

  // Mídias da biblioteca, na ordem em que foram escolhidas.
  const mediaIds = lerJson(req.body.mediaIds, []).map(String).filter(ehUuid);
  let daBiblioteca = [];
  if (mediaIds.length) {
    const docs = await sql`select id, filename, created_at from media where id = any(${mediaIds}::uuid[]) and usuario_id = ${uid}`;
    daBiblioteca = naOrdemDosIds(docs, mediaIds).map(d => ({ filename: d.filename, quando: d.createdAt, _naTela: mediaIds.indexOf(d.id) }));
  }

  // A posição de cada mídia na tela (a distribuição personalizada vem nessa ordem).
  const midias = [...enviados, ...midiasEmLotes, ...daBiblioteca].map((m, i) => Object.assign(m, { _naTela: m._naTela ?? i }));
  if (!midias.length) return res.status(400).json({ error: 'Nenhuma mídia enviada' });

  const pedidas = [...new Set(lerJson(req.body.accounts, []).map(String).filter(ehUuid))];
  if (!pedidas.length) return res.status(400).json({ error: 'Nenhuma conta selecionada' });
  // Só contas do usuário: um id de outra pessoa é tratado como inexistente.
  const contas = await accounts.de(uid).porIds(pedidas);
  const minhas = new Set(contas.map(c => c.id));
  const accountIds = pedidas.filter(id => minhas.has(id));
  if (accountIds.length !== pedidas.length) return res.status(400).json({ error: 'Conta não encontrada' });

  // Piso de 1 minuto: com 0 as rodadas emendariam uma na outra.
  const intervalMinutes = Math.round(Number(req.body.intervalMinutes || 0));
  if (!intervalMinutes || intervalMinutes < 1) {
    return res.status(400).json({ error: 'Intervalo mínimo entre rodadas: 1 minuto' });
  }
  if (intervalMinutes > 43200) return res.status(400).json({ error: 'Intervalo máximo entre rodadas: 30 dias' });
  const limiteSolicitado = Math.max(1, Math.floor(Number(req.body.simultaneousLimit) || 1));
  // Minutos entre uma conta e a próxima na rodada (0 = todas juntas). Com uma conta só, não se aplica.
  const intervaloEntreContas = accountIds.length > 1 ? Math.min(1440, Math.max(0, Math.round(Number(req.body.intervaloEntreContas) || 0))) : 0;

  // Data ilegível ou que já passou não pode virar "publicar agora" sem ninguém pedir.
  const quando = req.body.scheduledAt ? new Date(req.body.scheduledAt).getTime() : Date.now();
  if (!(quando > Date.now() - 5 * 60_000)) return res.status(400).json({ error: 'O horário escolhido já passou. Escolha outro.' });

  let postType = req.body.postType || 'reel';
  if (postType === 'auto') postType = ehVideo(midias[0].filename) ? 'reel' : 'post';
  if (!['post', 'reel', 'story'].includes(postType)) postType = 'reel';

  const legendaAleatoria = lerLegendaAleatoria(req.body.legendaAleatoria);
  const longa = postType !== 'story' && !legendaAleatoria?.ativa
    && Math.max(...contas.map(c => legendaDaConta({ caption: req.body.caption || '' }, c).legenda.length));
  if (longa > 2200) return res.status(400).json({ error: `A legenda tem ${longa.toLocaleString('pt-BR')} caracteres. O Instagram aceita até 2.200.` });

  const problemas = await conferirMidias(midias, postType);
  if (problemas.length) {
    const lista = problemas.slice(0, 3).map(p => `Mídia ${p.posicao + 1}: ${p.motivo}`).join('. ');
    return res.status(400).json({ error: `${lista}${problemas.length > 3 ? `. E mais ${problemas.length - 3} com problema` : ''}.`, problemas });
  }

  // A ordem é decidida uma vez e gravada; a semente torna a ordem aleatória reproduzível.
  const sementeDaOrdem = req.body.sementeDaOrdem || crypto.randomBytes(8).toString('hex');
  const midiasAleatorias = sim(req.body.midiasAleatorias);
  const ordemDasMidias = ORDENS.includes(req.body.ordemDasMidias) ? req.body.ordemDasMidias : ORDEM_PADRAO;
  const ordenadas = ordenar(midias, { ordem: ordemDasMidias, aleatoria: midiasAleatorias, semente: sementeDaOrdem });
  let mediaFiles = ordenadas.map(f => f.filename);

  /* Distribuição entre as contas (Nexora antigo): todas recebem todos, rodízio,
     em blocos, dividir (teste) ou personalizada. Calculada nas mídias JÁ
     ordenadas — a personalizada segue a mídia, não a posição. */
  const distribuicao = normalizarModo(req.body.distribuicao || (sim(req.body.rodizioDeMidias) ? 'deslocado' : 'todas'));
  let contasPorMidia = contasPorMidiaDoEnvio({
    modo: distribuicao, qtdMidias: mediaFiles.length, contas: accountIds,
    personalizadas: lerJson(req.body.contasPorMidia, []), indiceOriginal: i => ordenadas[i]._naTela,
  });
  if (contasPorMidia) {
    // Mídia sem nenhuma conta (personalizada) não entra no envio.
    const ficam = contasPorMidia.map((l, i) => (l.length ? i : -1)).filter(i => i >= 0);
    mediaFiles = ficam.map(i => mediaFiles[i]);
    contasPorMidia = ficam.map(i => contasPorMidia[i]);
    if (!mediaFiles.length) return res.status(400).json({ error: 'Nenhuma mídia tem conta escolhida na distribuição' });
  }

  // Não há como mandar mais itens numa rodada do que os que sobreviveram à
  // distribuição. Isso também mantém o resumo da tela alinhado ao worker.
  const simultaneousLimit = Math.min(limiteSolicitado, mediaFiles.length);

  const loopInfinito = sim(req.body.loopInfinito);
  const totalRounds = totalDeRodadas({ midias: mediaFiles, contasPorMidia, porRodada: simultaneousLimit });

  const job = await jobs.de(uid).insert({
    name: req.body.name || `Post ${new Date().toLocaleString('pt-BR')}`,
    rotulo: String(req.body.rotulo || '').trim().slice(0, 40),
    type: loopInfinito ? 'loop' : 'post',
    status: 'queued',
    accountIds,
    mediaFiles,
    ordemDasMidias,
    midiasAleatorias,
    sementeDaOrdem,
    marcaDagua: await require('../services/logoDoUsuario').resolverNaMarca(lerMarcaDagua(req.body.marcaDagua), req.user.id),
    legendaAleatoria,
    capasPorConta: lerCapasPorConta(req.body.capasPorConta, arquivos.filter(f => f.fieldname === 'capas')),
    rodizioDeMidias: distribuicao === 'deslocado',
    distribuicao,
    contasPorMidia,
    postType,
    caption: req.body.caption || '',
    cover: capa ? capa.filename : (req.body.coverFilename || ''),
    ctaComment: req.body.ctaComment || '',
    intervalMinutes,
    simultaneousLimit,
    intervaloEntreContas,
    totalRounds,
    // Loop infinito não tem total: qualquer número seria uma meta falsa na barra.
    postsTotal: loopInfinito ? 0 : totalDePublicacoes({ midias: mediaFiles, contas: accountIds, contasPorMidia }),
  });

  await agendarRodada(job.id, Math.max(0, quando - Date.now()));

  broadcast('posts', { action: 'created' }, uid);
  await require('../services/smartActivity/eventosDePublicacao').notificarEnvio({
    usuarioId: uid, origem: loopInfinito ? 'Loop' : 'Postar', nome: job.name,
    contas: accountIds.length, publicacoes: totalDePublicacoes({ midias: mediaFiles, contas: accountIds, contasPorMidia }), postType,
  });
  res.json({ success: true, job: await comContas(job) });
};

exports.getPosts = async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const meus = posts.de(req.user.id);
  const [lista, total, contas] = await Promise.all([
    meus.findMany({}, { orderBy: 'updated_at desc', limit, offset: (page - 1) * limit }),
    meus.count(),
    accounts.de(req.user.id).findMany(),
  ]);
  res.json({
    posts: anexarContas(lista, contas),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
};

/** Uma página de posts com o resultado de cada conta, as views e a imagem. */
async function linhasDosPosts({ onde, ordem, limite, pular, contas }) {
  /* Uma leva só (a tela é atualizada a cada evento da fila): as views saem
     da mesma página de posts por subconsulta, em vez de esperar a lista. */
  const [lista, [{ total }], metricas, minhas] = await Promise.all([
    sql`select * from posts where ${onde} order by ${ordem} limit ${limite} offset ${pular}`,
    sql`select count(*) as total from posts where ${onde}`,
    sql`select ig_media_id, video_views, reach, thumbnail_url from insights
        where ig_media_id in (
          select m.id from (
            select ig_media_id, midias_publicadas from posts where ${onde}
            order by ${ordem} limit ${limite} offset ${pular}) pagina
          cross join lateral (
            select pagina.ig_media_id as id
            union select x->>'igMediaId' from jsonb_array_elements(pagina.midias_publicadas) x) m)`.catch(err => err),
    contas,
  ]);
  anexarContas(lista, minhas, ['id', 'username', 'avatar']);
  const views = await filaDePostagens.viewsPorMidia(lista, async () => {
    if (metricas instanceof Error) throw metricas;
    return metricas;
  });
  const capas = new Map(metricas instanceof Error ? [] : metricas.map(m => [String(m.igMediaId), m.thumbnailUrl]));
  return { total, posts: lista, itens: lista.map(p => filaDePostagens.montarLinha(p, views, capas)) };
}

/** As mídias que ainda não viraram post, da próxima a sair para a última. */
const linhasPorSair = envios => envios
  .flatMap(envio => envio.porSair.map(item => filaDePostagens.montarPorSair(envio, item)))
  .sort(porHora);
/** Da próxima a sair para a última; sem hora marcada, no fim. */
const porHora = (a, b) => (a.quando ? a.quando.getTime() : Infinity) - (b.quando ? b.quando.getTime() : Infinity) || 0;

/** A página que começa nos posts e continua no que ainda não virou post. */
const completarPagina = ({ itens, total }, porSair, { porPagina, pular }) => {
  const inicio = Math.max(0, pular - total);
  return [...itens, ...porSair.slice(inicio, inicio + porPagina - itens.length)];
};

/** As mídias da fila (as de um envio, quando a tela o abre), com o resultado de cada conta. */
exports.filaDePostagens = async (req, res) => {
  const uid = req.user.id;
  const consulta = filaDePostagens.montarConsulta(req.query);
  const { pagina, porPagina, pular } = filaDePostagens.montarPaginacao(req.query);
  const contas = accounts.de(uid).findMany();
  const aSeguir = ['pendente', 'andamento'].includes(consulta.status);

  const [doBanco, envios] = await Promise.all([
    linhasDosPosts({
      onde: sql`usuario_id = ${uid} and ${filaDePostagens.ondeSql(sql, consulta, uid)}`,
      ordem: aSeguir ? sql`(status = 'processando') desc, scheduled_at, created_at` : sql`scheduled_at desc nulls last, created_at desc`,
      limite: porPagina, pular, contas,
    }),
    enviosEmAndamento(uid, contas),
  ]);
  const porSair = linhasPorSair(filaDePostagens.filtrarPorSair(envios, consulta));

  res.json({
    itens: completarPagina(doBanco, porSair, { porPagina, pular }),
    paginacao: paginacaoDe({ pagina, porPagina, pular, total: doBanco.total + porSair.length }),
  });
};

/**
 * Os Logs: o que aconteceu com cada mídia, do mais recente para o mais antigo,
 * e o que ainda vai acontecer. As contagens são da fila inteira, com a busca.
 */
exports.logs = async (req, res) => {
  const uid = req.user.id;
  const { postType, busca } = filaDePostagens.montarConsulta(req.query);
  const { pagina, porPagina, pular } = filaDePostagens.montarPaginacao(req.query);
  const filtro = Object.hasOwn(LOGS, req.query.filtro) ? req.query.filtro : 'atividade';
  const contas = accounts.de(uid).findMany();
  const meus = sql`usuario_id = ${uid} and ${filaDePostagens.ondeSql(sql, { postType, busca, buscaNoTexto: true }, uid)}`;
  const historico = nome => sql`(status not in ('pendente', 'agendado') and ${LOGS[nome].historico || sql`false`})`;

  const [passado, [contagens], postsEsperando, envios] = await Promise.all([
    linhasDosPosts({
      onde: sql`${meus} and ${historico(filtro)}`, ordem: sql`updated_at desc, created_at desc`, limite: porPagina, pular, contas,
    }),
    sql`select ${Object.keys(LOGS).flatMap((nome, i) => [
      i ? sql`,` : sql``, sql`count(*) filter (where ${historico(nome)}) as ${sql(nome)}`])} from posts where ${meus}`,
    sql`select id, scheduled_at as quando from posts where ${meus} and status in ('pendente', 'agendado') order by created_at`,
    enviosEmAndamento(uid, contas),
  ]);
  passado.itens.forEach((item, i) => { item.quando = passado.posts[i].updatedAt; });

  const agora = Date.now();
  const esperando = [
    ...postsEsperando.map(p => ({ postId: p.id, quando: p.quando })),
    ...linhasPorSair(filaDePostagens.filtrarPorSair(envios, { postType, busca })),
  ].sort(porHora);
  const doFiltro = nome => (LOGS[nome].esperando ? esperando.filter(i => LOGS[nome].esperando(i, agora)) : []);
  const daPagina = completarPagina(passado, doFiltro(filtro), { porPagina, pular });
  const ids = daPagina.flatMap(i => i.postId || []);
  const porId = new Map(!ids.length ? [] : (await linhasDosPosts({
    onde: sql`id = any(${ids})`, ordem: sql`created_at`, limite: ids.length, pular: 0, contas,
  })).itens.map(i => [i.id, i]));

  res.json({
    filtro,
    // Um post apagado entre as duas consultas simplesmente não aparece.
    itens: daPagina.map(i => (i.postId ? porId.get(i.postId) : i)).filter(Boolean),
    contagens: Object.fromEntries(Object.keys(LOGS).map(nome => [nome, contagens[nome] + doFiltro(nome).length])),
    paginacao: paginacaoDe({ pagina, porPagina, pular, total: passado.total + doFiltro(filtro).length }),
  });
};

/* As abas dos Logs: a parte que já aconteceu e a que ainda espera a vez. */
const temHora = (item, agora) => !!item.quando && item.quando.getTime() > agora;
const LOGS = {
  atividade: { historico: sql`true` },
  todos: { historico: sql`true`, esperando: () => true },
  concluido: { historico: sql`status = 'concluido'` },
  erro: { historico: sql`status in ('erro', 'parcial')` },
  processando: { historico: sql`status = 'processando'` },
  agendado: { esperando: temHora },
  pendente: { esperando: (i, agora) => !temHora(i, agora) },
};

const paginacaoDe = ({ pagina, porPagina, pular, total }) => ({
  pagina, porPagina, total,
  paginas: Math.max(1, Math.ceil(total / porPagina)),
  de: total === 0 ? 0 : Math.min(pular + 1, total),
  ate: Math.min(pular + porPagina, total),
});

/**
 * A fila agrupada por envio: primeiro o que está em andamento (o próximo a sair
 * na frente), depois o que já terminou, do mais recente para o mais antigo.
 * Publicação sem envio (repostagem, story) é um grupo só dela.
 */
exports.enviosDaFila = async (req, res) => {
  const uid = req.user.id;
  const consulta = filaDePostagens.montarConsulta(req.query);
  const { pagina, porPagina, pular } = filaDePostagens.montarPaginacao(req.query);
  const semStatus = { ...consulta, status: undefined };
  const minhas = accounts.de(uid).findMany();
  const [contas, ativos] = await Promise.all([minhas, enviosEmAndamento(uid, minhas)]);

  /* O que ainda não virou post entra na mesma consulta, para a ordem e a
     paginação valerem para as duas partes. */
  const comPorSair = filaDePostagens.filtrarPorSair(ativos, consulta).map((e, i) => ({
    id: e.id, casa: e.porSair.length > 0, quando: ativos[i].porSair[0]?.quando?.toISOString() || null, vivo: ativos[i].porSair.length > 0,
  })).filter(e => e.vivo);
  const linhas = sql`
    select coalesce(job_id, id) as chave, coalesce(scheduled_at, created_at) as quando,
      ${filaDePostagens.ondeSql(sql, consulta, uid)} as casa, status = any(${filaDePostagens.GRUPOS.andamento}) as viva
    from posts where usuario_id = ${uid}
    union all
    select x.id, x.quando, x.casa, true
    from jsonb_to_recordset(${sql.json(comPorSair)}) as x(id uuid, quando timestamptz, casa boolean)`;

  const [paginaDeEnvios, [{ total }], porStatus] = await Promise.all([
    sql`select chave from (${linhas}) l group by 1 having bool_or(casa)
        order by bool_or(viva) desc, min(quando) filter (where viva) nulls last, max(quando) desc, 1
        limit ${porPagina} offset ${pular}`,
    sql`select count(*) as total from (select 1 from (${linhas}) l group by chave having bool_or(casa)) g`,
    // As contagens ignoram o filtro de situação: são elas que o oferecem.
    sql`select status, count(*) as total from posts
        where usuario_id = ${uid} and ${filaDePostagens.ondeSql(sql, semStatus, uid)} group by status`,
  ]);
  const chaves = paginaDeEnvios.map(g => g.chave);

  const [grupos, contasDosGrupos, metricas, motivos, capas, envios] = chaves.length ? await Promise.all([
    sql`select coalesce(p.job_id, p.id) as chave, min(p.job_id::text) as job_id, max(p.job_name) as nome,
          array_agg(distinct p.post_type) as formatos, count(*) as midias, array_agg(distinct p.media) as arquivos,
          min(p.scheduled_at) filter (where p.status in ('pendente', 'agendado')) as proxima,
          max(coalesce(p.scheduled_at, p.created_at)) as fim,
          count(*) filter (where p.status = 'processando') as processando,
          count(*) filter (where p.status in ('pendente', 'agendado')) as pendentes,
          count(*) filter (where p.status in ('erro', 'parcial')) as repetiveis,
          sum(c.esperadas) as esperadas, sum(c.publicadas) as publicadas,
          coalesce(sum(greatest(c.esperadas - c.publicadas, 0)) filter (where p.status in ('erro', 'parcial')), 0) as falhas,
          coalesce(sum(greatest(c.esperadas - c.publicadas, 0)) filter (where p.status = 'cancelado'), 0) as canceladas
        from posts p cross join lateral (
          select cardinality(p.account_ids) as esperadas,
            -- Publicação de antes de existir o registro por conta: vale o status.
            case when p.status = 'concluido' then cardinality(p.account_ids)
              else (select count(distinct m->>'accountId') from jsonb_array_elements(p.midias_publicadas) m) end as publicadas) c
        where p.usuario_id = ${uid} and (p.job_id = any(${chaves}) or p.id = any(${chaves}))
        group by 1`,
    sql`select coalesce(job_id, id) as chave, array_agg(distinct conta) as contas
        from posts, unnest(account_ids) conta
        where usuario_id = ${uid} and (job_id = any(${chaves}) or id = any(${chaves})) group by 1`,
    sql`select m.chave, sum(case when i.video_views > 0 then i.video_views else i.reach end) as views
        from (
          select coalesce(job_id, id) as chave, ig_media_id as midia from posts
            where usuario_id = ${uid} and (job_id = any(${chaves}) or id = any(${chaves}))
          union
          select coalesce(job_id, id), x->>'igMediaId' from posts, jsonb_array_elements(midias_publicadas) x
            where usuario_id = ${uid} and (job_id = any(${chaves}) or id = any(${chaves}))) m
        join insights i on i.ig_media_id = m.midia
        group by 1`.catch(err => { console.log(`⚠️ [Fila] não deu para somar as views: ${err.message}`); return []; }),
    sql`select chave, regexp_replace(parte, '^@[^: ]+: ', '') as mensagem, count(*) as vezes,
          array_remove(array_agg(distinct substring(parte from '^@([^: ]+): ')), null) as contas
        from (
          select coalesce(job_id, id) as chave, regexp_split_to_table(error, ' [|] (?=@|hashtags: |legenda: )') as parte from posts
          where usuario_id = ${uid} and error <> '' and (job_id = any(${chaves}) or id = any(${chaves}))) e
        group by 1, 2 order by 3 desc`,
    sql`select chave, media, media_type, capa_da_meta from (
          select coalesce(p.job_id, p.id) as chave, p.media, p.media_type, nullif(i.thumbnail_url, '') as capa_da_meta,
            row_number() over (partition by coalesce(p.job_id, p.id) order by p.scheduled_at desc nulls last, p.created_at desc) as n
          from posts p left join insights i on i.ig_media_id = p.ig_media_id and p.ig_media_id <> ''
          where p.usuario_id = ${uid} and (p.job_id = any(${chaves}) or p.id = any(${chaves}))) x
        where n <= 3 order by n`,
    sql`select id, type, status, posts_total, created_at from jobs where usuario_id = ${uid} and id = any(${chaves})`,
  ]) : [[], [], [], [], [], []];

  const porChave = lista => new Map(lista.map(x => [x.chave, x]));
  const doGrupo = porChave(grupos), contasDe = porChave(contasDosGrupos), viewsDe = porChave(metricas);
  const contaPorId = new Map(contas.map(c => [c.id, c]));

  const enviosDaPagina = chaves.map(chave => {
    const ativo = ativos.find(j => j.id === chave);
    const grupo = doGrupo.get(chave) || (ativo && filaDePostagens.semPosts(ativo));
    // Um envio apagado entre as duas levas some da página em vez de quebrá-la.
    if (!grupo) return null;
    const ids = [...new Set([...(contasDe.get(chave)?.contas || []), ...(ativo?.accountIds || [])])];
    const conhecidas = ids.map(id => contaPorId.get(id)).filter(Boolean);
    const proximas = [...new Set((ativo?.porSair || []).map(i => i.media))].slice(0, 3)
      .map(media => ({ media, mediaType: ehVideo(media) ? 'video' : 'image' }));
    return {
      ...filaDePostagens.montarEnvio(grupo, ativo || envios.find(j => j.id === chave)),
      views: viewsDe.get(chave)?.views ?? null,
      totalDeContas: ids.length,
      contas: conhecidas.slice(0, 4).map(c => ({ id: c.id, username: c.username, avatar: c.avatar || '' })),
      contasRemovidas: ids.length - conhecidas.length,
      motivos: motivos.filter(m => m.chave === chave)
        .map(({ mensagem, vezes, contas: quais }) => ({ mensagem, vezes, contas: quais, tipo: filaDePostagens.tipoDoMotivo(mensagem) })),
      imagens: [...proximas, ...capas.filter(c => c.chave === chave)].slice(0, 3).map(c => filaDePostagens.imagemDaMidia(c)),
    };
  }).filter(Boolean);

  const contagens = Object.fromEntries(filaDePostagens.STATUS.map(s => [s, 0]));
  for (const { status, total: n } of porStatus) contagens[status === 'agendado' ? 'pendente' : status] += n;
  contagens.pendente += filaDePostagens.filtrarPorSair(ativos, semStatus).reduce((n, e) => n + e.porSair.length, 0);

  res.json({ envios: enviosDaPagina, contagens, paginacao: paginacaoDe({ pagina, porPagina, pular, total }) });
};

/** Apaga erros e cancelados. `parcial` fica: apagá-lo perderia o registro do que saiu. */
exports.limparFila = async (req, res) => {
  const r = await sql`delete from posts where usuario_id = ${req.user.id} and status = any(${filaDePostagens.LIMPAVEIS})`;
  console.log(`🧹 [Fila] ${r.count} publicação(ões) interrompida(s)/cancelada(s) removida(s)`);
  res.json({ ok: true, removidas: r.count });
};

exports.deletePost = async (req, res) => {
  const post = await posts.de(req.user.id).findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post não encontrado' });

  // O registro da rodada em curso é o que impede o worker de publicar a mídia de novo.
  const [emCurso] = !post.jobId ? [] : await sql`
    select 1 from jobs where id = ${post.jobId} and status = any(${EM_ANDAMENTO})
      and ciclo = ${post.jobCiclo || 0} and current_round <= ${post.jobRound || 0}`;
  if (emCurso) {
    return res.status(400).json({ error: 'Esta mídia é da rodada atual do envio. Espere a rodada terminar ou cancele o envio para apagar.' });
  }

  await posts.remove(post.id);
  await fila.cancelarPorDados('post', 'postId', post.id);
  await fila.cancelarPorDados('story', 'postId', post.id);

  // O arquivo só sai do disco se a biblioteca e outra publicação não o usam.
  const [[naBiblioteca], emUso, [capaEmUso]] = await Promise.all([
    sql`select 1 from media where filename = ${post.media} limit 1`,
    midiaEmUso(req.user.id, post.media),
    sql`select 1 from jobs where cover = ${post.cover || ''} and status = any(${EM_ANDAMENTO})
        union all select 1 from posts where cover = ${post.cover || ''} limit 1`,
  ]);
  for (const arquivo of [naBiblioteca || emUso ? null : post.media, capaEmUso ? null : post.cover]) {
    if (!arquivo) continue;
    const alvo = path.resolve(UPLOADS, arquivo);
    if (alvo.startsWith(UPLOADS + path.sep)) fs.rmSync(alvo, { force: true });
  }

  broadcast('posts', { action: 'deleted' }, req.user.id);
  res.json({ success: true });
};

exports.cancelPost = async (req, res) => {
  const post = await posts.de(req.user.id).update(req.params.id, { status: 'cancelado' });
  if (!post) return res.status(404).json({ error: 'Post não encontrado' });
  await fila.cancelarPorDados('post', 'postId', post.id);
  await fila.cancelarPorDados('story', 'postId', post.id);
  res.json(post);
};

async function reenfileirar(post) {
  await posts.update(post.id, { status: 'pendente', error: '' });
  await fila.enfileirar('post', { postId: post.id }, { chave: `post:${post.id}` });
}

exports.retryPost = async (req, res) => {
  const post = await posts.de(req.user.id).findById(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post não encontrado' });
  if (!['erro', 'parcial', 'cancelado'].includes(post.status)) {
    return res.status(400).json({ error: 'Só é possível reprocessar posts com erro, parcial ou cancelado' });
  }
  await reenfileirar(post);
  res.json({ success: true, post: { ...post, status: 'pendente', error: '' } });
};

exports.retryAllErrors = async (req, res) => {
  // Com `job`, só as deste envio. Id inválido é recusado: ignorá-lo reenviaria tudo.
  const job = req.body?.job;
  if (job && !ehUuid(job)) return res.status(400).json({ error: 'Envio inválido' });
  const lista = await sql`
    select * from posts where usuario_id = ${req.user.id} and status in ('erro', 'parcial')
      ${job ? sql`and job_id = ${job}` : sql``}`;
  if (!lista.length) return res.json({ success: true, total: 0, message: 'Nenhum post com erro encontrado' });
  for (const post of lista) await reenfileirar(post);
  res.json({ success: true, total: lista.length });
};

/* ── Iniciar em sequência (Nexora antigo) ────────────────────────────────────
   Quando termina o último envio ativo destas contas: o novo começa depois
   dele, mais o intervalo. A duração é mínima: não prevê conversão, uploads ou
   o tempo de resposta da Meta. */
function estimarDuracaoMinimaDoEnvio(job) {
  const contas = (job.accountIds || []).map(String);
  const midias = Array.isArray(job.mediaFiles) ? job.mediaFiles : [];
  const porRodada = Math.max(1, Math.floor(Number(job.simultaneousLimit) || 1));
  const inicioRodada = Math.max(0, Math.floor(Number(job.currentRound) || 0));
  const totalRodadas = Math.max(inicioRodada, Math.floor(Number(job.totalRounds) || 0));
  const pausaPosts = 1; // worker aguarda 60 s entre posts da mesma conta
  const pausaRodadas = Math.max(1, Number(job.intervalMinutes) || 1);
  const pausaContas = Math.max(0, Number(job.intervaloEntreContas) || 0);
  const contagens = new Map(contas.map(id => [id, 0]));

  if (Array.isArray(job.contasPorMidia)) {
    for (const lista of job.contasPorMidia) {
      if (!Array.isArray(lista)) continue;
      for (const id of lista) {
        const chave = String(id);
        if (contagens.has(chave)) contagens.set(chave, contagens.get(chave) + 1);
      }
    }
  } else if (!job.rodizioDeMidias) {
    for (const id of contas) contagens.set(id, midias.length);
  }

  let duracao = 0;
  for (let r = inicioRodada; r < totalRodadas; r++) {
    const quantidades = contas.map(id => job.rodizioDeMidias && !Array.isArray(job.contasPorMidia)
      ? porRodada
      : Math.max(0, Math.min(porRodada, (contagens.get(id) || 0) - r * porRodada)));
    const ativos = quantidades.filter(n => n > 0);
    let duracaoDaRodada = 0;

    if (pausaContas > 0 && ativos.length > 1) {
      let posicao = 0;
      let fimAnterior = 0;
      for (const quantidade of quantidades) {
        if (!quantidade) continue;
        const inicio = Math.max(posicao * pausaContas, fimAnterior);
        fimAnterior = inicio + (quantidade - 1) * pausaPosts;
        duracaoDaRodada = fimAnterior;
        posicao++;
      }
    } else {
      duracaoDaRodada = Math.max(0, ...ativos.map(n => (n - 1) * pausaPosts));
    }

    // De começo a começo, como o worker (e 1 min depois da rodada, se ela passar do intervalo).
    duracao += r < totalRodadas - 1 ? Math.max(pausaRodadas, duracaoDaRodada + 1) : duracaoDaRodada;
  }
  return duracao;
}

exports.fimDaFila = async (req, res) => {
  const ids = String(req.query.contas || '').split(',').map(s => s.trim()).filter(ehUuid);
  if (!ids.length) return res.json({ fimEm: null, envio: null });
  const ativos = await sql`
    select j.id, j.name, j.account_ids, j.media_files, j.contas_por_midia, j.simultaneous_limit,
           j.rodizio_de_midias, j.interval_minutes, j.intervalo_entre_contas, j.total_rounds, j.current_round,
           j.type, j.next_round_at, (select min(coalesce((q.data->>'hora')::timestamptz, q.run_at)) from queue_jobs q where q.name = 'job_round' and q.data->>'jobId' = j.id::text) as proxima
    from jobs j
    where j.usuario_id = ${req.user.id} and j.status in ('queued', 'running', 'waiting_interval')
      and j.account_ids && ${ids}::uuid[]`;
  let melhor = null;
  for (const j of ativos) {
    if (j.type === 'loop') continue; // loop não termina
    const proxima = new Date(j.proxima || j.nextRoundAt || Date.now()).getTime();
    const fim = proxima + estimarDuracaoMinimaDoEnvio(j) * 60_000;
    if (!melhor || fim > melhor.fim) melhor = { fim, nome: j.name, id: j.id };
  }
  res.json({ fimEm: melhor ? new Date(melhor.fim).toISOString() : null, envio: melhor ? { id: melhor.id, nome: melhor.nome } : null });
};
exports._estimarDuracaoMinimaDoEnvio = estimarDuracaoMinimaDoEnvio;

/* ── Intervalos salvos ("pacotes" do Nexora antigo) ────────────────────── */

function lerIntervalo(body = {}) {
  const nome = String(body.nome || '').trim().slice(0, 60);
  const intervalMinutes = Math.round(Number(body.intervalMinutes));
  const entreContas = Math.round(Number(body.intervaloEntreContas || 0));
  const posts = body.postsCount == null || body.postsCount === '' ? null : Math.round(Number(body.postsCount));
  if (!nome) return { erro: 'Dê um nome ao intervalo' };
  if (!Number.isFinite(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 43200) return { erro: 'Intervalo entre 1 minuto e 30 dias' };
  return {
    nome, intervalMinutes,
    intervaloEntreContas: Number.isFinite(entreContas) ? Math.min(1440, Math.max(0, entreContas)) : 0,
    postsCount: Number.isFinite(posts) && posts > 0 ? Math.min(10000, posts) : null,
  };
}

exports.listarIntervalos = async (req, res) => {
  res.json(await sql`select * from intervalos_salvos where usuario_id = ${req.user.id} order by ativo desc, criado_em desc`);
};

exports.salvarIntervalo = async (req, res) => {
  const v = lerIntervalo(req.body);
  if (v.erro) return res.status(400).json({ error: v.erro });
  const id = req.params.id;
  if (id) {
    if (!ehUuid(id)) return res.status(404).json({ error: 'Intervalo não encontrado' });
    const [r] = await sql`update intervalos_salvos set ${sql({ ...v, atualizadoEm: new Date() })}
      where id = ${id} and usuario_id = ${req.user.id} returning *`;
    return r ? res.json(r) : res.status(404).json({ error: 'Intervalo não encontrado' });
  }
  const [{ n }] = await sql`select count(*)::int as n from intervalos_salvos where usuario_id = ${req.user.id}`;
  if (n >= 30) return res.status(400).json({ error: 'Limite de 30 intervalos salvos' });
  const [r] = await sql`insert into intervalos_salvos ${sql({ ...v, usuarioId: req.user.id })} returning *`;
  res.json(r);
};

/** Ativo = já vem escolhido na tela Postar. Um só por vez. */
exports.ativarIntervalo = async (req, res) => {
  if (!ehUuid(req.params.id)) return res.status(404).json({ error: 'Intervalo não encontrado' });
  const ativo = req.body?.ativo !== false;
  await sql.begin(async t => {
    if (ativo) await t`update intervalos_salvos set ativo = false where usuario_id = ${req.user.id}`;
    await t`update intervalos_salvos set ativo = ${ativo}, atualizado_em = now() where id = ${req.params.id} and usuario_id = ${req.user.id}`;
  });
  res.json({ ok: true });
};

exports.apagarIntervalo = async (req, res) => {
  if (!ehUuid(req.params.id)) return res.json({ ok: true });
  await sql`delete from intervalos_salvos where id = ${req.params.id} and usuario_id = ${req.user.id}`;
  res.json({ ok: true });
};
