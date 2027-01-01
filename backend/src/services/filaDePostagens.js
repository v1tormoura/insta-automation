'use strict';

/**
 * A fila de postagens — filtros, paginação e a linha que a tela mostra.
 *
 * Filtro desconhecido é IGNORADO em vez de virar consulta vazia: 'todos' e
 * 'bagunça' têm o mesmo efeito, que é não filtrar. Mandar o valor cru ao banco
 * devolveria zero linhas e pareceria "a fila está vazia".
 */

const fs = require('fs');
const path = require('path');
const { ehUuid } = require('../db');
const { nomeDaMiniatura, ehVideo } = require('./miniaturaDeVideo');
const { EM_ANDAMENTO } = require('./midiasPorSair');

const UPLOADS = path.resolve(__dirname, '../../uploads');

/* Os status que o worker e os controllers gravam em posts.status. */
const STATUS = ['pendente', 'processando', 'concluido', 'parcial', 'erro', 'cancelado'];
const FORMATOS = ['reel', 'post', 'story'];

/* Filtros que juntam status. 'agendado' é a repostagem ou o story com hora
   marcada: para quem olha a fila, também está esperando a vez. */
const GRUPOS = {
  pendente: ['pendente', 'agendado'],
  andamento: ['pendente', 'agendado', 'processando'],
  finalizado: ['concluido', 'parcial', 'erro', 'cancelado'],
};

/** O filtro inclui o que ainda não virou post (as rodadas que faltam de um envio)? */
const incluiPorSair = status => !status || status === 'pendente' || status === 'andamento';

/* `parcial` NÃO entra: saiu em algumas contas, e apagá-lo perderia esse registro. */
const LIMPAVEIS = ['erro', 'cancelado'];

const LIMITE_PADRAO = 10;
const LIMITE_MAX = 100;

/** Filtros da tela → { status?, postType?, jobId?, id?, busca? } só com valores válidos. */
function montarConsulta({ status, formato, job, post, busca } = {}) {
  const q = {};
  if (STATUS.includes(status) || Object.hasOwn(GRUPOS, status)) q.status = status;
  if (FORMATOS.includes(formato)) q.postType = formato;
  if (ehUuid(job)) q.jobId = job;
  if (ehUuid(post)) q.id = post;
  const texto = typeof busca === 'string' ? busca.trim().replace(/^@/, '').slice(0, 60) : '';
  if (texto) q.busca = texto;
  return q;
}

/** Os filtros como condição SQL. A busca olha o nome do envio e o @ das contas do usuário. */
function ondeSql(sql, filtros, usuarioId) {
  const partes = [];
  if (filtros.status) partes.push(sql`status = any(${GRUPOS[filtros.status] || [filtros.status]})`);
  if (filtros.postType) partes.push(sql`post_type = ${filtros.postType}`);
  if (filtros.jobId) partes.push(sql`job_id = ${filtros.jobId}`);
  if (filtros.id) partes.push(sql`id = ${filtros.id}`);
  if (filtros.busca) {
    const trecho = `%${filtros.busca.replace(/[\\%_]/g, '\\$&')}%`;
    const noTexto = filtros.buscaNoTexto ? sql`or error ilike ${trecho} or caption ilike ${trecho}` : sql``;
    partes.push(sql`(job_name ilike ${trecho} ${noTexto} or account_ids && array(
      select a.id from accounts a where a.usuario_id = ${usuarioId} and a.username ilike ${trecho}))`);
  }
  return partes.length ? partes.reduce((a, b) => sql`${a} and ${b}`) : sql`true`;
}

/** Os mesmos filtros sobre o que ainda não virou post. */
function filtrarPorSair(envios, filtros) {
  if (!incluiPorSair(filtros.status) || filtros.id) return envios.map(e => ({ ...e, porSair: [] }));
  const busca = filtros.busca?.toLowerCase();
  return envios.map(envio => ({
    ...envio,
    porSair: filtros.jobId && filtros.jobId !== envio.id ? [] : envio.porSair.filter(i =>
      (!filtros.postType || i.formato === filtros.postType)
      && (!busca || String(envio.name || '').toLowerCase().includes(busca)
        || i.contas.some(c => String(c.username || '').toLowerCase().includes(busca)))),
  }));
}

/** Página e limite dentro de faixas utilizáveis; não positivo conta como ausente. */
function montarPaginacao({ page, limit } = {}) {
  const utilizavel = valor => {
    const n = Math.floor(Number(valor));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const pagina = utilizavel(page) ?? 1;
  const porPagina = Math.min(LIMITE_MAX, utilizavel(limit) ?? LIMITE_PADRAO);
  return { pagina, porPagina, pular: (pagina - 1) * porPagina };
}

/** Os ids de mídia de uma publicação: um por conta em que ela saiu. */
function idsDeMidia(post) {
  return [...new Set([post?.igMediaId, ...(post?.midiasPublicadas || []).map(m => m?.igMediaId)]
    .map(id => String(id || '').trim()).filter(Boolean))];
}

async function _insightsPorMidia(ids) {
  const { sql } = require('../db');
  return sql`select ig_media_id, video_views, reach from insights where ig_media_id = any(${ids})`;
}

/**
 * Views de cada publicação pelo id da mídia, numa consulta para o lote.
 * Sem métrica, a mídia fica fora do mapa e a tela mostra um traço — 0 seria
 * afirmar que não teve nenhuma.
 */
async function viewsPorMidia(posts, buscar = _insightsPorMidia) {
  const ids = [...new Set((posts || []).flatMap(idsDeMidia))];
  if (!ids.length) return new Map();
  try {
    const rows = await buscar(ids);
    return new Map(rows.map(r => [
      String(r.igMediaId),
      // Reel recém-publicado costuma ter alcance antes de contabilizar reprodução.
      Number(r.videoViews) > 0 ? Number(r.videoViews) : Number(r.reach) || 0,
    ]));
  } catch (err) {
    console.log(`⚠️ [Fila] não deu para buscar views: ${err.message}`);
    return new Map();
  }
}

/**
 * O texto de `posts.error` de volta em partes. O worker grava uma frase por
 * conta, emendadas: "@a: motivo | @b: motivo". Só separa onde começa outra
 * conta, porque a própria frase pode ter uma barra.
 */
function lerMotivos(texto) {
  return String(texto || '').split(/ \| (?=@|hashtags: |legenda: )/).filter(Boolean).map(parte => {
    const [, username, resto] = parte.match(/^@([^:\s]+): ([\s\S]*)$/) || [];
    const mensagem = resto || parte;
    return { username: username || null, mensagem, tipo: tipoDoMotivo(mensagem) };
  });
}

/** "publicado, mas…", "hashtags: …" e "legenda: …" são avisos: a publicação saiu. */
function tipoDoMotivo(mensagem) {
  return /^(publicado|hashtags:|legenda:)/i.test(mensagem) ? 'aviso' : 'erro';
}

/**
 * O que aconteceu em cada conta. `views` é null quando não há métrica.
 * Conta removida do painel continua na lista se o motivo guardou o @ dela;
 * as demais só dá para contar (`removidas`).
 */
function resultadosPorConta(post, views) {
  const contas = (post.accounts || []).filter(a => a && typeof a === 'object');
  const midias = new Map((post.midiasPublicadas || []).map(m => [String(m.accountId), m]));
  const motivos = new Map(lerMotivos(post.error).filter(m => m.username).map(m => [m.username.toLowerCase(), m]));

  const lista = contas.map(a => {
    const midia = midias.get(String(a.id));
    const chave = String(a.username || '').toLowerCase();
    const motivo = motivos.get(chave);
    motivos.delete(chave);
    const saiu = !!midia || motivo?.tipo === 'aviso' || post.status === 'concluido';
    const situacao = saiu ? (motivo?.tipo === 'aviso' ? 'aviso' : 'publicado')
      : GRUPOS.andamento.includes(post.status) && !motivo ? 'aguardando'
        : post.status === 'cancelado' ? 'cancelado' : 'erro';
    const id = String(midia?.igMediaId || '');
    return {
      id: String(a.id), username: a.username || '', avatar: a.avatar || '', situacao,
      motivo: saiu && motivo?.tipo === 'erro' ? '' : motivo?.mensagem || '',
      views: id && views.has(id) ? views.get(id) : null,
      permalink: midia?.permalink || null,
    };
  });
  const semConta = [...motivos.values()].map(m => ({
    id: null, username: m.username, avatar: '', situacao: m.tipo, motivo: m.mensagem, views: null, permalink: null, removida: true,
  }));
  const pedidas = new Set((post.accountIds || contas.map(a => a.id)).map(String));
  return { resultados: [...lista, ...semConta], removidas: Math.max(0, pedidas.size - contas.length - semConta.length) };
}

/**
 * A imagem da mídia: a miniatura no disco, a própria foto, ou a capa que a
 * Meta devolveu. O arquivo do envio é apagado quando ele termina, então as
 * publicações antigas dependem da última.
 */
function imagemDaMidia({ media, mediaType, capaDaMeta } = {}, existe = fs.existsSync) {
  const nome = mediaType === 'video' ? nomeDaMiniatura(media) : media;
  const alvo = path.resolve(UPLOADS, String(nome || ''));
  if (nome && alvo.startsWith(UPLOADS + path.sep) && existe(alvo)) return `/uploads/${nome}`;
  return capaDaMeta || null;
}

/** Uma linha da fila, como a tela precisa dela. */
function montarLinha(post, views, capas = new Map()) {
  const contas = (post.accounts || [])
    .filter(a => a && typeof a === 'object')
    .map(a => ({ id: String(a.id), username: a.username || '', avatar: a.avatar || '' }));
  const ids = idsDeMidia(post);
  const medidas = ids.filter(id => views.has(id));

  return {
    id: String(post.id),
    quando: post.scheduledAt || post.createdAt || null,
    envio: post.jobName || '',
    envioId: post.jobId ? String(post.jobId) : null,
    contas,
    ...resultadosPorConta(post, views),
    formato: post.postType || 'reel',
    status: post.status === 'agendado' ? 'pendente' : post.status || 'pendente',
    erro: post.error || '',
    legenda: String(post.caption || '').trim().slice(0, 140),
    imagem: imagemDaMidia({ media: post.media, mediaType: post.mediaType, capaDaMeta: ids.map(id => capas.get(id)).find(Boolean) }),
    // A mesma mídia sai em várias contas: as views da linha são a soma delas.
    views: medidas.length ? medidas.reduce((soma, id) => soma + views.get(id), 0) : null,
    midiaId: String(post.igMediaId || '').trim() || null,
  };
}

/** Uma mídia que ainda não virou post, no mesmo formato de `montarLinha`. */
function montarPorSair(envio, item) {
  const contas = item.contas.map(c => ({ id: String(c.id), username: c.username || '', avatar: c.avatar || '' }));
  return {
    id: `${envio.id}:${item.rodada}:${item.media}`,
    porSair: true,
    quando: item.quando,
    envio: envio.name || '',
    envioId: String(envio.id),
    contas,
    resultados: contas.map(c => ({ ...c, situacao: 'aguardando', motivo: '', views: null, permalink: null })),
    removidas: 0,
    formato: item.formato,
    status: 'pendente',
    pausado: envio.status === 'paused',
    erro: '',
    legenda: envio.legendaAleatoria?.ativa ? 'Legenda sorteada na hora de publicar' : String(envio.caption || '').trim().slice(0, 140),
    imagem: imagemDaMidia({ media: item.media, mediaType: ehVideo(item.media) ? 'video' : 'image' }),
    views: null,
    midiaId: null,
  };
}

/** Envio que ainda não tem nenhum post: o agregado começa do zero. */
const semPosts = envio => ({
  chave: envio.id, jobId: envio.id, nome: envio.name, formatos: [], arquivos: [], midias: 0, fim: null, proxima: null,
  processando: 0, pendentes: 0, repetiveis: 0, esperadas: 0, publicadas: 0, falhas: 0, canceladas: 0,
});

/**
 * Um envio inteiro num cartão. Conta publicações (uma mídia em uma conta), não
 * mídias. `g` é o agregado dos posts; `job` pode não existir mais, e num envio
 * em andamento traz `porSair`: o que ainda não virou post.
 */
function montarEnvio(g, job = null) {
  const ativo = !!job && EM_ANDAMENTO.includes(job.status);
  const porSair = ativo ? job.porSair || [] : [];
  const { publicadas, falhas } = g;
  // Cancelado antes do fim: o que nunca virou post também foi cancelado.
  const canceladas = g.canceladas + (job?.status === 'cancelled' && job.type !== 'loop' ? Math.max(0, (job.postsTotal || 0) - g.esperadas) : 0);
  const total = Math.max(g.esperadas, publicadas + falhas + canceladas) + porSair.reduce((n, i) => n + i.contas.length, 0);
  const restantes = Math.max(0, total - publicadas - falhas - canceladas);
  const horas = [g.proxima, ...porSair.map(i => i.quando)].filter(Boolean).map(d => new Date(d).getTime());
  const proxima = horas.length && job?.status !== 'paused' ? new Date(Math.min(...horas)) : null;
  // Mídias diferentes: num loop, a mesma volta a sair a cada volta.
  const arquivos = new Set([...g.arquivos, ...porSair.map(i => i.media)]);

  const situacao = g.processando || (ativo && job.status === 'running') ? 'processando'
    : ativo && job.status === 'paused' ? 'pausado'
      : ativo || g.pendentes ? 'pendente'
        : falhas ? (publicadas ? 'parcial' : 'erro')
          : canceladas ? (publicadas ? 'parcial' : 'cancelado')
            : 'concluido';

  return {
    id: g.chave,
    jobId: g.jobId || null,
    nome: g.nome || '',
    loop: job?.type === 'loop',
    formatos: [...new Set([...g.formatos, ...porSair.map(i => i.formato)])],
    midias: arquivos.size,
    linhas: g.midias + porSair.length,
    quando: g.fim || proxima || job?.createdAt || null,
    emAndamento: ativo || !!(g.processando || g.pendentes),
    controle: !ativo ? null : job.status === 'paused' ? 'pausado' : 'ativo',
    situacao,
    total, publicadas, falhas, canceladas, restantes,
    proxima,
    comecou: g.midias > 0,
    podeRepetir: g.repetiveis > 0,
  };
}

module.exports = {
  montarConsulta, ondeSql, filtrarPorSair, montarPaginacao, viewsPorMidia, montarLinha, montarPorSair, semPosts,
  lerMotivos, tipoDoMotivo, imagemDaMidia, montarEnvio,
  STATUS, GRUPOS, FORMATOS, LIMPAVEIS, LIMITE_PADRAO, LIMITE_MAX,
};
