'use strict';

/**
 * Métricas das publicações pela API oficial, a cada 10 minutos — o ritmo do
 * Nexora antigo (runner/scheduler.ts: sweep:insights a cada 10 min). A 30 min,
 * o "ganho de hoje" ficava até meia hora atrás do app do Instagram.
 *
 * Para cada conta conectada: as últimas ~200 mídias, as métricas de cada uma e
 * a miniatura guardada em uploads/insights (a URL da CDN do Instagram expira).
 *
 * Como no Nexora antigo (publicador: integrations/meta/insights.ts e
 * modules/sync/sync.service.ts):
 *  - leitura recusada, limitada ou fora do ar NÃO grava nada — antes ela
 *    gravava 0 views por cima do número certo, e o "ganho" do dia seguinte
 *    saía do tamanho do post inteiro;
 *  - só um erro de parâmetro (código 100) pode ser culpa de uma métrica: aí
 *    cada métrica é pedida sozinha, e a que a Meta recusar fica com o número
 *    que já estava guardado;
 *  - post recente (até 72 h) é lido em todo ciclo; os outros, de hora em hora
 *    (os mais antigos da lista, a cada 6 h) — menos chamadas, menos limite da Meta;
 *  - limite da Meta atingido: a conta para neste ciclo e tenta no próximo.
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
  for (const item of resposta?.data || []) m[item.name] = item.values?.[0]?.value ?? item.total_value?.value ?? item.value;
  return m;
}

/** As métricas de cada tipo de post — as mesmas do Nexora antigo
    (integrations/meta/insights.ts: MEDIA_METRICS). Reels numa chamada só,
    com o tempo assistido junto: antes eram duas chamadas por Reel a cada
    ciclo, o dobro de pedidos e de risco de bater no limite da Meta. */
const METRICAS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions'];
const METRICAS_REELS = [...METRICAS, 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'];

/** Reels ou feed, como o Nexora antigo (mediaMetricGroup). */
function grupoDaMidia(media) {
  const produto = media?.media_product_type || null;
  if (produto === 'REELS') return 'REELS';
  if (media?.media_type === 'VIDEO' && produto !== 'FEED') return 'REELS';
  return 'FEED';
}

/* Só um erro "de parâmetro" pode ser culpa de uma métrica específica. Token,
   permissão, limite e rede valem para a chamada toda. */
const ehErroDeMetrica = err => err?.code === 100;
/* Limite de chamadas da Meta (app, usuário, conta do Instagram) e token recusado:
   não adianta seguir lendo a conta neste ciclo. */
const LIMITE = new Set([4, 17, 32, 613, 80001, 80002, 80006, 190]);
const ehParaParar = err => LIMITE.has(err?.code) || err?.status === 429;

/**
 * Métricas de uma mídia. Erro de métrica: pede uma por uma e fica com as que
 * vierem. Qualquer outro erro sobe — e a mídia não é gravada neste ciclo.
 */
async function metricasDaMidia(mediaId, token, grupo = 'FEED') {
  const lista = grupo === 'REELS' ? METRICAS_REELS : METRICAS;
  try {
    return lerMetricas(await graph.get(`/${mediaId}/insights`, { metric: lista.join(',') }, token));
  } catch (err) {
    if (!ehErroDeMetrica(err)) throw err;
    const m = {};
    let alguma = false;
    for (const metric of lista) {
      try {
        Object.assign(m, lerMetricas(await graph.get(`/${mediaId}/insights`, { metric }, token)));
        alguma = true;
      } catch (uma) {
        if (!ehErroDeMetrica(uma)) throw uma;
      }
    }
    if (!alguma) throw err;
    return m;
  }
}

const QUENTE_MS = 72 * 3600_000;   // post recente: lido em todo ciclo
const MORNO_MS = 60 * 60_000;       // os outros: de hora em hora
const FRIO_MS = 6 * 3600_000;       // os mais antigos da lista: a cada 6 horas
const RECENTES = 30;                // os primeiros da lista (mais novos) são "mornos"; o resto, "frio"

/** Precisa ler agora? Sem leitura: sempre. Recente: sempre. Os outros, pelo prazo. */
function precisaLer(media, posicao, lidoEm, agora, forcar) {
  if (!lidoEm) return true;
  const idade = media.timestamp ? agora - new Date(media.timestamp).getTime() : 0;
  if (idade <= QUENTE_MS) return true;
  const prazo = forcar ? 10 * 60_000 : posicao < RECENTES ? MORNO_MS : FRIO_MS;
  return agora - new Date(lidoEm).getTime() >= prazo;
}

const numero = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Tempo assistido do Reel, das métricas já lidas (null quando a Meta não devolveu). */
function tempoAssistido(m) {
  return { media: numero(m.ig_reels_avg_watch_time), total: numero(m.ig_reels_video_view_total_time) };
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

async function syncAccountInsights(conta, { forcar = false } = {}) {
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

    // O que já está guardado: quando cada post foi lido e os números de lá
    // (a métrica que a Meta não devolver agora fica com o número guardado).
    const guardados = new Map((await sql`
      select ig_media_id, synced_at, reach, impressions, video_views, share_count, saved_count, total_interactions
      from insights where account_id = ${conta.id}`).map(g => [g.igMediaId, g]));
    const aLer = midias.filter((media, i) => precisaLer(media, i, guardados.get(media.id)?.syncedAt, agora.getTime(), forcar));
    let parada = null;

    await emParalelo(aLer, MIDIAS_SIMULTANEAS, async media => {
      if (parada) return;
      try {
        const tipo = media.media_type || 'IMAGE';
        const antes = guardados.get(media.id) || {};
        const m = await metricasDaMidia(media.id, token, grupoDaMidia(media));
        const tempo = tempoAssistido(m);

        const views = numero(m.views);
        const reachLido = numero(m.reach);
        const likeCount = Math.max(media.like_count || 0, numero(m.likes) || 0);
        const commentsCount = Math.max(media.comments_count || 0, numero(m.comments) || 0);
        const shareCount = numero(m.shares) ?? antes.shareCount ?? 0;
        const savedCount = numero(m.saved) ?? antes.savedCount ?? 0;
        const reach = reachLido ?? antes.reach ?? 0;
        const impressions = numero(m.impressions) ?? antes.impressions ?? reach;
        const videoViews = views ?? antes.videoViews ?? 0;
        const totalInteractions = numero(m.total_interactions) ?? (likeCount + commentsCount + shareCount + savedCount);
        const engagementScore = likeCount + commentsCount * 3 + shareCount * 5 + savedCount * 4
          + Math.floor((videoViews || impressions) * 0.1);

        const cdnThumb = media.thumbnail_url || (tipo === 'VIDEO' ? '' : media.media_url) || '';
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
        // O número do dia só com o que a Meta devolveu AGORA: o de outra métrica
        // (alcance no lugar de views) faria o ganho de amanhã sair errado.
        if (views !== null || reachLido !== null) {
          doDia.push({ accountId: conta.id, igMediaId: media.id, usuarioId: conta.usuarioId, views, reach: reachLido });
        }
      } catch (err) {
        if (ehParaParar(err)) parada = err;
        console.warn(`[InsightSync] ${media.id}: ${err.message}`);
      }
    });
    if (parada) console.warn(`[InsightSync] @${conta.username} — parou neste ciclo (${parada.message}); segue no próximo`);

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

    console.log(`[InsightSync] @${conta.username} — ${synced}/${aLer.length} posts lidos (${midias.length} na conta)`);
    return { synced, total: midias.length, lidos: aLer.length, ...(parada ? { parada: parada.message } : {}) };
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
      // O botão "Sincronizar" (usuário) lê também os posts antigos lidos há mais de 10 min.
      results.push({ username: conta.username, ...(await syncAccountInsights(conta, { forcar: !!usuarioId })) });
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

function startInsightAutoSync(intervalMs = Math.max(5, Number(process.env.INSIGHTS_A_CADA_MIN) || 10) * 60 * 1000) {
  setTimeout(() => syncAllInsights().catch(() => {}), 15_000);
  setInterval(() => syncAllInsights().catch(() => {}), intervalMs);
}

module.exports = { syncAllInsights, syncAccountInsights, startInsightAutoSync, lerMetricas, grupoDaMidia, _metricasDaMidia: metricasDaMidia };
