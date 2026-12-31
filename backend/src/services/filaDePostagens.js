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
const { nomeDaMiniatura } = require('./miniaturaDeVideo');

const UPLOADS = path.resolve(__dirname, '../../uploads');

/* Os status que o worker e os controllers gravam em posts.status. */
const STATUS = ['pendente', 'processando', 'concluido', 'parcial', 'erro', 'cancelado'];
const FORMATOS = ['reel', 'post', 'story'];

/* `parcial` NÃO entra: saiu em algumas contas, e apagá-lo perderia esse registro. */
const LIMPAVEIS = ['erro', 'cancelado'];

const LIMITE_PADRAO = 10;
const LIMITE_MAX = 100;

/** Filtros da tela → { status?, postType?, jobId?, id?, busca? } só com valores válidos. */
function montarConsulta({ status, formato, job, post, busca } = {}) {
  const q = {};
  if (STATUS.includes(status)) q.status = status;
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
  if (filtros.status) partes.push(sql`status = ${filtros.status}`);
  if (filtros.postType) partes.push(sql`post_type = ${filtros.postType}`);
  if (filtros.jobId) partes.push(sql`job_id = ${filtros.jobId}`);
  if (filtros.id) partes.push(sql`id = ${filtros.id}`);
  if (filtros.busca) {
    const trecho = `%${filtros.busca.replace(/[\\%_]/g, '\\$&')}%`;
    partes.push(sql`(job_name ilike ${trecho} or account_ids && array(
      select a.id from accounts a where a.usuario_id = ${usuarioId} and a.username ilike ${trecho}))`);
  }
  return partes.length ? partes.reduce((a, b) => sql`${a} and ${b}`) : sql`true`;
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
  return String(texto || '').split(/ \| (?=@|hashtags: )/).filter(Boolean).map(parte => {
    const [, username, resto] = parte.match(/^@([^:\s]+): ([\s\S]*)$/) || [];
    const mensagem = resto || parte;
    return { username: username || null, mensagem, tipo: tipoDoMotivo(mensagem) };
  });
}

/** "publicado, mas…" e "hashtags: …" são avisos: a publicação saiu. */
function tipoDoMotivo(mensagem) {
  return /^(publicado|hashtags:)/i.test(mensagem) ? 'aviso' : 'erro';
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
      : ['pendente', 'processando'].includes(post.status) && !motivo ? 'aguardando'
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
    status: post.status || 'pendente',
    erro: post.error || '',
    legenda: String(post.caption || '').trim().slice(0, 140),
    imagem: imagemDaMidia({ media: post.media, mediaType: post.mediaType, capaDaMeta: ids.map(id => capas.get(id)).find(Boolean) }),
    // A mesma mídia sai em várias contas: as views da linha são a soma delas.
    views: medidas.length ? medidas.reduce((soma, id) => soma + views.get(id), 0) : null,
    midiaId: String(post.igMediaId || '').trim() || null,
  };
}

const ENVIO_ATIVO = ['queued', 'running', 'waiting_interval', 'paused'];

/**
 * Um envio inteiro num cartão. Conta publicações (uma mídia em uma conta), não
 * mídias. `g` é o agregado dos posts; `job` pode não existir mais.
 */
function montarEnvio(g, job = null) {
  const ativo = !!job && ENVIO_ATIVO.includes(job.status);
  /* O post só nasce quando a rodada dele roda, então num envio em andamento o
     total vem do envio. Loop não tem total. */
  const total = Math.max(g.esperadas, ativo && job.type !== 'loop' ? job.postsTotal || 0 : 0);
  const { publicadas, falhas, canceladas } = g;
  const restantes = Math.max(0, total - publicadas - falhas - canceladas);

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
    formatos: g.formatos,
    midias: g.midias,
    quando: g.fim,
    situacao,
    total, publicadas, falhas, canceladas, restantes,
    proximaRodada: ativo && job.status === 'waiting_interval' ? job.nextRoundAt || null : null,
    podeRepetir: g.repetiveis > 0,
  };
}

module.exports = {
  montarConsulta, ondeSql, montarPaginacao, viewsPorMidia, montarLinha,
  lerMotivos, tipoDoMotivo, imagemDaMidia, montarEnvio,
  STATUS, FORMATOS, LIMPAVEIS, LIMITE_PADRAO, LIMITE_MAX,
};
