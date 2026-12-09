'use strict';

/**
 * Audiência dos stories pela API oficial (`/{ig-user-id}/stories` + insights).
 *
 * Story some do Instagram depois de 24h e nenhum endpoint devolve o histórico:
 * a coleta é uma fotografia, gravada como insight `STORY` enquanto o story está
 * no ar. O valor gravado só sobe — uma leitura parcial nunca rebaixa o total.
 */

const { sql } = require('../db');
const { accounts } = require('../repos');
const graph = require('./instagramAPI');
const { emParalelo } = require('../utils/emParalelo');

let _rodando = false;

/**
 * `views` primeiro — o número que o app do Instagram mostra no story e o que o
 * Nexora antigo lê (integrations/meta/insights.ts, STORY). `impressions` foi
 * descontinuado pela Meta e fica só de último recurso, antes de `reach`.
 */
async function _metricasGraph(storyId, token) {
  for (const metric of ['views,reach,replies', 'views,reach', 'views', 'impressions,reach', 'reach']) {
    try {
      const d = await graph.get(`/${storyId}/insights`, { metric }, token);
      const m = {};
      for (const item of d.data || []) {
        const valor = item.values?.[0]?.value ?? item.total_value?.value ?? item.value;
        if (typeof valor === 'number' && Number.isFinite(valor)) m[item.name] = valor;
      }
      if (Object.keys(m).length) return m;
    } catch {
      // tenta o próximo conjunto
    }
  }
  return {};
}

async function _coletar(conta) {
  const lista = await graph.get(`/${conta.igUserId}/stories`, { fields: 'id,media_type,media_url,thumbnail_url,permalink,timestamp' }, conta.accessToken);
  const itens = lista.data || [];
  const stories = new Array(itens.length);
  // Vários stories ao mesmo tempo; a ordem da lista é mantida.
  await emParalelo(itens, 6, async (item, i) => {
    const m = await _metricasGraph(item.id, conta.accessToken);
    const vistos = m.views ?? m.impressions ?? null;
    stories[i] = {
      story_id: String(item.id),
      taken_at: item.timestamp ? Math.floor(new Date(item.timestamp).getTime() / 1000) : null,
      thumbnail_url: item.thumbnail_url || item.media_url || '',
      permalink: item.permalink || '',
      viewers: typeof vistos === 'number' ? vistos : null,
      reach: m.reach,
    };
  });
  return stories;
}

/** Grava um story como insight. `greatest` faz o "só sobe" de forma atômica. */
async function _gravar(conta, story) {
  // Number(null) e Number('') valem 0: sem esta checagem, audiência desconhecida viraria zero.
  const numero = valor => {
    if (typeof valor !== 'number' && !(typeof valor === 'string' && valor.trim())) return null;
    const n = Number(valor);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const vistos = numero(story.viewers);
  const alcance = numero(story.reach);
  if (vistos === null && alcance === null) return false;

  const postedAt = story.taken_at ? new Date(Number(story.taken_at) * 1000) : null;
  await sql`
    insert into insights ${sql({
      accountId: conta.id, username: conta.username, igMediaId: String(story.story_id), mediaType: 'STORY',
      thumbnailUrl: story.thumbnail_url || '', permalink: story.permalink || '', postedAt,
      impressions: vistos ?? 0, reach: alcance ?? 0, syncedAt: new Date(),
    })}
    on conflict (ig_media_id) do update set
      account_id = excluded.account_id, username = excluded.username, media_type = 'STORY',
      thumbnail_url = excluded.thumbnail_url, permalink = excluded.permalink, posted_at = coalesce(excluded.posted_at, insights.posted_at),
      impressions = greatest(insights.impressions, excluded.impressions),
      reach = greatest(insights.reach, excluded.reach),
      synced_at = excluded.synced_at`;
  // O número de hoje do story, para "visualizações nos stories hoje" (ver ganhosDiarios).
  await require('./ganhosDiarios').registrar([{ accountId: conta.id, igMediaId: String(story.story_id), usuarioId: conta.usuarioId, views: vistos, reach: alcance }])
    .catch(err => console.warn(`[StorySync] ganhos do dia: ${err.message}`));
  return true;
}

async function syncAccountStoryInsights(conta) {
  if (conta.healthStatus === 'banida') return { skipped: 'banned' };
  if (!conta.accessToken || !conta.igUserId) return { skipped: 'sem_via_de_leitura' };

  try {
    const stories = await _coletar(conta);
    let gravados = 0, viewers = 0;
    await Promise.all(stories.map(async story => {
      if (await _gravar(conta, story)) {
        gravados++;
        viewers += Number(story.viewers) || 0;
      }
    }));
    if (stories.length) {
      console.log(`[StoryInsights] @${conta.username} — ${gravados}/${stories.length} story(s) com audiência, ${viewers} visualizações`);
    }
    return { stories: stories.length, gravados, viewers };
  } catch (err) {
    console.warn(`[StoryInsights] @${conta.username}: ${err.message}`);
    return { error: err.message };
  }
}

async function syncAllStoryInsights(usuarioId = null) {
  if (_rodando && !usuarioId) return { skipped: 'already_running' };
  if (!usuarioId) _rodando = true;
  try {
    const contas = (await accounts.findMany(usuarioId ? { usuarioId } : {})).filter(c => c.accessToken && c.igUserId);
    let gravados = 0, viewers = 0, ativos = 0, erros = 0;
    await emParalelo(contas, 3, async conta => {
      const r = await syncAccountStoryInsights(conta);
      gravados += r.gravados || 0;
      viewers += r.viewers || 0;
      ativos += r.stories || 0;
      if (r.error) erros++;
    });

    // Marcos de story: a audiência vive 24h e sobe rápido.
    try {
      const detector = require('./smartActivity/detector');
      await detector.varrer(contas, { apenasStories: true });
    } catch (err) {
      console.warn('[SmartActivity] detecção de story falhou:', err.message);
    }

    console.log(`[StoryInsights] ciclo — ${contas.length} conta(s), ${ativos} story(s) ativo(s), ${gravados} com audiência, ${viewers} visualizações${erros ? `, ${erros} com erro` : ''}`);
    return { contas: contas.length, ativos, stories: gravados, viewers, erros };
  } finally {
    if (!usuarioId) _rodando = false;
  }
}

/* A cada 10 min, como o Nexora antigo (sweep:stories): o story vive 24 h e a
   Meta só entrega os números enquanto ele está no ar. */
function startStoryInsightAutoSync(intervalMs = 10 * 60 * 1000) {
  setTimeout(() => syncAllStoryInsights().catch(() => {}), 45_000);
  setInterval(() => syncAllStoryInsights().catch(() => {}), intervalMs);
}

module.exports = { syncAllStoryInsights, syncAccountStoryInsights, startStoryInsightAutoSync, _gravar, _metricasGraph };
