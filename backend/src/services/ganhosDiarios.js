'use strict';

/**
 * Quanto cada post GANHOU num período — o método do Nexora antigo
 * (publicador: modules/insights/gains.ts e auth/ranking.service.ts).
 *
 * A Meta só dá o número de AGORA de cada post. Para saber quanto ele ganhou
 * hoje, a cada leitura o número do dia fica guardado em `insights_do_dia`, e:
 *
 *   ganho = número de agora − último número guardado ANTES do período
 *
 *   post publicado dentro do período  → conta inteiro (antes dele, não existia)
 *   post sem número antes do período  → conta a partir da primeira leitura do
 *                                       período (`primeiras_views`) — sem isso,
 *                                       o primeiro dia de medição contaria a vida
 *                                       inteira de cada post como "ganho hoje"
 *
 * Os dias são etiquetas YYYY-MM-DD no fuso do servidor, como `seguidores_do_dia`.
 *
 * Views e alcance de um post só sobem. Por isso a base é o MAIOR número
 * guardado antes do período (e não o último): uma leitura ruim do passado
 * (um 0, ou o alcance no lugar das views) não vira um "ganho" do tamanho do
 * post inteiro.
 */

const { sql } = require('../db');
const { etiqueta } = require('./periodoDeMetricas');

const DIA = 86_400_000;
const FUSO = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';

/* Alcance conta contas únicas por mídia e não é uma medida de views. */
const VIEWS = sql`case when i.media_type = 'STORY' then i.impressions else i.video_views end`;

/**
 * Guarda o número de hoje de cada post lido. `views`/`reach` nulos (métrica
 * que a Meta não devolveu nesta leitura) mantêm o que já estava; as
 * `primeiras_*` só são gravadas na primeira leitura do dia.
 * @param {{accountId, igMediaId, usuarioId, views, reach}[]} linhas
 */
async function registrar(linhas, quando = new Date()) {
  const dia = etiqueta(quando);
  const validas = (linhas || []).filter(l => l.accountId && l.igMediaId && l.usuarioId && (l.views != null || l.reach != null));
  for (let i = 0; i < validas.length; i += 200) {
    const lote = validas.slice(i, i + 200).map(l => ({
      accountId: l.accountId, igMediaId: String(l.igMediaId), dia, usuarioId: l.usuarioId,
      views: l.views == null ? null : Math.round(l.views), reach: l.reach == null ? null : Math.round(l.reach),
      primeirasViews: l.views == null ? null : Math.round(l.views), primeiroAlcance: l.reach == null ? null : Math.round(l.reach),
    }));
    await sql`
      insert into insights_do_dia ${sql(lote)}
      on conflict (account_id, ig_media_id, dia) do update set
        views = greatest(excluded.views, insights_do_dia.views),
        reach = greatest(excluded.reach, insights_do_dia.reach),
        primeiras_views = coalesce(insights_do_dia.primeiras_views, excluded.primeiras_views),
        primeiro_alcance = coalesce(insights_do_dia.primeiro_alcance, excluded.primeiro_alcance),
        atualizado_em = now()`;
  }
}

/**
 * O ganho de cada post lido desde `inicio` (o começo de um dia), nas contas
 * `contaIds` do usuário. Uma linha por post, com o número de agora e o ganho.
 */
function ganhosDesde({ usuarioId, inicio, contaIds }) {
  if (!contaIds?.length) return Promise.resolve([]);
  const dia = etiqueta(inicio);
  const hoje = etiqueta(new Date());
  return sql`
    with medidas as (
      select account_id, ig_media_id,
        max(views) filter (where dia < ${dia}) as base_views,
        max(reach) filter (where dia < ${dia}) as base_reach,
        max(views) filter (where dia >= ${dia}) as views,
        max(reach) filter (where dia >= ${dia}) as reach,
        (array_agg(primeiras_views order by dia) filter (where dia >= ${dia} and primeiras_views is not null))[1] as primeiras_views,
        (array_agg(primeiro_alcance order by dia) filter (where dia >= ${dia} and primeiro_alcance is not null))[1] as primeiro_alcance,
        bool_or(dia >= ${dia}) as medido
      from insights_do_dia
      where usuario_id = ${usuarioId} and account_id = any(${contaIds}::uuid[]) and dia <= ${hoje}
      group by account_id, ig_media_id
    ), cur as (
      select i.account_id, i.ig_media_id, i.media_type, i.username, i.permalink, i.posted_at,
        coalesce(nullif(i.thumbnail_url, ''), case when i.media_type not in ('VIDEO', 'REEL', 'REELS') then nullif(i.media_url, '') end) as thumbnail_url,
        (${VIEWS})::float8 as views, i.reach::float8 as reach,
        (case when m.medido then m.views else nullif(${VIEWS}, 0) end)::float8 as views_medidas,
        (case when m.medido then m.reach else nullif(i.reach, 0) end)::float8 as alcance_medido,
        m.base_views, m.base_reach, m.primeiras_views, m.primeiro_alcance
      from insights i
      left join medidas m on m.account_id = i.account_id and m.ig_media_id = i.ig_media_id
      where i.usuario_id = ${usuarioId} and i.account_id = any(${contaIds}::uuid[])
        and (m.medido or i.synced_at >= ${inicio})
    )
    select c.*,
      case when views_medidas is not null then greatest(0, views_medidas -
        case when posted_at >= ${inicio} then 0 else coalesce(base_views, primeiras_views, views_medidas) end) end as ganho_views,
      case when alcance_medido is not null then greatest(0, alcance_medido -
        case when posted_at >= ${inicio} then 0 else coalesce(base_reach, primeiro_alcance, alcance_medido) end) end as ganho_alcance
    from cur c`;
}

/**
 * O ganho de cada usuário hoje, nos últimos 7 e nos últimos 30 dias (posts,
 * Reels e Stories), pelo mesmo critério: o número do dia menos o do dia
 * guardado antes; post publicado no dia conta inteiro.
 */
function ganhoPorUsuario({ hoje, semana, mes }) {
  const piso = etiqueta(new Date(new Date(`${mes}T12:00:00`).getTime() - 14 * DIA));
  return sql`
    with d as (
      select d.usuario_id, d.dia, d.account_id, d.ig_media_id,
             coalesce(d.views, 0)::float8 as views, d.primeiras_views::float8 as primeiras,
             max(d.views) over (partition by d.account_id, d.ig_media_id order by d.dia
               rows between unbounded preceding and 1 preceding)::float8 as anterior
      from insights_do_dia d
      where d.dia >= ${piso} and d.dia <= ${hoje}
    ),
    g as (
      select d.usuario_id, d.dia,
        greatest(0, d.views - coalesce(d.anterior,
          case when i.posted_at >= ((d.dia::date)::timestamp at time zone ${FUSO}) then 0
               else coalesce(d.primeiras, d.views) end)) as gv
      from d join insights i on i.account_id = d.account_id and i.ig_media_id = d.ig_media_id
      where d.dia >= ${mes}
    )
    select usuario_id,
      coalesce(round(sum(gv) filter (where dia >= ${hoje})), 0)::float8 as today,
      coalesce(round(sum(gv) filter (where dia >= ${semana})), 0)::float8 as week,
      coalesce(round(sum(gv)), 0)::float8 as month
    from g group by usuario_id`;
}

/** Desde quando o usuário tem medição diária (null sem nenhuma). */
async function medidoDesde(usuarioId) {
  const [r] = await sql`select min(dia) as desde from insights_do_dia where usuario_id = ${usuarioId}`;
  return r?.desde || null;
}

/** Guarda 120 dias, como o Nexora antigo. */
function limparAntigos(quando = new Date()) {
  return sql`delete from insights_do_dia where dia < ${etiqueta(new Date(quando.getTime() - 120 * DIA))}`;
}

module.exports = { VIEWS, registrar, ganhosDesde, ganhoPorUsuario, medidoDesde, limparAntigos };
