'use strict';

/** Top posts: métricas por publicação, sincronização e republicação. */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { sql, ehUuid } = require('../db');
const { accounts, posts } = require('../repos');
const fila = require('../queue');
const graph = require('../services/instagramAPI');
const { broadcast } = require('../events/broadcaster');
const { syncAllInsights, syncAccountInsights } = require('../services/insightSyncService');

const UPLOADS = path.resolve(__dirname, '../../uploads');
/* A republicação baixa a mídia de uma URL que vem do navegador. Só as CDNs da
   Meta: qualquer outro endereço faria o servidor buscar o que pedissem. */
const CDN_DA_META = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
function urlDaMeta(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && CDN_DA_META.test(u.hostname); } catch { return false; }
}

// Métrica principal zerada (antes do primeiro sync) cai para as seguintes.
const ORDENS = {
  views:           'video_views desc, posted_at desc, ig_media_id',
  alcance:         'reach desc, impressions desc, engagement_score desc',
  likes:           'like_count desc, engagement_score desc',
  coments:         'comments_count desc, engagement_score desc',
  saves:           'saved_count desc, engagement_score desc',
  shares:          'share_count desc, engagement_score desc',
  retencao:        'avg_watch_time_ms desc nulls last, video_views desc',
  engagementScore: 'engagement_score desc',
};
const TIPOS = { reel: 'VIDEO', foto: 'IMAGE', carrossel: 'CAROUSEL_ALBUM' };

const sincronizandoUsuarios = new Set();

exports.syncInsights = (req, res) => {
  const uid = req.user.id;
  if (sincronizandoUsuarios.has(uid)) return res.json({ status: 'already_running' });
  sincronizandoUsuarios.add(uid);
  res.json({ status: 'running', message: 'Sincronizando insights em segundo plano.' });
  syncAllInsights(uid).catch(console.error).finally(() => sincronizandoUsuarios.delete(uid));
};

exports.syncAccount = async (req, res) => {
  const conta = await accounts.de(req.user.id).findById(req.params.accountId);
  if (!conta) return res.status(404).json({ error: 'Conta não encontrada' });
  res.json({ status: 'running' });
  syncAccountInsights(conta, { forcar: true }).catch(console.error);
};

// GET /insights?metric=views&period=30d&mediaType=all&accountId=&accountIds=&limit=50
exports.getInsights = async (req, res) => {
  const { metric = 'engagementScore', period = '30d', mediaType, accountId, accountIds, limit = 50 } = req.query;
  const periodos = { '7d': 7, '30d': 30, '90d': 90, '1a': 365 };
  const days = Object.hasOwn(periodos, period) ? periodos[period] : 30;
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - days + 1);

  const ids = accountId ? [accountId] : String(accountIds || '').split(',').filter(Boolean);
  const porConta = ids.length ? sql`and account_id = any(${ids.filter(ehUuid)}::uuid[])` : sql``;
  const porTipo = Object.hasOwn(TIPOS, mediaType) ? sql`and media_type = ${TIPOS[mediaType]}` : sql``;
  const filtro = sql`usuario_id = ${req.user.id} and posted_at >= ${since} and media_type <> 'STORY'
    and account_id in (select id from accounts where usuario_id = ${req.user.id}
      and health_status not in ('banida', 'token_invalido')) ${porConta} ${porTipo}`;
  const ordenacao = Object.hasOwn(ORDENS, metric) ? ORDENS[metric] : ORDENS.engagementScore;

  /* Totais do PERÍODO inteiro (mesmos filtros), não só dos `limit` listados:
     os cartões dizem "últimos 30 dias" e precisam somar todos. As duas
     consultas saem juntas. */
  const [insights, [t]] = await Promise.all([sql`
    select * from insights where ${filtro}
    order by ${sql.unsafe(ordenacao)}
    limit ${Math.min(200, Math.max(1, Number(limit) || 50))}`, sql`
    select coalesce(sum(video_views), 0)::bigint as views, coalesce(sum(reach), 0)::bigint as alcance,
           coalesce(sum(like_count), 0)::bigint as likes, coalesce(sum(comments_count), 0)::bigint as coments,
           coalesce(sum(saved_count), 0)::bigint as saves, coalesce(sum(share_count), 0)::bigint as shares,
           count(*)::int as posts, max(synced_at) as ultima_coleta
    from insights where ${filtro}`]);
  const { ultimaColeta, ...contagens } = t;
  const totals = Object.fromEntries(Object.entries(contagens).map(([k, v]) => [k, Number(v)]));

  res.json({ insights, totals, lastSync: ultimaColeta || null, total: insights.length });
};

/**
 * POST /insights/republish — baixa uma publicação da própria conta e a publica
 * de novo nas contas escolhidas, de uma vez ou espaçada por `intervalMinutes`.
 */
exports.republishPost = async (req, res) => {
  const { igMediaId, mediaUrl, thumbnailUrl, mediaType, caption, postType, intervalMinutes, scheduledAt } = req.body;
  const pedidas = [...new Set((req.body.accounts || []).map(String).filter(ehUuid))];
  const accountIds = (await accounts.de(req.user.id).porIds(pedidas)).map(c => c.id);
  if (!pedidas.length) return res.status(400).json({ error: 'Selecione ao menos uma conta' });
  if (accountIds.length !== pedidas.length) return res.status(400).json({ error: 'Conta não encontrada' });

  const video = postType === 'reel' || mediaType === 'VIDEO';
  let url = mediaUrl || thumbnailUrl;
  if (!url) return res.status(400).json({ error: 'URL de mídia não encontrada — sincronize novamente' });

  // A URL da CDN expira; com o id da mídia, pede uma nova à API.
  if (igMediaId) {
    const [dona] = await sql`select account_id from insights where ig_media_id = ${String(igMediaId)} and usuario_id = ${req.user.id}`;
    const conta = dona && await accounts.findById(dona.accountId);
    if (conta?.accessToken) {
      const d = await graph.get(`/${igMediaId}`, { fields: video ? 'media_url,thumbnail_url' : 'media_url' }, conta.accessToken).catch(() => null);
      url = d?.media_url || d?.thumbnail_url || url;
    }
  }

  if (!urlDaMeta(url)) return res.status(400).json({ error: 'A mídia precisa vir do Instagram — sincronize e tente novamente.' });

  const filename = `republish_${String(igMediaId || Date.now()).slice(-10)}_${crypto.randomBytes(4).toString('hex')}${video ? '.mp4' : '.jpg'}`;
  fs.mkdirSync(UPLOADS, { recursive: true });
  const resp = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!resp.ok) return res.status(502).json({ error: `Falha ao baixar mídia: HTTP ${resp.status}. Clique em Sincronizar e tente novamente.` });
  fs.writeFileSync(path.join(UPLOADS, filename), Buffer.from(await resp.arrayBuffer()));

  const base = {
    media: filename,
    mediaType: video ? 'video' : 'image',
    postType: postType || (video ? 'reel' : 'post'),
    caption: caption || '',
  };
  const inicio = scheduledAt ? new Date(scheduledAt).getTime() : Date.now();
  const intervalo = Math.max(0, Number(intervalMinutes) || 0) * 60_000;

  // Com intervalo, um post por conta; ±12% para não cair em múltiplos exatos.
  const grupos = intervalo > 0 ? accountIds.map(id => [id]) : [accountIds];
  const criados = [];
  for (const [i, ids] of grupos.entries()) {
    const quando = inicio + (i === 0 ? 0 : i * intervalo * (1 + (Math.random() * 0.24 - 0.12)));
    const atraso = Math.max(quando - Date.now(), 0);
    const post = await posts.de(req.user.id).insert({
      ...base, accountIds: ids, scheduledAt: new Date(quando), status: atraso > 0 ? 'agendado' : 'pendente',
    });
    await fila.enfileirar('post', { postId: post.id }, { atrasoMs: atraso, chave: `post:${post.id}` });
    criados.push(post);
  }

  broadcast('posts', { action: 'created' }, req.user.id);
  res.json({ success: true, total: criados.length, post: criados[0] });
};
