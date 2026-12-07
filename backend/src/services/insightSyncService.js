'use strict';

/**
 * Métricas das publicações pela API oficial, a cada 30 minutos.
 *
 * Para cada conta conectada: as últimas ~200 mídias, as métricas de cada uma e
 * a miniatura guardada em uploads/insights (a URL da CDN do Instagram expira).
 */

const path = require('path');
const fs = require('fs');
const { sql } = require('../db');
const { accounts } = require('../repos');
const graph = require('./instagramAPI');
const { broadcast } = require('../events/broadcaster');
const { emParalelo } = require('../utils/emParalelo');
const ganhos = require('./ganhosDiarios');

const INSIGHTS_DIR = path.resolve(__dirname, '../../uploads/insights');
const LOTE_DE_MINIATURAS = 8;
/* Quantas mídias de uma conta são lidas ao mesmo tempo, e quantas contas.
   Uma de cada vez, 200 mídias levavam minutos por conta — e o botão
   "Atualizar" parecia não fazer nada. */
const MIDIAS_SIMULTANEAS = Math.max(1, Number(process.env.INSIGHTS_MIDIAS_SIMULTANEAS) || 6);
const CONTAS_SIMULTANEAS = Math.max(1, Number(process.env.INSIGHTS_CONTAS_SIMULTANEAS) || 3);

let _running = false;
const _contasRodando = new Set();

/** Baixa a miniatura para o disco. Devolve o caminho público ou null. */
async function baixarMiniatura(cdnUrl, igMediaId) {
  try {
    fs.mkdirSync(INSIGHTS_DIR, { recursive: true });
    const arquivo = path.join(INSIGHTS_DIR, `${igMediaId}.jpg`);
    if (!fs.existsSync(arquivo)) {
      const r = await fetch(cdnUrl, { signal: AbortSignal.timeout(8_000) });
      if (!r.ok) return null;
      fs.writeFileSync(arquivo, Buffer.from(await r.arrayBuffer()));
    }
    return `/uploads/insights/${igMediaId}.jpg`;
  } catch {
    return null;
  }
}

function lerMetricas(resposta) {
  const m = {};
  for (const item of resposta?.data || []) m[item.name] = item.values?.[0]?.value ?? item.total_value?.value ?? item.value ?? 0;
  return m;
}

/**
 * Métricas de uma mídia. `views` vale para Reels, fotos e carrosséis (é a
 * métrica do Nexora antigo e a que a Meta mantém); `impressions` foi
 * descontinuada e, pedida, derruba a chamada inteira. Antes, foto e carrossel
 * pediam só `impressions` — e ficavam sem views nenhuma. As listas seguintes
 * são reserva para post antigo que recuse alguma métrica.
 */
const LISTAS_DE_METRICAS = [
  'reach,saved,shares,views,total_interactions,likes,comments',
  'impressions,reach,saved,shares,total_interactions,likes,comments',
  'reach,saved,shares,total_interactions',
];
async function metricasDaMidia(mediaId, mediaType, token) {
  let ultimoErro = null;
  for (const metric of LISTAS_DE_METRICAS) {
    try {
      return lerMetricas(await graph.get(`/${mediaId}/insights`, { metric }, token));
    } catch (err) { ultimoErro = err; }
  }
  console.warn(`[InsightSync] métricas ${mediaId}: ${ultimoErro?.message}`);
  return {};
}

/** Tempo assistido do reel, em chamada separada: métrica inválida derrubaria as outras. */
async function tempoAssistido(mediaId, token) {
  try {
    const m = lerMetricas(await graph.get(`/${mediaId}/insights`, { metric: 'ig_reels_avg_watch_time,ig_reels_video_view_total_time' }, token));
    const media = Number(m.ig_reels_avg_watch_time);
    const total = Number(m.ig_reels_video_view_total_time);
    return { media: Number.isFinite(media) ? media : null, total: Number.isFinite(total) ? total : null };
  } catch {
    return { media: null, total: null };
  }
}

/** Grava (ou atualiza) as métricas de várias mídias numa consulta só. */
function gravarLote(linhas) {
  return sql`
    insert into insights ${sql(linhas)}
    on conflict (ig_media_id) do update set
      account_id = excluded.account_id, username = excluded.username, media_type = excluded.media_type,
      media_url = excluded.media_url, thumbnail_url = excluded.thumbnail_url, permalink = excluded.permalink,
      caption = excluded.caption, posted_at = excluded.posted_at, like_count = excluded.like_count,
      comments_count = excluded.comments_count, share_count = excluded.share_count,
      saved_count = excluded.saved_count, reach = excluded.reach, impressions = excluded.impressions,
      video_views = excluded.video_views, total_interactions = excluded.total_interactions,
      engagement_score = excluded.engagement_score,
      avg_watch_time_ms = coalesce(excluded.avg_watch_time_ms, insights.avg_watch_time_ms),
      total_watch_time_ms = coalesce(excluded.total_watch_time_ms, insights.total_watch_time_ms),
      synced_at = excluded.synced_at`;
}

async function syncAccountInsights(conta) {
  if (!conta.accessToken || !conta.igUserId) return { skipped: true, reason: 'no_token' };
  if (conta.healthStatus === 'banida') return { skipped: true, reason: 'banned' };
  if (conta.tokenExpiresAt && new Date(conta.tokenExpiresAt) < new Date()) return { skipped: true, reason: 'token_expired' };
  if (_contasRodando.has(conta.id)) return { skipped: true, reason: 'already_running' };
  _contasRodando.add(conta.id);

  try {
    const token = conta.accessToken;
    const fields = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count';
    let midias = [];
    try {
      let pagina = await graph.get(`/${conta.igUserId}/media`, { fields, limit: 50 }, token);
      for (let n = 1; ; n++) {
        midias = midias.concat(pagina.data || []);
        if (!pagina.paging?.next || n >= 4) break;
        pagina = await graph.get(pagina.paging.next, {}, token);
      }
    } catch (err) {
      console.warn(`[InsightSync] @${conta.username} lista de mídias: ${err.message}`);
      return { error: err.message };
    }

    // A paginação pode repetir uma mídia; repetida no mesmo lote, a gravação falharia.
    midias = [...new Map(midias.map(m => [m.id, m])).values()];
    const agora = new Date();
    const miniaturas = [];
    const linhas = [];
    const doDia = [];   // o número de hoje de cada post (ver ganhosDiarios)

    await emParalelo(midias, MIDIAS_SIMULTANEAS, async media => {
      try {
        const tipo = media.media_type || 'IMAGE';
        const [m, tempo] = await Promise.all([
          metricasDaMidia(media.id, tipo, token),
          tipo === 'VIDEO' ? tempoAssistido(media.id, token) : { media: null, total: null },
        ]);

        const likeCount = Math.max(media.like_count || 0, m.likes || 0);
        const commentsCount = Math.max(media.comments_count || 0, m.comments || 0);
        const shareCount = m.shares || 0;
        const savedCount = m.saved || 0;
        const reach = m.reach || 0;
        const impressions = m.impressions || reach;
        const videoViews = m.views || 0;
        const totalInteractions = m.total_interactions || likeCount + commentsCount + shareCount + savedCount;
        const engagementScore = likeCount + commentsCount * 3 + shareCount * 5 + savedCount * 4
          + Math.floor((videoViews || impressions) * 0.1);

        const cdnThumb = media.thumbnail_url || media.media_url || '';
        const temLocal = fs.existsSync(path.join(INSIGHTS_DIR, `${media.id}.jpg`));

        linhas.push({
          accountId: conta.id, username: conta.username, igMediaId: media.id,
          mediaType: tipo, mediaUrl: media.media_url || media.thumbnail_url || '',
          thumbnailUrl: temLocal ? `/uploads/insights/${media.id}.jpg` : cdnThumb,
          permalink: media.permalink || '', caption: media.caption || '',
          postedAt: media.timestamp ? new Date(media.timestamp) : null,
          likeCount, commentsCount, shareCount, savedCount, reach, impressions, videoViews,
          totalInteractions, engagementScore,
          avgWatchTimeMs: tempo.media, totalWatchTimeMs: tempo.total, syncedAt: agora,
        });
        if (!temLocal && cdnThumb) miniaturas.push({ cdnThumb, id: media.id });
        // Só com métricas lidas: leitura que falhou não pode virar "0 views hoje".
        if (Object.keys(m).length) {
          doDia.push({ accountId: conta.id, igMediaId: media.id, usuarioId: conta.usuarioId,
            views: ganhos.viewsDaLinha({ mediaType: tipo, videoViews, impressions, reach }), reach });
        }
      } catch (err) {
        console.warn(`[InsightSync] ${media.id}: ${err.message}`);
      }
    });

    /* Uma gravação por lote em vez de uma por mídia: com o banco longe da
       VPS, 200 gravações em sequência eram 200 idas e voltas. */
    let synced = 0;
    for (let i = 0; i < linhas.length; i += 100) {
      const lote = linhas.slice(i, i + 100);
      try {
        await gravarLote(lote);
        synced += lote.length;
      } catch (err) {
        // Uma linha ruim não leva o lote junto: grava uma a uma.
        console.warn(`[InsightSync] @${conta.username} gravação em lote: ${err.message}`);
        for (const linha of lote) {
          try { await gravarLote([linha]); synced++; } catch (e) { console.warn(`[InsightSync] ${linha.igMediaId}: ${e.message}`); }
        }
      }
    }

    await ganhos.registrar(doDia).catch(err => console.warn(`[InsightSync] @${conta.username} ganhos do dia: ${err.message}`));

    const baixadas = [];
    await emParalelo(miniaturas, LOTE_DE_MINIATURAS, async ({ cdnThumb, id }) => {
      const local = await baixarMiniatura(cdnThumb, id);
      if (local) baixadas.push({ id, local });
    });
    if (baixadas.length) {
      await sql`
        update insights set thumbnail_url = v.local
        from unnest(${baixadas.map(b => String(b.id))}::text[], ${baixadas.map(b => b.local)}::text[]) as v(id, local)
        where insights.ig_media_id = v.id`.catch(() => {});
    }

    console.log(`[InsightSync] @${conta.username} — ${synced}/${midias.length} posts atualizados`);
    return { synced, total: midias.length };
  } finally {
    _contasRodando.delete(conta.id);
  }
}

/** Todas as contas (o ciclo do servidor) ou só as de um usuário (o botão "Sincronizar"). */
async function syncAllInsights(usuarioId = null) {
  if (_running && !usuarioId) return { skipped: true };
  if (!usuarioId) _running = true;
  const results = [];
  try {
    const contas = (await accounts.findMany(usuarioId ? { usuarioId } : {})).filter(c => c.accessToken && c.igUserId);
    await emParalelo(contas, CONTAS_SIMULTANEAS, async conta => {
      results.push({ username: conta.username, ...(await syncAccountInsights(conta)) });
    });
    if (!usuarioId) await ganhos.limparAntigos().catch(() => {});
    for (const dono of new Set(contas.map(c => c.usuarioId))) {
      broadcast('insights', { action: 'synced', count: contas.filter(c => c.usuarioId === dono).length }, dono);
    }

    // Marcos: lê o que este ciclo acabou de gravar. Falha aqui não mancha o sync.
    // Cada aviso gravado já avisa o navegador do dono (ver detector._gravar).
    try {
      const detector = require('./smartActivity/detector');
      await detector.varrer(contas, { apenasStories: false });
      await detector.resumoDoDia();
    } catch (err) {
      console.warn('[SmartActivity] detecção falhou:', err.message);
    }
  } catch (err) {
    console.error('[InsightSync] fatal:', err.message);
  } finally {
    if (!usuarioId) _running = false;
  }
  return results;
}

function startInsightAutoSync(intervalMs = 30 * 60 * 1000) {
  setTimeout(() => syncAllInsights().catch(() => {}), 15_000);
  setInterval(() => syncAllInsights().catch(() => {}), intervalMs);
}

module.exports = { syncAllInsights, syncAccountInsights, startInsightAutoSync, lerMetricas };
